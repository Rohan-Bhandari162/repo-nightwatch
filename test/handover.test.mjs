import { test } from "node:test";
import assert from "node:assert/strict";
import { client, configuration, repoUrl } from "../src/cloud.ts";
import { summarize, report } from "../src/report.ts";
const sha = "a".repeat(40);
const watcher = {
	id: 55,
	name: "begin",
	app: { slug: "github-actions" },
	head_sha: sha,
	status: "in_progress",
	conclusion: null,
	details_url: repoUrl + "/actions/runs/123/job/55",
};
const success = { status: "completed", conclusion: "success" };
async function check(
	list,
	mode = "observe",
	status = { state: "pending", total_count: 0 },
	count = list.length,
) {
	const api = client(
		{ ...configuration({}), mode },
		async (url) =>
			Response.json(
				url.pathname.endsWith("/status")
					? status
					: { total_count: count, check_runs: list },
			),
		{
			GITHUB_ACTIONS: "true",
			GITHUB_RUN_ID: "123",
			GITHUB_JOB: "begin",
			GITHUB_SHA: sha,
		},
	);
	return api.checks(sha);
}

test("observer never supplies its own success or masks another running check", async () => {
	assert.equal(await check([watcher, success]), "passed");
	assert.equal(await check([watcher]), "absent");
	assert.equal(
		await check([watcher, success, { ...watcher, id: 56, name: "verify" }]),
		"pending",
	);
	assert.equal(await check([watcher, success], "repair"), "pending");
	assert.equal(
		await check([watcher, success], "observe", {
			state: "pending",
			total_count: 1,
		}),
		"pending",
	);
	assert.equal(
		await check([watcher, success], "observe", undefined, 101),
		"unknown",
	);
});
test("observe mode keeps failures, foreign checks and ambiguous identities", async () => {
	for (const override of [
		{ app: { slug: "other" } },
		{ details_url: watcher.details_url + "1" },
		{ head_sha: "b".repeat(40) },
		{ name: "finish" },
	]) {
		assert.equal(
			await check([{ ...watcher, ...override }, success]),
			"pending",
		);
	}
	assert.equal(
		await check([
			{ ...watcher, status: "completed", conclusion: "failure" },
			success,
		]),
		"failed",
	);
	assert.equal(
		await check([watcher, { status: "completed", conclusion: "failure" }]),
		"failed",
	);
});
function row(operation, result, evidence = {}, task = "a") {
	return {
		shift: "shift",
		agent: "scout",
		at: "2026-12-18T17:00:00Z",
		operation,
		result,
		evidence,
		task,
	};
}
const main = "https://sonarcloud.io/dashboard?id=project&branch=main";
const hold = row("quality_gate", "hold", { url: main, reason: "Review main" });
const ok = row("main_gate", "OK", { url: main });
test("resolved gate holds stay in history and leave active attention", () => {
	const rows = [hold, hold, ok, row("ci", "pending")];
	const s = summarize(rows);
	assert.equal(s.holds.length, 2);
	assert.equal(s.unresolved.length, 0);
	assert.match(s.attention, /pending/i);
	assert.match(report(rows).markdown, /Review main/);
});
test("resolution is scoped, chronological and conservative", () => {
	for (const rows of [
		[ok, hold],
		[hold, row("pr_gate", "OK", { url: main + "&pullRequest=1" })],
		[hold, row("main_gate", "NONE", { url: main })],
		[hold, row("main_gate", "OK")],
		[hold, row("candidate_gate", "passed", { url: main })],
	]) {
		assert.equal(summarize(rows).attention, "Review main");
	}
	assert.equal(
		summarize([hold, row("scan", "failed"), ok]).unresolved.length,
		1,
	);
});
test("coverage counts distinct scans, reports repeats, and separates calls from scans", () => {
	const rows = [
		row("scan", "completed"),
		row("scan", "completed"),
		row("scan", "completed", {}, "b"),
		row("consult", "completed"),
		row("consult", "failed"),
	];
	const s = summarize(rows);
	assert.equal(s.completed, 2);
	assert.equal(s.repeats, 1);
	assert.match(report(rows).markdown, /Failed consultations · 1/);
	assert.match(report(rows).html, /Repeated scan IDs/);
});
test("scan history ties calls and alerts to completed tasks and escapes labels", () => {
	const rows = [
		row("consult", "completed"),
		hold,
		row("scan", "completed"),
		row("scan", "completed", {}, '"><script>'),
		row("scan", "hold", {}, "other"),
	];
	const html = report(rows).html;
	assert.equal(html.match(/<details class="scan /g)?.length, 2);
	assert.ok(!html.includes("<script>"));
	assert.match(html, /1 call · 1 alert/);
	assert.match(html, /0 calls · 0 alerts/);
});

test("only a separate, later, verified CI read of the same SHA may annotate pending CI", () => {
	const rows = [
		row("repository", "read", { revision: sha }),
		ok,
		row("ci", "pending"),
		row("pending_reviews", "read", { count: 0 }),
		row("findings", "read", { total: 0 }),
	];
	const later = {
		...row("head_recheck", "verified", { revision: sha, ci: "passed" }),
		at: "2026-12-19T04:00:00Z",
	};
	const view = report(rows, false, later);
	assert.match(view.markdown, /passed on the same revision/);
	assert.match(view.html, /CI rechecked/);
	assert.match(view.markdown, /CI at last scan · pending/);
	for (const change of [
		{ at: rows[0].at },
		{ operation: "ci" },
		{ result: "failed" },
		{ evidence: { revision: "b".repeat(40), ci: "passed" } },
		{ evidence: { revision: sha, ci: "failed" } },
	]) {
		assert.doesNotMatch(
			report(rows, false, { ...later, ...change }).html,
			/CI rechecked/,
		);
	}
	assert.doesNotMatch(
		report([...rows, hold], false, later).html,
		/No open reviews or holds/,
	);
	assert.equal(summarize(rows).latest("ci").result, "pending");
});
test("a successful gate cannot clear a failed operation or unrelated URL", () => {
	const failed = { ...hold, result: "failed" };
	const unrelated = { ...hold, evidence: { url: main + "2" } };
	const missing = { ...hold, evidence: {} };
	assert.deepEqual(
		summarize([failed, unrelated, missing, hold, ok]).unresolved,
		[failed, unrelated, missing],
	);
});
