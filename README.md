# check-if-merged GH Action

Fails a branch's check until the branch is merged to a destination branch (default: `staging`).
When something is merged to the destination branch, it re-runs the failed checks of every branch
that is now merged, so their pull requests turn green without anyone re-running the check by hand.

## How it works

The action does one of two things, depending on the push that triggered it:

| Push to | What the action does |
|---|---|
| any branch other than `destination_branch` | Compares the pushed commit with `destination_branch`. Passes if the commit is merged, fails otherwise (same as v2). |
| `destination_branch` | Looks at the failed runs of **this same workflow** from the last `lookback_days` days. For each branch whose latest run failed and whose commit is now merged to `destination_branch`, it re-runs the failed jobs of that run. The re-run passes, so the pull request is unblocked. |

## Usage

Create `.github/workflows/check_if_merged.yml` at your repo root:

```yaml
name: Check if branch is merged to staging
on:
  push:
    branches-ignore:
      - 'master'
jobs:
  check-if-merged:
    runs-on: ubuntu-latest
    permissions:
      contents: read   # compare commits
      actions: write   # list and re-run failed runs of this workflow
    steps:
    - uses: CareMessagePlatform/check-if-merged@v3
```

Requirements for the automatic re-run:

- **Run the same workflow on pushes to `staging`.** The action re-runs failed runs of the workflow it is running in, so `staging` must not be in `branches-ignore`.
- **Grant `actions: write`.** The `GITHUB_TOKEN` can list and re-run workflow runs only with this permission. Without it, the run on `staging` fails and nothing is re-run.
- **Keep this job in its own workflow.** GitHub re-runs every failed job of the run, so other failing jobs in the same workflow would be re-run too.

### Inputs

| Input | Description | Required | Default |
|---|---|---|---|
| `destination_branch` | Branch a commit must be merged to | Yes | `staging` |
| `github_token` | Token for the GitHub API | Yes | `${{ github.token }}` |
| `lookback_days` | On a push to `destination_branch`: how many days back to look for failed runs to re-run. GitHub only allows re-running runs from the last 30 days. | No | `7` |

### Notes

- Only the latest run of each branch is considered. If a branch was pushed again after it failed, the newer run is the one that matters.
- A branch counts as merged only when its commit is in the history of `destination_branch`. A squash merge or a cherry-pick into `staging` does not count, same as before.
- If a re-run fails (for example the run is older than 30 days, or the token lacks `actions: write`), the action logs a warning for that branch, keeps going with the others, and fails the `staging` run at the end.

### Upgrading from v2

1. Remove `staging` from `branches-ignore`.
2. Add the `permissions` block above.
3. Change `@v2` to `@v3`.

Pushes to other branches behave exactly as in v2.

## Development

- Install: `yarn install`
- Test: `yarn test`
- Build: `NODE_OPTIONS=--openssl-legacy-provider yarn build` (ncc 0.33 needs the legacy OpenSSL provider on Node 17+)

Changes only take effect after you rebuild the distribution: run the build, commit the `dist/` files and tag them properly (for example move or create the `v3` tag).

## ncc

See why we need to compile all the dependencies in one single JS script: https://docs.github.com/en/actions/creating-actions/creating-a-javascript-action#commit-tag-and-push-your-action-to-github
