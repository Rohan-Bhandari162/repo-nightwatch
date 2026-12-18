# Night Shift · evidence guide

Use this as a checklist against the [official judging rubric](https://www.wemakedevs.org/hackathons/nightshift#judging). The weights are available points, not a self-assessed score. Integration breaks ties.

| Points | What judges evaluate | Evidence to show |
| ---: | --- | --- |
| 25 | Tirion and SonarQube | Match [Tirion's session receipts](evidence/development/tirion-sessions.json) to the code. Open a real SonarQube issue, show the edit, then the analysis for that exact SHA. Verify the unchanged gate on substantive code on main. |
| 25 | Omega | Follow [six specialist calls](evidence/development/agent-review.json) and their checkpoints. Reproduce the force-stop test, show the same task resuming, then inspect a separate six-hour unattended log. |
| 20 | Integration · tie-breaker | Follow one finding key from Scout to Planner, its worktree, Tirion session, tested diff, SonarQube analysis ID, gate and review link. Show how missing evidence stops publication. |
| 20 | Would a real team leave it running? | Show a real repository, the narrow rule allowlist, duplicate protection, CI failure handling, limits and the morning handover. Review remains human. |
| 10 | Video | Follow the [168-second shot list](DEMO_SCRIPT.md). Include both tools and an actual stop and recovery. Keep it under three minutes. |

## Reproduce the recovery check

Run `npm ci --ignore-scripts`, then `npm run test:recovery` with Node 22.18+ and Git. The test starts a real compiler, kills the runner and starts a new process. Check the two PIDs, the same logical task ID and a single fixer entry. The external operations in that test use controlled adapters. This test alone does not establish a connected repair or the overnight duration.

## Separate bonuses

For the morning report, lead with what changed, verification, failures and who needs to act. Preserve the original timestamps. Distinguish branch fixes from merged changes. Share the report only after reviewing the content. [Social drafts](SOCIAL_POSTS.md) require owner approval before publication.

Do not use a development transcript, time spent waiting for a model, or a scan of a README-only default branch as qualifying proof. Missing evidence stays missing.
