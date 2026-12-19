# Replaying the overnight shift

The [18–19 December run](https://github.com/Rohan-Bhandari162/repo-nightwatch/actions/runs/50341735446) observed `feat/nightwatch` and checked `main` separately. It recorded 21,600,035 active milliseconds across the two hosted jobs. The 39.361 seconds between the pause and resume timestamps did not increase the active clock.

## Review the evidence

With dependencies installed, use the included copy of the original journal and logs. The separate follow-up provides the later CI result.

```sh
npm run replay
```

The default includes a separate journal from a later live read-only recovery test. Use `npm run replay -- --overnight-only` to omit that check. The replay accepts only the bundled files, refuses symlinks and parses each journal directly from the verified bytes. The command works offline and writes only to `reports/replay/`. It checks the final journal and its midpoint prefix against the SHA-256 values in the two job logs, then checks the human-readable logs, shift identity, active-clock continuity, role coverage, handoff and distinct consultation IDs. A modified journal fails before a report is written. Do not reuse these fixed digests for another shift. To inspect a new workflow artifact with its own state use `node ops/verify-shift.mjs resume` from a reviewed checkout.

## Read the report

- Each number opens the recorded details of a completed scan. A dot indicates at least one completed model consultation for that task. The shift included six rounds of six consultations, not one call for every scan.
- The first two main checks returned NONE. The remaining 34 checks returned OK at revision ac4ab4d. The historical holds stay visible. Only a later pass at the same dashboard URL resolves a gate hold.
- The original CI readings stay pending. The subsequent check on revision 43d533a passed. The replay annotates that later evidence only after verifying the journal and the matching revision.
- The updated observer ignores only an in-progress job matching its own GitHub Actions run, job name, app, SHA and job URL. This filtering does not apply to repair mode. A missing, failed, incomplete or unrelated result cannot be converted into a success by the observer.

## Demonstrate recovery

Run `npm run test:recovery` on Linux. Enable `NIGHTWATCH_TRACE=1` for live progress. This uses a real worker and TypeScript compiler with controlled external adapters. Confirm the signal, same task, new process ID, saved verifier step and exactly one fixer invocation. The optional `npm run test:live-recovery` reads the public services and intentionally stops after one recovered scan.

A planned handoff, a controlled compiler interruption and a live-service interruption answer different questions. None proves that an overnight patch passed the SonarQube candidate gate.

## Independent release checks

From a dedicated, reviewed Git checkout with the project dependencies installed and Tirion on PATH, run `npm run verify:release`. This command performs read-only public GitHub and SonarQube requests, runs the offline Tirion credential scanner on tracked files and compares the source tree to the public tree. It writes a timestamped decision log under runs/release. The local source cannot inherit a passing cloud gate from a different tree. A hold exits with status 2. The command cannot push, open a pull request, dispatch an edit or merge.
