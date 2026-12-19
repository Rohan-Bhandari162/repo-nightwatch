# Inspect the run

[Workflow 50341735446](https://github.com/Rohan-Bhandari162/repo-nightwatch/actions/runs/50341735446) · [Demo film](https://github.com/Rohan-Bhandari162/repo-nightwatch/blob/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media/RepoNightwatch-review.mp4) · [Run archive](https://github.com/Rohan-Bhandari162/repo-nightwatch/raw/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media/nightwatch-evidence-50341735446.zip) · [Checksums](evidence/SHA256SUMS.txt)

## Observation on 18–19 December 2026

| Evidence | What to check |
| --- | --- |
| [First job](evidence/original/actions-begin-50341735446.log) and [second job](evidence/original/actions-finish-50341735446.log) | 18 scans at 10,800,013 active milliseconds and 36 at 21,600,035. One planned handoff and one resume. |
| [Readable run log](evidence/overnight/night-shift.log) and [event ledger](evidence/overnight/events.jsonl) | 36 unique completed scans, 36 specialist calls over six rounds, zero consultation failures, zero dispatches. The clock did not count the handoff gap. |
| [Original report](evidence/original/morning-report-50341735446.html) and [later replay](evidence/replay/morning-report.html) | Download and open locally. Two early main gate holds were followed by 34 passes. CI remained pending overnight and passed in a separate same-revision check. |
| [Verifier](evidence/proof/verify-shift.txt) and [replay](evidence/proof/replay.txt) | Reproduce both hashes and log comparisons with [these instructions](REPLAY.md). |
| [PR 1](evidence/proof/pullRequest=1.json) and [main](evidence/proof/branch=main.json) | Separate historical gate snapshots. [Current gate](https://sonarcloud.io/dashboard?id=Rohan-Bhandari162_repo-nightwatch&branch=main) may refer to a newer revision. |

## Engineering checks

- [Tests](evidence/proof/pre-merge-tests.txt) and [coverage](evidence/proof/coverage.txt). The controlled restart kills a real process. The [live-service check](evidence/proof/live-recovery.txt) separately exercises read-only recovery.
- [Repair exercise](evidence/proof/repair.txt). The deterministic [accepted patch](evidence/proof/lab/success/review.patch) passed [two tests](evidence/proof/lab/success/after.tap) and an offline Tirion scan. A separate [filename failure](evidence/proof/lab/regression/after.tap) and [extra edit](evidence/proof/lab/extra-edit/events.jsonl) were rejected. These are fixtures. The monitored repository received no overnight edit.
- [Contributions](CONTRIBUTIONS.md), [earlier failed CLI attempts](evidence/proof/tirion-edit.json) and [release check before publication](evidence/proof/release.txt). The historical HOLD belongs to the private tree shown in the video.
- [Scorecard](JUDGING.md) · [Development task](TIRION_TASK.md) · [Draft submission](SUBMISSION.md). No competition submission is implied.

The original report, job logs, overnight ledger and original artifact are byte-preserved. Some supplementary development logs replace local paths and session identifiers with labels. Example source in the lab evidence has a .txt suffix to keep it separate from executable tests. The binary assets reside on a dedicated [media branch](https://github.com/Rohan-Bhandari162/repo-nightwatch/tree/e22b23ce9c25a2fecbc5dc17a944f75c7f5ecfa3/media) with [their own checksums](demo/media-sha256.txt). Media and session artifacts for other runs need separate review.
