import { unresolvedHolds } from "./alerts.ts";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EventRow } from "./ledger.ts";
import { roles } from "./workflow.ts";
import { repoUrl } from "./cloud.ts";
const titles = [
	"Scout",
	"Planner",
	"Tirion fixer",
	"Verifier",
	"PR review",
	"Reporter",
];
const details = [
	"Read findings & CI",
	"Triage safe work",
	"Isolate one edit",
	"Test & check gate",
	"Open verified PRs",
	"Compile handover",
];
const pretty = (s: string) => s.replaceAll("_", " ");
const esc = (v: unknown) =>
	String(v)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
const time = (at: string) => new Date(at).toISOString().slice(11, 19);
export function duration(ms: number) {
	const n = Math.floor(ms / 1000);
	return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
		.map((i) => String(i).padStart(2, "0"))
		.join(":");
}
function safeUrl(x: string) {
	try {
		const u = new URL(x);
		return u.protocol === "https:" &&
			!u.username &&
			!u.password &&
			(u.href.startsWith(`${repoUrl}/`) ||
				["sonarcloud.io", "sonarqube.us"].includes(u.hostname))
			? u.href
			: "";
	} catch {
		return "";
	}
}
export function summarize(all: EventRow[]) {
	const id = all.at(-1)?.shift;
	const events = all.filter((e) => e.shift === id);
	const find = (op: string, result?: string) =>
		events.filter(
			(e) => e.operation === op && (!result || e.result === result),
		);
	const latest = (op: string) => find(op).at(-1);
	const last = events.at(-1);
	const current = latest("heartbeat") ?? latest("shift");
	const runtime = Number(
		events.findLast((e) => typeof e.evidence.activeMs === "number")?.evidence
			.activeMs ?? 0,
	);
	const issues = latest("findings");
	const prs = [
		...new Map(
			find("pull_request")
				.filter((e) => e.evidence.url && ["open", "closed"].includes(e.result))
				.map((e) => [e.evidence.url, e]),
		).values(),
	];
	const holds = events.filter((e) =>
		["failed", "hold", "blocked", "interrupted"].includes(e.result),
	);
	const verified = [
		...new Set(find("candidate_gate", "passed").map((e) => e.task)),
	];
	const scanned = find("repository", "read").length;
	const gate = latest("main_gate")?.result ?? "unavailable";
	const finished = latest("shift")?.result === "finished";
	const status = finished
		? "Finished"
		: !last
			? "Waiting"
			: last.operation === "pause"
				? "Paused"
				: Date.now() - Date.parse(last.at) > 100000
					? "Signal lost"
					: current
						? "Running"
						: "Recorded";
	const unresolved = unresolvedHolds(events);
	const lastHold = unresolved.at(-1);
	const scans = find("scan", "completed");
	const completed = new Set(scans.map((e) => e.evidence.round ?? e.task)).size;
	const repeats = scans.length - completed;
	const pendingCount = Number(latest("pending_reviews")?.evidence.count ?? 0);
	function nextStep() {
		if (lastHold) return String(lastHold.evidence.reason ?? lastHold.operation);
		if (repeats) return "Repeated scan IDs found. Inspect the journal.";
		if (pendingCount || prs.some((p) => p.result === "open"))
			return "Review the open pull requests.";
		if (latest("ci")?.result === "pending")
			return "CI was pending at the last scan. Check the watched revision before acting.";
		if (!scanned) return "Start a shift to collect evidence.";
		if (gate !== "OK") return "Confirm the main quality gate.";
		if (latest("ci")?.result !== "passed")
			return "Confirm CI coverage for the watched revision.";
		if (Number(issues?.evidence.total) > 0) return "Review remaining findings.";
		return "No open holds. Review the scan history for coverage.";
	}
	const attention = nextStep();

	return {
		id,
		events,
		find,
		latest,
		runtime,
		prs,
		holds,
		unresolved,
		completed,
		repeats,
		verified,
		scanned,
		gate,
		status,
		attention,
		last,
		issues,
	};
}
function link(value: unknown) {
	const s = String(value),
		url = safeUrl(s);
	return url
		? `<a href="${esc(url)}" rel="noreferrer">${url.includes("/pull/") ? `Review PR #${esc(url.split("/").pop())}` : "Open evidence"}</a>`
		: esc(s);
}
// A tile represents a completed task, never a timer or an inferred poll.
function scanHistory(rows: EventRow[]) {
	const tasks = new Map<
		string,
		{
			main?: string;
			pr?: string;
			calls: number;
			alerts: number;
			ci?: string;
			revision?: string;
			eligible?: number;
		}
	>();
	const tiles: string[] = [];
	for (const row of rows) {
		const t = tasks.get(row.task) ?? { calls: 0, alerts: 0 };
		tasks.set(row.task, t);
		if (row.operation === "ci") t.ci = row.result;
		if (row.operation === "repository")
			t.revision = String(row.evidence.revision ?? "").slice(0, 12);
		if (
			row.operation === "findings" &&
			typeof row.evidence.eligible === "number"
		)
			t.eligible = row.evidence.eligible;
		if (row.operation === "main_gate") t.main = row.result;
		if (row.operation === "pr_gate") t.pr = row.result;
		if (row.operation === "consult" && row.result === "completed") t.calls++;
		if (["hold", "blocked", "failed", "interrupted"].includes(row.result))
			t.alerts++;
		if (row.operation !== "scan" || row.result !== "completed") continue;
		const detail = [
			`${time(row.at)} UTC`,
			`Main ${t.main ?? "unknown"}`,
			`PR ${t.pr ?? "unknown"}`,
			`CI ${t.ci ?? "unknown"}`,
			`Eligible ${t.eligible ?? "unknown"}`,
			`Revision ${t.revision ?? "unknown"}`,
			`${t.calls} call${t.calls === 1 ? "" : "s"}`,
			`${t.alerts} alert${t.alerts === 1 ? "" : "s"}`,
			row.task,
		].join(" · ");
		tasks.delete(row.task);
		const state = t.alerts ? "alert" : t.main === "OK" ? "clear" : "unknown";
		tiles.push(
			`<details class="scan ${state}"><summary title="${esc(detail)}" aria-label="Scan ${tiles.length + 1}">${String(tiles.length + 1).padStart(2, "0")}${t.calls ? " •" : ""}</summary><div>${esc(detail)}</div></details>`,
		);
	}
	return tiles.length
		? `<section id="coverage"><div class="split"><h2>Completed scans</h2><small>Oldest first · Select a number for details</small></div><div class="strip">${tiles.join("")}</div><div class="key"><span>Green · main passed</span><span>Amber · alert recorded</span><span>Grey · main unconfirmed</span><span>• Omega consulted</span></div></section>`
		: "";
}
const css = `
:root{color-scheme:dark;--line:#253142;--base:#0a101a;--card:#101a28;--muted:#9cacc1;--mint:#76e6bf;--amber:#ffcb88}
*{box-sizing:border-box} body{margin:0;background:var(--base);color:#edf4fc;font:15px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:1220px;margin:auto;padding:24px 4vw 50px}header,nav,.split,.brand{display:flex;align-items:center;justify-content:space-between;gap:15px;flex-wrap:wrap}
header{padding-bottom:20px;border-bottom:1px solid var(--line)}.brand{font-size:19px;font-weight:700;letter-spacing:-.5px;gap:10px}
.logo{width:29px;height:29px;border-radius:50%;background:var(--mint);position:relative}.logo:after{content:"";position:absolute;background:var(--base);width:23px;height:23px;top:-2px;right:-2px;border-radius:50%}
a{color:var(--mint);text-decoration:none}a:hover{text-decoration:underline}nav{font-size:13px;gap:24px}nav a{color:#c4cfe0}
h1,h2,p{margin:0}h1{letter-spacing:-1.8px;font-size:clamp(30px,4vw,46px);line-height:1.15;margin:12px 0}h2{font-size:18px;letter-spacing:-.4px;margin:0 0 13px}p,small,.dim{color:var(--muted)}small{display:block;font-size:12px}
.banner{position:relative;isolation:isolate;overflow:hidden;margin:24px 0 14px;padding:30px;background:linear-gradient(115deg,#112638,#132033 55%,#162541);border:1px solid #26435a;border-radius:18px}
.banner:after{content:"";position:absolute;right:-10px;top:-38px;width:46%;height:150%;z-index:-1;background:radial-gradient(ellipse at 64% 54%,#13253a 0 19%,transparent 19.5%),radial-gradient(ellipse at 60% 57%,#84e4c6 0 20%,transparent 20.5%),repeating-radial-gradient(ellipse at 60% 57%,transparent 0 22px,#6a99c329 23px 24px);opacity:.85}
.banner p{max-width:65%}.row,.crew,.columns{display:grid;gap:12px}.row{grid-template-columns:repeat(4,1fr)}.crew{grid-template-columns:repeat(3,1fr)}.columns{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);align-items:start}.row>*,.crew>*,.columns>*{min-width:0}
article,section{background:var(--card);border-radius:14px;border:1px solid var(--line);padding:20px}section{margin-top:18px}.crew article{background:#0c1522;border-radius:9px;padding:14px}.crew strong{display:block;margin:4px 0}
.num{font-size:clamp(22px,2.6vw,31px);letter-spacing:-1px;font-weight:630;margin:6px 0;font-variant-numeric:tabular-nums}
.label,time,code,.pill{font:12px/1.6 ui-monospace,Consolas,monospace}.label{letter-spacing:1px;text-transform:uppercase;color:var(--muted)}.pill{color:#b9cbef;background:#1d304a;border-radius:6px;padding:3px 7px;display:inline-block}.ok{color:var(--mint);background:#12332f}.warn{color:var(--amber);background:#392a1d}.label.ok{background:none}
.event{display:grid;grid-template-columns:70px 1fr;gap:8px;border-top:1px solid var(--line);padding:15px 0}.event:last-child{padding-bottom:0}.event div{min-width:0}.event b{font-size:14px}.event small{margin-top:6px}.event time{color:var(--muted);white-space:nowrap}
.fact{padding:10px 0;border-top:1px solid var(--line)}.fact span{color:var(--muted)}.note{margin:16px 0;border-left:3px solid var(--amber);padding:10px 14px;background:#24222a;border-radius:0 8px 8px 0}
footer{padding-top:24px;color:var(--muted);font-size:12px}summary{cursor:pointer;color:var(--mint);font-size:13px;margin-top:15px}ol{padding-left:18px}li{margin:8px 0}
.strip{display:grid;grid-template-columns:repeat(18,1fr);gap:5px}.scan summary{display:block;margin:0;color:#c3cddd;background:#202f3f;text-align:center;padding:9px 0;font:13px/1.4 monospace;border-radius:6px;white-space:nowrap}.scan.clear summary{background:#113933;color:#92f1cc}.scan.alert summary{background:#53381c;color:#ffd68b}.key{display:flex;gap:6px 23px;flex-wrap:wrap;color:#b5c4d8;font-size:13px;margin-top:14px}.scan[open]{grid-column:1/-1;display:block;background:#18273b;border-radius:8px;padding:10px}.scan[open] summary{text-align:left;padding:6px 12px}.scan[open] div{padding:8px 10px;font-size:14px}
@media(max-width:900px){.strip{grid-template-columns:repeat(9,1fr)}}@media(max-width:540px){.strip{grid-template-columns:repeat(6,1fr)}}
@media(max-width:840px){.columns{grid-template-columns:1fr}.row,.crew{grid-template-columns:repeat(2,1fr)}.banner:after{opacity:.28}.banner p{max-width:100%}}@media(max-width:480px){.banner:after{display:none}.strip{margin-top:12px}main{padding:16px 12px}.crew{grid-template-columns:1fr}section,article,.banner{padding:14px}.event{grid-template-columns:1fr}.num{font-size:21px}nav{gap:12px}.row{gap:7px}.label{font-size:10px}.pill{font-size:11px}}
`;
function badge(s: string) {
	const style = [
		"OK",
		"succeeded",
		"passed",
		"completed",
		"read",
		"verified",
		"ready",
		"open",
	].includes(s)
		? "ok"
		: [
					"failed",
					"hold",
					"blocked",
					"interrupted",
					"ERROR",
					"Signal lost",
				].includes(s)
			? "warn"
			: "";
	return `<span class="pill ${style}">${esc(pretty(s))}</span>`;
}
export function report(rows: EventRow[], live = false, followup?: EventRow) {
	const s = summarize(rows);
	const start = s.events[0];
	const title = live
		? "Shift overview"
		: followup
			? "Morning report · Replay"
			: "Morning report";
	const checked =
		followup?.operation === "head_recheck" &&
		followup.result === "verified" &&
		followup.evidence.ci === "passed" &&
		followup.evidence.revision &&
		followup.evidence.revision === s.latest("repository")?.evidence.revision &&
		Date.parse(followup.at) > Date.parse(s.last?.at ?? "");
	const attention =
		checked &&
		s.latest("ci")?.result === "pending" &&
		s.unresolved.length === 0 &&
		!s.repeats &&
		!s.prs.length &&
		s.latest("pending_reviews")?.evidence.count === 0 &&
		s.issues?.evidence.total === 0 &&
		s.gate === "OK"
			? "No open reviews or holds. CI was pending during the shift and passed on the same revision in a separate check."
			: s.attention;
	const laterCheck = checked
		? `CI rechecked at ${followup.at} · ${String(followup.evidence.revision).slice(0, 12)} · passed`
		: "";
	const checks = s.find("tests", "passed").length;
	const resume = s.find("resume", "recovered").length;
	const checkpoint = s.latest("checkpoint");
	const mode = start?.evidence.mode ?? "No shift";
	const count = s.issues?.evidence.total ?? "—";
	const facts = [
		["Unique completed scans", s.completed],
		["Repeated scan IDs", s.repeats],
		["Main gate", s.gate],
		["Last PR gate", s.latest("pr_gate")?.result ?? "unavailable"],
		[
			"Last candidate gate",
			s.latest("candidate_gate")?.result ?? "unavailable",
		],
		["Tirion dispatches", s.find("tirion", "started").length],
		["Passed test suites", checks],
		["Checkpoint saves", s.find("checkpoint").length],
		["Resumptions", resume],
		["Successful consultations", s.find("consult", "completed").length],
		["Failed consultations", s.find("consult", "failed").length],
		["Scheduled handoffs", s.find("pause", "handoff").length],
		["Unresolved alerts", s.unresolved.length],
		["CI at last scan", s.latest("ci")?.result ?? "unavailable"],
		[
			"Reviews awaiting humans",
			s.latest("pending_reviews")?.evidence.count ?? "—",
		],
		["Review links", s.prs.length],
		["Holds and failures", s.holds.length],
	];
	const summary = `${s.completed} unique scans · ${s.scanned} repository reads · ${s.verified.length} gate-verified candidates · ${s.prs.length} pull requests recorded`;
	const stamp = `${start?.at ?? "No start recorded"} → ${s.last?.at ?? "Awaiting events"}`;
	const items = [...s.events]
		.reverse()
		.filter((e) => e.operation !== "heartbeat");
	const activity = (e: EventRow) =>
		`<div class="event"><time>${time(e.at)}</time><div><div class="split"><b>${esc(e.agent)} · ${esc(pretty(e.operation))}</b>${badge(e.result)}</div><small>${esc(e.task)} · ${Object.entries(
			e.evidence,
		)
			.map(([key, value]) => `${esc(key)} ${link(value)}`)
			.join(" · ")}</small></div></div>`;
	const cards = [
		["Active time", duration(s.runtime), "Recorded uptime"],
		["Open findings", count, "Latest SonarQube scan"],
		...(mode === "observe"
			? [
					["Unique scans", s.completed, "Completed task IDs"],
					[
						"Consultations",
						s.find("consult", "completed").length,
						"Successful Omega calls",
					],
				]
			: [
					["Verified fixes", s.verified.length, "On candidate branches"],
					["Pull requests", s.prs.length, "Human review only"],
				]),
	];
	const gates = s.events.filter((e) => e.operation === "main_gate");
	const lastGate = gates.at(-1);
	const firstOk = gates.find((e) => e.result === "OK");
	const firstGate = gates[0];
	const gateTrail =
		firstGate && lastGate
			? `<section><h2>Main branch history</h2><div class="fact split">First check ${badge(firstGate.result)}</div>
 ${firstOk ? `<div class="fact split">First pass <code>${time(firstOk.at)} UTC</code></div>` : ""}
 <div class="fact split">Latest check ${badge(lastGate.result)}</div>
 <div class="fact split">Passing checks <code>${gates.filter((e) => e.result === "OK").length} / ${gates.length}</code></div>
 <small>Latest revision · ${esc(String(lastGate.evidence.revision ?? "unknown").slice(0, 12))}</small></section>`
			: "";
	const next = s.prs
		.map(
			(e) =>
				`<div class="fact">${link(e.evidence.url)} · ${esc(e.result)}</div>`,
		)
		.join("");
	const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${live ? '<meta http-equiv="refresh" content="15">' : ""}<title>${title} · RepoNightwatch</title><style>${css}</style>
 <main><header><div class="brand"><i class="logo"></i>RepoNightwatch</div><nav><a href="#team">Team</a><a href="#timeline">Timeline</a>${live ? '<a href="/morning-report.html">Morning report</a>' : ""}<a href="${repoUrl}">GitHub</a></nav></header>
 <div class="banner"><span class="label ok">${esc(mode)} / ${esc(start?.evidence.branch ?? "—")} / ${esc(s.status)}</span><h1>${title}</h1><p>${summary}</p><small>${esc(stamp.replaceAll(/(\d)T(\d)/g, "$1 $2").replaceAll(/\.\d{3}Z/g, " UTC"))}</small></div>
 <div class="row">${cards.map(([label, value, detail]) => `<article><div class="label">${label}</div><div class="num">${esc(value)}</div><small>${detail}</small></article>`).join("")}</div>
 ${scanHistory(s.events)}<div class="columns"><div><section id="team"><h2>Agent team</h2><div class="crew">${roles
		.map((role, i) => {
			const e = s.events.findLast((r) => r.agent === role);
			return `<article>${badge(e?.result ?? "waiting")}<strong>${titles[i]}</strong><small>${details[i]}</small><small>${e ? `${time(e.at)} UTC` : "No activity"}</small></article>`;
		})
		.join("")}</div></section>
 ${gateTrail}<section id="timeline"><div class="split"><h2>Activity timeline</h2><small>UTC · latest first</small></div>${items.slice(0, 12).map(activity).join("") || "<p>No recorded activity.</p>"}${items.length > 12 ? `<details><summary>${items.length - 12} earlier events</summary>${items.slice(12).map(activity).join("")}</details>` : ""}</section></div>
 <aside><section><h2>Human attention</h2><small>${s.unresolved.length} unresolved · ${s.holds.length - s.unresolved.length} superseded</small><div class="note">${esc(attention)}</div><small>${esc(laterCheck)}</small>${next || "<p>No pull requests recorded.</p>"}<details><summary>Alert history (${s.holds.length})</summary>${s.holds.map(activity).join("")}</details></section>
 <section><h2>Verification &amp; recovery</h2>${facts.map(([k, v]) => `<div class="fact split"><span>${k}</span>${badge(String(v))}</div>`).join("")}<small>Last checkpoint · ${esc(checkpoint?.at ?? "none")}</small></section>
 <section><h2>Latest task</h2><code>${esc(items.find((e) => e.agent !== "omega")?.task ?? "—")}</code><p>${esc(items.find((e) => e.agent !== "omega")?.operation ?? "No events")}</p><small>Shift · ${esc(s.id ?? "—")}</small></section></aside></div>
 <footer>RepoNightwatch / UTC · ${live ? "Refreshes every 15 seconds" : "Snapshot from the event ledger"} · Missing checks never count as passes. Verified fixes still require review.</footer></main></html>`;
	const md = (v: unknown) =>
		String(v)
			.replaceAll(/[\r\n]/g, " ")
			.replaceAll(/[<>\\*_\x60[\]]/g, "\\$&");
	const bullets = (events: EventRow[]) =>
		events
			.map(
				(e) =>
					"- " +
					md(
						[
							e.at,
							e.task,
							e.agent,
							e.operation,
							e.result,
							...Object.entries(e.evidence).map(([k, v]) => `${k}=${v}`),
						].join(" · "),
					),
			)
			.join("\n") || "None recorded.";
	const markdown = `${[
		"# RepoNightwatch · Morning report",
		md(stamp),
		`${md(mode)} · ${md(s.status)} · Active ${duration(s.runtime)}`,
		summary,
		"## Verification",
		facts.map(([k, v]) => `- ${k} · ${md(v)}`).join("\n") +
			"\n- Latest unresolved findings · " +
			md(count),
		"## Findings, candidates and reviews",
		bullets(
			s.events.filter((e) =>
				[
					"selected",
					"candidate",
					"candidate_gate",
					"pull_request",
					"tests",
					"main_gate",
					"pr_gate",
					"finding",
				].includes(e.operation),
			),
		),
		"## Interruptions, holds and failed work",
		bullets(
			s.events.filter(
				(e) =>
					s.holds.includes(e) ||
					e.operation === "resume" ||
					e.operation === "pause",
			),
		),
		"## Next step",
		md(attention),
		md(laterCheck),
		"Only a human can merge a candidate. All times are UTC.",
	].join("\n\n")}\n`;
	return { html, markdown };
}
export function writeReport(
	dir: string,
	rows: EventRow[],
	followup?: EventRow,
) {
	const { html, markdown } = report(rows, false, followup);
	mkdirSync(dir, { recursive: true });
	for (const [file, body] of [
		["morning-report.html", html],
		["morning-report.md", markdown],
	]) {
		const target = join(dir, file);
		writeFileSync(`${target}.new`, body, { mode: 0o600, flush: true });
		renameSync(`${target}.new`, target);
	}
}
