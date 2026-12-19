import { allowedPath } from "./triage.ts";
import { setTimeout as delay } from "node:timers/promises";
import type { Finding } from "./triage.ts";

export const repository = "Rohan-Bhandari162/repo-nightwatch";
export const repoUrl = `https://github.com/${repository}`;
export const shaPattern = /^[0-9a-f]{40}$/;
export class Hold extends Error {}
export class ServiceError extends Error {
	status: number;
	retry: number;
	constructor(service: string, status: number, retry = 0) {
		super(`${service} HTTP ${status}`);
		this.status = status;
		this.retry = retry;
	}
}
export function requireFact(ok: unknown, message: string): asserts ok {
	if (!ok) throw new Hold(message);
}
type Query = Record<string, string>;
export type Fetcher = (input: URL, init: RequestInit) => Promise<Response>;
export type Config = {
	project: string;
	organization: string;
	region: "eu" | "us";
	branch: string;
	mode: "observe" | "repair";
	interval: number;
	budget: number;
	hours: number;
	advisory: boolean;
};
export function configuration(env: NodeJS.ProcessEnv = process.env): Config {
	const project = env.SONAR_PROJECT_KEY || "",
		organization = env.SONAR_ORGANIZATION || "";
	const branch = env.WATCH_BRANCH || "main",
		region = env.TIRION_VORTEX_CLOUD || "eu";
	const mode = env.WATCH_MODE || "observe";
	requireFact(
		!env.GITHUB_REPOSITORY || env.GITHUB_REPOSITORY === repository,
		"Repository mismatch",
	);
	requireFact(region === "eu" || region === "us", "Unsupported cloud region");
	requireFact(mode === "observe" || mode === "repair", "Unsupported mode");
	requireFact(
		branch === "main" || branch === "feat/nightwatch",
		"Unsupported base",
	);
	requireFact(
		[project, organization].every((k) => /^[\w.:-]{0,200}$/.test(k)),
		"Invalid Sonar identifiers",
	);
	if (mode === "repair") {
		requireFact(
			branch === "main" && project && organization,
			"Repair requires the main branch and a Sonar project",
		);
		requireFact(
			env.GITHUB_TOKEN &&
				env.SONAR_TOKEN &&
				env.TIRION_VORTEX_TOKEN &&
				env.TIRION_HOME,
			"Missing secure connection",
		);
		requireFact(env.TIRION_OFFLINE !== "1", "Offline Tirion cannot use Vortex");
	}
	function number(key: string, base: number, min: number, max: number) {
		const n = Number(env[key] ?? base);
		requireFact(Number.isInteger(n) && n >= min && n <= max, `Invalid ${key}`);
		return n;
	}
	return {
		project,
		organization,
		branch,
		mode,
		region,
		interval: number("SCAN_SECONDS", 300, 60, 3600),
		budget: number("MAX_DISPATCHES", 3, 0, 12),
		hours: number("SHIFT_HOURS", 6, 1, 24),
		advisory: env.WATCH_ADVISORY === "1" || mode === "repair",
	};
}
export function cleanIssues(raw: unknown): Finding[] {
	requireFact(Array.isArray(raw), "Missing issues");
	return raw.map((i) => {
		requireFact(
			i &&
				["key", "component", "rule", "status", "severity", "type"].every(
					(k) => typeof i[k] === "string",
				) &&
				/^[\w-]{1,120}$/.test(i.key),
			"Malformed issue",
		);
		return {
			key: i.key,
			component: i.component,
			rule: i.rule,
			status: i.status,
			severity: i.severity,
			type: i.type,
			line: i.line,
			message: "",
		};
	});
}
export type Pull = {
	number: number;
	state: string;
	head: { sha: string; ref: string; repo: { full_name: string } };
	base: { ref: string };
};
const defaultTiming = Object.freeze({ timeoutMs: 20000, backoffMs: 1000 });
export function client(
	config: Config,
	request: Fetcher = fetch,
	env: NodeJS.ProcessEnv = process.env,
	timing: Readonly<{ timeoutMs: number; backoffMs: number }> = defaultTiming,
) {
	const sonar =
		config.region === "eu" ? "https://sonarcloud.io" : "https://sonarqube.us";
	const root = `https://api.github.com/repos/${repository}`;
	const api = async <T>(
		service: "GitHub" | "SonarQube",
		path: string,
		q: Query = {},
		method = "GET",
		body?: unknown,
		approval?: string,
	): Promise<T> => {
		const git = service === "GitHub";
		const url = new URL((git ? root : `${sonar}/api`) + path);
		requireFact(
			url.href.startsWith(`${git ? root : `${sonar}/api`}/`),
			"Invalid request path",
		);
		url.search = new URLSearchParams(q).toString();
		requireFact(
			method === "GET" ||
				(git && config.mode === "repair" && ["POST", "PUT"].includes(method)),
			"Write disabled",
		);
		if (method !== "GET") {
			const validPath =
				method === "POST"
					? path === "/git/refs" || path === "/pulls"
					: path.startsWith("/contents/") &&
						allowedPath(path.slice("/contents/".length));
			requireFact(
				validPath &&
					approval &&
					/^[a-f0-9]{64}$/.test(approval) &&
					approval === env.NIGHTWATCH_APPROVED_PATCH,
				"Human patch approval required",
			);
		}
		const token = git ? env.GITHUB_TOKEN : env.SONAR_TOKEN;
		const headers: Record<string, string> = {
			Accept: "application/json",
			"User-Agent": "RepoNightwatch",
			"Cache-Control": "no-cache",
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		if (body) headers["Content-Type"] = "application/json";
		for (let i = 0; ; i++) {
			try {
				const response = await request(url, {
					method,
					headers,
					redirect: "error",
					signal: AbortSignal.timeout(timing.timeoutMs),
					body: body ? JSON.stringify(body) : undefined,
				});
				if (!response.ok) {
					const reset =
						Number(response.headers.get("x-ratelimit-reset")) * 1000 -
						Date.now();
					const retry = Math.max(
						Number(response.headers.get("retry-after")) * 1000 || 0,
						response.headers.get("x-ratelimit-remaining") === "0" ? reset : 0,
						0,
					);
					throw new ServiceError(service, response.status, retry);
				}
				return (await response.json()) as T;
			} catch (err) {
				const problem =
					err instanceof ServiceError ? err : new ServiceError(service, 0);
				if (
					method !== "GET" ||
					i >= 2 ||
					problem.retry > 0 ||
					(problem.status > 0 && problem.status < 500)
				)
					throw problem;
				await delay(timing.backoffMs * 2 ** i);
			}
		}
	};
	const git = <T>(
		path: string,
		q?: Query,
		method?: string,
		body?: unknown,
		approval?: string,
	) => api<T>("GitHub", path, q, method, body, approval);
	const sq = <T>(path: string, q: Query) => api<T>("SonarQube", path, q);
	async function head(branch: string) {
		const c = await git<{ sha: string }>(
			`/commits/${encodeURIComponent(branch)}`,
		);
		requireFact(shaPattern.test(c.sha), "Invalid commit");
		return c.sha;
	}
	async function checks(sha: string) {
		const runs = await git<{
			total_count: number;
			check_runs: {
				status: string;
				conclusion: string | null;
				app?: { slug?: string };
				details_url?: string;
				name?: string;
				id?: number;
				head_sha?: string;
			}[];
		}>(`/commits/${sha}/check-runs`, { per_page: "100" });
		const states = await git<{ total_count: number; state: string }>(
			`/commits/${sha}/status`,
			{ per_page: "100" },
		);
		requireFact(
			Array.isArray(runs.check_runs) &&
				Number.isSafeInteger(states.total_count) &&
				states.total_count >= 0,
			"Invalid CI response",
		);
		if (runs.total_count !== runs.check_runs.length) return "unknown";
		// Observation can run on the very commit being watched. Ignore only
		// this active job, never a different workflow, a failure or a repair check.
		const ownRun = env.GITHUB_RUN_ID;
		const observing =
			config.mode === "observe" &&
			env.GITHUB_ACTIONS === "true" &&
			env.GITHUB_SHA === sha &&
			ownRun &&
			/^[1-9]\d*$/.test(ownRun) &&
			(env.GITHUB_JOB === "begin" || env.GITHUB_JOB === "finish");
		const checks = runs.check_runs.filter(
			(r) =>
				!(
					observing &&
					r.status === "in_progress" &&
					r.conclusion === null &&
					r.app?.slug === "github-actions" &&
					r.name === env.GITHUB_JOB &&
					r.head_sha === sha &&
					Number.isSafeInteger(r.id) &&
					r.details_url === `${repoUrl}/actions/runs/${ownRun}/job/${r.id}`
				),
		);

		if (
			checks.some(
				(r) =>
					r.status === "completed" &&
					!["success", "neutral", "skipped"].includes(r.conclusion ?? ""),
			) ||
			["error", "failure"].includes(states.state)
		)
			return "failed";
		if (
			checks.some((r) => r.status !== "completed") ||
			(states.total_count > 0 && states.state !== "success")
		)
			return "pending";
		if (states.total_count || checks.some((r) => r.conclusion === "success"))
			return "passed";
		return checks.length ? "unknown" : "absent";
	}
	async function analysis(branch: string) {
		const r = await sq<{ analyses: { key: string; revision?: string }[] }>(
			"/project_analyses/search",
			{ project: config.project, branch, ps: "1" },
		);
		return r.analyses[0];
	}
	async function issues(scope: Query) {
		const list: Finding[] = [];
		const seen = new Set<string>();
		let total: number | undefined;
		for (let page = 1; page <= 10; page++) {
			const r = await sq<{ issues: unknown; paging: { total: number } }>(
				"/issues/search",
				{
					componentKeys: config.project,
					...scope,
					resolved: "false",
					p: String(page),
					ps: "100",
				},
			);
			const batch = cleanIssues(r.issues);
			total ??= r.paging?.total;
			requireFact(
				Number.isSafeInteger(total) &&
					total === r.paging?.total &&
					total >= 0 &&
					list.length + batch.length <= total &&
					(total === 0 || batch.length > 0),
				"Inconsistent issue count",
			);
			for (const issue of batch) {
				requireFact(!seen.has(issue.key), "Duplicate issue page");
				seen.add(issue.key);
				list.push(issue);
			}
			if (list.length === r.paging.total) return list;
		}
		throw new Hold("Issue scan incomplete");
	}
	async function scan(branch: string, sha: string) {
		const a = await analysis(branch);
		requireFact(a?.revision === sha && a.key, "Analysis is missing or stale");
		const gate = await sq<{ projectStatus: { status: string } }>(
			"/qualitygates/project_status",
			{ analysisId: a.key },
		);
		const findings = await issues({ branch });
		const final = await analysis(branch);
		requireFact(
			final?.key === a.key && final.revision === sha,
			"Analysis changed while scanning",
		);
		requireFact(
			typeof gate.projectStatus.status === "string",
			"Gate unavailable",
		);
		return {
			id: a.key,
			revision: sha,
			gate: gate.projectStatus.status,
			findings,
		};
	}
	// A pull-request snapshot is informational and never authorizes publication.
	async function observePull(branch: string, sha: string) {
		requireFact(
			config.mode === "observe" && branch === "feat/nightwatch",
			"Invalid PR observation",
		);
		type Entry = {
			key: string;
			branch: string;
			base: string;
			url: string;
			commit?: { sha: string };
			analysisDate?: string;
			status?: { qualityGateStatus?: string };
		};
		async function snapshot() {
			const data = await sq<{ pullRequests: Entry[] }>(
				"/project_pull_requests/list",
				{ project: config.project },
			);
			return data.pullRequests.find(
				(entry) =>
					entry.branch === branch &&
					entry.base === "main" &&
					entry.commit?.sha === sha &&
					/^\d+$/.test(entry.key) &&
					entry.url === repoUrl + "/pull/" + entry.key,
			);
		}
		const before = await snapshot();
		if (!before?.analysisDate || !before.status?.qualityGateStatus) return;
		const findings = await issues({ pullRequest: before.key });
		const after = await snapshot();
		requireFact(
			before.key === after?.key &&
				before.analysisDate === after.analysisDate &&
				before.status.qualityGateStatus === after.status?.qualityGateStatus,
			"PR analysis changed during scan",
		);
		const url =
			sonar +
			"/dashboard?" +
			new URLSearchParams({ id: config.project, pullRequest: before.key });
		return {
			number: before.key,
			date: before.analysisDate,
			gate: before.status.qualityGateStatus,
			findings,
			url,
		};
	}
	const dashboard = (branch: string) =>
		`${sonar}/dashboard?${new URLSearchParams({ id: config.project, branch })}`;
	const issueUrl = (key: string) =>
		sonar +
		"/project/issues?" +
		new URLSearchParams({ id: config.project, open: key, issues: key });
	async function reviews() {
		const open = await git<Pull[]>("/pulls", {
			base: "main",
			state: "open",
			per_page: "100",
		});
		requireFact(
			Array.isArray(open) && open.length < 100,
			"Incomplete review list",
		);
		return open
			.filter(
				(p) =>
					p.head?.repo?.full_name === repository &&
					p.head?.ref?.startsWith("nightwatch/") &&
					Number.isSafeInteger(p.number),
			)
			.map((p) => p.number);
	}
	return {
		git,
		head,
		checks,
		scan,
		analysis,
		dashboard,
		issueUrl,
		reviews,
		observePull,
	};
}
export type Cloud = ReturnType<typeof client>;
