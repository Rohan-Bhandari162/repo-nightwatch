// Contract test only. A local stand-in simulates Tirion and Vortex.
// No hosted service, model, credential, publication or real Tirion receipt is involved.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	mkdtempSync,
	rmSync,
	mkdirSync,
	writeFileSync,
	readFileSync,
} from "node:fs";
import { join, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fix, verifyLocal, taskKey, digest } from "../src/repair.ts";
import { repoUrl } from "../src/cloud.ts";

test("controlled CLI double exercises detached worktree, test gate and unexpected edit refusal", {
	timeout: 60000,
	skip: process.platform === "win32" && "POSIX executable fixture",
}, async (t) => {
	const tmp = mkdtempSync(join(tmpdir(), "rnw-contract-"));
	const root = join(tmp, "project");
	const orig = process.cwd();
	const env = { PATH: process.env.PATH, HOME: process.env.HOME };
	t.after(() => {
		process.chdir(orig);
		for (const k of ["PATH", "HOME", "TIRION_HOME", "TIRION_VORTEX_TOKEN"]) {
			if (env[k] === undefined) delete process.env[k];
			else process.env[k] = env[k];
		}
		rmSync(tmp, { recursive: true, force: true });
	});
	for (const f of [
		root,
		join(root, "src"),
		join(tmp, "tools"),
		join(tmp, "home"),
	])
		mkdirSync(f);
	process.chdir(root);
	const bin = join(tmp, "tools");
	process.env.PATH = bin + delimiter + env.PATH;
	process.env.HOME = join(tmp, "home");
	process.env.TIRION_HOME = process.env.HOME;
	process.env.TIRION_VORTEX_TOKEN = "test-only-no-service";
	const git = (...args) =>
		execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
			cwd: root,
			encoding: "utf8",
			env: {
				PATH: process.env.PATH,
				HOME: process.env.HOME,
				GIT_CONFIG_NOSYSTEM: "1",
				GIT_ALLOW_PROTOCOL: "file",
			},
		}).trim();
	const source = 'import { basename } from "path";\n';
	const expected = source.replace('"path"', '"node:path"');
	writeFileSync("src/label.ts", source);
	writeFileSync(
		"package.json",
		JSON.stringify({
			name: "local-contract",
			version: "1.0.0",
			scripts: { check: "node check.mjs" },
		}),
	);
	writeFileSync(
		"package-lock.json",
		JSON.stringify({
			name: "local-contract",
			version: "1.0.0",
			lockfileVersion: 3,
			packages: { "": { name: "local-contract", version: "1.0.0" } },
		}),
	);
	writeFileSync(
		"check.mjs",
		`import {readFileSync} from "node:fs";
 import assert from "node:assert/strict";
 assert.equal(readFileSync("src/label.ts","utf8"),${JSON.stringify(expected)});
 assert.ok(!process.env.TIRION_VORTEX_TOKEN);
 `,
	);
	writeFileSync(
		join(bin, "tirion"),
		`#!/usr/bin/env node
 const fs=require("node:fs");
 const assert=require("node:assert/strict");
 assert.equal(process.env.DO_NOT_TRACK,"1");
 if(process.argv[2]==="vortex")process.exit(0);
 if(process.argv[2]==="secrets"){
  assert.equal(process.env.TIRION_OFFLINE,"1");
  assert.ok(!process.env.TIRION_VORTEX_TOKEN);
  console.log(JSON.stringify({data:{complete:true,outcome:"clean",scanned_files:4,findings:[]}}));
 }else{
  const task=fs.readFileSync(0,"utf8");
  const [op]=JSON.parse(task.slice(task.indexOf("{"))).operations;
  assert.equal(op.path,"src/label.ts");
  fs.writeFileSync(op.path,fs.readFileSync(op.path,"utf8").replace(op.search,op.replace));
  console.log(JSON.stringify({session_id:"sess_test_double",outcome:{status:"completed"},exit_code:0,approval_bypass:false,sandbox_degraded:false,permissions:{auto_approved:0}}));
 }
 `,
		{ mode: 0o700 },
	);
	git("init", "-q");
	git("remote", "add", "origin", repoUrl + ".git");
	git("add", ".");
	git(
		"-c",
		"user.name=Contract Fixture",
		"-c",
		"user.email=fixture@localhost",
		"commit",
		"-qm",
		"Disposable fixture",
	);
	const task = {
		id: taskKey("contract"),
		attempts: 0,
		base: git("rev-parse", "HEAD"),
		plan: {
			key: "contract",
			line: 1,
			path: "src/label.ts",
			severity: "MINOR",
			rule: "typescript:S7772",
		},
	};
	const cfg = {
		mode: "repair",
		region: "eu",
		organization: "fixture",
		project: "fixture",
	};
	const seen = [];
	let calls = 0;
	const note = (op, result) => seen.push([op, result]);
	const dispatch = () =>
		fix(
			task,
			cfg,
			() => {},
			note,
			() => calls++,
		);
	await dispatch();
	assert.equal(calls, 1);
	assert.equal(task.session, "sess_test_double");
	await assert.rejects(dispatch(), /Dispatch requires review/);
	const edit = await verifyLocal(task, cfg, note);
	assert.deepEqual(edit, { source, content: expected });
	assert.equal(task.tests, digest(expected));
	assert.deepEqual(seen.at(-1), ["tests", "passed"]);
	assert.equal(readFileSync("src/label.ts", "utf8"), source);
	writeFileSync(join(task.folder, "src/label.ts"), expected + "// unexpected");
	await assert.rejects(verifyLocal(task, cfg, note), /Unexpected edit/);
	assert.equal(calls, 1);
});
