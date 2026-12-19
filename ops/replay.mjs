// Read-only replay of the archived run. No credentials, inference, or remote calls.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readEvents } from "../src/ledger.ts";
import { roles } from "../src/workflow.ts";
import { duration, summarize, writeReport } from "../src/report.ts";

const dir = process.argv[2] ?? "runs";
const digest = (data) => createHash("sha256").update(data).digest("hex");
const bytes = readFileSync(join(dir, "events.jsonl"));
const finalHash =
	"df16fbf458b4fedcfe4b021b679298277b8a652cd38a553290ac7a73905ddae1";
const midHash =
	"e7b607e70cba76ac3b444dc61a3910767bd4f6e6544d3425ef53a6a58c34613b";
assert.equal(digest(bytes), finalHash, "Journal differs from run 50341735446");
const rows = readEvents(dir);
const s = summarize(rows);
assert.equal(rows.length, s.events.length);
const lines = bytes.toString().split("\n");
const handoff = rows.findIndex(
	(r) => r.operation === "pause" && r.result === "handoff",
);
assert.ok(handoff > 0);
assert.equal(digest(lines.slice(0, handoff + 1).join("\n") + "\n"), midHash);
const log = rows.map(
	(r) =>
		[
			r.at,
			r.shift,
			r.task,
			r.agent,
			r.operation,
			r.result,
			JSON.stringify(r.evidence),
		].join(" ") + "\n",
);
assert.equal(
	readFileSync(join(dir, "night-shift.log"), "utf8"),
	log.join(""),
	"Run log mismatch",
);
assert.equal(
	readFileSync(join(dir, "recovery.log"), "utf8"),
	log.filter((_, i) => rows[i].operation === "resume").join(""),
);
const first = rows[0],
	end = rows.at(-1);
assert.equal(first.evidence.mode, "observe");
assert.equal(end.result, "finished");
assert.equal(end.evidence.dispatches, 0);
assert.equal(s.find("pause", "handoff").length, 1);
assert.equal(s.find("resume", "recovered").length, 1);
assert.equal(rows[handoff + 1].result, "recovered");
assert.equal(
	rows[handoff].evidence.activeMs,
	rows[handoff + 1].evidence.activeMs,
);
assert.equal(s.repeats, 0);
const reviews = s.find("consult", "completed");
const agents = new Map(roles.map((role) => [role, 0]));
for (const event of reviews) {
	assert.ok(agents.has(event.agent));
	assert.ok(event.evidence.run);
	agents.set(event.agent, agents.get(event.agent) + 1);
}
assert.equal(new Set(reviews.map((e) => e.evidence.run)).size, reviews.length);
const step = rows.map(
	(row, i) => row.evidence.activeMs - (rows[i - 1]?.evidence.activeMs ?? 0),
);
assert.ok(step.every((d) => d >= 0 && d <= 90000));
assert.ok(
	s.runtime >= 21600000 &&
		Date.parse(end.at) - Date.parse(first.at) >= s.runtime - 2000,
);
for (const row of s.find("scan", "completed")) {
	const visited = new Set(
		rows.filter((e) => e.task === row.task).map((e) => e.agent),
	);
	assert.ok(roles.every((role) => visited.has(role)));
}
console.log("RepoNightwatch   /   GitHub Actions 50341735446");
console.log("Ledger matches both job digests and both text logs.");
console.log(first.at, "to", end.at);
console.log(
	"Active time",
	duration(s.runtime),
	"(" + s.runtime + " ms)   |   Longest increment",
	Math.max(...step),
	"ms",
);
console.log("Handoff", rows[handoff].at, "  Resumed", rows[handoff + 1].at);
console.log(
	s.completed,
	"unique scans  | ",
	s.repeats,
	"duplicates  | ",
	end.evidence.dispatches,
	"dispatches",
);
console.log(
	reviews.length,
	"successful consultations  | ",
	s.find("consult", "failed").length,
	"failed",
);
console.log([...agents].map(([name, n]) => name + " " + n).join(" / "));
console.log(
	"Historical alerts",
	s.holds.length,
	" |  Unresolved",
	s.unresolved.length,
);
console.log(
	"Last observed gates   main",
	s.gate,
	"  PR",
	s.latest("pr_gate")?.result,
);
let followup;
if (process.argv[3]) {
	const follow = process.argv[3];
	assert.equal(
		digest(readFileSync(join(follow, "events.jsonl"))),
		"98c70018adb98f4d9a3bcfef7b94f41aa6274238224a3ed23e6eb977454eb5b3",
		"Unexpected follow-up journal",
	);
	const check = summarize(readEvents(follow));
	followup = check.latest("head_recheck");
	assert.ok(
		followup &&
			check.completed === 1 &&
			followup.evidence.revision === s.latest("repository").evidence.revision,
	);
	console.log(
		"CI pending during shift. Separate recheck:",
		followup.evidence.ci,
		followup.at,
	);
} else console.log(s.attention);
writeReport("reports/replay", rows, followup);
