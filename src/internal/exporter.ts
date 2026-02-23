import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { GeneratedDocs } from "../types.js";

/**
 * Writes generated docs JSON to disk, creating parent directories if needed.
 */
export async function writeGeneratedDocs(
  outputPath: string,
  docs: GeneratedDocs
): Promise<void> {
  const absolute = path.resolve(outputPath);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, JSON.stringify(docs, null, 2), "utf8");
}
