import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readEvents } from "../src/ledger.ts";
import { roles } from "../src/workflow.ts";

const phase = process.argv[2];
assert.ok(["start", "resume"].includes(phase));
const final = phase === "resume";
const state = JSON.parse(readFileSync("runs/checkpoints/state.json", "utf8"));
const rows = readEvents("runs");
assert.equal(state.cfg.mode, "observe");
assert.equal(state.cfg.branch, "feat/nightwatch");
assert.equal(state.cfg.hours, 6);
assert.equal(state.calls, 0);
assert.equal(state.closed, final);
assert.equal(rows[0].result, "started");
assert.equal(rows.at(-1).result, final ? "finished" : "handoff");
assert.equal(rows.at(-1).evidence.activeMs, state.activeMs);
assert.ok(state.activeMs >= (final ? 6 : 3) * 3600000);
assert.ok(
	Date.parse(rows.at(-1).at) - Date.parse(rows[0].at) + 2000 >= state.activeMs,
);
let prev = 0;
const tasks = new Map();
for (const row of rows) {
	assert.equal(row.shift, state.id);
	const delta = row.evidence.activeMs - prev;
	assert.ok(delta >= 0 && delta <= 90000, "Discontinuous active time");
	prev = row.evidence.activeMs;
	if (!tasks.has(row.task)) tasks.set(row.task, new Set());
	tasks.get(row.task).add(row.agent);
}
const count = (op, result) =>
	rows.filter((e) => e.operation === op && e.result === result).length;
const scans = rows.filter(
	(e) => e.operation === "scan" && e.result === "completed",
);
assert.equal(count("pause", "handoff"), 1);
assert.equal(count("resume", "recovered"), final ? 1 : 0);
assert.ok(scans.length >= (final ? 24 : 12));
assert.equal(new Set(scans.map((e) => e.task)).size, scans.length);
for (const row of scans) {
	assert.ok(roles.every((role) => tasks.get(row.task).has(role)));
	assert.match(row.evidence.revision, /^[a-f0-9]{40}$/);
}
const summary = {
	shift: state.id,
	activeMs: state.activeMs,
	completed: scans.length,
	held: count("scan", "hold"),
	modelReviews: count("consult", "completed"),
	modelFailures: count("consult", "failed"),
	sha256: createHash("sha256")
		.update(readFileSync("runs/events.jsonl"))
		.digest("hex"),
};
console.log(JSON.stringify(summary));
if (state.cfg.advisory && summary.modelReviews < 6)
	console.warn("Incomplete specialist coverage. Inspect consultation events.");
