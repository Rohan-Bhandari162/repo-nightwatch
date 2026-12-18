// Opt-in, offline integration test on this repository. No GitHub or SonarQube access.
// A local Biome suggestion is a development test case only.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	readFileSync,
	writeFileSync,
	appendFileSync,
	existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { runShiftFlow } from "../src/workflow.ts";
import { dispatch } from "../src/worker.ts";

const run = (command, args, cwd = process.cwd()) =>
	execFileSync(command, args, {
		cwd,
		encoding: "utf8",
		timeout: 120000,
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
const git = (args, dir) => run("git", args, dir);
const target = "src/workflow.ts";
const before = '"{{nodes." + roles[index - 1] + ".content.packet}}"';
const after = "`{{nodes.$" + "{roles[index - 1]}.content.packet}}`";
const rule = "lint/style/useTemplate";
const digest = (text) => createHash("sha256").update(text).digest("hex");
const lint = (cwd) =>
	JSON.parse(
		run(
			resolve("node_modules/.bin/biome"),
			["lint", "--reporter=json", target],
			cwd,
		),
	).diagnostics;
assert.equal(
	JSON.parse(readFileSync("package.json", "utf8")).name,
	"repo-nightwatch",
);
assert.equal(
	process.env.TIRION_OFFLINE,
	"1",
	"This opt-in test is for local models only.",
);
assert.ok(process.env.TIRION_HOME, "Use a dedicated local Tirion home");
const base = git(["rev-parse", "HEAD"]);
const source = git(["show", `${base}:${target}`]);
const task = digest([base, rule, target].join("|")).slice(0, 16);
const session = `rnw-${task}-1`;
const folder = resolve(".worktrees", task);
const receipts = resolve("runs", "local-integration", task);
if (existsSync(receipts) || existsSync(folder))
	throw new Error(
		"Task already started. Inspect the prior receipt before any retry.",
	);
mkdirSync(receipts, { recursive: true, mode: 0o700 });
const event = (role, operation, result, facts = {}) => {
	const record = {
		at: new Date().toISOString(),
		scope: "local integration",
		task,
		role,
		operation,
		result,
		...facts,
	};
	appendFileSync(
		join(receipts, "events.jsonl"),
		`${JSON.stringify(record)}\n`,
		{ flush: true },
	);
	console.log(JSON.stringify(record));
};
const handlers = {
	scout() {
		const match = lint(process.cwd()).find(
			(item) => item.category === rule && item.location.path === target,
		);
		assert.ok(match, "No eligible diagnostic. Stop without manufacturing one.");
		event("scout", "biome.lint", "found", {
			rule,
			target,
			base,
			line: match.location.start.line,
		});
		return { task, rule, target, base };
	},
	planner(packet) {
		assert.equal(packet.rule, rule);
		assert.equal(packet.target, target);
		assert.equal(source.split(before).length, 2);
		assert.equal(git(["diff", "HEAD", "--", target]), "");
		event("planner", "limit patch to one exact expression", "allowed");
		return { ...packet, allowed: true };
	},
	async fixer(packet) {
		assert.equal(packet.allowed, true);
		const branch = `nightwatch/local-${task}`;
		event("fixer", "worktree intent", "started", { branch });
		git(["worktree", "add", "-b", branch, folder, base]);
		assert.equal(git(["rev-parse", "HEAD"], folder), base);
		event("fixer", "worktree", "created", { branch });
		const brief = [
			"Fix the Biome useTemplate diagnostic. Call apply_patch once with these exact JSON arguments:",
			JSON.stringify({
				operations: [
					{ kind: "search_replace", path: target, search: before, replace: after },
				],
			}),
			"Use exactly the four operation fields shown. No extra fields.",
			"Change no other characters. When the edit succeeds, answer only DONE. No additional operations.",
		].join("\n");
		event("fixer", "omega dispatch to tirion", "started", { session });
		try {
			const r = await dispatch(folder, brief, session, {
				PATH: process.env.PATH,
				TIRION_OFFLINE: "1",
				TIRION_HOME: process.env.TIRION_HOME,
			});
			event("fixer", "tirion result", "completed", {
				sessionId: r.sessionId,
				durationMs: r.durationMs,
			});
			return { ...packet, sessionId: r.sessionId };
		} catch (error) {
			event("fixer", "tirion result", "unverified", {
				changed: git(["status", "--porcelain"], folder) !== "",
			});
			throw error;
		}
	},
	verifier(packet) {
		assert.ok(packet.sessionId);
		assert.equal(git(["rev-parse", "HEAD"], folder), base);
		assert.equal(
			git(["status", "--porcelain", "--untracked-files=all"], folder),
			`M ${target}`,
		);
		const actual = readFileSync(join(folder, target), "utf8");
		assert.equal(actual, `${source.replace(before, after)}\n`);
		assert.ok(
			!lint(folder).some(
				(item) => item.category === rule || item.severity === "error",
			),
		);
		event("verifier", "exact diff and local Biome check", "passed", {
			sha256: digest(actual),
		});
		return { ...packet, localCheck: true };
	},
	publisher(packet) {
		assert.equal(packet.localCheck, true);
		event("publisher", "remote write", "blocked", {
			reason: "Local test only. No cloud analysis.",
		});
		return { ...packet, published: false };
	},
	reporter(packet) {
		event("reporter", "local verification", "recorded", {
			published: packet.published,
		});
		return packet;
	},
};
const result = await runShiftFlow(
	JSON.stringify({ task }),
	async (role, data) => {
		const packet = JSON.parse(data);
		assert.equal(packet.task, task);
		return JSON.stringify(await handlers[role](packet));
	},
	(cp) => {
		writeFileSync(join(receipts, `${cp.id}.json`), JSON.stringify(cp), {
			flush: true,
			mode: 0o600,
		});
		event("omega", "checkpoint", cp.phase, {
			step: cp.superstep,
			next: cp.nextNodeIds,
		});
	},
	{
		store: new FileOmegaDurableTaskJournalStore(join(receipts, "tools.jsonl")),
		runId: task,
	},
);
event("omega", "test outcome", result.status, { runId: result.id });
if (result.status !== "succeeded") process.exitCode = 1;
