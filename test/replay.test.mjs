import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const entry = fileURLToPath(new URL("../ops/replay.mjs", import.meta.url));
function run(t, args) {
	const cwd = mkdtempSync(join(tmpdir(), "nightwatch-replay-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const result = spawnSync(process.execPath, [entry, ...args], {
		cwd,
		timeout: 30000,
		encoding: "utf8",
		env: { PATH: process.env.PATH },
	});
	assert.ifError(result.error);
	return { ...result, html: join(cwd, "reports/replay/morning-report.html") };
}
test("default replay verifies the bundled bytes and reproduces the reviewed report", (t) => {
	const result = run(t, []);
	assert.equal(result.status, 0);
	assert.deepEqual(
		readFileSync(result.html),
		readFileSync(
			new URL("../evidence/replay/morning-report.html", import.meta.url),
		),
	);
	assert.doesNotMatch(
		result.stdout,
		/\d{4}-\d{2}-\d{2}T|workflow_checkpoint_|run_[0-9a-f]/,
	);
});
test("overnight-only replay keeps the later check separate", (t) => {
	const result = run(t, ["--overnight-only"]);
	assert.equal(result.status, 0);
	assert.doesNotMatch(readFileSync(result.html, "utf8"), /CI rechecked at/);
});
test("replay rejects custom input locations before writing a report", (t) => {
	const result = run(t, ["evidence/overnight", "other-directory"]);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /Use npm run replay/);
	assert.equal(existsSync(result.html), false);
});
