process.env.GITHUB_REPOSITORY = "someOwner/repository";
process.env.INPUT_GITHUB_TOKEN = "token"
process.env.INPUT_DESTINATION_BRANCH = "staging"
process.env.GITHUB_SHA = "xx";
process.env.GITHUB_EVENT_NAME = "push";
process.env.GITHUB_REF = "refs/heads/feature";

const run = require("./run");
const mockGithubApi = require("./run.mock-github-api");
const assertWriteCalls = require("./run.shared-test-context");

describe("when it's not merged", () => {
  beforeEach(() => {
    process.stdout.write = jest.fn();
    mockGithubApi().get("/repos/someOwner/repository/compare/staging...xx", 200, { merge_base_commit: { sha: "other_sha" } });
  });

  test("if merge-base is not equal to head, it's not merged", async () => {
    await run();

    assertWriteCalls(["::error::xx is not merged to staging\n"]);
  });
});
