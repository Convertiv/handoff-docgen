import assert from "node:assert/strict";

const pkg = await import("handoff-docgen");

assert.equal(typeof pkg.generateDocs, "function");
assert.equal(typeof pkg.createGenerator, "function");

console.log("esm-consumer: ok");
