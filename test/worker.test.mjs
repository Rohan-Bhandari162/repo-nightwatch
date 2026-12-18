import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { dispatch } from "../src/worker.ts";

const controlled = "rnw-0123456789abcdef-1";
const posix = {
	skip:
		process.platform === "win32" && "process stub uses an executable shebang",
};

function setup(t) {
	const root = mkdtempSync(join(tmpdir(), "nightwatch-worker-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	// The real Omega launcher spawns a test-only subprocess on a private PATH.
	// This source never becomes a production executable.
	writeFileSync(
		join(root, "tirion"),
		`#!/usr/bin/env node
const fs = require('node:fs')
const stdin = fs.readFileSync(0,'utf8')
fs.writeFileSync('received.json',JSON.stringify({
  args:process.argv.slice(2), stdin, inherited: Boolean(process.env.NIGHTWATCH_TEST_ONLY_CANARY)
}))
const mode = fs.existsSync("case.txt") ? fs.readFileSync("case.txt","utf8") : "ok"
const receipt = {
  outcome: { status: mode === 'denied' ? 'permission_fail' : 'completed' },
  permissions: { auto_approved: mode === 'bypass' ? 1 : 0 },
  approval_bypass: mode === 'unsafe',
  sandbox_degraded: mode === 'degraded',
  exit_code: mode === 'inner-failure' ? 1 : 0,
  session_id: mode === 'missing-id' ? '' : 'sess_controlled_test',
  final_text: 'Edited the specified file.'
}
if (mode === 'malformed') console.log('not a receipt')
else console.log(JSON.stringify(receipt))
if (mode === 'failed') process.exitCode = 1
`,
		{ mode: 0o700 },
	);
	return { root, env: { PATH: root + delimiter + process.env.PATH } };
}

test(
	"worker sends the job through stdin and restricts the allowed operations",
	posix,
	async (t) => {
		const { root, env } = setup(t);
		const task = 'treat this as data: $HOME & untrusted "input"';
		const old = process.env.NIGHTWATCH_TEST_ONLY_CANARY;
		process.env.NIGHTWATCH_TEST_ONLY_CANARY = randomUUID();
		t.after(() => {
			if (old === undefined) delete process.env.NIGHTWATCH_TEST_ONLY_CANARY;
			else process.env.NIGHTWATCH_TEST_ONLY_CANARY = old;
		});
		const result = await dispatch(root, task, controlled, env);
		const { args, stdin, inherited } = JSON.parse(
			readFileSync(join(root, "received.json"), "utf8"),
		);
		assert.equal(stdin, task);
		assert.equal(inherited, false);
		assert.ok(!args.includes(task));
		const value = (flag) => args[args.indexOf(flag) + 1];
		assert.equal(value("--prompt-permission-mode"), "fail-on-ask");
		assert.equal(value("--session-id"), controlled);
		assert.equal(value("--access"), "workspace");
		assert.equal(value("--format"), "result-json");
		assert.ok(args.includes("--no-subagents"));
		assert.ok(!args.includes("--allow-network"));
		assert.deepEqual(
			args
				.flatMap((item, i) => (item === "--allow-tool" ? [args[i + 1]] : []))
				.sort(),
			["apply_patch", "read_slice", "write_file"],
		);
		assert.equal(result.sessionId, "sess_controlled_test");
		assert.ok(result.durationMs >= 0);
	},
);

test("rejects session names outside the per-task allocation", async () => {
	for (const name of [
		"../escape",
		"rnw-0123456789abcdef-3",
		"sess_existing",
		"--resume",
		"",
	]) {
		await assert.rejects(
			async () => dispatch(".", "No commands", name, {}),
			/session format/,
		);
	}
});
for (const mode of [
	"denied",
	"inner-failure",
	"bypass",
	"missing-id",
	"failed",
	"malformed",
	"degraded",
	"unsafe",
]) {
	test(`worker rejects ${mode} results`, posix, async (t) => {
		const { root, env } = setup(t);
		writeFileSync(join(root, "case.txt"), mode);
		await assert.rejects(
			() => dispatch(root, "Do not perform real edits", controlled, env),
			mode === "malformed"
				? /Invalid Tirion response/
				: mode === "failed"
					? /run failed/
					: /result invalid/,
		);
		assert.equal(
			JSON.parse(readFileSync(join(root, "received.json"), "utf8")).stdin,
			"Do not perform real edits",
		);
	});
}

test("rejects leaked supervisor variables and empty or oversized repair briefs", async () => {
	await assert.rejects(
		() => dispatch(".", "brief", controlled, { GITHUB_TOKEN: "test" }),
		/environment/,
	);
	for (const task of ["", " ".repeat(10), "a".repeat(12001)]) {
		await assert.rejects(() => dispatch(".", task, controlled, {}), /brief/);
	}
});
