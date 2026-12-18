export type Finding = {
	key: string;
	rule: string;
	component: string;
	line?: number;
	severity: string;
	type: string;
	status: string;
	message: string;
};

export function allowedPath(path: string) {
	return (
		/^src\/(?:[\w-]+\/)*[\w-]+\.ts$/.test(path) &&
		!/auth|security|secret|login|payment|token|crypto|password|worker|permission|deploy|config|cloud|repair|ledger|shift/i.test(
			path,
		)
	);
}

export function triage(issues: Finding[], project: string, seen: Set<string>) {
	const used = new Set(seen);
	const prefix = project + ":";
	const selected = [];
	for (const { key, rule, component, line, severity, type, status } of issues) {
		if (
			!project ||
			used.has(key) ||
			!/^[\w-]{1,120}$/.test(key) ||
			rule !== "typescript:S7772" ||
			type !== "CODE_SMELL" ||
			status !== "OPEN" ||
			!["INFO", "MINOR"].includes(severity) ||
			!line ||
			!Number.isSafeInteger(line) ||
			line < 1 ||
			!component.startsWith(prefix)
		)
			continue;
		const path = component.slice(prefix.length);
		if (!allowedPath(path)) continue;
		selected.push({ key, rule, path, line, severity });
		used.add(key);
	}
	return selected.sort((a, b) =>
		a.severity === b.severity
			? a.key.localeCompare(b.key)
			: a.severity === "MINOR"
				? -1
				: 1,
	);
}
