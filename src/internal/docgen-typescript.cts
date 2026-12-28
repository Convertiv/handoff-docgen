import { createRequire } from "node:module";
import type ts from "typescript";

/**
 * The TypeScript copy that react-docgen-typescript loads. TypeScript is its peer
 * dependency, so this can be a different version than the one this package loads.
 *
 * CommonJS source, because `require.resolve` is needed in both package builds.
 */
const requireFromDocgen = createRequire(require.resolve("react-docgen-typescript"));
const docgenTypescript: typeof ts = requireFromDocgen("typescript");

export = docgenTypescript;
