# Reproducing the evidence

Use a clean extraction, Node 24, npm, Git and a trusted Linux host or WSL. No connected repair credentials are needed. Dependencies must be available in the cache to add --offline to the initial install. From the source folder run the following commands.

```bash
npm ci --ignore-scripts --no-fund --no-audit
npm run check
npm run coverage
NIGHTWATCH_TRACE=1 npm run test:recovery
npm run repair:lab
```

The optional scanner run is `npm run repair:lab -- --tirion` with the real Tirion executable on PATH. It sends no prompts to a model. Check the printed directory. Test output varies in timing and task ID. The offline lab uses Node, Git and temporary repositories only. The CLI double in the worktree contract test is separate and explicitly simulated.

## Test matrix

| Scope | Check | Expected result |
| --- | --- | --- |
| Agents and workflow | agents.test.mjs, workflow.test.mjs | Ordered specialist handoffs, bounded prompts, no tools in advisory turns, failure prevents publish, successful journal outputs reused. |
| Local automation | worktree.test.mjs, worker.test.mjs | Real detached Git and offline npm verification with a POSIX CLI double. Refuse unexpected edits, duplicate dispatch, degraded isolation and malformed output. |
| Repair lab | ops/repair-lab.mjs, integrity.test.mjs | Reproduce the missing prefix. Confirm only the exact candidate with two passing tests receives a review patch. No after-test on the unauthorized change. |
| API contracts | service.test.mjs, handover.test.mjs, integrity.test.mjs | Separate services, exact SHA, changed scan, redirect refusal, bounded GET timeout/retry, no mutation retry, duplicate pages and saturated review page blocked. |
| Recovery | shift.test.mjs, integrity.test.mjs, workflow.test.mjs | Single writer, corrupt checkpoint refusal, text suffix repair, two receipt crash boundaries, actual process kill and restart. |
| Presentation | dashboard.test.mjs and handover.test.mjs | Loopback routes, host and method restrictions, local error redaction, escaped text, separate CI follow-up, immutable alert history. |
| Manual/browser | evidence/proof/browser.json | Chromium opened the replay offline at 390 and 1280 pixels. Keyboard checks of 01, 03 and 36 at both widths. |

The coverage execution recorded 62 passed, zero failed, skipped or cancelled. Node V8 counted 86.03% of lines, 90.57% of branches and 88.82% of functions across src/*.ts. Operations and tests are outside this coverage percentage. The command-line launcher and live supervisor branches have the most untested logic. No score or quality gate is inferred from local coverage.

The baseline passed 43 tests. Intermediate runs cover different revisions. Earlier historical evidence records a timeout under concurrent inference. Use serial tests and keep models off the test host. One initial lab run failed its cleanup check when the scanner home was inside the working tree. It was isolated under local Git metadata and patch export moved after restoration. Retain the failure record. No repeatability guarantee across operating systems is implied.

## Replay the supplied evidence

Use the checked-in logs below. For the separate state verifier, extract the [original artifact](https://github.com/Rohan-Bhandari162/repo-nightwatch/raw/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media/nightwatch-evidence-50341735446.zip) to a different directory.

```bash
node ops/replay.mjs evidence/overnight evidence/recheck
```

Open reports/replay/morning-report.html. The original artifact remains unchanged. To validate the original state, change to the extracted shift root and run Node with the absolute path to the source ops/verify-shift.mjs followed by resume. This verifier reads the archived files without launching the supervisor.

Optional live recovery accesses public GitHub and SonarQube. Use only in a clean, unauthenticated observation environment. The release command needs a real clean Git checkout with history, an installed CLI and read-only network access. Expect exit 2 for a differing source tree. Historical model probes are separate, opt-in developer experiments.
