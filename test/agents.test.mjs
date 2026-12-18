import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { roles, runShiftFlow } from "../src/workflow.ts";
import { consult, instructions } from "../src/agents.ts";

test("six distinct Omega agents receive narrow handoffs without command authority", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "nightwatch-team-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	assert.deepEqual(Object.keys(instructions).sort(), [...roles].sort());
	assert.equal(new Set(Object.values(instructions)).size, roles.length);
	const observed = [];
	// Only model completions are controlled here. Omega supplies the runtime, messages and tools.
	const provider = {
		id: "fixture",
		supports: ["text"],
		generate: async (req) => {
			assert.equal(req.tools?.length ?? 0, 0);
			const user = req.messages.filter((row) => row.role === "user");
			assert.equal(user.length, 1);
			const role = req.agent.id;
			assert.equal(user[0].content, observed.at(-1)?.next ?? "first-input");
			const next = `${role} handoff ${observed.length}`;
			observed.push({ role, next });
			return { content: next };
		},
	};
	const ids = new Set();
	const result = await runShiftFlow(
		"first-input",
		async (role, packet) => {
			const answer = await consult(role, packet, provider);
			assert.equal(answer.role, role);
			ids.add(answer.runId);
			return answer.text;
		},
		() => {},
		{
			runId: "team-test",
			store: new FileOmegaDurableTaskJournalStore(join(dir, "tool-journal")),
		},
	);
	assert.equal(result.status, "succeeded", JSON.stringify(result.error));
	assert.deepEqual(
		observed.map((o) => o.role),
		roles,
	);
	assert.equal(ids.size, 6);
	assert.equal(result.output, observed.at(-1).next);
});

test("oversized untrusted input cannot reach the model", async () => {
	let calls = 0;
	const provider = {
		id: "fixture",
		supports: ["text"],
		generate: async () => {
			calls++;
			return { content: "unexpected" };
		},
	};
	await assert.rejects(() => consult("planner", "a".repeat(12001), provider));
	assert.equal(calls, 0);
});
