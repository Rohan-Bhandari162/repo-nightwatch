import test from "node:test";
import assert from "node:assert/strict";
import { get } from "node:http";
import { once } from "node:events";
import { dashboard } from "../src/cli.ts";

test("live dashboard restricts hosts, routes and methods and hides local error details", async (t) => {
	let broken = false;
	const server = dashboard(() => {
		if (broken) throw new Error("private diagnostics");
		return [];
	});
	t.after(() => server.close());
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const port = server.address().port;
	const read = (path, method = "GET", host = "127.0.0.1:" + port) =>
		new Promise((resolve, reject) => {
			get(
				{
					host: "127.0.0.1",
					port,
					path,
					method,
					headers: { Host: host },
					agent: false,
				},
				(r) => {
					let body = "";
					r.on("data", (b) => (body += b));
					r.on("end", () =>
						resolve({ body, status: r.statusCode, headers: r.headers }),
					);
				},
			).on("error", reject);
		});
	const ok = await read("/");
	assert.equal(ok.status, 200);
	assert.equal(ok.headers["cache-control"], "no-store");
	assert.match(ok.headers["content-security-policy"], /frame-ancestors 'none'/);
	assert.match(ok.body, /Shift overview/);
	assert.match(
		(await read("/morning-report.md")).headers["content-type"],
		/^text\/plain/,
	);
	assert.match((await read("/morning-report.html")).body, /Morning report/);
	for (const args of [
		["/events.jsonl"],
		["/", "HEAD"],
		["/", "GET", "example.org"],
	])
		assert.equal((await read(...args)).status, 404);
	broken = true;
	const error = await read("/");
	assert.equal(error.status, 503);
	assert.doesNotMatch(error.body, /private diagnostics/);
});
