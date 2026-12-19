// Independent guard for a reviewed checkout. No write-capable remote client.
import { execFileSync } from "node:child_process";
import { mkdirSync, appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { runShiftFlow } from "../src/workflow.ts";
import { client, configuration, shaPattern } from "../src/cloud.ts";
import assert from "node:assert/strict";
const id = randomUUID();
const dir = join("runs", "release", id);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const project = "Rohan-Bhandari162_repo-nightwatch";
const api = client(
	configuration({
		WATCH_MODE: "observe",
		WATCH_BRANCH: "main",
		SONAR_PROJECT_KEY: project,
	}),
	fetch,
	{},
);
function execute(bin, args) {
	return execFileSync(bin, args, {
		encoding: "utf8",
		timeout: 120000,
		stdio: ["ignore", "pipe", "pipe"],
		env: {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			TIRION_OFFLINE: "1",
			DO_NOT_TRACK: "1",
			SONAR_TELEMETRY_DISABLED: "true",
			GIT_TERMINAL_PROMPT: "0",
			GIT_OPTIONAL_LOCKS: "0",
		},
	}).trim();
}
function tree() {
	// Use the index tree from a clean local commit. Exclude runtime outputs through .gitignore.
	assert.equal(
		execute("git", ["status", "--porcelain"]),
		"",
		"Checkout must be clean",
	);
	const hash = execute("git", ["rev-parse", "HEAD^{tree}"]);
	assert.ok(shaPattern.test(hash));
	return hash;
}
function record(role, result, details = {}) {
	const line = JSON.stringify({
		at: new Date().toISOString(),
		id,
		role,
		result,
		...details,
	});
	appendFileSync(join(dir, "decision.jsonl"), `${line}\n`, {
		mode: 0o600,
		flush: true,
	});
	console.log(line);
}
let stage = "init";
let passed = false;
const outcome = await runShiftFlow(
	JSON.stringify({ id }),
	async (role, packet) => {
		stage = role;
		const x = JSON.parse(packet);
		assert.equal(x.id, id);
		if (role === "scout") {
			x.local = tree();
			const remote = await api.git("/commits/main");
			x.main = remote.sha;
			x.remote = remote.commit.tree.sha;
			assert.ok(shaPattern.test(x.main) && shaPattern.test(x.remote));
			record(role, "compared", {
				local: x.local,
				remote: x.remote,
				main: x.main,
			});
		} else if (role === "planner") {
			x.same = x.local === x.remote;
			record(role, x.same ? "matching tree" : "different tree");
		} else if (role === "fixer") {
			record(role, "edits disabled");
		} else if (role === "verifier") {
			const scan = JSON.parse(
				execute("tirion", ["secrets", "scan", "--json", "--no-progress"]),
			).data;
			x.clean =
				scan.complete === true &&
				scan.outcome === "clean" &&
				scan.scanned_files > 0 &&
				scan.findings.length === 0;
			record(role, x.clean ? "Tirion clean" : "Tirion incomplete or findings", {
				scanned: scan.scanned_files,
			});
			const analysis = await api.scan("main", x.main);
			x.ci = await api.checks(x.main);
			x.gate = analysis.gate;
			x.analysis = analysis.id;
			record(role, "public main only", {
				gate: x.gate,
				ci: x.ci,
				analysis: x.analysis,
				open: analysis.findings.length,
			});
		} else if (role === "publisher") {
			x.stable = (await api.head("main")) === x.main && x.local === tree();
			record(role, "publication disabled", { stable: x.stable });
		} else {
			passed =
				x.stable && x.same && x.clean && x.ci === "passed" && x.gate === "OK";
			record(role, passed ? "checks passed" : "HOLD", {
				sameTree: x.same,
				publicGate: x.gate,
				localTirionClean: x.clean,
			});
		}
		return JSON.stringify(x);
	},
	() => {},
	{
		store: new FileOmegaDurableTaskJournalStore(join(dir, "journal.jsonl")),
		runId: id,
	},
);
if (outcome.status !== "succeeded") {
	record(stage, "HOLD", {
		reason: "Incomplete verification. Check checkout, CLI and public services.",
	});
	process.exitCode = 2;
} else if (!passed) process.exitCode = 2;
