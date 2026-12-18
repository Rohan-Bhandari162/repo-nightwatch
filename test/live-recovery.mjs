// Opt-in integration check against the public repository. Always read-only.
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve("runs", "recovery-" + (process.argv[2] || Date.now()));
const readState = (folder) =>
	JSON.parse(readFileSync(join(folder, "runs/checkpoints/state.json"), "utf8"));
const action = process.argv[3];
if (process.send) {
	const { client, configuration } = await import("../src/cloud.ts");
	const { supervise } = await import("../src/shift.ts");
	const cfg = configuration({
		...process.env,
		WATCH_BRANCH: "feat/nightwatch",
		WATCH_MODE: "observe",
		WATCH_ADVISORY: "0",
		MAX_DISPATCHES: "0",
		SONAR_PROJECT_KEY: "Rohan-Bhandari162_repo-nightwatch",
		SONAR_ORGANIZATION: "rohan-bhandari162",
	});
	const api = client(cfg);
	const controller = new AbortController();
	let reads = 0;
	const cloud = {
		...api,
		async head(branch) {
			if (branch === cfg.branch && ++reads === 2 && action === "start") {
				// Stop on the verifier's network call after the fixer's durable checkpoint.
				const request = api.head(branch);
				process.send({ stage: "verifier", pid: process.pid });
				return request;
			}
			return api.head(branch);
		},
		async reviews() {
			const result = await api.reviews();
			controller.abort();
			return result;
		},
	};
	const state = await supervise({
		root,
		action,
		cfg,
		cloud,
		signal: controller.signal,
	});
	assert.equal(state.errors, 0);
} else {
	const stamp = String(Date.now());
	const folder = resolve("runs", "recovery-" + stamp);
	mkdirSync(folder, { recursive: true });
	async function execute(phase) {
		const child = fork(fileURLToPath(import.meta.url), [stamp, phase], {
			stdio: ["ignore", "inherit", "inherit", "ipc"],
		});
		const timeout = setTimeout(() => child.kill("SIGKILL"), 240000);
		let stopped = false;
		child.once("message", (m) => {
			if (m.pid === child.pid && m.stage === "verifier" && phase === "start") {
				console.log(new Date().toISOString(), "SIGKILL during verifier", m.pid);
				stopped = child.kill("SIGKILL");
			}
		});
		const [code, signal] = await once(child, "exit");
		clearTimeout(timeout);
		if (phase === "start") {
			assert.ok(stopped);
			assert.equal(signal, "SIGKILL");
		} else assert.equal(code, 0);
	}
	await execute("start");
	const before = readState(folder);
	assert.ok(before.round.cp.nextNodeIds.includes("verifier"));
	console.log("Restoring", before.id, before.round.id, before.round.cp.id);
	await execute("resume");
	const after = readState(folder);
	assert.equal(after.id, before.id);
	assert.equal(after.scans, 1);
	assert.equal(after.calls, 0);
	const rows = readFileSync(join(folder, "runs/events.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	for (const op of [
		"repository",
		"triage",
		"edit_policy",
		"checkpoint_loaded",
		"head_recheck",
		"pending_reviews",
		"report",
		"scan",
	]) {
		const matches = rows.filter((e) => e.operation === op);
		assert.equal(matches.length, 1, op);
		assert.equal(matches[0].task, before.round.id);
	}
	assert.ok(
		rows.some((e) => e.operation === "scan" && e.result === "completed"),
	);
	console.log("Recovered once. Evidence", folder);
}
