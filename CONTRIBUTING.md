# Contributing to RepoNightwatch

Use a feature branch and open a pull request against `main`. Keep each change reviewable. During Night Shift, implement the project with Tirion. Preserve its session ID, the paths it changed, and the exact verification you ran.

## Local checks

Run on Node.js 22.18 or later from the repository root.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm run build
npm test
git diff --check
tirion secrets scan --no-progress
```

Stage the intended paths explicitly and repeat the secret scan before a commit. Check the patch for private source, account identifiers and screenshots. A credential scanner cannot decide whether a file belongs in public.

## Changes to the workflow

- Keep one stable finding identity across retries. Persist intent before dispatch, reconcile unknown outcomes and reject stale candidate revisions.
- If a change alters replay, include a test that kills the runtime during an actual operation. Verify task identity, stage order and counts of completed side effects after the new process starts.
- Keep external writes out of the default tests. Use a temporary directory for fixtures. Label any fixture output and keep it separate from submission evidence.
- Do not relax quality gates, extend token access, introduce arbitrary shell commands or enable automatic merging.
- For a service integration, link the documented API and specify which results were observed on a real account.

## Reporting problems

Share the version, minimal reproduction, failing stage and a sanitized receipt. Keep tokens, unredacted session files and credentials out of issues and pull requests. Report security-sensitive details privately to the repository owner.
