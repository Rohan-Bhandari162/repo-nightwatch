# RepoNightwatch

[Watch the 2:24 demo](https://github.com/Rohan-Bhandari162/repo-nightwatch/blob/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media/RepoNightwatch-review.mp4) · [Morning report](evidence/original/morning-report-50341735446.html) · [Interactive replay](evidence/replay/morning-report.html) · [Verification evidence](EVIDENCE_INDEX.md)

![RepoNightwatch dashboard with 36 completed scans](https://github.com/Rohan-Bhandari162/repo-nightwatch/raw/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media/view-1280.png)

Download the repository and open **START-HERE.html** in a browser to explore the report, demo and scorecard. The report works offline. The video and screenshots are pinned to the [evidence branch](https://github.com/Rohan-Bhandari162/repo-nightwatch/tree/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media). The closing scene records the pre-publication decision on an earlier local tree.

**Which overnight alerts still need attention?**

RepoNightwatch is a Night Shift project for maintainers who want to review small repairs in the morning. The design starts with a finding, produces an isolated change, and requires evidence about the exact revision before it can open a pull request. A person always decides whether the change merges.

The monitor reads real GitHub and SonarQube state. The live repair path still needs a connected Vortex session, an eligible issue and a passing candidate analysis.

## What happened overnight

[Run 50341735446](https://github.com/Rohan-Bhandari162/repo-nightwatch/actions/runs/50341735446) recorded six active hours, 36 distinct scans and 36 successful Omega consultations. Two early main-gate holds were followed by 34 passing checks. The shift ran in observation mode. It dispatched no patches and opened no pull requests.

[Replay the evidence](REPLAY.md) to inspect the handoff, per-scan findings and independent CI follow-up. The replay reads the included run directory and leaves the original run unchanged. The monitored [PR](https://github.com/Rohan-Bhandari162/repo-nightwatch/pull/1) and [main quality gate](https://sonarcloud.io/dashboard?id=Rohan-Bhandari162_repo-nightwatch&branch=main) have separate evidence.

## Review the project

Start with [the evidence map](EVIDENCE_INDEX.md), [test guide](TESTING.md), [safety boundaries](SECURITY.md) and [attribution](CONTRIBUTIONS.md). The public main gate covers the public revision only. This revision adds a local exercise and stronger recovery and approval checks. Codex wrote those changes. Tirion performed offline scans. Omega executes the six roles. The project uses a local Qwen model for the recorded overnight advisory rounds. The lab does not use a model.

## Try the recovery test first

Use Node.js 22.18 or later, npm and Git. The default suite needs no accounts or model provider. Run it from the project directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run test:recovery
npm run replay -- evidence/overnight evidence/recheck
```

The recovery command creates a temporary test run. One Node process starts the real TypeScript compiler at the verifier step. The parent forcibly terminates that runner. A second process opens the saved graph checkpoint and Omega tool journal. The test fails if the task identity changes, if the fixer runs twice or if the resumed verifier cannot finish. Unit tests use controlled adapters for the external services.

- [Read the recovery timeline](evidence/development/Recovery-check.html) or inspect the [test output](evidence/development/workflow-tests.txt).
- [Inspect Tirion development sessions](evidence/development/tirion-sessions.json). A finished CLI session can still carry an incomplete turn. Both fields are preserved.
- [See Omega launch the Tirion CLI](evidence/development/cli-check.json). This receipt checks the installed version only.
- [Review the test runs](evidence/development/test-suite.txt). The initial 17 checks passed in isolation. The [expanded suite](evidence/development/monitor-tests.txt) covers service failures, issue selection, replay and reporting. The same recovery test timed out once under concurrent local inference. Both outcomes are preserved.

## Run a controlled repair

Run `npm run repair:lab` after installing the locked packages. Optionally use `npm run repair:lab -- --tirion` with the genuine CLI on PATH. The second command requires a complete offline Tirion scan before accepting a fixture. Inspect the printed evidence directory. Only the success case produces a review.patch file.

The mandatory import convention is a local software contract. In three disposable Git repositories Omega runs the real tests, applies a deterministic proposal and evaluates the exact diff. One import is corrected. A second fixture retains a separate filename defect. A third deliberately adds an unauthorized edit and is blocked before candidate execution. The fixture findings and edits have no relationship to the public SonarQube issue count.

## Local worker trial

The [Omega event log](evidence/development/local-worker.jsonl) records a real Biome suggestion on `src/workflow.ts`, the planner's one-expression limit, worktree creation and dispatch to Tirion. The [follow-up inspection](evidence/development/worker-inspection.json) found three rejected patch calls, a clean worktree and no completion receipt after the environment restarted. No fix is credited. The test now supplies the exact patch arguments in JSON. The interrupted task remains on hold.

The [first local advisory probe](evidence/development/agent-probe-timeout.json) timed out before Scout answered while the machine was also running other work. The [isolated retry](evidence/development/agent-review.json) completed all six local advisory calls with six distinct run IDs and nine workflow checkpoints. The agents reviewed readiness without editing code or authorizing a remote action. Development traces are separate from the required night-shift logs.

## How work moves

```mermaid
flowchart TD
  A["Scout · collect evidence"] --> B["Planner · assess risk"]
  B --> C["Fixer · dispatch Tirion"]
  C --> D["Verifier · check the revision"]
  D --> E["Publisher · require a pass"]
  E --> F["Reporter · record the outcome"]
  C -.-> G[("Omega journal and checkpoints")]
  G -.-> D
```

The workflow in [src/workflow.ts](src/workflow.ts) uses the installed Omega 1.5.0 runner. It registers a separate tool for each role. Each receives the previous tool's serialized return value. A checkpoint callback and the caller's durable journal let another process resume. The two operations that can create a patch or a pull request require reconciliation when their outcome is unknown.

[The specialist agents](src/agents.ts) run with separate instructions and no direct tool authority. The surrounding workflow provides each operation. Two checks cover different boundaries. The model test exercises advisory handoffs. The live-worker test exercises a deterministic policy and a real CLI change request. The supervisor passes structured evidence to agents and checks the outcome independently.

[The worker](src/worker.ts) uses Omega's command runner to dispatch a real `tirion --prompt` job. It sends the task on standard input, limits the editing tools, refuses approval requests and validates the exit code and JSON result. A good receipt still requires an independent diff check. [Architecture](ARCHITECTURE.md) describes the hosted service boundaries and recovery requirements.

## Optional integration checks

Use a dedicated clone of this project with no credentials, trusted dependencies and a local model configured for [Tirion](https://www.tirioncode.com/docs/local-models/). The shell must be able to find `tirion`. Set `TIRION_HOME` to the absolute directory of your dedicated configuration and `TIRION_OFFLINE=1`. For this check use a local provider on the same machine. A ChatGPT subscription or hosted API key is unnecessary.

```sh
tirion --version
npm run test:tirion
```

This opt-in POSIX test can consume local compute and create a branch and worktree. It targets a specific real Biome diagnostic on the workflow line. If that diagnostic has already been fixed, it stops without introducing another one. A successful run requires a completed Tirion result and an exact, one-expression change. The test refuses to repeat a recorded dispatch. Inspect the ignored `runs/local-integration/` and `.worktrees/` directories before intervening. This test deliberately blocks remote publication. A Biome diagnostic cannot count as a SonarQube finding.

The separate `npm run test:model` probe runs the six advisory agents on a local OpenAI-compatible model at `http://127.0.0.1:9931/v1`. It uses the alias `qwen3-4b` unless you set `NIGHTWATCH_LOCAL_MODEL`. Set NIGHTWATCH_GIT and NIGHTWATCH_TIRION to the absolute paths of the trusted executables if installed outside /usr/bin/git and /usr/local/bin/tirion. It reads Git and Vortex readiness and supplies each role with the preceding answer. These model responses confer no write permissions and cannot establish service availability. Both optional probes require a Git checkout.

## Monitor the live repository

The [GitHub project](https://github.com/Rohan-Bhandari162/repo-nightwatch/tree/feat/nightwatch) and [public SonarQube dashboard](https://sonarcloud.io/dashboard?id=Rohan-Bhandari162_repo-nightwatch) are connected. A maintainer can use a single scan to see whether CI passed, whether the scan is current and what is blocking review. Set these variables in a Bash terminal after installing dependencies.

```sh
export SONAR_PROJECT_KEY=Rohan-Bhandari162_repo-nightwatch
export SONAR_ORGANIZATION=rohan-bhandari162
export WATCH_BRANCH=feat/nightwatch
export WATCH_MODE=observe
export SCAN_SECONDS=600
export SHIFT_HOURS=6
npm run once
npm run dashboard
```

Open [the dashboard](http://127.0.0.1:4317/) on that machine. Run `npm start` in a second terminal with the same variables for the scheduled shift. After interruption use `npm run resume` with the original environment and data directory. To regenerate the last handover use `npm run report`. The HTML and Markdown files appear under `reports/`. The JSON events, readable log, recovery log and checkpoints live under `runs/`. Use `NIGHTWATCH_DATA` to select a different root. One supervisor owns each directory.

The watcher checks the public GitHub API and SonarQube Cloud. Supply a read-only GitHub token through the environment for sustained polling. The observer records the main gate separately when watching the feature branch. A missing branch analysis or a gate of `NONE` requires human attention. The [first live observation](evidence/development/observation.jsonl) illustrates both on a single scan. Run `npm run test:live-recovery` on Linux to repeat the [live interruption](evidence/development/live-recovery.jsonl). The harness kills a child after the fixer checkpoint and starts a second process against the same directory. Read-only mode skips edits.

## Unattended execution

The [observation workflow](.github/workflows/night-shift.yml) runs on a dedicated `shifts/observe-*` branch at a tested commit. Two GitHub-hosted Linux jobs share a shift ID. A planned pause at three active hours transfers the journal to the second runner. Setup and transfer time are excluded. Every ten minutes the team checks the branch, CI, main analysis, eligibility, revision drift and pending reviews. A local Qwen3 model, when available, reviews changes and hourly snapshots through Omega. Model setup failure is visible in the job log and the report records actual model calls. The workflow grants read access and zero repair dispatches. Download the nightwatch-evidence artifact and run `node ops/verify-shift.mjs resume` from a checkout with the artifact extracted at its root to validate elapsed time, coverage, handoff and unique completed scans.

## Connected repairs require a separate operator decision

Stay in observe mode for this review. There is no publishing step in the lab. A connected run needs main, a reviewed repository and matching origin, a local model, an authorized Tirion Vortex project, repository-scoped service credentials, branch analysis and a warmed dependency cache. Repair selects only an open INFO or MINOR TypeScript S7772 finding in a permitted file with passed CI. It requires a unique top-level built-in import. Tirion edits the isolated worktree. The verifier checks exact bytes, offline scan, lint, typecheck, build and tests.

A fresh edit stops for human review unless the launcher holds the exact approval digest. A subsequent authorized cycle can reuse the session, recheck the local worktree and validate issue, main revision and CI before creating a candidate. The exact candidate needs its own passing analysis, no outstanding findings and passing CI before a review can open. Only a human merges. See [the approval contract](SECURITY.md) before any connected use. These write operations remain unproven against live services.

## Development and security

Use [the contributing guide](CONTRIBUTING.md) before changing the workflow. This project uses the published `@future-agi` packages. No package from the unrelated `@omega` scope belongs here. Do not commit local model weights, API credentials, raw prompt transcripts or private target code. Treat local worktrees as checkout isolation only. They do not sandbox arbitrary repository scripts.

Tirion drafted the workflow, worker and agent modules. Codex reviewed them, implemented the monitoring, service adapters, ledger, issue policy and reports, and ran independent tests. The evidence folder distinguishes those steps. Test fixtures, local model reviews and build time do not count toward the six-hour requirement.

[Demo shot list](DEMO_SCRIPT.md) · [Unpublished social drafts](SOCIAL_POSTS.md) · [MIT license](LICENSE)

## Monitoring changes

The revised report tracks each completed scan, distinguishes superseded gate holds from active alerts, and can include a later CI observation for the same revision. The CI adapter distinguishes the active observer job from other checks using GitHub Actions metadata. Repair mode requires passed CI even if there are no recorded checks. Codex prepared the replay, CI filtering, report integration and regression tests. See [the earlier local trial](evidence/proof/local-trial.jsonl) for the separate Tirion experiment. Do not attribute the earlier security fixes or any six-hour repair to the monitor.
