import assert from "node:assert/strict";
import { mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateDocs } from "handoff-docgen";

const dir = await mkdtemp(path.join(tmpdir(), "handoff-docgen-"));
const tsconfigPath = path.join(dir, "tsconfig.json");
const componentPath = path.join(dir, "Card.tsx");
const importedPath = path.join(dir, "size.ts");

const writeComponent = (prop) =>
  writeFile(
    componentPath,
    `import type { Size } from "./size";\nexport const Card = (props: { size: Size; ${prop}: string }) => null as any;`
  );
const writeSize = (members) => writeFile(importedPath, `export type Size = ${members};`);

async function describeProps() {
  const { components } = await generateDocs({ componentDirectory: dir, tsconfigPath });
  return components[0].props.map(({ name, deepType }) => [name, deepType.members ?? deepType.display]);
}

try {
  await writeFile(
    tsconfigPath,
    JSON.stringify({ compilerOptions: { strict: true, jsx: "preserve", types: [] }, include: ["."] })
  );
  await writeComponent("before");
  await writeSize(`"sm" | "md"`);
  assert.deepEqual(await describeProps(), [["before", "string"], ["size", [`"md"`, `"sm"`]]]);

  await writeComponent("edited");
  assert.deepEqual(await describeProps(), [["edited", "string"], ["size", [`"md"`, `"sm"`]]]);

  await writeSize(`"sm" | "xl"`);
  assert.deepEqual(await describeProps(), [["edited", "string"], ["size", [`"sm"`, `"xl"`]]]);

  // Replaced by a file with the same modified time.
  const { atime, mtime } = await stat(importedPath);
  await utimes(importedPath, atime, mtime);
  await describeProps();
  await writeSize(`"sm" | "huge"`);
  await utimes(importedPath, atime, mtime);
  assert.deepEqual(await describeProps(), [["edited", "string"], ["size", [`"huge"`, `"sm"`]]]);
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log("edited-files: ok");
