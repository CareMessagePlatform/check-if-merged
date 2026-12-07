const github = require('@actions/github');
const core = require('@actions/core');

const DAY_IN_MS = 24 * 60 * 60 * 1000;

async function isMerged(octokit, { owner, repo, base, head }) {
  // https://docs.github.com/en/rest/reference/commits#compare-two-commits
  const response = await octokit.rest.repos.compareCommits({ owner, repo, base, head });

  if(response.status != 200) {
    throw response.err;
  }

  return response.data.merge_base_commit.sha == head;
}

// Push to any other branch: fail unless the pushed commit is already merged to the destination branch.
async function checkIfMerged(octokit, destination) {
  const params = { ...github.context.repo, head: github.context.sha, base: destination };

  if(!await isMerged(octokit, params)) {
    throw `${params.head} is not merged to ${params.base}`
  }

  core.notice(`${params.head} is merged to ${params.base}`, { title: "Merged" });
}

// Latest run of this workflow per branch, keeping only the branches whose latest run failed.
async function latestFailedRunPerBranch(octokit, destination) {
  const { owner, repo } = github.context.repo;
  const lookbackDays = Number(core.getInput('lookback_days') || 7);
  const since = new Date(Date.now() - lookbackDays * DAY_IN_MS).toISOString().slice(0, 10);

  const { data: currentRun } = await octokit.rest.actions.getWorkflowRun({ owner, repo, run_id: github.context.runId });
  const runs = await octokit.paginate(octokit.rest.actions.listWorkflowRuns, {
    owner,
    repo,
    workflow_id: currentRun.workflow_id,
    event: 'push',
    created: `>=${since}`,
    per_page: 100,
  });

  const latestPerBranch = new Map();
  for (const workflowRun of runs) {
    const latest = latestPerBranch.get(workflowRun.head_branch);
    if (!latest || workflowRun.created_at > latest.created_at) {
      latestPerBranch.set(workflowRun.head_branch, workflowRun);
    }
  }
  latestPerBranch.delete(destination);

  return [...latestPerBranch.values()].filter((workflowRun) => workflowRun.conclusion === 'failure');
}

// Push to the destination branch: re-run the failed checks of every branch that this push merged,
// so their pull requests turn green without anyone re-running check-if-merged by hand.
async function rerunMergedChecks(octokit, destination) {
  const { owner, repo } = github.context.repo;
  const failedRuns = await latestFailedRunPerBranch(octokit, destination);
  let rerunCount = 0;
  let errorCount = 0;

  for (const failedRun of failedRuns) {
    const label = `${failedRun.head_sha} (${failedRun.head_branch})`;

    try {
      if (!await isMerged(octokit, { owner, repo, base: github.context.sha, head: failedRun.head_sha })) {
        continue;
      }

      core.notice(`${label} is merged to ${destination}, re-running its failed check`, { title: "Re-run" });
      // https://docs.github.com/en/rest/actions/workflow-runs#re-run-failed-jobs-from-a-workflow-run
      await octokit.request('POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs', {
        owner,
        repo,
        run_id: failedRun.id,
      });
      rerunCount++;
    }
    catch (err) {
      errorCount++;
      core.warning(`Could not re-run the check of ${label}: ${err}`);
    }
  }

  if (errorCount > 0) {
    throw `Could not re-run ${errorCount} check(s), see warnings above`;
  }

  if (rerunCount === 0) {
    core.notice(`No failed check is merged to ${destination}`, { title: "Nothing to re-run" });
  }
}

async function run() {
  try {
    const token = core.getInput('github_token');
    const destination = core.getInput('destination_branch'); // default is staging, see action.yml
    const octokit = github.getOctokit(token);

    if (github.context.eventName === 'push' && github.context.ref === `refs/heads/${destination}`) {
      await rerunMergedChecks(octokit, destination);
    } else {
      await checkIfMerged(octokit, destination);
    }
  }
  catch (err) {
    core.setFailed(`${err}`);
  }
};

module.exports = run;
