import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const locked = JSON.parse(readFileSync("package-lock.json")).packages;
const manifest = JSON.parse(readFileSync("package.json"));
for (const field of ["dependencies", "devDependencies"]) {
	assert.deepEqual(manifest[field], locked[""][field]);
	for (const [name, v] of Object.entries(manifest[field])) {
		assert.equal(locked["node_modules/" + name].version, v);
	}
}
for (const [name, p] of Object.entries(locked)) {
	if (!name) continue;
	assert.match(p.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
	assert.equal(new URL(p.resolved).origin, "https://registry.npmjs.org");
	assert.ok(!p.hasInstallScript);
	console.log(name, p.version, "sha512 / registry / no install hook declared");
}
console.log(
	"Lock entries:",
	Object.keys(locked).length - 1,
	". Advisory status not established.",
);
