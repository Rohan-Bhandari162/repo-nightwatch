import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { join } from "node:path";
import { configuration, Hold, requireFact } from "./cloud.ts";
import { readEvents } from "./ledger.ts";
import { report, writeReport } from "./report.ts";
import { home, supervise } from "./shift.ts";

export function dashboard(rows: () => ReturnType<typeof readEvents>) {
	const server = createServer((req, res) => {
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
		);
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader("Cache-Control", "no-store");
		const port = req.socket.localPort;
		const path = req.url ?? "";
		if (
			![`127.0.0.1:${port}`, `localhost:${port}`].includes(
				req.headers.host ?? "",
			) ||
			req.method !== "GET" ||
			!["/", "/morning-report.html", "/morning-report.md"].includes(path)
		) {
			res.writeHead(404).end();
			return;
		}
		try {
			const view = report(rows(), path === "/");
			const md = path.endsWith(".md");
			res.setHeader(
				"Content-Type",
				`${md ? "text/plain" : "text/html"}; charset=utf-8`,
			);
			res.end(md ? view.markdown : view.html);
		} catch {
			res.writeHead(503).end("Ledger unavailable. Check the supervisor.");
		}
	});
	return server;
}
async function main() {
	const action = process.argv[2];
	const root = home();
	const rows = () => readEvents(join(root, "runs"));
	if (action === "report") {
		writeReport(join(root, "reports"), rows());
		return;
	}
	if (action === "dashboard") {
		const port = Number(process.env.PORT || 4317);
		requireFact(
			Number.isInteger(port) && port >= 1024 && port <= 65535,
			"Invalid dashboard port",
		);
		const server = dashboard(rows);
		server.on("error", () => {
			console.error("Dashboard could not bind to the requested local port");
			process.exitCode = 1;
		});
		server.listen(port, "127.0.0.1", () =>
			console.log(`Dashboard http://127.0.0.1:${port}`),
		);
		return;
	}
	requireFact(
		action === "once" || action === "start" || action === "resume",
		"Use once, start, resume, report or dashboard",
	);
	const controller = new AbortController();
	for (const signal of ["SIGINT", "SIGTERM"])
		process.once(signal, () => controller.abort());
	const result = await supervise({
		root,
		cfg: configuration(),
		action,
		signal: controller.signal,
	});
	console.log(
		result.id,
		result.closed ? "finished" : "paused",
		result.scans,
		"scans. See reports/morning-report.html",
	);
	if (result.errors) process.exitCode = 1;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
	main().catch((e) => {
		console.error(
			e instanceof Hold
				? e.message
				: "Supervisor stopped. Inspect local checkpoints before resuming.",
		);
		process.exitCode = 1;
	});
