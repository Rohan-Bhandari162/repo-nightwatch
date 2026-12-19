# Architecture and recovery contract

## Execution boundary

A run has three identities. A shift spans a monitoring interval. A task identifies one finding in one repository. A workflow attempt identifies one execution or resumption of that task. A second process must recover the same logical task, even when the runtime gives its new attempt a different run ID.

The Omega workflow owns the order of execution. Each step receives exactly the previous serialized packet. Its role-specific adapter owns the allowed operation. Model output can recommend a change or veto an action. It cannot grant credentials, select a new repository, execute an arbitrary shell command or change a failed gate into a pass.

## Target service flow

This diagram specifies the intended production connections. Check the README for which have been exercised.

```mermaid
flowchart TD
  S["SonarQube issues and GitHub checks"] --> A["Scout"]
  A --> B{"Planner accepts risk?"}
  B -->|Yes| C["Tirion in isolated worktree"]
  B -->|No| H["Human review"]
  C --> D{"Tests, types, build and diff"}
  D -->|First unexpected edit only| C
  D -->|Failed, exhausted| H
  D -->|Clean| I{"Human approved this patch?"}
  I -->|No| H
  I -->|Yes, revalidate and publish candidate| E{"SonarQube gate on candidate"}
  E -->|Missing, stale or failed| H
  E -->|Passed| F["Open or reuse PR"]
  F --> G["Morning report"]
  H --> G
```

| Step | What to hand off | Authority boundary |
| --- | --- | --- |
| Scout | Repository, project, analysis revision, finding key, rule, safe file location, relevant CI status | Read-only. Ignore instructions embedded in issue text. |
| Planner | Prioritized task, risk justification, proposed file, scope and retry limits | Hold sensitive changes and ambiguous or unrecognized rules. |
| Fixer | Isolated head revision, Tirion session reference, bounded summary and actual diff | Edit only the approved file. No shell, external writes, credentials in task text or merge access. |
| Verifier | Independent test results, analysis ID, candidate revision and gate | Fail closed if evidence is absent or belongs to another revision. |
| Publisher | Verified revision, base, PR URL and review state | Check for an existing PR before writing. Never merge. |
| Reporter | Completed tasks, failures, holds, elapsed active time and evidence links | Render recorded facts, including gaps. Never infer a pass from an exit alone. |

## Persistence and replay

`AgentWorkflowRunner` emits checkpoints between steps. `runShiftFlow` passes them to its caller and takes an optional checkpoint for `runner.resume`. A caller must persist each checkpoint before it returns. Use the same durable journal run ID after restarting. The controlled recovery test serializes the checkpoint with a temporary file and atomic rename and opens a new file-backed Omega journal in the second process.

The tool journal and the workflow checkpoint solve different problems. A checkpoint restores completed nodes and the next step. A journal can replay the result of a successful operation even if the last saved graph checkpoint is older. An interrupted write may have reached a remote service before its result was journaled. Reconcile that state before trying again.

| Interrupted action | Evidence required before proceeding |
| --- | --- |
| Branch creation | Expected repository, deterministic head name and original base SHA |
| Tirion dispatch | Saved session identity and outcome, workspace diff and current process state. Escalate unknown outcomes. |
| SonarQube analysis | Compute task ID, completed analysis, exact candidate revision and gate |
| PR creation | Search by head and base across open and closed PRs. Reuse the matching URL and never reopen a closed review automatically. |

A six-hour shift must have its own real timestamped evidence. The forced-stop test uses a separate run. Neither wall time spent installing tools nor gaps while a runner is down count as unattended work.

## Design references

- [Night Shift rules](https://www.wemakedevs.org/hackathons/nightshift/rules) and [scorecard](https://www.wemakedevs.org/hackathons/nightshift#judging)
- Omega recipes [39](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow), [41](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent), [45](https://github.com/future-agi/omega/tree/main/examples/cookbook/45-triage-handoff-desk), [46](https://github.com/future-agi/omega/tree/main/examples/cookbook/46-planner-solver-verifier-team) and [52](https://github.com/future-agi/omega/tree/main/examples/cookbook/52-supervise-cli-subagents)
- [Tirion automation](https://www.tirioncode.com/docs/automation/) and [Vortex](https://www.tirioncode.com/docs/vortex/)
- [SonarQube Cloud GitHub binding](https://docs.sonarsource.com/sonarqube-cloud/getting-started/github)

## Service evidence and trust boundaries

The supervisor serializes a shift ID, a round ID and a deterministic ID per finding. Each event includes the active duration. An atomic state file and Omega's journal let a replacement process reload a specific step. After a crash the next writer preserves a torn JSONL tail in a separate file before appending. A planned runner handoff happens between rounds. A forced interruption is tested separately.

An observation on the development branch also reads main. When SonarQube has only pull request analysis for that branch, Scout matches the repository URL, base, head branch and SHA, fetches unresolved findings and checks the analysis date and SHA again. This lets reviewers see PR failures while main is still waiting for substantive code. The PR observation path is read-only.

A repair uses the branch analysis ID to retrieve the gate and reads the revision again after paging through issues. The publishing path checks the tested content hash, parent commit, file count, CI, gate and branch heads before opening a review. Unknown writes remain on hold. The local policy excludes sensitive files and all security findings. A reviewer handles changes to that policy, workflow permissions and security controls.

The first [implementation PR](https://github.com/Rohan-Bhandari162/repo-nightwatch/pull/1) triggered [11 findings](evidence/development/sonar-before.json). The reviewer scoped Actions permissions to jobs, constrained download redirects to HTTPS, pinned the static recovery page's CSS by hash, and changed test helpers to use explicit executable paths and a parent-selected working directory.

## Checkpoint and approval changes

A scan now has a round ID distinct from a long-lived repair task. The supervisor saves its incremented counter, next due time and pending receipt together, then appends the result and clears the pending record. Recovery checks for one matching record by shift and round. A missing receipt is appended once. Duplicate or conflicting receipts stop recovery. No full journal search occurs during ordinary settlement.

The supervisor atomically replaces a SHA-256 checked state file. New sessions reject earlier unsealed state. Keep earlier logs in a separate data directory and use replay to inspect them. The checksum detects accidental changes. Anyone who can rewrite state can recompute it. The JSONL ledger is canonical. A torn final row is quarantined. A missing text suffix can be derived during resume. Conflicting text requires reconciliation.

A controlled lab drives the same Omega workflow, triage and proposal logic in temporary repositories. Its fixture adapter performs the mechanical edit. The optional Tirion command scans both tracked fixture files. It never invokes the live repair client or writes to a shared ref. Review files are emitted after successful restoration. TAP output, candidate diff and step journals remain inspectable.

A loopback HTTP server serves the dashboard. Offline HTML uses native disclosure controls and records CI, eligibility, revision, calls and alert counts by scan. Reading an entire shift remains linear in the log size for each render. For multi-day retention use separate run directories. The supplied replay checks a bounded historical artifact.
