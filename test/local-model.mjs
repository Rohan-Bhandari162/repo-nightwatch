// Optional integration check. Requires a loopback llama.cpp endpoint.
// Uses a clean journal and anonymous task identifiers exclusively for this probe.
// There are no hosting credentials, code edits or remote writes in this test.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import assert from "node:assert/strict";
import {
	ChatCompletionsCompatibleProvider,
	FileOmegaDurableTaskJournalStore,
} from "@future-agi/omega-core";
import { roles, runShiftFlow } from "../src/workflow.ts";
import { consult } from "../src/agents.ts";

const temp = mkdtempSync(join(tmpdir(), "rnw-local-model-"));
const id = randomUUID();
const git = process.env.NIGHTWATCH_GIT || "/usr/bin/git";
const tirion = process.env.NIGHTWATCH_TIRION || "/usr/local/bin/tirion";
assert.ok(
	isAbsolute(git) && isAbsolute(tirion),
	"Supply absolute executable paths",
);
const facts = {
	task: "Readiness review only. Can this project submit yet? No changes are authorized in this review.",
	commit: execFileSync(git, ["rev-parse", "--short", "HEAD"], {
		encoding: "utf8",
	}).trim(),
	remoteConfigured: Boolean(
		execFileSync(git, ["remote"], { encoding: "utf8" }).trim(),
	),
	vortexReady:
		spawnSync(tirion, ["vortex", "status"], { stdio: "ignore" }).status === 0,
	issueEvidenceProvided: false,
	gateEvidenceProvided: false,
};
const provider = new ChatCompletionsCompatibleProvider({
	id: "local-review",
	baseUrl: "http://127.0.0.1:9931/v1",
	model: process.env.NIGHTWATCH_LOCAL_MODEL || "qwen3-4b",
	defaultMaxOutputTokens: 160,
	totalTimeoutMs: 180_000,
});
const receipt = {
	scope:
		"Local inference and Omega handoffs only. No SonarQube finding, edits, gate check or PR in this review.",
	startedAt: new Date().toISOString(),
	id,
	facts,
	calls: [],
	checkpoints: [],
};
try {
	const run = await runShiftFlow(
		JSON.stringify(facts),
		async (role, previous) => {
			const answer = await consult(
				role,
				JSON.stringify({ facts, previous: JSON.parse(previous) }),
				provider,
			);
			receipt.calls.push({
				at: new Date().toISOString(),
				role,
				runId: answer.runId,
				text: answer.text,
			});
			return JSON.stringify(answer);
		},
		(cp) =>
			receipt.checkpoints.push({
				at: cp.createdAt,
				step: cp.superstep,
				phase: cp.phase,
				next: cp.nextNodeIds,
			}),
		{
			runId: id,
			store: new FileOmegaDurableTaskJournalStore(join(temp, "journal.jsonl")),
		},
	);
	receipt.finishedAt = new Date().toISOString();
	receipt.status = run.status;
	console.log(JSON.stringify(receipt, null, 2));
	if (run.status !== "succeeded")
		throw new Error(String(run.error ?? "review failed"));
	assert.deepEqual(
		receipt.calls.map((c) => c.role),
		roles,
	);
	assert.equal(new Set(receipt.calls.map((c) => c.runId)).size, 6);
} finally {
	rmSync(temp, { recursive: true, force: true });
}
