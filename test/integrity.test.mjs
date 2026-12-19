import { test } from "node:test";
import assert from "node:assert/strict";
import {
	mkdtempSync,
	rmSync,
	readFileSync,
	writeFileSync,
	existsSync,
	truncateSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { spawnSync } from "node:child_process";
import { client, configuration } from "../src/cloud.ts";
import {
	saveCheckpoint,
	supervise,
	allowsRepair,
	gateDecision,
} from "../src/shift.ts";
import { readEvents, restoreTextLogs } from "../src/ledger.ts";
import {
	revalidateFinding,
	approvalFor,
	proposal,
	taskKey,
	digest,
} from "../src/repair.ts";
import { summarize, report } from "../src/report.ts";
const cfg = configuration({ SONAR_PROJECT_KEY: "lab" });
const sha = "5".repeat(40);
const cloud = {
	head: async () => sha,
	checks: async () => "passed",
	reviews: async () => [],
	scan: async () => ({ id: "a", gate: "OK", findings: [] }),
	dashboard: () => "https://sonarcloud.io/dashboard",
};
const plan = {
	rule: "typescript:S7772",
	path: "src/label.ts",
	key: "local",
	severity: "MINOR",
	line: 1,
};
const issue = {
	...plan,
	component: "lab:src/label.ts",
	type: "CODE_SMELL",
	status: "OPEN",
};
const approval = "a".repeat(64);
async function observed(t) {
	const root = mkdtempSync(join(tmpdir(), "shift-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const state = await supervise({ cfg, cloud, root, action: "once" });
	assert.equal(state.errors, 0);
	const dir = join(root, "runs");
	return { root, state, dir, file: join(dir, "checkpoints/state.json") };
}
test("corrupt checkpoint is refused before any new observation", async (t) => {
	const { root, dir, file } = await observed(t);
	const state = JSON.parse(readFileSync(file));
	state.closed = false;
	state.scans = 99;
	writeFileSync(file, JSON.stringify(state));
	const n = readEvents(dir).length;
	await assert.rejects(
		supervise({ root, cfg, cloud, action: "resume" }),
		/Unverified checkpoint/,
	);
	assert.equal(readEvents(dir).length, n);
});
for (const existing of [false, true]) {
	test(
		"scan receipt recovery across append boundary, already written = " +
			existing,
		async (t) => {
			const { root, dir, state, file } = await observed(t);
			const rows = readEvents(dir);
			const i = rows.findIndex((e) => e.operation === "scan");
			assert.ok(i > 0);
			const e = rows[i];
			state.closed = false;
			state.pendingScan = {
				task: e.task,
				round: e.evidence.round,
				result: e.result,
				evidence: e.evidence,
			};
			saveCheckpoint(file, state);
			for (const name of ["night-shift.log", "events.jsonl"]) {
				const p = join(dir, name);
				writeFileSync(
					p,
					readFileSync(p, "utf8")
						.split("\n")
						.slice(0, i + Number(existing))
						.join("\n") + "\n",
				);
			}
			const opts = {
				root,
				cfg,
				cloud,
				action: "resume",
				signal: AbortSignal.abort(),
			};
			for (let replay = 0; replay < 2; replay++) {
				const next = await supervise(opts);
				assert.equal(next.scans, 1);
				assert.equal(next.pendingScan, undefined);
				assert.equal(
					readEvents(dir).filter((r) => r.operation === "scan").length,
					1,
				);
				assert.equal(summarize(readEvents(dir)).repeats, 0);
			}
		},
	);
}
test("derived log restores a torn suffix and refuses conflicting history", async (t) => {
	const { dir } = await observed(t);
	const f = join(dir, "night-shift.log");
	const orig = readFileSync(f);
	truncateSync(f, statSync(f).size - 8);
	restoreTextLogs(dir);
	assert.deepEqual(readFileSync(f), orig);
	writeFileSync(f, "changed");
	assert.throws(() => restoreTextLogs(dir), /Conflicting/);
	assert.equal(readFileSync(f, "utf8"), "changed");
});
test("dashboard separates waiting task from successive scan identities", async (t) => {
	const { dir } = await observed(t);
	const rows = readEvents(dir),
		r = rows.find((x) => x.operation === "scan");
	const s = summarize([
		...rows,
		{ ...r, evidence: { ...r.evidence, round: "second" } },
	]);
	assert.equal(s.completed, 2);
	assert.equal(s.repeats, 0);
	assert.match(
		report(rows).html,
		/CI passed · Eligible 0 · Revision 555555555555/,
	);
});
test("policy ignores comments, template strings, high severity and missing CI", () => {
	const code = 'import { basename } from "path";';
	for (const prefix of ["/*", "const x = `"])
		assert.throws(
			() =>
				proposal(
					prefix + "\n" + code + "\n" + (prefix === "/*" ? "*/" : "`;"),
					{ ...plan, line: 2 },
				),
			/top-level/,
		);
	assert.throws(() => proposal(code, { ...plan, severity: "MAJOR" }));
	assert.equal(
		gateDecision("absent", [issue], { ...cfg, mode: "repair" }, {}).length,
		0,
	);
	assert.equal(
		gateDecision("passed", [issue], { ...cfg, mode: "repair" }, {}).length,
		1,
	);
});
test("planner rejects conflicting advice and missing permission", () => {
	for (const a of [
		"",
		undefined,
		"ALLOW but HOLD",
		"ALLOW unsafe",
		"REJECT",
		"allow",
		"ALLOWED",
	])
		assert.equal(allowsRepair(a), false);
	assert.equal(allowsRepair("ALLOW one import"), true);
});
test("approval binds repository plan, tested bytes and exact base", () => {
	const id = taskKey(plan.key);
	const t = {
		plan,
		id,
		branch: "nightwatch/" + id,
		base: sha,
		tests: digest("tested"),
	};
	for (const change of [
		{ tests: digest("other") },
		{ base: "b".repeat(40) },
		{ plan: { ...plan, path: "src/different.ts" } },
	])
		assert.notEqual(approvalFor(t), approvalFor({ ...t, ...change }));
	assert.throws(() => approvalFor({ ...t, branch: "main" }));
});
test("unapproved writes and unrelated routes never reach transport", async () => {
	let sent = 0;
	const api = client(
		{ ...cfg, mode: "repair" },
		async () => {
			sent++;
			return Response.json({});
		},
		{ NIGHTWATCH_APPROVED_PATCH: approval },
	);
	for (const [path, method, key] of [
		["/pulls", "POST"],
		["/git/refs", "POST", "b".repeat(64)],
		["/contents/src/worker.ts", "PUT", approval],
		["/pulls/1/merge", "PUT", approval],
	]) {
		await assert.rejects(
			api.git(path, {}, method, {}, key),
			/Human patch approval/,
		);
	}
	assert.equal(sent, 0);
});
test("writes never retry after a timeout, using local transport only", async () => {
	let sent = 0;
	const api = client(
		{ ...cfg, mode: "repair" },
		async (_u, opt) => {
			sent++;
			await wait(100, null, { signal: opt.signal });
			return Response.json({});
		},
		{ NIGHTWATCH_APPROVED_PATCH: approval },
		{ timeoutMs: 5, backoffMs: 1 },
	);
	await assert.rejects(
		api.git("/pulls", {}, "POST", {}, approval),
		(e) => e.status === 0,
	);
	assert.equal(sent, 1);
});
test("transient GET timeout and 503 retry before succeeding", async () => {
	let sent = 0;
	const api = client(
		cfg,
		async (_u, opt) => {
			sent++;
			if (sent === 1) await wait(100, null, { signal: opt.signal });
			if (sent === 2) return Response.json({}, { status: 503 });
			return Response.json({ sha });
		},
		{},
		{ timeoutMs: 5, backoffMs: 1 },
	);
	assert.equal(await api.head("main"), sha);
	assert.equal(sent, 3);
});
test("permanent GET failure stops at three attempts", async () => {
	let sent = 0;
	const api = client(
		cfg,
		async () => {
			sent++;
			return Response.json({}, { status: 502 });
		},
		{},
		{ timeoutMs: 1000, backoffMs: 1 },
	);
	await assert.rejects(api.head("main"), (e) => e.status === 502);
	assert.equal(sent, 3);
});
test("duplicate, empty or changing pages cannot establish issue coverage", async () => {
	for (const mode of ["duplicate", "empty", "change"]) {
		let n = 0;
		const api = client(
			cfg,
			async (u) => {
				if (u.pathname.includes("analyses"))
					return Response.json({ analyses: [{ key: "run", revision: sha }] });
				if (u.pathname.includes("qualitygates"))
					return Response.json({ projectStatus: { status: "OK" } });
				n++;
				return Response.json({
					issues: mode === "empty" ? [] : [issue],
					paging: { total: mode === "change" && n === 2 ? 3 : 2 },
				});
			},
			{},
		);
		await assert.rejects(
			api.scan("main", sha),
			/Duplicate issue|Inconsistent issue/,
		);
	}
});
test("a full review page cannot imply zero outstanding work", async () => {
	const api = client(cfg, async () => Response.json(Array(100).fill({})), {});
	await assert.rejects(api.reviews(), /Incomplete review/);
});
test("end-to-end repair lab exports only one patch", {
	timeout: 90000,
}, (t) => {
	const root = mkdtempSync(join(tmpdir(), "lab-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const run = spawnSync(
		process.execPath,
		[join(process.cwd(), "ops/repair-lab.mjs")],
		{
			cwd: root,
			timeout: 80000,
			encoding: "utf8",
			env: { PATH: process.env.PATH },
		},
	);
	assert.equal(run.status, 0, run.stderr);
	const folder = /^Evidence (.+)$/m.exec(run.stdout)[1];
	assert.match(
		readFileSync(join(folder, "success/review.patch"), "utf8"),
		/node:path/,
	);
	for (const kind of ["extra-edit", "regression"])
		assert.ok(!existsSync(join(folder, kind, "review.patch")));
	assert.ok(!existsSync(join(folder, "extra-edit/after.tap")));
	assert.match(
		readFileSync(join(folder, "regression/after.tap"), "utf8"),
		/^not ok 2/m,
	);
});
test("closed or moved finding and stale CI invalidate earlier approval", async () => {
	const t = { base: sha, plan };
	const api = {
		...cloud,
		scan: async () => ({ revision: sha, findings: [issue] }),
	};
	await revalidateFinding(api, t, "lab");
	for (const change of [
		{ head: async () => "a".repeat(40) },
		{ checks: async () => "failed" },
		{ scan: async () => ({ revision: sha, findings: [] }) },
		{
			scan: async () => ({ revision: sha, findings: [{ ...issue, line: 2 }] }),
		},
	])
		await assert.rejects(
			revalidateFinding({ ...api, ...change }, t, "lab"),
			/changed/,
		);
});
test("approval holds clear only for the same task and reviewed digest", () => {
	const hold = {
		shift: "s",
		task: "t",
		operation: "approval",
		result: "hold",
		evidence: { approval },
	};
	const pass = { ...hold, result: "verified" };
	for (const e of [
		{ ...pass, task: "other" },
		{ ...pass, evidence: { approval: "other" } },
	])
		assert.equal(summarize([hold, e]).unresolved.length, 1);
	assert.equal(summarize([hold, pass]).unresolved.length, 0);
});
