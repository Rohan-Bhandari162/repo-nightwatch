# Recording plan · 2 minutes 48 seconds

This is a shot list. Record the real run and replace the evidence cues with observed facts. A missing gate, an absent PR or an unsuccessful restart stays visible. Never narrate a result ahead of the screen.

| Elapsed | Capture | Voiceover |
| --- | --- | --- |
| 0–12 s | Open the selected public repository and a real unresolved finding. Hold on its rule and location. | “One small code smell is easy to overlook. Can I trust an overnight worker to fix it once, even if it loses power?” |
| 12–30 s | Show the real Tirion plan and a completed file edit. Match it to the commit. Include Vortex guidance from the connected workspace. | “I planned and built the workflow with Tirion. Here’s the code it changed and the feedback SonarQube gave it.” |
| 30–47 s | Show the backed-up finding, risk decision, branch and Omega step IDs. | “Scout brings in the finding. Planner checks the rule, path and risk. This task is isolated on its own branch.” |
| 47–66 s | Capture Tirion starting, its actual edit and a minimal Git diff. Freeze the task ID and commit. | “Omega hands a narrowly scoped edit to Tirion. Verification checks the files that actually changed.” |
| 66–88 s | During an actual incomplete operation, show the live process ID and saved checkpoint, then force-stop only the runner. Leave the terminal and clock in view. | “Keep an eye on the task ID. Here’s the last durable checkpoint. I’m ending this worker while it is still busy.” |
| 88–109 s | Resume the same run in the same state directory. Show the next step and before/after ledger entries side by side. | “The process has changed. The work keeps its identity. Here’s what ran again and how many times the fixer was dispatched.” |
| 109–131 s | Show the real tests, candidate SHA, analysis ID and gate. Open the resulting PR if one exists. | “The gate must belong to this revision. A passing check on another commit cannot authorize a pull request. Merging stays with the reviewer.” |
| 131–156 s | Show a separate uninterrupted run, first and last timestamps, idle scans, failures and the morning handover. | “This is the separate overnight run. The report tells me what changed, what went wrong and what needs my attention first.” |
| 156–168 s | End on the public project, current main-branch gate and review links. | “You can check the run, inspect the patch and make the decision yourself.” |

## Before recording

- Record the build as it happens or open a genuine saved Tirion session and label it as history. Keep setup credentials, home directories, environment dumps and raw session exports off screen.
- Capture a process listing first. On Linux target the exact runner PID with `kill -KILL <pid>`. In PowerShell use `Stop-Process -Id <pid> -Force`. Do not stop every Node process.
- The recovery trial and six-hour soak are separate. Show labels and original timestamps when cutting between them. Never use the controlled unit-test adapters to represent live service results.
- Keep the recording below 180 seconds. Check duration, audio, public access, legibility and redactions before submitting any link.

## Live recovery capture

Run `npm run test:live-recovery` on Linux in a separate terminal. Keep the SIGKILL line and the restored shift, task and checkpoint IDs visible. Compare the printed evidence directory with the matching lines in its runs/events.jsonl. Count one Scout repository read and one pass through planning and the edit policy. This demonstration uses live service reads. Show the separate compiler interruption with `npm run test:recovery` if time permits. Attribute the first PR's security corrections to the reviewer.
