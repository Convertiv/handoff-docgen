import path from "node:path";
import ts from "typescript";

export interface LoadedTsConfig {
  tsconfigPath: string;
  projectRoot: string;
  compilerOptions: ts.CompilerOptions;
}

/**
 * Loads and validates tsconfig, returning compiler options and project root.
 * Fails fast with flattened diagnostics when config parsing errors exist.
 */
export function loadTsConfig(tsconfigPathInput: string): LoadedTsConfig {
  const tsconfigPath = path.resolve(tsconfigPathInput);
  const config = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (config.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(config.error.messageText, "\n")
    );
  }

  const projectRoot = path.dirname(tsconfigPath);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, projectRoot);
  if (parsed.errors.length > 0) {
    const message = parsed.errors
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))
      .join("\n");
    throw new Error(`Invalid tsconfig at ${tsconfigPath}:\n${message}`);
  }

  return {
    tsconfigPath,
    projectRoot,
    compilerOptions: parsed.options
  };
}
