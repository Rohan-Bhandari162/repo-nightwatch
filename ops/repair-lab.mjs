// Controlled fixtures only. Never read target paths or programs from user input.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
	appendFileSync,
	rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { FileOmegaDurableTaskJournalStore } from "@future-agi/omega-core";
import { runShiftFlow, roles } from "../src/workflow.ts";
import { triage } from "../src/triage.ts";
import { proposal, digest } from "../src/repair.ts";

const target = "src/label.ts";
const policy = "explicit Node built-in imports";
const checks = `import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { label } from "./src/label.ts";
test("built-ins use the node protocol", () => {
  assert.match(readFileSync("src/label.ts","utf8"), /from "node:path"/);
});
test("report labels preserve the filename", () => {
  assert.equal(label("runs/scan-36.json"), "scan-36.json");
});
`;

function exec(root, bin, args) {
	const result = spawnSync(bin, args, {
		cwd: root,
		shell: false,
		timeout: 30000,
		maxBuffer: 500000,
		encoding: "utf8",
		env: {
			PATH: process.env.PATH,
			HOME: join(root, ".git", "lab-home"),
			GIT_CONFIG_NOSYSTEM: "1",
			GIT_CONFIG_GLOBAL: "/dev/null",
			TIRION_OFFLINE: "1",
			DO_NOT_TRACK: "1",
			TIRION_DISABLE_TELEMETRY: "1",
			SONAR_TELEMETRY_DISABLED: "true",
		},
	});
	assert.ok(
		!result.error && !result.signal && result.status !== null,
		"Tool unavailable or timed out",
	);
	return result;
}
const git = (root, ...args) => {
	const r = exec(root, "git", ["-c", "core.hooksPath=/dev/null", ...args]);
	assert.equal(r.status, 0, "Local Git command failed");
	return r.stdout;
};
function verify(root, folder, phase) {
	const r = exec(root, process.execPath, [
		"--test",
		"--test-reporter=tap",
		"contract.test.mjs",
	]);
	const log = r.stdout;
	writeFileSync(join(folder, phase + ".tap"), log);
	assert.match(log, /^# tests 2$/m);
	assert.ok(r.status === 0 || r.status === 1);
	const failures = [...log.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
	assert.equal(r.status, Number(failures.length > 0));
	return failures;
}
const base = resolve("runs", "repair-lab", randomUUID());
const scan = process.argv.includes("--tirion");
console.log(
	"CONTROLLED FIXTURES   |   Omega + deterministic edit   |   zero remote writes",
);
console.log("Evidence", base);
async function trial(kind) {
	const folder = join(base, kind);
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	const root = mkdtempSync(join(tmpdir(), "nightwatch-lab-"));
	const id = randomUUID();
	function note(role, result, details = {}) {
		const line = JSON.stringify({
			at: new Date().toISOString(),
			id,
			kind,
			role,
			result,
			...details,
		});
		appendFileSync(join(folder, "events.jsonl"), line + "\n", {
			flush: true,
			mode: 0o600,
		});
		console.log(role.padEnd(10), result);
	}
	try {
		const source =
			'import { basename } from "path";\nexport function label(path: string) { return basename(path)' +
			(kind === "regression" ? ".toUpperCase()" : "") +
			"; }\n";
		mkdirSync(join(root, "src"));
		git(root, "init", "--quiet");
		mkdirSync(join(root, ".git", "lab-home"));
		writeFileSync(join(root, target), source);
		writeFileSync(join(root, "contract.test.mjs"), checks);
		git(root, "add", "--", target, "contract.test.mjs");
		git(
			root,
			"-c",
			"user.name=RepoNightwatch Fixture",
			"-c",
			"user.email=fixture@localhost",
			"commit",
			"-qm",
			"Disposable contract fixture",
		);
		writeFileSync(join(folder, "before.ts"), source);
		writeFileSync(join(folder, "contract.test.mjs"), checks);
		let step = 0;
		console.log("\n" + kind.toUpperCase(), " / ", id);
		const result = await runShiftFlow(
			JSON.stringify({ id }),
			async (role, packet) => {
				const p = JSON.parse(packet);
				assert.equal(p.id, id);
				assert.equal(roles[step++], role);
				if (role === "scout") {
					const failures = verify(root, folder, "before");
					assert.ok(failures.includes("built-ins use the node protocol"));
					const text = readFileSync(join(root, target), "utf8");
					const line =
						text.split("\n").findIndex((l) => l.endsWith('from "path";')) + 1;
					assert.ok(line > 0);
					p.line = line;
					note(role, "FAIL  " + target + ":" + line + "  /  " + policy, {
						failures,
						source: digest(text),
					});
				} else if (role === "planner") {
					// A local contract mapped to our S7772 policy. No remote issue is asserted.
					[p.plan] = triage(
						[
							{
								key: "lab-" + id,
								component: "lab:" + target,
								line: p.line,
								rule: "typescript:S7772",
								type: "CODE_SMELL",
								status: "OPEN",
								severity: "MINOR",
								message: "",
							},
						],
						"lab",
						new Set(),
					);
					assert.equal(p.plan.path, target);
					note(role, "MINOR  /  one import only", {
						plan: p.plan,
						source: "fixture contract",
					});
				} else if (role === "fixer") {
					const edit = proposal(source, p.plan);
					const candidate =
						kind === "extra-edit"
							? edit.expected.replace("return basename(path)", 'return "wrong"')
							: edit.expected;
					writeFileSync(join(root, target), candidate);
					const patch = git(root, "diff", "--no-ext-diff", "--", target);
					assert.ok(patch.length > 0);
					writeFileSync(join(folder, "candidate.patch"), patch);
					note(role, "path  ->  node:path", {
						engine: "deterministic",
						candidate: digest(candidate),
						patch: digest(patch),
					});
				} else if (role === "verifier") {
					const content = readFileSync(join(root, target), "utf8");
					const exact =
						content === proposal(source, p.plan).expected &&
						git(
							root,
							"status",
							"--porcelain",
							"--untracked-files=all",
						).trimEnd() ===
							" M " + target &&
						readFileSync(join(root, "contract.test.mjs"), "utf8") === checks;
					p.accept = false;
					if (!exact)
						note(role, "REJECT  /  additional edit, execution blocked");
					else {
						const failures = verify(root, folder, "after");
						p.accept = failures.length === 0;
						note(
							role,
							p.accept
								? "PASS  /  2 of 2 contracts"
								: "REJECT  /  filename regression",
							{ failures, tested: digest(content) },
						);
						if (scan && p.accept) {
							const r = exec(root, "tirion", [
								"secrets",
								"scan",
								"--json",
								"--no-progress",
							]);
							const d = JSON.parse(r.stdout).data;
							assert.ok(
								r.status === 0 &&
									d.complete &&
									d.outcome === "clean" &&
									d.findings.length === 0 &&
									d.scanned_files >= 2,
								"Incomplete Tirion scan",
							);
							note(role, "PASS  /  Tirion offline scan", {
								files: d.scanned_files,
								scope: "fixture only",
							});
						}
					}
				} else if (role === "publisher") {
					note(
						role,
						p.accept
							? "PENDING  /  human review required"
							: "BLOCKED  /  no review patch",
						{ remoteWrites: 0 },
					);
				} else {
					git(root, "restore", "--worktree", "--", target);
					assert.equal(readFileSync(join(root, target), "utf8"), source);
					assert.equal(
						git(root, "status", "--porcelain", "--untracked-files=all"),
						"",
					);
					note(role, "RESTORED  /  disposable input verified", {
						accepted: p.accept,
					});
				}
				return JSON.stringify(p);
			},
			(cp) =>
				appendFileSync(
					join(folder, "checkpoints.jsonl"),
					JSON.stringify({ id: cp.id, phase: cp.phase, next: cp.nextNodeIds }) +
						"\n",
				),
			{
				runId: id,
				store: new FileOmegaDurableTaskJournalStore(
					join(folder, "omega.jsonl"),
				),
			},
		);
		assert.equal(result.status, "succeeded", JSON.stringify(result.error));
		assert.equal(step, 6);
		assert.equal(JSON.parse(result.output).accept, kind === "success");
		if (JSON.parse(result.output).accept) {
			writeFileSync(
				join(folder, "review.patch"),
				readFileSync(join(folder, "candidate.patch")),
				{ flag: "wx" },
			);
			note("review", "LOCAL PATCH  /  review.patch");
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}
for (const kind of ["success", "regression", "extra-edit"]) await trial(kind);
