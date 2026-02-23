import { readdir } from "node:fs/promises";
import path from "node:path";

const TSX_EXT = ".tsx";
const DEFAULT_EXCLUDED_DIRS = new Set([
  "node_modules",
  ".git",
  ".turbo",
  ".next",
  "dist",
  "build",
  "coverage"
]);

/**
 * Discovers candidate React component source files under a target directory.
 *
 * Uses iterative traversal (queue) to avoid unbounded async recursion
 * on large trees, and returns deterministic alphabetically sorted paths.
 */
export async function scanComponentFiles(
  targetDir: string,
  options?: { excludeDirectories?: string[] }
): Promise<string[]> {
  const absoluteDir = path.resolve(targetDir);
  const discovered: string[] = [];
  const excludedDirs = new Set(DEFAULT_EXCLUDED_DIRS);
  for (const entry of options?.excludeDirectories ?? []) {
    excludedDirs.add(entry);
  }
  const queue = [absoluteDir];

  while (queue.length > 0) {
    const currentDir = queue.pop()!;
    const entries = await readdir(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || excludedDirs.has(entry.name)) {
          continue;
        }
        queue.push(fullPath);
        continue;
      }

      if (entry.isFile() && fullPath.endsWith(TSX_EXT)) {
        discovered.push(fullPath);
      }
    }
  }
  discovered.sort((a, b) => a.localeCompare(b));
  return discovered;
}
