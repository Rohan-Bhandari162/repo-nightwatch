import type { EventRow } from "./ledger.ts";
export function unresolvedHolds(events: EventRow[]): EventRow[] {
	const cleared = new Set<string>();
	const approved = new Set<string>();
	const active: EventRow[] = [];
	for (const row of events.toReversed()) {
		if (row.operation === "approval" && row.evidence.approval) {
			const key = JSON.stringify([row.shift, row.task, row.evidence.approval]);
			if (row.result === "verified") approved.add(key);
			if (row.result === "hold" && approved.has(key)) continue;
		}
		const target = row.evidence.url;
		const url = typeof target === "string" ? target.trim() : "";
		if (
			url &&
			row.result === "OK" &&
			["branch_gate", "main_gate", "pr_gate"].includes(row.operation)
		)
			cleared.add(url);
		if (!["hold", "failed", "blocked", "interrupted"].includes(row.result))
			continue;
		if (
			row.operation === "quality_gate" &&
			row.result === "hold" &&
			cleared.has(url)
		)
			continue;
		active.push(row);
	}
	return active.reverse();
}
