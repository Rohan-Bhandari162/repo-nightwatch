import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpathSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import ts from "typescript";
import { builtinModules } from "node:module";
import { dispatch } from "./worker.ts";
import {
	ServiceError,
	repoUrl,
	repository,
	requireFact,
	shaPattern,
	type Cloud,
	type Config,
	type Pull,
} from "./cloud.ts";
import { allowedPath, triage, type Finding } from "./triage.ts";

export type Plan = {
	key: string;
	path: string;
	rule: string;
	line: number;
	severity: string;
};
export type Receipt = {
	id: string;
	revision: string;
	gate: string;
	clear: boolean;
};
export type Task = {
	id: string;
	base: string;
	ci: string;
	plan: Plan;
	branch: string;
	attempts: number;
	intent?: string;
	folder?: string;
	session?: string;
	tests?: string;
	candidate?: string;
	analysis?: Receipt;
	pr?: number;
	review?: boolean;
	failure?: string;
};
type Note = (
	operation: string,
	result: string,
	evidence?: Record<string, string | number | boolean>,
) => void;
export const digest = (str: string) =>
	createHash("sha256").update(str).digest("hex");
export function taskKey(key: string) {
	return digest(`${repository}|${key}`).slice(0, 16);
}
export function proposal(source: string, plan: Plan) {
	requireFact(
		source.length <= 500000 && ["INFO", "MINOR"].includes(plan.severity),
		"Unapproved repair scope",
	);
	const lines = source.split("\n");
	const before = lines[plan.line - 1];
	requireFact(
		Number.isSafeInteger(plan.line) &&
			before &&
			before.length < 200 &&
			!before.includes("\r"),
		"Unrecognized line",
	);
	requireFact(allowedPath(plan.path), "Sensitive path");
	// Only rewrite one standalone built-in import, never equality or parsing semantics.
	requireFact(plan.rule === "typescript:S7772", "Rule is review only");
	const m = /^import [\w{}, *]+ from (["'])([a-z_]+(?:\/[a-z_]+)?)\1;?$/.exec(
		before,
	);
	requireFact(
		m && builtinModules.includes(m[2]) && source.split(before).length === 2,
		"Unsupported import",
	);
	const file = ts.createSourceFile(plan.path, source, ts.ScriptTarget.Latest);
	requireFact(
		file.statements.some(
			(statement) =>
				ts.isImportDeclaration(statement) &&
				file.getLineAndCharacterOfPosition(statement.getStart(file)).line ===
					plan.line - 1 &&
				ts.isStringLiteral(statement.moduleSpecifier) &&
				statement.moduleSpecifier.text === m[2],
		),
		"Not a top-level import",
	);
	const after = before.replace(`from ${m[1]}`, `from ${m[1]}node:`);
	lines[plan.line - 1] = after;
	return { before, after, expected: lines.join("\n") };
}
export function confirmAnalysis(
	task: Task,
	scan: { revision: string; id: string; gate: string; findings: Finding[] },
): Receipt {
	requireFact(
		task.candidate &&
			task.candidate === scan.revision &&
			scan.id &&
			scan.gate === "OK",
		"Gate failed or revision mismatch",
	);
	requireFact(
		scan.findings.length === 0,
		"Candidate still has unresolved findings",
	);
	return { revision: scan.revision, id: scan.id, gate: scan.gate, clear: true };
}
// Kept outside the journal and worker environment. An approval covers one planned diff.
export function approvalFor(t: Task) {
	requireFact(
		t.id === taskKey(t.plan.key) &&
			t.branch === "nightwatch/" + t.id &&
			shaPattern.test(t.base) &&
			allowedPath(t.plan.path) &&
			t.tests &&
			/^[a-f0-9]{64}$/.test(t.tests),
		"Invalid publication identity",
	);
	return digest(
		JSON.stringify([repository, t.base, t.id, t.branch, t.plan.path, t.tests]),
	);
}
export function canOpen(task: Task) {
	const a = task.analysis;
	return Boolean(
		task.session &&
			task.candidate &&
			shaPattern.test(task.candidate) &&
			a?.revision === task.candidate &&
			a.gate === "OK" &&
			a.id &&
			a.clear &&
			task.tests &&
			!task.failure,
	);
}
export async function openReview(
	api: Cloud,
	t: Task,
	save: () => void,
	note: Note,
) {
	requireFact(
		canOpen(t) && t.candidate && t.analysis,
		"Review held pending exact evidence",
	);
	const candidate = t.candidate;
	const prs = await api.git<Pull[]>("/pulls", {
		state: "all",
		head: `${repository.split("/")[0]}:${t.branch}`,
		base: "main",
		per_page: "100",
	});
	requireFact(prs.length <= 1, "Ambiguous review history");
	const verify = (p: Pull) => {
		requireFact(
			p.head.repo.full_name === repository &&
				p.head.ref === t.branch &&
				p.head.sha === t.candidate &&
				p.base.ref === "main" &&
				Number.isSafeInteger(p.number) &&
				p.number > 0,
			"PR mismatch",
		);
		t.pr = p.number;
		t.intent = undefined;
		save();
		note("pull_request", p.state === "open" ? "open" : "closed", {
			url: `${repoUrl}/pull/${p.number}`,
			revision: candidate,
		});
	};
	if (prs.length) {
		verify(prs[0]);
		return;
	}
	requireFact(!t.intent && !t.pr, "Reconcile pending PR intent");
	requireFact(
		(await api.head("main")) === t.base &&
			(await api.head(t.branch)) === t.candidate,
		"Branch moved",
	);
	const check = await api.checks(t.candidate);
	requireFact(check === "passed", "Candidate CI pending or broken");
	const fresh = confirmAnalysis(t, await api.scan(t.branch, t.candidate));
	requireFact(fresh.id === t.analysis.id, "Analysis changed");
	t.intent = "pull_request";
	save();
	note("pull_request", "started");
	const body = [
		`[SonarQube finding](${api.issueUrl(t.plan.key)}) · ${t.plan.rule} at ${t.plan.path} line ${t.plan.line}.`,
		"Tirion added the explicit node: prefix to one built-in import.",
		"Passed npm run check (lint, TypeScript, build and tests), exact diff and Tirion secret scan.",
		`[Quality gate](${api.dashboard(t.branch)}) passed at ${t.candidate}. Analysis ${fresh.id}. No unresolved findings returned.`,
		"Human review required. No automatic merge.",
	].join("\n\n");
	verify(
		await api.git<Pull>(
			"/pulls",
			{},
			"POST",
			{
				title: `Use an explicit Node built-in import in ${t.plan.path}`,
				head: t.branch,
				base: "main",
				body,
			},
			approvalFor(t),
		),
	);
}
const execute = promisify(execFile);
async function run(
	cwd: string,
	command: string,
	args: string[],
	extra: NodeJS.ProcessEnv = {},
	timeout = 120000,
) {
	const env = {
		PATH: process.env.PATH,
		HOME: process.env.HOME,
		LANG: "C.UTF-8",
		GIT_TERMINAL_PROMPT: "0",
		GIT_CONFIG_GLOBAL: "/dev/null",
		GIT_CONFIG_NOSYSTEM: "1",
		...extra,
		DO_NOT_TRACK: "1",
		TIRION_DISABLE_TELEMETRY: "1",
		SONAR_TELEMETRY_DISABLED: "true",
	};
	const { stdout } = await execute(command, args, {
		cwd,
		env,
		timeout,
		maxBuffer: 4_000_000,
		encoding: "utf8",
	});
	return stdout;
}
function vortex(cfg: Config) {
	const env = {
		PATH: process.env.PATH,
		TIRION_HOME: process.env.TIRION_HOME,
		TIRION_VORTEX_CLOUD: cfg.region,
		TIRION_VORTEX_PROJECT: cfg.project,
		TIRION_VORTEX_ORGANIZATION: cfg.organization,
		TIRION_VORTEX_TOKEN: process.env.TIRION_VORTEX_TOKEN,
	};
	requireFact(
		env.PATH && env.TIRION_HOME && env.TIRION_VORTEX_TOKEN,
		"Vortex credentials unavailable",
	);
	return env as Record<string, string>;
}
export async function fix(
	t: Task,
	cfg: Config,
	save: () => void,
	note: Note,
	consume: () => void,
) {
	requireFact(
		cfg.mode === "repair" && !t.intent && t.attempts < 2 && !t.session,
		"Dispatch requires review",
	);
	requireFact(
		shaPattern.test(t.base) && t.id === taskKey(t.plan.key),
		"Unexpected target",
	);
	const root = process.cwd();
	const git = async (...args: string[]) =>
		(
			await run(root, "git", ["-c", "core.hooksPath=/dev/null", ...args])
		).trim();
	requireFact(
		(await git("remote", "get-url", "origin")) === `${repoUrl}.git`,
		"Wrong Git remote",
	);
	requireFact(
		(await git("rev-parse", "HEAD")) === t.base &&
			!(await git("status", "--porcelain")),
		"Checkout must match reviewed main",
	);
	const source = await run(root, "git", ["show", `${t.base}:${t.plan.path}`]);
	const edit = proposal(source, t.plan);
	requireFact(
		!existsSync(resolve(".worktrees")) ||
			realpathSync(resolve(".worktrees")) === resolve(".worktrees"),
		"Unsafe worktree parent",
	);
	const folder = resolve(".worktrees", `${t.id}-${t.attempts + 1}`);
	requireFact(!existsSync(folder), "Reconcile existing worktree");
	const env = vortex(cfg);
	await run(root, "tirion", ["vortex", "status"], env);
	note("vortex", "ready", { project: cfg.project });
	t.intent = "worktree";
	t.folder = folder;
	save();
	note("worktree", "started");
	await git("worktree", "add", "--detach", folder, t.base);
	requireFact(realpathSync(folder) === folder, "Unsafe worktree");
	note("worktree", "created", { base: t.base });
	consume();
	t.attempts++;
	t.intent = "dispatch";
	save();
	const alias = `rnw-${t.id}-${t.attempts}`;
	note("tirion", "started", { alias });
	const brief =
		"Use apply_patch exactly once with this JSON. No other changes. Return a short summary. " +
		JSON.stringify({
			operations: [
				{
					kind: "search_replace",
					path: t.plan.path,
					search: edit.before,
					replace: edit.after,
				},
			],
		});
	const receipt = await dispatch(folder, brief, alias, env);
	t.session = receipt.sessionId;
	t.intent = undefined;
	save();
	note("tirion", "completed", {
		session: t.session,
		durationMs: receipt.durationMs,
	});
}
export async function verifyLocal(t: Task, cfg: Config, note: Note) {
	requireFact(t.session && t.folder && !t.intent, "Unresolved worker result");
	const folder = t.folder;
	requireFact(
		folder === resolve(".worktrees", `${t.id}-${t.attempts}`) &&
			realpathSync(folder) === folder,
		"Unknown worktree",
	);
	const source = await run(process.cwd(), "git", [
		"show",
		`${t.base}:${t.plan.path}`,
	]);
	const edit = proposal(source, t.plan);
	const check = async () => {
		const target = join(folder, t.plan.path);
		requireFact(
			realpathSync(target) === target &&
				readFileSync(target, "utf8") === edit.expected,
			"Unexpected edit",
		);
		requireFact(
			(await run(folder, "git", ["rev-parse", "HEAD"])).trim() === t.base,
			"Worker changed HEAD",
		);
		requireFact(
			(
				await run(folder, "git", [
					"status",
					"--porcelain",
					"--untracked-files=all",
				])
			).trimEnd() === ` M ${t.plan.path}`,
			"Unexpected file changes",
		);
	};
	await check();
	const scan = JSON.parse(
		await run(
			folder,
			"tirion",
			["secrets", "scan", "--json", "--no-progress"],
			{ TIRION_HOME: vortex(cfg).TIRION_HOME, TIRION_OFFLINE: "1" },
		),
	);
	requireFact(
		scan.data?.outcome === "clean" &&
			scan.data?.complete === true &&
			scan.data.scanned_files > 0 &&
			Array.isArray(scan.data.findings) &&
			scan.data.findings.length === 0,
		"Secret scan incomplete",
	);
	note("secret_scan", "passed");
	await run(folder, "npm", [
		"ci",
		"--ignore-scripts",
		"--offline",
		"--no-audit",
		"--no-fund",
	]);
	const output = await run(folder, "npm", ["run", "check"], {}, 300000);
	await check();
	t.tests = digest(edit.expected);
	note("tests", "passed", { content: t.tests, outputHash: digest(output) });
	return { source, content: edit.expected };
}
export async function revalidateFinding(api: Cloud, t: Task, project: string) {
	requireFact(
		(await api.head("main")) === t.base &&
			(await api.checks(t.base)) === "passed",
		"Main or CI changed since review",
	);
	const current = await api.scan("main", t.base);
	const eligible = triage(current.findings, project, new Set());
	requireFact(
		current.revision === t.base &&
			eligible.some(
				(p) =>
					p.key === t.plan.key &&
					p.path === t.plan.path &&
					p.rule === t.plan.rule &&
					p.line === t.plan.line &&
					p.severity === t.plan.severity,
			),
		"Finding changed since review",
	);
}
export async function publishCandidate(
	api: Cloud,
	t: Task,
	edit: { source: string; content: string },
	save: () => void,
	note: Note,
) {
	requireFact(
		t.tests === digest(edit.content) &&
			t.session &&
			t.branch === `nightwatch/${t.id}`,
		"Untested candidate",
	);
	requireFact((await api.head("main")) === t.base, "Main changed");
	let head: string | undefined;
	try {
		head = await api.head(t.branch);
	} catch (e) {
		if (!(e instanceof ServiceError && [404, 422].includes(e.status))) throw e;
	}
	if (!head) {
		requireFact(!t.intent, "Unknown branch creation outcome");
		t.intent = "branch";
		save();
		note("branch", "started", { branch: t.branch });
		await api.git(
			"/git/refs",
			{},
			"POST",
			{
				ref: `refs/heads/${t.branch}`,
				sha: t.base,
			},
			approvalFor(t),
		);
		head = await api.head(t.branch);
		requireFact(head === t.base, "Unexpected new head");
	}
	if (head === t.base) {
		requireFact(
			!t.intent || t.intent === "branch",
			"Reconcile existing candidate intent",
		);
		const original = await api.git<{ sha: string; content: string }>(
			`/contents/${t.plan.path}`,
			{ ref: t.base },
		);
		requireFact(
			Buffer.from(original.content, "base64").toString() === edit.source,
			"Source diverged",
		);
		t.intent = "candidate";
		save();
		note("candidate", "started", { branch: t.branch });
		const r = await api.git<{ commit: { sha: string } }>(
			`/contents/${t.plan.path}`,
			{},
			"PUT",
			{
				branch: t.branch,
				message: "Use an explicit Node built-in import",
				sha: original.sha,
				content: Buffer.from(edit.content).toString("base64"),
			},
			approvalFor(t),
		);
		head = r.commit.sha;
	}
	requireFact(shaPattern.test(head), "Invalid revision");
	const c = await api.git<{
		parents: { sha: string }[];
		files: { filename: string; status: string }[];
	}>(`/commits/${head}`);
	requireFact(
		c.parents.length === 1 &&
			c.parents[0].sha === t.base &&
			c.files.length === 1 &&
			c.files[0].filename === t.plan.path &&
			c.files[0].status === "modified",
		"Unrelated candidate",
	);
	const remote = await api.git<{ content: string; type: string }>(
		`/contents/${t.plan.path}`,
		{ ref: head },
	);
	requireFact(
		remote.type === "file" &&
			Buffer.from(remote.content, "base64").toString() === edit.content,
		"Candidate content mismatch",
	);
	t.candidate = head;
	t.intent = undefined;
	save();
	note("candidate", "verified", { revision: head, branch: t.branch });
}
