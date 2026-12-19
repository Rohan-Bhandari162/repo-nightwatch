# The participant’s Tirion session

## 1. Prepare a clean local copy

Use a personal machine. Open a fresh clone in VS Code. Use Node 24 or Node 22.18+, Git and a trusted Tirion installation. These PowerShell commands create a local review branch.

```powershell
git switch -c private/tirion-review-pages
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run check
$env:DO_NOT_TRACK = "1"
$env:TIRION_DISABLE_TELEMETRY = "1"
$env:SONAR_TELEMETRY_DISABLED = "true"
$env:TIRION_OFFLINE = "1"
tirion --version
tirion
```

Use the terminal with an already configured free local model. Check that usage and trace sharing are disabled before starting. Close any existing Tirion background service first if its privacy settings differ. Do not connect a hosted provider for this task. If no local model is configured, follow the [official setup](https://www.tirioncode.com/docs/) on your own device. Keep credentials, browser tabs and personal folders off screen.

## 2. Record a substantive edit

The current client deliberately stops if GitHub returns a full page of 100 reviews. This prevents an incorrect all-clear but blocks larger projects. Record the initial behavior, your real prompt, Tirion editing, the resulting diff and the tests. Paste this task into the real Tirion session.

> Plan and implement bounded pagination in reviews() in src/cloud.ts. Preserve the existing repository, base, state and branch restrictions. Use GET only. Request up to ten 100-item pages. Return each matching positive PR number once. Refuse malformed data, repeated pages, an interrupted page, or ten full pages without a proven end. Never return a partial clean result. Add tests in test/service.test.mjs and update the conservative single-page assertion in test/integrity.test.mjs to preserve its protection against incomplete data. Cover a match only on page two, exactly 100 then an empty page, repeated pages, changed page contents, unrelated repositories, timeout and cap exhaustion. Propose how to guard against changing results and explain the API limits. No real requests, publishing, model credentials, or changes to quality gates. Show the plan and diff for my review.

Run after the edit, with the same dependencies as before.

```powershell
git diff --check
git diff --stat
node --test test/service.test.mjs test/integrity.test.mjs
npm.cmd run check
npm.cmd run coverage
npm.cmd run repair:lab
git diff --output=../tirion-review.patch
```

Use Linux or WSL for the POSIX interruption and executable tests. If the tests fail, keep the failing output and ask Tirion to correct the cause. Do not claim completion based on a CLI exit code alone.

## 3. Keep a truthful record

Use the [session export](https://www.tirioncode.com/docs/sessions/) command /export if available. Store the original outside the repository. Save the CLI version, real time, provider, session ID, actual outcome, reviewed diff and test results. Check the export for prompts, tokens or personal data before sharing any excerpts. Review changes yourself and add a dated attribution entry. Label the starting snapshot as Codex work. State exactly what Tirion edited, what you changed and which tests ran. No automatic public upload is needed.

If Tirion was not the main development tool, obtain an eligibility decision. A later recording only documents that later session.
