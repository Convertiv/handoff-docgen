import { readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { buildComponentDocs } from "./internal/deep-mapper.js";
import { runDocgen } from "./internal/docgen-runner.js";
import { scanComponentFiles } from "./internal/scanner.js";
import { loadTsConfig } from "./internal/tsconfig.js";
import type { DocGenerator, GenerateDocsOptions, GeneratedDocs } from "./types.js";

const DEFAULT_MAX_DEPTH = 7;

/**
 * Reads the target project's react-docgen-typescript version for metadata output.
 */
async function getDocgenVersion(repoRoot: string): Promise<string | undefined> {
  try {
    const packageJson = await readFile(path.join(repoRoot, "package.json"), "utf8");
    const parsed = JSON.parse(packageJson) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return (
      parsed.dependencies?.["react-docgen-typescript"] ??
      parsed.devDependencies?.["react-docgen-typescript"]
    );
  } catch {
    return undefined;
  }
}

/**
 * Converts absolute processing paths into API output paths.
 * Relative mode keeps output portable across machines/CI paths.
 */
function toOutputPath(
  absolutePath: string,
  mode: "absolute" | "relative",
  projectRoot: string
): string {
  if (mode === "absolute") {
    return absolutePath;
  }

  const relative = path.relative(projectRoot, absolutePath);
  return relative.startsWith("..") ? absolutePath : relative || ".";
}

/**
 * Generates component documentation in memory.
 *
 * This is the primary API for integrations that want to control persistence
 * (write JSON files, store in DB, send over network, etc.).
 */
export async function generateDocs(
  options: GenerateDocsOptions
): Promise<GeneratedDocs> {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const pathMode = options.pathMode ?? "relative";
  const tsconfig = loadTsConfig(options.tsconfigPath);
  const projectRoot = path.resolve(options.projectRoot ?? tsconfig.projectRoot);
  const componentDirectory = path.resolve(options.componentDirectory);

  const componentFiles = await scanComponentFiles(componentDirectory, {
    excludeDirectories: options.excludeDirectories
  });
  if (!componentFiles.length) {
    throw new Error(`No .tsx component files found in ${componentDirectory}`);
  }

  const baselineDocs = runDocgen(tsconfig, componentFiles);
  const components = buildComponentDocs(componentFiles, baselineDocs, {
    tsconfig,
    maxDepth
  }).map((component) => ({
    ...component,
    sourceFile: toOutputPath(path.resolve(component.sourceFile), pathMode, projectRoot)
  }));

  return {
    metadata: {
      generatedAt: new Date().toISOString(),
      inputDirectory: toOutputPath(componentDirectory, pathMode, projectRoot),
      fileCount: componentFiles.length,
      maxDepth,
      versions: {
        typescript: ts.version,
        reactDocgenTypescript: await getDocgenVersion(projectRoot)
      }
    },
    components
  };
}

/**
 * Creates a reusable generator instance for repeated runs with shared defaults.
 */
export function createGenerator(baseOptions: GenerateDocsOptions): DocGenerator {
  return {
    async generate(overrides = {}) {
      return generateDocs({
        ...baseOptions,
        ...overrides
      });
    }
  };
}
