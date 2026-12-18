# RepoNightwatch

**Your autonomous AI engineering team working while you sleep.**

RepoNightwatch is a Night Shift project for maintainers who want to review small repairs in the morning. The design starts with a finding, produces an isolated change, and requires evidence about the exact revision before it can open a pull request. A person always decides whether the change merges.

**Development checkpoint.** The local Omega workflow, recovery tests and Tirion worker are implemented. The hosted project, SonarQube-bound repair path, autonomous monitoring, dashboard, final report and qualifying evidence are still outstanding. No command below publishes to GitHub.

## Try the recovery test first

Use Node.js 22.18 or later, npm and Git. The default suite needs no accounts or model provider. Run it from the project directory.

```sh
npm ci --ignore-scripts
npm run check
npm run test:recovery
```

The last command creates a temporary test run. One Node process starts the real TypeScript compiler at the verifier step. The parent forcibly terminates that runner. A second process opens the saved graph checkpoint and Omega tool journal. The test fails if the task identity changes, if the fixer runs twice or if the resumed verifier cannot finish. Unit tests use controlled adapters for the external services.

- [Read the recovery timeline](evidence/development/Recovery-check.html) or inspect the [test output](evidence/development/workflow-tests.txt).
- [Inspect Tirion development sessions](evidence/development/tirion-sessions.json). A finished CLI session can still carry an incomplete turn. Both fields are preserved.
- [See Omega launch the Tirion CLI](evidence/development/cli-check.json). This receipt checks the installed version only.
- [Review the test runs](evidence/development/test-suite.txt). All 17 checks passed in isolation. The same recovery test timed out once under concurrent local inference. Both outcomes are preserved.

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

[The specialist agents](src/agents.ts) run with separate instructions and no direct tool authority. The surrounding workflow provides each operation. Two checks cover different boundaries. The model test exercises advisory handoffs. The live-worker test exercises a deterministic policy and a real CLI change request. Joining both paths to a hosted SonarQube scan remains a separate milestone.

[The worker](src/worker.ts) uses Omega's command runner to dispatch a real `tirion --prompt` job. It sends the task on standard input, limits the editing tools, refuses approval requests and validates the exit code and JSON result. A good receipt still requires an independent diff check. [Architecture](ARCHITECTURE.md) describes the hosted service boundaries and recovery requirements.

## Optional integration checks

Use a dedicated clone of this project with no credentials, trusted dependencies and a local model configured for [Tirion](https://www.tirioncode.com/docs/local-models/). The shell must be able to find `tirion`. Set `TIRION_HOME` to the absolute directory of your dedicated configuration and `TIRION_OFFLINE=1`. For this check use a local provider on the same machine. A ChatGPT subscription or hosted API key is unnecessary.

```sh
tirion --version
npm run test:tirion
```

This opt-in POSIX test can consume local compute and create a branch and worktree. It targets a specific real Biome diagnostic on the workflow line. If that diagnostic has already been fixed, it stops without introducing another one. A successful run requires a completed Tirion result and an exact, one-expression change. The test refuses to repeat a recorded dispatch. Inspect the ignored `runs/local-integration/` and `.worktrees/` directories before intervening. This test deliberately blocks remote publication. A Biome diagnostic cannot count as a SonarQube finding.

The separate `npm run test:model` probe runs the six advisory agents on a local OpenAI-compatible model at `http://127.0.0.1:9931/v1`. It uses the alias `qwen3-4b` unless you set `NIGHTWATCH_LOCAL_MODEL`. It reads Git and Vortex readiness and supplies each role with the preceding answer. These model responses confer no write permissions and cannot establish service availability. Both optional probes require a Git checkout.

## Hosted setup still required

1. Authorize a GitHub account and create a public `repo-nightwatch` repository. Work on feature branches. When creating a default branch through GitHub, reconcile its initial commit with this local history before opening a PR. Never force-push this bundle.
2. [Import the repository into SonarQube Cloud](https://docs.sonarsource.com/sonarqube-cloud/getting-started/github) through the GitHub app with access limited to this repository. Confirm that the organization supports branch analysis and Vortex. Preserve the event quality gate.
3. Open the repository in Tirion and use `/config vortex` to select the same region, organization and project. Use the official sign-in screen. In a connected session, run `tirion vortex status` and require a ready connection. The offline test configuration deliberately prevents cloud access.
4. Keep credentials in protected settings or your deployment secret manager. [.env.example](.env.example) lists placeholder variable names for the planned hosted integration. The current tests do not load that file.
5. Before starting unattended work, validate the live scanner, credential scope, finding removal, exact candidate gate, review-only pull request and human approval path. The six-hour shift and hosted resume commands are pending.

## Development and security

Use [the contributing guide](CONTRIBUTING.md) before changing the workflow. This project uses the published `@future-agi` packages. No package from the unrelated `@omega` scope belongs here. Do not commit local model weights, API credentials, raw prompt transcripts or private target code. Treat local worktrees as checkout isolation only. They do not sandbox arbitrary repository scripts.

The first drafts of the production modules were requested in Tirion. A reviewer corrected invalid output, checked it against installed types and ran independent tests. The evidence folder distinguishes those steps. Test fixtures, local model reviews and build time do not count toward the six-hour requirement.

[Demo shot list](DEMO_SCRIPT.md) · [Unpublished social drafts](SOCIAL_POSTS.md) · [MIT license](LICENSE)
