# Security review and operating boundaries

## Safe use

Use a trusted copy and a private, single-user data directory. Run the lab without any account. The dashboard binds to loopback and permits only its own host, GET and three fixed routes. It sends no-store, frame restrictions and a default-deny content policy. The report escapes event data and restricts external links. Any local user able to connect may read it. Never expose its port.

## Approving a connected operation

No authority for remote operations is granted by this package. A separate, authorized operator must verify the exact worktree, finding, base, tests, approved destination and proposed PR. The supervisor records a public digest in its private approval event. It covers the repository, base, task, branch, path and SHA-256 of tested bytes. A trusted launcher must separately supply that exact value as NIGHTWATCH_APPROVED_PATCH. Never derive automatic approval from the log. Keep the launcher outside agent control. The digest is an operator interlock, not proof of identity. Use a protected approval environment and restricted credentials for any real operation. Do not pass this variable to the worker.

The cloud transport restricts write routes and compares the digest. Model output alone cannot grant permission. Requests reject redirects. GETs have bounded retry and deadlines. Mutations are never automatically retried by the HTTP client. Halt and reconcile uncertain worktrees, intents and remote outcomes before any further operation. The PR path rechecks head and gate and has no merge method. API concurrency leaves a small race between the final checks and a remote write. Branch protections and independent human review remain necessary.

## Controls and remaining risks

| Area | Evidence and remaining action |
| --- | --- |
| Input | The policy validates path, rule, severity, length, actual TypeScript import and unique match. Mixed ALLOW and HOLD advice is rejected. Advice never establishes the quality gate. |
| Process | Bounded argument arrays and stdin replace shell interpolation. Dedicated worker environment and tool list. Git worktrees do not isolate untrusted programs. Use a disposable OS environment with no personal files. Review ignored files, hooks, scripts, symlinks and PATH first. |
| External data | Offline scan and worker wrappers set tracking opt-outs. Interactive Tirion settings remain the operator's responsibility. The optional Vortex flow is connected and needs separate consent. Never upload prompts or credentials for judging. |
| Dependencies | Lock consistency, SHA-512 declarations, registry origins and declared install hooks are checked. Locked installation ignores scripts. A current vulnerability database check was unavailable. Review advisories in an authorized environment before release. |
| GitHub | Pinned action SHAs, observation permissions limited by job, checkout credentials disabled. An existing optional Sonar job consumes a CI secret on configured pushes. Restrict trusted refs and protect the environment before enabling it. Verify repository settings separately. |
| Logs | Field names are filtered but arbitrary values can contain private data. Keep raw artifacts private by default. This specific observation archive was reviewed and approved for release. Do not generalize that approval to another run. Review a minimal export independently before sharing. No full history or account-level audit is asserted. |
| Durability | State checksums detect accidental edits. Single-host locks do not coordinate distributed writers. Use one supervisor. Protect filesystem access. Never restore an untrusted checkpoint. |

Report issues privately to the maintainer. Include the operation, sanitized version and a minimal safe reproduction.
