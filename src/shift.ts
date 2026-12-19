import {
	mkdirSync,
	writeFileSync,
	readFileSync,
	existsSync,
	renameSync,
	openSync,
	closeSync,
	unlinkSync,
	appendFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
	FileOmegaDurableTaskJournalStore,
	ChatCompletionsCompatibleProvider,
	type AgentWorkflowCheckpoint,
} from "@future-agi/omega-core";
import { roles, runShiftFlow, type Role } from "./workflow.ts";
import { consult } from "./agents.ts";
import {
	restoreTextLogs,
	recoverLedger,
	record,
	readEvents,
	type EventRow,
} from "./ledger.ts";
import { triage, type Finding } from "./triage.ts";
import { writeReport } from "./report.ts";
import {
	client,
	Hold,
	ServiceError,
	requireFact,
	type Cloud,
	type Config,
} from "./cloud.ts";
import {
	fix,
	approvalFor,
	revalidateFinding,
	taskKey,
	verifyLocal,
	publishCandidate,
	confirmAnalysis,
	openReview,
	type Task,
	type Plan,
} from "./repair.ts";

type Evidence = EventRow["evidence"];
type Round = {
	id: string;
	head?: string;
	ci?: string;
	plans?: Plan[];
	task?: string;
	advice?: string;
	consult?: boolean;
	fingerprint?: string;
	gate?: string;
	problem?: string;
	retry?: number;
	cp?: AgentWorkflowCheckpoint;
};
type State = {
	id: string;
	cfg: Config;
	activeMs: number;
	scans: number;
	calls: number;
	errors: number;
	modelCalls?: number;
	lastReviewed?: string;
	closed: boolean;
	tasks: Record<string, Task>;
	round?: Round;
	due: number;
	pendingScan?: {
		task: string;
		round: string;
		result: string;
		evidence: Evidence;
	};
};
const reason = (e: unknown) =>
	e instanceof Hold || e instanceof ServiceError
		? e.message
		: "Operation failed. Review local diagnostics";
const pending = (t: Task) =>
	!t.pr &&
	!t.failure &&
	Boolean(t.candidate || (t.tests && t.session && !t.intent));
function checksum(state: State) {
	return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}
export function saveCheckpoint(file: string, state: State) {
	const tmp = file + "." + randomUUID() + ".new";
	writeFileSync(tmp, JSON.stringify({ ...state, checksum: checksum(state) }), {
		flag: "wx",
		flush: true,
		mode: 0o600,
	});
	renameSync(tmp, file);
}
function loadCheckpoint(file: string): State {
	const { checksum: stored, ...state } = JSON.parse(readFileSync(file, "utf8"));
	requireFact(
		stored === checksum(state) && /^[a-f0-9-]{36}$/.test(state.id),
		"Unverified checkpoint. Preserve it and inspect before continuing",
	);
	return state;
}
function settleScan(dir: string, state: State, recovering: boolean) {
	const pending = state.pendingScan;
	if (!pending) return;
	const found = recovering
		? readEvents(dir).filter(
				(e) =>
					e.shift === state.id &&
					e.operation === "scan" &&
					e.evidence.round === pending.round,
			)
		: [];
	requireFact(
		found.length <= 1 &&
			found.every(
				(e) =>
					e.task === pending.task &&
					e.result === pending.result &&
					JSON.stringify(e.evidence) === JSON.stringify(pending.evidence),
			),
		"Conflicting scan receipt",
	);
	if (!found.length)
		record(dir, {
			agent: "omega",
			operation: "scan",
			result: pending.result,
			evidence: pending.evidence,
			task: pending.task,
			shift: state.id,
		});
	state.pendingScan = undefined;
}
function acquire(dir: string) {
	const path = join(dir, "supervisor.lock");
	if (existsSync(path)) {
		const pid = Number(readFileSync(path, "utf8"));
		requireFact(
			Number.isSafeInteger(pid) && pid > 0,
			"Invalid supervisor lock",
		);
		try {
			process.kill(pid, 0);
			throw new Hold("A supervisor is active");
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
		}
		renameSync(path, `${path}.stale-${randomUUID()}`);
	}
	const fd = openSync(path, "wx", 0o600);
	try {
		writeFileSync(fd, String(process.pid));
	} finally {
		closeSync(fd);
	}
	return () => unlinkSync(path);
}
export const allowsRepair = (advice?: string) =>
	Boolean(
		advice &&
			/^ALLOW\b/.test(advice) &&
			!/\b(HOLD|DENY|REJECT|UNSAFE)\b/i.test(advice),
	);
