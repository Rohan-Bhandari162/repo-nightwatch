import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { runShiftFlow, roles } from "../src/workflow.ts";

function sandbox(t) {
	const folder = mkdtempSync(join(tmpdir(), "nightwatch-unit-"));
	t.after(() => rmSync(folder, { recursive: true, force: true }));
	return folder;
}
function journal(folder) {
	return {
		store: new FileOmegaDurableTaskJournalStore(join(folder, "journal.jsonl")),
		runId: randomUUID(),
	};
}

const route = [
	"scout",
	"planner",
	"fixer",
	"verifier",
	"publisher",
	"reporter",
];

test("Omega passes each tool only the preceding serialized handoff", async (t) => {
	const root = sandbox(t);
	const seen = [];
	const saves = [];
	const seed = randomUUID();
	const run = await runShiftFlow(
		JSON.stringify({ seed, history: [] }),
		async (role, data) => {
			const packet = JSON.parse(data);
			assert.equal(packet.seed, seed);
			assert.deepEqual(packet.history, seen);
			seen.push(role);
			return JSON.stringify({ seed, history: [...seen] });
		},
		(checkpoint) => saves.push(checkpoint),
		journal(root),
	);
	assert.deepEqual(roles, route);
	assert.equal(run.status, "succeeded", JSON.stringify(run.error));
	assert.deepEqual(seen, route);
	assert.deepEqual(JSON.parse(run.output), { seed, history: route });
	assert.ok(
		saves.some(
			(cp) =>
				cp.nextNodeIds.includes("verifier") &&
				cp.completedNodeIds.includes("fixer"),
		),
	);
	assert.ok(saves.some((cp) => cp.phase === "finished"));
});

test("a failed verification stops publication", async (t) => {
	const visited = [];
	const run = await runShiftFlow(
		"candidate",
		async (role, packet) => {
			visited.push(role);
			if (role === "verifier")
				throw new Error("analysis has no matching revision");
			return packet;
		},
		() => {},
		journal(sandbox(t)),
	);
	assert.equal(run.status, "failed");
	assert.deepEqual(visited, route.slice(0, 4));
});

test("a new process resumes after SIGKILL without repeating a finished fix", {
	timeout: 100_000,
}, async (t) => {
	const root = sandbox(t);
	const worker = new URL("./support/crash-worker.mjs", import.meta.url);
	const launch = () =>
		fork(worker, [], {
			cwd: root,
			stdio: ["ignore", "inherit", "inherit", "ipc"],
		});
	const trace = (message) => {
		if (process.env.NIGHTWATCH_TRACE === "1")
			console.log(new Date().toISOString(), message);
	};
	const first = launch();
	trace(`Started Omega runner   PID ${first.pid}`);
	t.after(() => {
		if (first.exitCode === null && !first.signalCode) first.kill("SIGKILL");
	});
	let killed = false;
	first.on("message", (message) => {
		if (message === "typecheck-started" && !killed) {
			trace("Verifier started TypeScript compiler. Sending SIGKILL.");
			killed = first.kill("SIGKILL");
		}
	});
	const [code, signal] = await once(first, "exit");
	assert.ok(killed);
	if (process.platform !== "win32") {
		assert.equal(code, null);
		assert.equal(signal, "SIGKILL");
	}
	const saved = JSON.parse(readFileSync(join(root, "checkpoint.json"), "utf8"));
	assert.ok(saved.completedNodeIds.includes("fixer"));
	assert.deepEqual(saved.nextNodeIds, ["verifier"]);
	trace(`Process exited   ${signal ?? code}`);
	trace(`Checkpoint   ${saved.id}`);
	trace(`Already done   ${saved.completedNodeIds.join(" > ")}`);
	const second = launch();
	trace(`Resume at ${saved.nextNodeIds[0]}   PID ${second.pid}`);
	t.after(() => {
		if (second.exitCode === null && !second.signalCode) second.kill("SIGKILL");
	});
	const [resumed] = await once(second, "exit");
	assert.equal(resumed, 0);
	const events = readFileSync(join(root, "audit.jsonl"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	assert.deepEqual(
		events.map((e) => e.role),
		[...route.slice(0, 4), ...route.slice(3)],
	);
	const finish = join(root, "output.json");
	assert.ok(existsSync(finish));
	const result = JSON.parse(readFileSync(finish, "utf8"));
	assert.equal(result.id, events[0].id);
	assert.deepEqual(result.history, route);
	assert.equal(new Set(events.map((e) => e.id)).size, 1);
	trace(`Task   ${result.id}`);
	trace(
		`Fixer calls   ${events.filter((e) => e.role === "fixer").length}    |    Verified all six roles once in output`,
	);
	t.diagnostic(
		JSON.stringify({
			kind: "controlled recovery test",
			signal,
			checkpoint: saved.id,
			events,
		}),
	);
});

test("recovering a stale checkpoint cannot repeat a journaled fix or publication", async (t) => {
	const root = sandbox(t);
	const j = journal(root);
	const calls = [];
	const steps = [];
	const act = async (role, value) => {
		calls.push(role);
		return `${value}-${role}`;
	};
	const run = await runShiftFlow("replay", act, (c) => steps.push(c), j);
	assert.equal(run.status, "succeeded");
	const beforeFix = steps.find((c) => c.nextNodeIds.includes("fixer"));
	assert.ok(beforeFix);
	const reopened = new FileOmegaDurableTaskJournalStore(
		join(root, "journal.jsonl"),
	);
	const replay = await runShiftFlow(
		"replay",
		act,
		() => {},
		{ ...j, store: reopened },
		structuredClone(beforeFix),
	);
	assert.equal(replay.status, "succeeded");
	assert.equal(replay.output, run.output);
	assert.deepEqual(calls, route);
});
