import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateDocs } from "handoff-docgen";

const PRELUDE = `
declare function memo<P>(component: (props: P) => any): (props: P) => any;
interface P { size?: "sm" | "lg" }
/** Desc */
`;

const FIXTURES = {
  "NamedFn.tsx": `export default function CardA({ size = "sm" }: P) { return null as any; }`,
  "Ident.tsx": `const CardB = ({ size = "sm" }: P) => null as any;\nexport default CardB;`,
  "Memo.tsx": `const CardC = ({ size = "sm" }: P) => null as any;\nexport default memo(CardC);`,
  "Anonymous.tsx": `export default ({ size = "sm" }: P) => null as any;`,
  "Both.tsx": `export const CardD = ({ size = "sm" }: P) => null as any;\nexport default CardD;`,
  // The file is named after another export, whose docs must not leak into the default.
  "Named.tsx": `export const Named = ({ size = "sm" }: P) => null as any;\nconst Other = (props: P) => null as any;\nexport default Other;`
};

const dir = await mkdtemp(path.join(tmpdir(), "handoff-docgen-"));
try {
  const tsconfigPath = path.join(dir, "tsconfig.json");
  await writeFile(
    tsconfigPath,
    JSON.stringify({ compilerOptions: { strict: true, jsx: "preserve", types: [] }, include: ["."] })
  );
  for (const [file, source] of Object.entries(FIXTURES)) {
    await writeFile(path.join(dir, file), PRELUDE + source);
  }

  const { components } = await generateDocs({ componentDirectory: dir, tsconfigPath });
  const byKey = Object.fromEntries(
    components.map((component) => [`${component.sourceFile}:${component.name}`, component])
  );

  // Consumers find a default export by the name "default".
  assert.deepEqual(Object.keys(byKey).sort(), [
    "Anonymous.tsx:default",
    "Both.tsx:CardD",
    "Both.tsx:default",
    "Ident.tsx:default",
    "Memo.tsx:default",
    "Named.tsx:Named",
    "Named.tsx:default",
    "NamedFn.tsx:default"
  ]);
  for (const key of ["NamedFn.tsx:default", "Ident.tsx:default", "Both.tsx:CardD", "Both.tsx:default"]) {
    assert.equal(byKey[key].description, "Desc", key);
    assert.equal(byKey[key].props[0].defaultValue, "sm", key);
  }
  // The real type, not the "enum" that docgen reports for every union.
  for (const { name, props } of components) {
    assert.deepEqual(props[0].docgenType.split(" | ").sort(), ['"lg"', '"sm"', "undefined"], name);
  }
  assert.equal(byKey["Named.tsx:default"].description, undefined);
  assert.equal(byKey["Named.tsx:default"].props[0].defaultValue, undefined);
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log("default-exports: ok");
