# RepoNightwatch • Night Shift scorecard

**19 December 2026 · Historical assessment before publication**

[Official rubric and FAQ](https://www.wemakedevs.org/hackathons/nightshift#judging) · [Rules](https://www.wemakedevs.org/hackathons/nightshift/rules) · [Repository](https://github.com/Rohan-Bhandari162/repo-nightwatch) · [Main gate](https://sonarcloud.io/dashboard?id=Rohan-Bhandari162_repo-nightwatch&branch=main)

Only finalists receive marks. The categories and maxima below are official. Readiness judgments are independent. Integration breaks ties. The combined evidence does not establish a 90+ result. A project that misses eligibility can receive no judging opportunity, regardless of engineering quality.

## A · Criterion review

| Official criterion | Max | Verified evidence | Gap and improvement | Owner and verification |
| --- | ---: | --- | --- | --- |
| How well you used Tirion and SonarQube | 25 | Earlier development writes in three modules, 11 historical findings, passing PR and public main. Real offline CLI scan in the new lab. | Primary use is uncertain. Two original editing turns were incomplete. Public analysis cannot cover the private changes. | Participant records genuine new work and reconciles contributions. Confirm primary use with organizers if unclear. Compare the final SHA with analysis revision and event gate. See CONTRIBUTIONS.md, evidence/proof/main.json and evidence/proof/branch=main.json. |
| How well you used Omega | 25 | Six roles, 36 successful consultations in six rounds, 36 distinct scans, 21,600,035 active milliseconds. Midpoint and final hashes match. Forced termination recovered in both controlled and live read-only checks. | Six hours cover observation on an earlier revision. No independent proof of participant inactivity. | Automated verification completed. Participant confirms an untouched run and provides reviewed access. See evidence/proof/replay.txt, evidence/proof/live-recovery.txt and evidence/proof/check.txt. |
| How well the two tools work together | 20 | Omega consumes Sonar results and calls Tirion's actual offline scanner. A real deterministic edit passed fixture contracts. Two proposals were rejected. | No successful Tirion-generated, candidate-gated cloud repair. The integration test double proves the local contract only. | Automated fixture complete. A separately authorized eligible issue, Tirion edit, test receipt, candidate CI and exact gate would strengthen this category. See evidence/proof/lab and evidence/proof/release.txt. |
| Would a real team leave this running? | 20 | Read-only default, approval interlock, state checksums, receipt recovery, duplicate checks, gated retries, tested keyboard dashboard and auditable patch. | No multi-host lock, trusted checkout required, current vulnerability advisory assessment missing. Real publication path remains untested. | Code and tests completed. Operator verifies access, approved advisory scan and residual risks before enabling any writes. See SECURITY.md and evidence/proof/browser.json. |
| Demo video | 10 | Private narrated draft shows agent roles, recorded crash, overnight replay, separate controlled lab evidence and limits. | Direct Tirion coding footage and final judge-access link are missing. Historical shot summaries alone are insufficient. | Participant supplies an authentic coding clip and reviews the final cut at 180 seconds or less. See DEMO_SCRIPT.md and evidence/proof/video.txt. |

## B · Qualification and release checklist

| State | Requirement | Evidence or action |
| --- | --- | --- |
| Confirm | Solo or one team of up to four. Every member registered. Personal code and data. | Participant attestation and registration. Respect the event code of conduct. |
| Partial | Work created from 17 December 00:01 through 23 December 23:59 IST. | Initial GitHub commit dated 18 December and two dated public analyses. Verify project creation and ownership independently. |
| Partial | New public repository, open license, README and no exposed credentials. | MIT and README present. Changes were private at the time of this assessment. Confirm history and review every public export. |
| At risk | Tirion was primary. Other assistants disclosed. | README identifies Codex. Do not imply a new session retroactively satisfies the rule. |
| Verified for public main | Event SonarQube gate passes on substantive code. | PR 1 at 43d533a and main at ac4ab4d each report OK. Gate assignment and historical settings were not independently proven. Recheck after changes. |
| Verified duration | Unattended Omega evidence and restart. | Original archive and logs preserved. Participant must confirm no responses or interventions. Provide reviewed log access. |
| Pending | Demo, feedback and submission. | Record true development work. Do not portray a fixture as a real production incident. Keep it in QA only if organizers question its inclusion. Finalists should expect an independent restart test. |
| Pending | Judge access and final CI. | Only after owner approval. Run checks on the exact shared revision. Test links as a judge. The GitHub artifact is temporary and may require sign-in. |

## C · Next decisions

1. Start with the Tirion task in TIRION_TASK.md. Preserve both successful and unsuccessful records.
2. Confirm registration, event eligibility, creation dates, attribution and actual non-intervention. If Tirion was secondary, explain the facts to organizers before asserting qualification.
3. Review the draft. Use the genuine six-hour footage and actual restart. Do not misrepresent controlled tests. The morning report bonus is separate. Social posts and the star draw are optional.
4. Approve a minimal source and evidence release only when ready. Keep the checkpoint archive and full session exports private. Check CI, main SHA and Sonar again after any change.
5. Complete the mandatory feedback and submission at the official site by **23 December 2026, 11:59 PM IST**. No form has been submitted.
