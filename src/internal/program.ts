import { statSync, type Stats } from "node:fs";
import type ts from "typescript";

type TypeScript = typeof ts;

interface CachedFile {
  mtimeMs: number;
  size: number;
  sourceFile: ts.SourceFile;
}

type FileCache = Map<string, CachedFile>;

/**
 * Parsed files, kept for the life of the process. A parsed file is only valid for
 * the TypeScript copy and the compiler options it was parsed and bound with.
 */
const fileCaches = new Map<TypeScript, Map<string, FileCache>>();

function getFileCache(typescript: TypeScript, options: ts.CompilerOptions): FileCache {
  let cachesByOptions = fileCaches.get(typescript);
  if (!cachesByOptions) {
    cachesByOptions = new Map();
    fileCaches.set(typescript, cachesByOptions);
  }

  const optionsKey = JSON.stringify(options);
  let files = cachesByOptions.get(optionsKey);
  if (!files) {
    files = new Map();
    cachesByOptions.set(optionsKey, files);
  }
  return files;
}

function getStats(fileName: string): Stats | undefined {
  try {
    return statSync(fileName);
  } catch {
    return undefined;
  }
}

function getCacheKey(
  fileName: string,
  languageVersionOrOptions: ts.ScriptTarget | ts.CreateSourceFileOptions
): string {
  const { languageVersion, impliedNodeFormat } =
    typeof languageVersionOrOptions === "object"
      ? languageVersionOrOptions
      : { languageVersion: languageVersionOrOptions, impliedNodeFormat: undefined };
  return JSON.stringify([fileName, languageVersion, impliedNodeFormat]);
}

/**
 * Creates a program that reuses files parsed by earlier programs in this process.
 *
 * Only parsed files are shared, never the program: type creation order, and so the
 * order of union members, depends on what a program has already checked.
 */
export function createProgram(
  typescript: TypeScript,
  rootNames: string[],
  options: ts.CompilerOptions
): ts.Program {
  const files = getFileCache(typescript, options);
  const host = typescript.createCompilerHost(options);
  const parse = host.getSourceFile.bind(host);

  host.getSourceFile = (fileName, languageVersionOrOptions, ...rest) => {
    const stats = getStats(fileName);
    if (!stats) {
      return parse(fileName, languageVersionOrOptions, ...rest);
    }

    const { mtimeMs, size } = stats;
    const key = getCacheKey(fileName, languageVersionOrOptions);
    const cached = files.get(key);
    // Size catches replaced files whose modified time was preserved or normalized.
    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      return cached.sourceFile;
    }

    const sourceFile = parse(fileName, languageVersionOrOptions, ...rest);
    if (sourceFile) {
      files.set(key, { mtimeMs, size, sourceFile });
    }
    return sourceFile;
  };

  return typescript.createProgram({ rootNames, options, host });
}