export function gateDecision(
	ci: string,
	findings: Finding[],
	cfg: Config,
	tasks: Record<string, Task>,
) {
	if (ci !== "passed" && (ci !== "absent" || cfg.mode === "repair")) return [];
	return triage(
		findings,
		cfg.project,
		new Set(Object.values(tasks).map((t) => t.plan.key)),
	)
		.filter((p) => p.rule === "typescript:S7772")
		.map((p) => ({ ...p, line: Number(p.line) }));
}
export async function supervise(opts: {
	root: string;
	cfg: Config;
	action: "start" | "resume" | "once";
	cloud?: Cloud;
	signal?: AbortSignal;
}) {
	const { cfg, action, root, signal } = opts;
	const dir = join(root, "runs"),
		cpDir = join(dir, "checkpoints"),
		file = join(cpDir, "state.json");
	mkdirSync(cpDir, { recursive: true, mode: 0o700 });
	const unlock = acquire(dir);
	let timer: ReturnType<typeof setInterval> | undefined;
	try {
		recoverLedger(dir);
		const previous: State | undefined = existsSync(file)
			? loadCheckpoint(file)
			: undefined;
		if (action === "resume") {
			requireFact(
				previous && !previous.closed,
				"No interrupted shift to resume",
			);
			requireFact(
				JSON.stringify(cfg) === JSON.stringify(previous.cfg),
				"Resume with the original configuration",
			);
		} else
			requireFact(
				!previous || previous.closed,
				"An unfinished shift exists. Use resume",
			);
		const state: State =
			action === "resume" && previous
				? previous
				: {
						id: randomUUID(),
						cfg,
						activeMs: 0,
						scans: 0,
						calls: 0,
						errors: 0,
						closed: false,
						tasks: previous?.tasks ?? {},
						due: 0,
					};
		const api = opts.cloud ?? client(cfg);
		const provider = cfg.advisory
			? new ChatCompletionsCompatibleProvider({
					id: "nightwatch-local",
					baseUrl: "http://127.0.0.1:9931/v1",
					model: process.env.NIGHTWATCH_LOCAL_MODEL || "qwen3-4b",
					defaultMaxOutputTokens: 180,
					totalTimeoutMs: 180000,
				})
			: undefined;
		const store = new FileOmegaDurableTaskJournalStore(
			join(cpDir, `${state.id}.jsonl`),
		);
		const save = () => saveCheckpoint(file, state);
		if (action === "resume") {
			restoreTextLogs(dir);
			settleScan(dir, state, true);
			save();
		}
		let last = performance.now();
		function tick() {
			const now = performance.now();
			const delta = now - last;
			last = now;
			if (delta > 0 && delta < 90000) state.activeMs += Math.floor(delta);
		}
		const log = (
			agent: string,
			operation: string,
			result: string,
			evidence: Evidence = {},
		) => {
			tick();
			save();
			return record(dir, {
				shift: state.id,
				task: state.round?.task ?? state.round?.id ?? state.id,
				agent,
				operation,
				result,
				evidence: { ...evidence, activeMs: state.activeMs },
			});
		};
		const render = () => writeReport(join(root, "reports"), readEvents(dir));
		for (const name of ["night-shift.log", "recovery.log", "events.jsonl"])
			appendFileSync(join(dir, name), "", { mode: 0o600 });
		log(
			"omega",
			action === "resume" ? "resume" : "shift",
			action === "resume" ? "recovered" : "started",
			{
				mode: cfg.mode,
				branch: cfg.branch,
				project: cfg.project || "unconfigured",
				durationHours: cfg.hours,
			},
		);
		if (action === "resume" && state.round?.cp)
			log("omega", "checkpoint_loaded", "recovered", {
				id: state.round.cp.id,
				next: state.round.cp.nextNodeIds.join(","),
			});
		timer = setInterval(
			() => log("omega", "heartbeat", "running", { scans: state.scans }),
			30000,
		);
		const goal = cfg.hours * 3600000;
		const slice = Number(process.env.WATCH_SLICE_MINUTES || 0);
		requireFact(
			Number.isInteger(slice) && slice >= 0 && slice <= 1440,
			"Invalid slice length",
		);
		const target = slice
			? Math.min(goal, state.activeMs + slice * 60000)
			: goal;
		while (!signal?.aborted && state.activeMs < target) {
			const wait = Math.max(
				0,
				Math.min(state.due - Date.now(), target - state.activeMs),
			);
			if (wait > 0) {
				await delay(wait, undefined, { signal }).catch((e) => {
					if (!signal?.aborted) throw e;
				});
				tick();
				if (signal?.aborted || state.activeMs >= target) break;
			}
			const r = state.round ?? ({ id: randomUUID() } as Round);
			state.round = r;
			save();
			const active = () => (r.task ? state.tasks[r.task] : undefined);
			const noteFor =
				(role: Role) =>
				(op: string, status: string, ev: Evidence = {}) => {
					log(role, op, status, ev);
				};
			async function step(role: Role) {
				const note = noteFor(role);
				if (role === "scout") {
					r.head = await api.head(cfg.branch);
					note("repository", "read", { revision: r.head, branch: cfg.branch });
					r.ci = await api.checks(r.head);
					note("ci", r.ci);
					if (r.ci === "failed")
						note("broken_ci", "hold", {
							reason: "Inspect failed checks on the watched revision",
							revision: r.head,
						});
					if (!cfg.project) {
						note("sonar", "blocked", {
							reason: "Connect a SonarQube Cloud project",
						});
						return;
					}
					if (cfg.mode === "observe" && cfg.branch !== "main") {
						try {
							const base = await api.head("main");
							const snapshot = await api.scan("main", base);
							requireFact(
								(await api.head("main")) === base,
								"Main changed during scan",
							);
							note("main_gate", snapshot.gate, {
								analysis: snapshot.id,
								revision: base,
								url: api.dashboard("main"),
								total: snapshot.findings.length,
							});
							if (snapshot.gate !== "OK")
								note("quality_gate", "hold", {
									reason: "Main has no passing gate. Review its analysis.",
									url: api.dashboard("main"),
								});
						} catch (e) {
							note("main_gate", "blocked", { reason: reason(e) });
						}
					}
					let scan: Awaited<ReturnType<Cloud["scan"]>>;
					try {
						scan = await api.scan(cfg.branch, r.head);
					} catch (e) {
						if (
							cfg.mode === "repair" ||
							!(e instanceof ServiceError && e.status === 404)
						)
							throw e;
						if (cfg.branch === "feat/nightwatch") {
							const pr = await api.observePull(cfg.branch, r.head);
							if (pr) {
								r.gate = pr.gate;
								note("pr_gate", pr.gate, {
									number: pr.number,
									revision: r.head,
									date: pr.date,
									url: pr.url,
								});
								if (pr.gate !== "OK")
									note("quality_gate", "hold", {
										reason: "Inspect the linked pull request analysis",
										url: pr.url,
									});
								r.plans = gateDecision(r.ci, pr.findings, cfg, state.tasks);
								note("findings", "read", {
									total: pr.findings.length,
									eligible: r.plans.length,
									scope: "PR " + pr.number,
								});
								for (const issue of pr.findings.slice(0, 20))
									note("finding", "review", {
										rule: issue.rule,
										severity: issue.severity,
										url: api.issueUrl(issue.key) + "&pullRequest=" + pr.number,
									});
								return;
							}
						}
						note("sonar", "blocked", {
							reason: "No SonarQube analysis for " + cfg.branch,
							branch: cfg.branch,
						});
						return;
					}
					r.gate = scan.gate;
					if (scan.gate !== "OK")
						note("quality_gate", "hold", {
							reason: "Inspect SonarQube findings on the watched revision",
							url: api.dashboard(cfg.branch),
						});
					note(cfg.branch === "main" ? "main_gate" : "branch_gate", scan.gate, {
						analysis: scan.id,
						revision: r.head,
						url: api.dashboard(cfg.branch),
					});
					r.plans = gateDecision(r.ci, scan.findings, cfg, state.tasks);
					note("findings", "read", {
						total: scan.findings.length,
						eligible: r.plans.length,
					});
					return;
				}
				if (role === "planner") {
					const waiting = Object.values(state.tasks).find(pending);
					if (waiting && cfg.mode === "repair") {
						if (!waiting.candidate)
							requireFact(
								r.head === waiting.base && r.ci === "passed",
								"Pending edit needs fresh base and CI",
							);
						r.task = waiting.id;
						note("reconcile", "waiting", {
							revision: waiting.candidate ?? waiting.base,
						});
						return;
					}
					const plan = r.plans?.[0];
					if (!plan || cfg.mode === "observe") {
						note("triage", plan ? "review" : "idle", {
							eligible: r.plans?.length ?? 0,
							mode: cfg.mode,
						});
						return;
					}
					requireFact(state.calls < cfg.budget, "Dispatch budget reached");
					requireFact(r.head && r.ci, "Missing scout evidence");
					const id = taskKey(plan.key);
					requireFact(!state.tasks[id] || r.task === id, "Duplicate finding");
					r.task = id;
					state.tasks[id] ??= {
						id,
						plan,
						branch: `nightwatch/${id}`,
						base: r.head,
						ci: r.ci,
						attempts: 0,
					};
					note("selected", "assigned", {
						rule: plan.rule,
						path: plan.path,
						line: plan.line,
						url: api.issueUrl(plan.key),
					});
					return;
				}
				const task = active();
				if (role === "reporter") {
					note("report", "recorded", { scans: state.scans + 1 });
					render();
					return;
				}
				if (cfg.mode === "observe") {
					if (role === "fixer") {
						note("edit_policy", "skipped", {
							reason: "Read-only watch. No edits authorized",
							eligible: r.plans?.length ?? 0,
						});
					} else if (role === "verifier") {
						const head = await api.head(cfg.branch);
						requireFact(r.head === head, "Branch moved during the scan");
						note("head_recheck", "verified", {
							revision: head,
							ci: r.ci ?? "unknown",
						});
					} else if (role === "publisher") {
						const open = await api.reviews();
						note("pending_reviews", "read", {
							count: open.length,
							numbers: open.join(","),
						});
					}
					return;
				}
				if (!task) {
					note("policy", "skipped", { reason: "No authorized edit" });
					return;
				}
				requireFact(!task.failure, "Task requires manual reconciliation");
				const consume = () => {
					requireFact(state.calls < cfg.budget, "Dispatch budget reached");
					state.calls++;
				};
				if (role === "fixer") {
					if (task.session) {
						note("dispatch", "reused", { session: task.session });
						return;
					}
					requireFact(!task.intent, "Uncertain previous dispatch");
					await fix(task, cfg, save, note, consume);
					return;
				}
				if (role === "verifier") {
					if (!task.candidate) {
						if (
							task.tests &&
							process.env.NIGHTWATCH_APPROVED_PATCH !== approvalFor(task)
						) {
							note("approval", "hold", {
								reason: "Review tested worktree before publication",
								approval: approvalFor(task),
							});
							return;
						}
						let edit: Awaited<ReturnType<typeof verifyLocal>>;
						try {
							edit = await verifyLocal(task, cfg, note);
						} catch (e) {
							note("verification", "failed", { reason: reason(e) });
							if (
								!(
									e instanceof Hold &&
									e.message === "Unexpected edit" &&
									task.attempts === 1 &&
									!task.intent
								)
							)
								throw e;
							task.session = undefined;
							save();
							note("retry", "started");
							await fix(task, cfg, save, noteFor("fixer"), consume);
							edit = await verifyLocal(task, cfg, note);
						}
						const approval = approvalFor(task);
						if (process.env.NIGHTWATCH_APPROVED_PATCH !== approval) {
							note("approval", "hold", {
								reason: "Review tested worktree before publication",
								approval,
							});
							return;
						}
						await revalidateFinding(api, task, cfg.project);
						note("approval", "verified", { approval });
						await publishCandidate(api, task, edit, save, note);
					}
					const candidate = task.candidate;
					requireFact(candidate, "Missing candidate SHA");
					const latest = await api.analysis(task.branch);
					if (!latest || latest.revision !== candidate) {
						note("candidate_gate", "waiting", { revision: candidate });
						return;
					}
					const scan = await api.scan(task.branch, candidate);
					task.analysis = confirmAnalysis(task, scan);
					save();
					note("candidate_gate", "passed", {
						analysis: scan.id,
						revision: candidate,
						url: api.dashboard(task.branch),
					});
					return;
				}
				if (!task.candidate) {
					note("pull_request", "skipped", {
						reason: "Patch awaiting human approval",
					});
					return;
				}
				if (task.analysis) await openReview(api, task, save, note);
				else
					note("pull_request", "blocked", {
						reason: "Awaiting exact candidate analysis",
					});
			}
			async function advise(...args: Parameters<typeof consult>) {
				try {
					return await consult(...args);
				} catch (e) {
					if (cfg.mode === "repair") throw e;
					r.consult = false;
					log(args[0], "consult", "failed", {
						reason: "Model unavailable. Continuing read-only checks.",
					});
					return undefined;
				}
			}
			async function act(role: Role, packet: string) {
				try {
					const input = JSON.parse(packet);
					const index = roles.indexOf(role);
					requireFact(
						input.round === r.id &&
							input.from === (index === 0 ? "start" : roles[index - 1]),
						"Invalid handoff",
					);
					if (provider && role !== "scout" && r.consult) {
						requireFact(
							(state.modelCalls ?? 0) < 144,
							"Advisory budget exhausted",
						);
						state.modelCalls = (state.modelCalls ?? 0) + 1;
						save();
						const a = await advise(
							role,
							JSON.stringify({
								previous: r.advice,
								mode: cfg.mode,
								rule: "Observed data only. Missing evidence means hold.",
								revision: r.head,
								plan: active()?.plan ?? r.plans?.[0],
								ci: r.ci,
								gate: active()?.analysis?.gate ?? r.gate,
								tests: Boolean(active()?.tests),
							}),
							provider,
						);
						r.advice = a?.text;
						if (a) log(role, "consult", "completed", { run: a.runId });
						if (
							cfg.mode === "repair" &&
							role === "planner" &&
							!active() &&
							!allowsRepair(a?.text)
						)
							r.plans = [];
						if (
							role === "publisher" &&
							active()?.analysis &&
							/\bHOLD\b/i.test(a?.text ?? "")
						)
							throw new Hold("Specialist requested human review");
					}
					await step(role);
					if (provider && role === "scout") {
						r.fingerprint = JSON.stringify([
							r.head,
							r.ci,
							r.gate,
							r.plans?.map((p) => p.key),
							Math.floor(state.activeMs / 3600000),
						]);
						r.consult =
							cfg.mode === "repair"
								? Boolean(
										r.plans?.length || Object.values(state.tasks).some(pending),
									)
								: state.lastReviewed !== r.fingerprint &&
									(state.modelCalls ?? 0) <= 138;
						if (r.consult) {
							requireFact(
								(state.modelCalls ?? 0) < 144,
								"Advisory budget exhausted",
							);
							state.modelCalls = (state.modelCalls ?? 0) + 1;
							save();
							const a = await advise(
								role,
								JSON.stringify({
									mode: cfg.mode,
									revision: r.head,
									plan: r.plans?.[0] ?? null,
									ci: r.ci,
									gate: r.gate ?? "unknown",
								}),
								provider,
							);
							r.advice = a?.text;
							if (a) log(role, "consult", "completed", { run: a.runId });
						}
					}
					if (role === "reporter" && r.consult)
						state.lastReviewed = r.fingerprint;
					save();
					return JSON.stringify({
						round: r.id,
						from: role,
						ci: r.ci ?? "unknown",
						gate: r.gate ?? "unknown",
						eligible: r.plans?.length ?? 0,
						task: r.task ?? null,
						revision: r.head ?? null,
					});
				} catch (e) {
					r.problem = reason(e);
					r.retry = e instanceof ServiceError ? e.retry : 0;
					log(role, "operation", "failed", { reason: r.problem });
					throw new Hold(r.problem);
				}
			}
			let ok = false;
			if (r.cp?.phase === "finished") ok = true;
			else if (!r.problem && r.cp?.phase !== "failed") {
				try {
					const run = await runShiftFlow(
						JSON.stringify({ round: r.id, from: "start" }),
						act,
						(cp) => {
							r.cp = cp;
							log("omega", "checkpoint", cp.phase, {
								id: cp.id,
								step: cp.superstep,
								next: cp.nextNodeIds.join(","),
							});
						},
						{ store, runId: r.id },
						r.cp,
					);
					ok = run.status === "succeeded";
				} catch (e) {
					r.problem = reason(e);
				}
			}
			state.scans++;
			state.errors = ok ? 0 : state.errors + 1;
			if (!ok) {
				const t = active();
				if (
					t &&
					!t.pr &&
					(!t.candidate || t.intent || !r.problem?.match(/HTTP (429|5\d\d|0)$/))
				)
					t.failure = r.problem ?? "Interrupted operation";
			}
			tick();
			state.pendingScan = {
				round: r.id,
				task: r.task ?? r.id,
				result: ok ? "completed" : "hold",
				evidence: {
					...(ok
						? { revision: r.head ?? "unknown" }
						: { reason: r.problem ?? "Inspect incomplete workflow journal" }),
					round: r.id,
					activeMs: state.activeMs,
				},
			};
			const backoff = Math.max(
				r.retry ?? 0,
				1000 * cfg.interval * 2 ** Math.min(state.errors, 4),
			);
			state.round = undefined;
			state.due = Date.now() + backoff;
			save();
			settleScan(dir, state, false);
			save();
			if (action === "once") break;
			log("omega", "poll", "idle", { seconds: Math.ceil(backoff / 1000) });
			render();
		}
		tick();
		if (action !== "once" && state.activeMs < goal && !signal?.aborted) {
			log("omega", "pause", "handoff", {
				reason: "Scheduled runner handoff. Resume from the same journal.",
			});
		} else if (signal?.aborted)
			log("omega", "pause", "interrupted", {
				reason: "Supervisor stopped. Use resume.",
			});
		else {
			state.closed = true;
			log("omega", "shift", "finished", {
				scans: state.scans,
				mode: cfg.mode,
				scope: action === "once" ? "single scan" : "scheduled",
				dispatches: state.calls,
			});
		}
		render();
		return state;
	} finally {
		if (timer) clearInterval(timer);
		unlock();
	}
}
export const home = () => resolve(process.env.NIGHTWATCH_DATA || ".");
