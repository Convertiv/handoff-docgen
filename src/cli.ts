#!/usr/bin/env node
import path from "node:path";
import { generateDocs } from "./generate.js";
import { writeGeneratedDocs } from "./internal/exporter.js";

interface CliArgs {
  dir: string;
  out: string;
  maxDepth: number;
  tsconfig: string;
  projectRoot?: string;
  pathMode: "absolute" | "relative";
  excludeDirectories: string[];
}

const DEFAULT_ARGS: CliArgs = {
  dir: "./src/components",
  out: "./dist/docs.generated.json",
  maxDepth: 7,
  tsconfig: "./tsconfig.json",
  pathMode: "relative",
  excludeDirectories: []
};

/**
 * Prints CLI usage and supported flags.
 */
function printHelp(): void {
  console.log(`handoff-docgen

Usage:
  handoff-docgen --dir <path> --out <path> [options]

Options:
  --dir <path>               Directory to scan for .tsx components (default: ./src/components)
  --out <path>               Output JSON file (default: ./dist/docs.generated.json)
  --tsconfig <path>          TypeScript config path (default: ./tsconfig.json)
  --max-depth <number>       Recursive type expansion depth (default: 7)
  --path-mode <mode>         Path serialization mode: relative | absolute (default: relative)
  --project-root <path>      Base path for relative output mode
  --exclude-dir <name>       Directory name to skip (repeatable)
  --help                     Show this help message
`);
}

/**
 * Parses and validates CLI arguments.
 * Throws on unknown flags or missing values to avoid silent misconfiguration.
 */
function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { ...DEFAULT_ARGS, excludeDirectories: [...DEFAULT_ARGS.excludeDirectories] };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--help") {
      printHelp();
      process.exit(0);
    }
    const value = argv[i + 1];

    if (token === "--exclude-dir") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      args.excludeDirectories.push(value);
      i += 1;
    } else if (token === "--dir") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      args.dir = value;
      i += 1;
    } else if (token === "--out") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      args.out = value;
      i += 1;
    } else if (token === "--max-depth") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      const asNumber = Number(value);
      if (!Number.isFinite(asNumber) || asNumber < 1) {
        throw new Error(`Invalid --max-depth value: ${value}`);
      }
      args.maxDepth = Math.floor(asNumber);
      i += 1;
    } else if (token === "--tsconfig") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      args.tsconfig = value;
      i += 1;
    } else if (token === "--project-root") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      args.projectRoot = value;
      i += 1;
    } else if (token === "--path-mode") {
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${token}`);
      }
      if (value !== "absolute" && value !== "relative") {
        throw new Error(`Invalid --path-mode value: ${value}`);
      }
      args.pathMode = value;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }

  return args;
}

/**
 * CLI entrypoint. Generates docs then writes them to the requested JSON file.
 */
async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const out = path.resolve(args.out);

  const docs = await generateDocs({
    componentDirectory: args.dir,
    tsconfigPath: args.tsconfig,
    maxDepth: args.maxDepth,
    projectRoot: args.projectRoot,
    pathMode: args.pathMode,
    excludeDirectories: args.excludeDirectories
  });
  await writeGeneratedDocs(out, docs);

  console.log(
    `Generated ${docs.components.length} component docs from ${docs.metadata.fileCount} files -> ${out}`
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Doc generation failed: ${message}`);
  process.exitCode = 1;
});
