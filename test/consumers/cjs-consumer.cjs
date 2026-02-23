const assert = require("node:assert/strict");

const pkg = require("handoff-docgen");

assert.equal(typeof pkg.generateDocs, "function");
assert.equal(typeof pkg.createGenerator, "function");

console.log("cjs-consumer: ok");
