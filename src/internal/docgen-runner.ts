import {
  withCompilerOptions,
  type ParserOptions
} from "react-docgen-typescript";
import type { BaselineDocgenComponent } from "../types.js";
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
  return parser.parse(componentFiles) as BaselineDocgenComponent[];
}
