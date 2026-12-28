import {
  withCompilerOptions,
  type ParserOptions
} from "react-docgen-typescript";
import type { BaselineDocgenComponent } from "../types.js";
import docgenTypescript from "./docgen-typescript.cjs";
import { createProgram } from "./program.js";
import type { LoadedTsConfig } from "./tsconfig.js";

/**
 * Runs react-docgen-typescript to collect baseline component/prop metadata.
 */
export function runDocgen(
  tsconfig: LoadedTsConfig,
  componentFiles: string[]
): BaselineDocgenComponent[] {
  if (componentFiles.length === 0) {
    return [];
  }

  const parserOptions: ParserOptions = {
    shouldExtractLiteralValuesFromEnum: true,
    shouldExtractValuesFromUnion: true,
    shouldSortUnions: true,
    savePropValueAsString: true
  };

  const parser = withCompilerOptions(tsconfig.compilerOptions, parserOptions);
  // The parser reads this program with its own TypeScript copy, so it must come from it.
  return parser.parseWithProgramProvider(componentFiles, () =>
    createProgram(docgenTypescript, componentFiles, tsconfig.compilerOptions)
  ) as BaselineDocgenComponent[];
}
