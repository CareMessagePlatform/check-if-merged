process.env.GITHUB_REPOSITORY = "someOwner/repository";
process.env.INPUT_GITHUB_TOKEN = "token"
process.env.INPUT_DESTINATION_BRANCH = "staging"
process.env.INPUT_LOOKBACK_DAYS = "7"
process.env.GITHUB_EVENT_NAME = "push";
process.env.GITHUB_REF = "refs/heads/staging";
process.env.GITHUB_SHA = "staging_sha";
process.env.GITHUB_RUN_ID = "500";

const run = require("./run");
const nock = require("nock");
const assertWriteCalls = require("./run.shared-test-context");

const api = () => nock("https://api.github.com");

function failedRun(id, branch, sha, created_at) {
  return { id, head_branch: branch, head_sha: sha, conclusion: "failure", created_at };
}

function mockWorkflowRuns(runs) {
  api().get("/repos/someOwner/repository/actions/runs/500").reply(200, { id: 500, workflow_id: 77 });
  api()
    .get("/repos/someOwner/repository/actions/workflows/77/runs")
    .query(true)
    .reply(200, { total_count: runs.length, workflow_runs: runs });
}

function mockMergeBase(sha, mergeBaseSha) {
  api()
    .get(`/repos/someOwner/repository/compare/staging_sha...${sha}`)
    .reply(200, { merge_base_commit: { sha: mergeBaseSha } });
}

function mockRerun(runId, status = 201) {
  return api().post(`/repos/someOwner/repository/actions/runs/${runId}/rerun-failed-jobs`).reply(status, {});
}

describe("when a push lands on the destination branch", () => {
  beforeAll(() => nock.disableNetConnect());
  afterAll(() => nock.enableNetConnect());

  beforeEach(() => {
    process.stdout.write = jest.fn();
  });

  afterEach(() => nock.cleanAll());

  test("re-runs the failed check of a branch whose head is now merged", async () => {
    mockWorkflowRuns([failedRun(1, "feature", "feature_sha", "2026-12-06T10:00:00Z")]);
    mockMergeBase("feature_sha", "feature_sha");
    const rerun = mockRerun(1);

    await run();

    expect(rerun.isDone()).toBe(true);
    assertWriteCalls(["::notice title=Re-run::feature_sha (feature) is merged to staging, re-running its failed check\n"]);
  });

  test("does not re-run the failed check of a branch that is still not merged", async () => {
    mockWorkflowRuns([failedRun(1, "feature", "feature_sha", "2026-12-06T10:00:00Z")]);
    mockMergeBase("feature_sha", "other_sha");

    await run();

    assertWriteCalls(["::notice title=Nothing to re-run::No failed check is merged to staging\n"]);
  });

  test("ignores a branch whose latest check is not failed", async () => {
    mockWorkflowRuns([
      { id: 2, head_branch: "feature", head_sha: "new_sha", conclusion: "success", created_at: "2026-12-06T11:00:00Z" },
      failedRun(1, "feature", "old_sha", "2026-12-06T10:00:00Z"),
    ]);

    await run();

    assertWriteCalls(["::notice title=Nothing to re-run::No failed check is merged to staging\n"]);
  });

  test("uses the latest run of a branch even when the API lists an older one first", async () => {
    mockWorkflowRuns([
      failedRun(1, "feature", "old_sha", "2026-12-06T10:00:00Z"),
      failedRun(2, "feature", "new_sha", "2026-12-06T11:00:00Z"),
    ]);
    mockMergeBase("new_sha", "new_sha");
    const rerun = mockRerun(2);

    await run();

    expect(rerun.isDone()).toBe(true);
    assertWriteCalls(["::notice title=Re-run::new_sha (feature) is merged to staging, re-running its failed check\n"]);
  });

  test("ignores failed runs of the destination branch itself", async () => {
    mockWorkflowRuns([failedRun(1, "staging", "staging_old_sha", "2026-12-06T10:00:00Z")]);

    await run();

    assertWriteCalls(["::notice title=Nothing to re-run::No failed check is merged to staging\n"]);
  });

  test("only looks at runs created within lookback_days", async () => {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    api().get("/repos/someOwner/repository/actions/runs/500").reply(200, { id: 500, workflow_id: 77 });
    const listing = api()
      .get("/repos/someOwner/repository/actions/workflows/77/runs")
      .query((query) => query.created === `>=${since}`)
      .reply(200, { total_count: 0, workflow_runs: [] });

    await run();

    expect(listing.isDone()).toBe(true);
  });

  test("keeps re-running other branches when one re-run fails, then fails the job", async () => {
    mockWorkflowRuns([
      failedRun(2, "feature_b", "b_sha", "2026-12-06T11:00:00Z"),
      failedRun(1, "feature_a", "a_sha", "2026-12-06T10:00:00Z"),
    ]);
    mockMergeBase("b_sha", "b_sha");
    mockMergeBase("a_sha", "a_sha");
    mockRerun(2, 403);
    const rerunA = mockRerun(1);

    await run();

    expect(rerunA.isDone()).toBe(true);
    const output = process.stdout.write.mock.calls.map(([line]) => line);
    expect(output).toContain("::notice title=Re-run::a_sha (feature_a) is merged to staging, re-running its failed check\n");
    expect(output.some((line) => line.startsWith("::warning::Could not re-run the check of b_sha (feature_b)"))).toBe(true);
    expect(output[output.length - 1]).toBe("::error::Could not re-run 1 check(s), see warnings above\n");
  });
});
