// This process exercises the production Omega runner with isolated test adapters.
// The interrupted step launches the actual compiler. No production credentials or logs.
import {
	appendFileSync,
	writeFileSync,
	readFileSync,
	existsSync,
	renameSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { runShiftFlow } from "../../src/workflow.ts";

const dir = process.cwd();
const cpPath = join(dir, "checkpoint.json");
const cp = existsSync(cpPath)
	? JSON.parse(readFileSync(cpPath, "utf8"))
	: undefined;
const initial =
	cp?.state.input ?? JSON.stringify({ id: randomUUID(), history: [] });
const journal = {
	store: new FileOmegaDurableTaskJournalStore(join(dir, "journal.jsonl")),
	runId: JSON.parse(initial).id,
};
const save = (value) => {
	writeFileSync(`${cpPath}.new`, JSON.stringify(value), { flush: true });
	renameSync(`${cpPath}.new`, cpPath);
};
const run = await runShiftFlow(
	initial,
	async (role, packet) => {
		const { id, history } = JSON.parse(packet);
		appendFileSync(
			join(dir, "audit.jsonl"),
			`${JSON.stringify({ at: new Date().toISOString(), id, role, pid: process.pid })}\n`,
		);
		if (role === "verifier") {
			const compiler = spawn(
				process.execPath,
				["node_modules/typescript/bin/tsc", "--noEmit"],
				{
					stdio: "ignore",
					cwd: fileURLToPath(new URL("../../", import.meta.url)),
				},
			);
			const done = once(compiler, "exit");
			await once(compiler, "spawn");
			process.send("typecheck-started");
			if ((await done)[0] !== 0) throw new Error("typecheck failed");
		}
		return JSON.stringify({ id, history: [...history, role] });
	},
	save,
	journal,
	cp,
);
if (run.status !== "succeeded")
	throw new Error(JSON.stringify(run.error ?? run.status));
writeFileSync(join(dir, "output.json"), run.output);
