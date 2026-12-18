import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
	truncateSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export type EventRow = {
	at: string;
	shift: string;
	task: string;
	agent: string;
	operation: string;
	result: string;
	evidence: Record<string, string | number | boolean>;
};

function validate(row: EventRow) {
	if (
		!row ||
		!Number.isFinite(Date.parse(row.at)) ||
		[row.at, row.shift, row.task, row.agent, row.operation, row.result].some(
			(x) => typeof x !== "string" || !x || /[\r\n]/.test(x),
		) ||
		!row.evidence ||
		typeof row.evidence !== "object" ||
		Array.isArray(row.evidence) ||
		Object.entries(row.evidence).some(
			([k, v]) =>
				/password|token|secret|authorization/i.test(k) ||
				!(
					typeof v === "string" ||
					typeof v === "boolean" ||
					Number.isFinite(v)
				),
		)
	)
		throw new Error("Invalid or sensitive event");
	return row;
}

export function readEvents(dir: string): EventRow[] {
	const file = join(dir, "events.jsonl");
	if (!existsSync(file)) return [];
	const rows = readFileSync(file, "utf8").split("\n");
	// Only newline-terminated rows have been committed by the writer.
	rows.pop();
	return rows.map((line) => validate(JSON.parse(line)));
}

// Only the supervisor holding the writer lock may quarantine a torn final write.
export function recoverLedger(dir: string) {
	const file = join(dir, "events.jsonl");
	if (!existsSync(file)) return;
	const bytes = readFileSync(file);
	const end = bytes.lastIndexOf(10) + 1;
	if (end === bytes.length) return;
	writeFileSync(join(dir, `partial-${randomUUID()}.bin`), bytes.subarray(end), {
		mode: 0o600,
		flag: "wx",
		flush: true,
	});
	truncateSync(file, end);
}

export function record(dir: string, input: Omit<EventRow, "at">): EventRow {
	const { shift, task, agent, operation, result, evidence } = input;
	const row = validate({
		at: new Date().toISOString(),
		shift,
		task,
		agent,
		operation,
		result,
		evidence,
	});
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const append = (file: string, line: string) =>
		appendFileSync(join(dir, file), line + "\n", { mode: 0o600, flush: true });
	append("events.jsonl", JSON.stringify(row));
	const line = [
		row.at,
		shift,
		task,
		agent,
		operation,
		result,
		JSON.stringify(evidence),
	].join(" ");
	append("night-shift.log", line);
	if (operation === "resume") append("recovery.log", line);
	return row;
}
