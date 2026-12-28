import path from "node:path";
import { getDefaultExportForFile } from "react-docgen-typescript";
import ts from "typescript";
import type {
  BaselineDocgenComponent,
  ComponentDoc,
  DocAnnotation,
  PropDoc,
  TypeNode
} from "../types.js";
import { createProgram } from "./program.js";
import type { LoadedTsConfig } from "./tsconfig.js";

const PRIMITIVE_FLAGS =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.Null |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Void |
  ts.TypeFlags.Never;

interface MapResult {
  node: TypeNode;
  typeRefs: string[];
  warnings: string[];
}

interface Context {
  checker: ts.TypeChecker;
  maxDepth: number;
  activePath: Set<string>;
  typeRefs: Set<string>;
  warnings: Set<string>;
}

const DEFAULT_EXPORT_NAME = "default";

/** Docgen's type name for every union, even `string | undefined`, so it says nothing about the type. */
const DOCGEN_UNION_TYPE_NAME = "enum";

interface ExportedComponent {
  propsType: ts.Type;
  /** For a default export: the name the same component is also exported by. */
  namedExport?: string;
}

type ComponentPropMap = Map<string, ExportedComponent>;

function getTypeId(type: ts.Type, checker: ts.TypeChecker): string {
  const id = (type as ts.Type & { id?: number }).id;
  if (typeof id === "number") {
    return `id:${id}`;
  }

  return `str:${checker.typeToString(type)}`;
}

function getDisplay(type: ts.Type, checker: ts.TypeChecker): string {
  return checker.typeToString(type);
}

function asPrimitiveNode(type: ts.Type, checker: ts.TypeChecker): TypeNode {
  return {
    kind: "primitive",
    display: getDisplay(type, checker)
  };
}

function literalToMember(type: ts.Type): string | null {
  if (type.isStringLiteral()) {
    return JSON.stringify(type.value);
  }

  if (type.isNumberLiteral()) {
    return String(type.value);
  }

  if ((type.flags & ts.TypeFlags.BooleanLiteral) !== 0) {
    return (type as ts.Type & { intrinsicName?: string }).intrinsicName === "true"
      ? "true"
      : "false";
  }

  return null;
}

function sortByDisplay(types: ts.Type[], checker: ts.TypeChecker): ts.Type[] {
  return [...types].sort((a, b) =>
    checker.typeToString(a).localeCompare(checker.typeToString(b))
  );
}

function normalizeTagText(tag: ts.JSDocTagInfo): string | undefined {
  if (!tag.text) {
    return undefined;
  }

  const merged = tag.text.map((part) => part.text).join("").trim();
  return merged || undefined;
}

function getSymbolAnnotations(
  symbol: ts.Symbol,
  checker: ts.TypeChecker
): DocAnnotation[] | undefined {
  const tags = symbol.getJsDocTags(checker);
  if (!tags.length) {
    return undefined;
  }

  const annotations = tags
    .map((tag) => ({
      name: tag.name,
      text: normalizeTagText(tag)
    }))
    .sort((a, b) =>
      a.name === b.name
        ? (a.text ?? "").localeCompare(b.text ?? "")
        : a.name.localeCompare(b.name)
    );

  return annotations.length > 0 ? annotations : undefined;
}

function sanitizeDescription(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }

  const withoutTagLines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("@"))
    .join(" ");

  const withoutInlineTags = withoutTagLines.replace(
    /\s+@[\w.-]+(?:\s+[^\s@][^@]*)?/g,
    ""
  );

  const normalized = withoutInlineTags.replace(/\s+/g, " ").trim();
  return normalized || undefined;
}

/**
 * Recursively converts a TypeScript type into the exported TypeNode model.
 * Handles cycle detection, depth truncation, and named type references.
 */
function mapType(type: ts.Type, context: Context, depth: number): TypeNode {
  const { checker, maxDepth, activePath, typeRefs, warnings } = context;
  const display = getDisplay(type, checker);
  const typeId = getTypeId(type, checker);

  if (depth >= maxDepth) {
    warnings.add(`Max depth reached while resolving "${display}".`);
    return { kind: "unknown", display, truncated: true };
  }

  if (activePath.has(typeId)) {
    return {
      kind: "ref",
      display,
      refName: type.aliasSymbol?.getName() ?? type.getSymbol()?.getName(),
      cycleDetected: true
    };
  }

  activePath.add(typeId);

  try {
    if ((type.flags & PRIMITIVE_FLAGS) !== 0) {
      return asPrimitiveNode(type, checker);
    }

    if ((type.flags & ts.TypeFlags.EnumLike) !== 0) {
      const symbol = type.getSymbol();
      const members = symbol?.exports
        ? Array.from(symbol.exports.values())
            .map((member) => member.getName())
            .sort((a, b) => a.localeCompare(b))
        : [];

      if (symbol?.getName()) {
        typeRefs.add(symbol.getName());
      }

      return {
        kind: "enum",
        display,
        refName: symbol?.getName(),
        members
      };
    }

    if ((type.flags & ts.TypeFlags.StringLiteral) !== 0) {
      return { kind: "literal", display, members: [display] };
    }

    if ((type.flags & ts.TypeFlags.NumberLiteral) !== 0) {
      return { kind: "literal", display, members: [display] };
    }

    if ((type.flags & ts.TypeFlags.BooleanLiteral) !== 0) {
      return { kind: "literal", display, members: [display] };
    }

    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
      const elementType = typeArgs[0] ?? checker.getAnyType();
      const mappedElement = mapType(elementType, context, depth + 1);

      return {
        kind: "array",
        display,
        elementType: mappedElement,
        children: [mappedElement]
      };
    }

    if (type.isUnion()) {
      const unionTypes = sortByDisplay(type.types, checker);
      const members = unionTypes
        .map(literalToMember)
        .filter((entry): entry is string => entry !== null);

      if (members.length === unionTypes.length && members.length > 0) {
        return {
          kind: "enum",
          display,
          members: [...members].sort((a, b) => a.localeCompare(b))
        };
      }

      return {
        kind: "union",
        display,
        children: unionTypes.map((member) => mapType(member, context, depth + 1))
      };
    }

    if (type.isIntersection()) {
      const intersectionTypes = sortByDisplay(type.types, checker);

      return {
        kind: "intersection",
        display,
        children: intersectionTypes.map((member) =>
          mapType(member, context, depth + 1)
        )
      };
    }

    const callSignatures = type.getCallSignatures();
    if (callSignatures.length > 0) {
      const signature = callSignatures[0];
      const params = signature.getParameters();
      const returnType = checker.getReturnTypeOfSignature(signature);
      const paramNodes = params.map((param) => {
        const declaration = param.valueDeclaration ?? param.declarations?.[0];
        const typeLocation = declaration ?? signature.declaration;
        if (!typeLocation) {
          return {
            kind: "ref" as const,
            display: `${param.getName()}: unknown`
          };
        }
        const paramType = checker.getTypeOfSymbolAtLocation(
          param,
          typeLocation
        );
        return {
          kind: "ref" as const,
          display: `${param.getName()}: ${checker.typeToString(paramType)}`
        };
      });

      return {
        kind: "function",
        display,
        children: [
          ...paramNodes,
          { kind: "ref", display: `returns: ${checker.typeToString(returnType)}` }
        ]
      };
    }

    const aliasName = type.aliasSymbol?.getName();
    const symbolName = type.getSymbol()?.getName();
    const typeName = aliasName ?? symbolName;
    if (typeName && typeName !== "__type") {
      typeRefs.add(typeName);
    }

    const typeArgs =
      (type as ts.TypeReference).typeArguments ??
      ((type as ts.TypeReference).target
        ? checker.getTypeArguments(type as ts.TypeReference)
        : []);

    if ((aliasName === "Record" || symbolName === "Record") && typeArgs.length >= 2) {
      const keyType = mapType(typeArgs[0], context, depth + 1);
      const valueType = mapType(typeArgs[1], context, depth + 1);
      return {
        kind: "record",
        display,
        keyType,
        valueType,
        indexSignature: { key: keyType, value: valueType }
      };
    }

    if (symbolName === "Set" && typeArgs.length >= 1) {
      const elementType = mapType(typeArgs[0], context, depth + 1);
      return {
        kind: "set",
        display,
        elementType
      };
    }

    if (symbolName === "Map" && typeArgs.length >= 2) {
      return {
        kind: "map",
        display,
        keyType: mapType(typeArgs[0], context, depth + 1),
        valueType: mapType(typeArgs[1], context, depth + 1)
      };
    }

    const properties = checker
      .getPropertiesOfType(type)
      .sort((a, b) => a.getName().localeCompare(b.getName()))
      .map((property) => {
        const declaration =
          property.valueDeclaration ??
          property.declarations?.[0] ??
          type.symbol?.valueDeclaration;
        if (!declaration) {
          warnings.add(
            `Unable to resolve declaration for property "${property.getName()}" in "${display}".`
          );
          return {
            name: property.getName(),
            optional: (property.getFlags() & ts.SymbolFlags.Optional) !== 0,
            description: undefined,
            type: { kind: "unknown", display: "unknown" } satisfies TypeNode
          };
        }
        const propertyType = checker.getTypeOfSymbolAtLocation(
          property,
          declaration
        );
        const optional = (property.getFlags() & ts.SymbolFlags.Optional) !== 0;
        const description = ts.displayPartsToString(
          property.getDocumentationComment(checker)
        );
        const annotations = getSymbolAnnotations(property, checker);
        return {
          name: property.getName(),
          optional,
          description: sanitizeDescription(description),
          annotations,
          type: mapType(propertyType, context, depth + 1)
        };
      });

    const indexStringType = checker.getIndexTypeOfType(type, ts.IndexKind.String);
    const indexNumberType = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    const indexType = indexStringType ?? indexNumberType;

    if (properties.length > 0 || indexType) {
      const keyNode: TypeNode | undefined = indexStringType
        ? { kind: "primitive", display: "string" }
        : indexNumberType
          ? { kind: "primitive", display: "number" }
          : undefined;
      const valueNode = indexType ? mapType(indexType, context, depth + 1) : undefined;
      const looksLikeRecord =
        display.startsWith("Record<") && keyNode !== undefined && valueNode !== undefined;

      if (looksLikeRecord) {
        return {
          kind: "record",
          display,
          refName: typeName && typeName !== "__type" ? typeName : undefined,
          keyType: keyNode,
          valueType: valueNode,
          indexSignature: { key: keyNode, value: valueNode }
        };
      }

      return {
        kind: "object",
        display,
        refName: typeName && typeName !== "__type" ? typeName : undefined,
        properties,
        indexSignature:
          keyNode && valueNode ? { key: keyNode, value: valueNode } : undefined
      };
    }

    warnings.add(`Unsupported or opaque type encountered: "${display}".`);
    return {
      kind: "unknown",
      display,
      refName: typeName && typeName !== "__type" ? typeName : undefined
    };
  } finally {
    activePath.delete(typeId);
  }
}

/**
 * Attempts to resolve props type from common component declaration shapes.
 * Supports direct functions, FC annotations, memo/forwardRef wrappers,
 * and wrapped identifier recursion.
 */
function resolvePropsFromDeclaration(
  declaration: ts.Declaration,
  checker: ts.TypeChecker,
  visitedDeclarations = new Set<ts.Declaration>()
): ts.Type | undefined {
  if (visitedDeclarations.has(declaration)) {
    return undefined;
  }
  visitedDeclarations.add(declaration);

  if (
    ts.isFunctionDeclaration(declaration) ||
    ts.isFunctionExpression(declaration) ||
    ts.isArrowFunction(declaration) ||
    ts.isMethodDeclaration(declaration)
  ) {
    const firstParam = declaration.parameters[0];
    if (!firstParam) {
      return undefined;
    }
    return checker.getTypeAtLocation(firstParam);
  }

  if (ts.isVariableDeclaration(declaration)) {
    if (declaration.type && ts.isTypeReferenceNode(declaration.type)) {
      const refName = declaration.type.typeName.getText();
      if (refName === "React.FC" || refName === "FC") {
        const firstTypeArg = declaration.type.typeArguments?.[0];
        if (firstTypeArg) {
          return checker.getTypeAtLocation(firstTypeArg);
        }
      }
    }

    return declaration.initializer
      ? resolvePropsFromExpression(declaration.initializer, checker, visitedDeclarations)
      : undefined;
  }

  if (ts.isExportAssignment(declaration)) {
    return resolvePropsFromExpression(declaration.expression, checker, visitedDeclarations);
  }

  return undefined;
}

function isComponentWrapperCall(expression: ts.Expression): expression is ts.CallExpression {
  if (!ts.isCallExpression(expression)) {
    return false;
  }
  const callee = expression.expression.getText();
  return (
    callee === "memo" ||
    callee === "React.memo" ||
    callee === "forwardRef" ||
    callee === "React.forwardRef"
  );
}

function resolveAlias(symbol: ts.Symbol, checker: ts.TypeChecker): ts.Symbol {
  return (symbol.flags & ts.SymbolFlags.Alias) !== 0
    ? checker.getAliasedSymbol(symbol)
    : symbol;
}

function resolvePropsFromExpression(
  expression: ts.Expression,
  checker: ts.TypeChecker,
  visitedDeclarations: Set<ts.Declaration>
): ts.Type | undefined {
  if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
    const firstParam = expression.parameters[0];
    return firstParam ? checker.getTypeAtLocation(firstParam) : undefined;
  }

  if (!isComponentWrapperCall(expression)) {
    return undefined;
  }

  const firstArg = expression.arguments[0];
  if (firstArg && (ts.isArrowFunction(firstArg) || ts.isFunctionExpression(firstArg))) {
    const firstParam = firstArg.parameters[0];
    return firstParam ? checker.getTypeAtLocation(firstParam) : undefined;
  }

  if (firstArg && ts.isIdentifier(firstArg)) {
    const symbol = checker.getSymbolAtLocation(firstArg);
    const declarations = symbol
      ? resolveAlias(symbol, checker).getDeclarations() ?? []
      : [];
    for (const candidate of declarations) {
      const resolved = resolvePropsFromDeclaration(candidate, checker, visitedDeclarations);
      if (resolved) {
        return resolved;
      }
    }
  }

  return undefined;
}

function resolveDefaultExportSymbol(
  symbol: ts.Symbol,
  declaration: ts.Declaration,
  checker: ts.TypeChecker
): ts.Symbol {
  if (!ts.isExportAssignment(declaration)) {
    return symbol;
  }
  const { expression } = declaration;
  const component = isComponentWrapperCall(expression) ? expression.arguments[0] : expression;
  const target =
    component && ts.isIdentifier(component) ? checker.getSymbolAtLocation(component) : undefined;
  return target ? resolveAlias(target, checker) : symbol;
}

/**
 * Finds the docgen entry for a file's default export. Docgen names it after the
 * file, or after a static `displayName`. Entries belonging to named exports are
 * skipped so a default export never picks up another component's docs.
 */
function findDefaultExportBaseline(
  sourceFile: ts.SourceFile,
  fileBaselines: BaselineDocgenComponent[],
  exportNames: Set<string>
): BaselineDocgenComponent | undefined {
  const candidates = fileBaselines.filter((doc) => !exportNames.has(doc.displayName));
  const fileBasedName = getDefaultExportForFile(sourceFile);
  return (
    candidates.find((doc) => doc.displayName === fileBasedName) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}

function extractComponentPropMap(
  componentFiles: string[],
  checker: ts.TypeChecker,
  program: ts.Program
): Map<string, ComponentPropMap> {
  const result = new Map<string, ComponentPropMap>();

  for (const file of componentFiles) {
    const sourceFile = program.getSourceFile(file);
    if (!sourceFile) {
      continue;
    }

    const fileMap: ComponentPropMap = new Map();
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    if (!moduleSymbol) {
      result.set(file, fileMap);
      continue;
    }

    const namedExports = new Map<ts.Symbol, string>();
    // Default export last, so it can be matched with a named export of the same component.
    const exports = checker
      .getExportsOfModule(moduleSymbol)
      .sort(
        (a, b) =>
          Number(a.getName() === DEFAULT_EXPORT_NAME) -
          Number(b.getName() === DEFAULT_EXPORT_NAME)
      );
    for (const exportedSymbol of exports) {
      const symbolToInspect = resolveAlias(exportedSymbol, checker);
      const exportName = exportedSymbol.getName();
      const declarations = symbolToInspect.getDeclarations() ?? [];
      let propsType: ts.Type | undefined;
      let componentDeclaration: ts.Declaration | undefined;

      for (const declaration of declarations) {
        propsType = resolvePropsFromDeclaration(declaration, checker);
        if (propsType) {
          componentDeclaration = declaration;
          break;
        }
      }

      if (!propsType || !componentDeclaration) {
        continue;
      }

      if (exportName !== DEFAULT_EXPORT_NAME) {
        namedExports.set(symbolToInspect, exportName);
        fileMap.set(exportName, { propsType });
        continue;
      }

      const component = resolveDefaultExportSymbol(symbolToInspect, componentDeclaration, checker);
      fileMap.set(exportName, { propsType, namedExport: namedExports.get(component) });
    }

    result.set(file, fileMap);
  }

  return result;
}

/**
 * Maps a single prop type into a deep type tree and trace metadata.
 */
function mapPropType(
  checker: ts.TypeChecker,
  type: ts.Type,
  maxDepth: number
): MapResult {
  const context: Context = {
    checker,
    maxDepth,
    activePath: new Set(),
    typeRefs: new Set(),
    warnings: new Set()
  };

  const node = mapType(type, context, 0);

  return {
    node,
    typeRefs: [...context.typeRefs].sort((a, b) => a.localeCompare(b)),
    warnings: [...context.warnings].sort((a, b) => a.localeCompare(b))
  };
}

/**
 * Merges baseline docgen metadata with deep checker-based mapping.
 */
export function buildComponentDocs(
  componentFiles: string[],
  baselineDocs: BaselineDocgenComponent[],
  options: { tsconfig: LoadedTsConfig; maxDepth: number }
): ComponentDoc[] {
  const { tsconfig } = options;

  const program = createProgram(ts, componentFiles, tsconfig.compilerOptions);
  const checker = program.getTypeChecker();
  const propsByFile = extractComponentPropMap(componentFiles, checker, program);
  const baselineByName = new Map<string, BaselineDocgenComponent[]>();
  for (const doc of baselineDocs) {
    const entries = baselineByName.get(doc.displayName) ?? [];
    entries.push(doc);
    baselineByName.set(doc.displayName, entries);
  }

  const output: ComponentDoc[] = [];

  for (const file of componentFiles) {
    const componentMap: ComponentPropMap = propsByFile.get(file) ?? new Map();
    const normalizedFile = path.resolve(file);
    const isFromFile = (doc: BaselineDocgenComponent): boolean =>
      doc.filePath !== undefined &&
      path.resolve(tsconfig.projectRoot, doc.filePath) === normalizedFile;

    for (const [componentName, { propsType, namedExport }] of componentMap) {
      const isDefaultOnly = componentName === DEFAULT_EXPORT_NAME && !namedExport;
      const baselineCandidates = isDefaultOnly
        ? []
        : baselineByName.get(namedExport ?? componentName) ?? [];
      const baseline = isDefaultOnly
        ? findDefaultExportBaseline(
            program.getSourceFile(file)!,
            baselineDocs.filter(isFromFile),
            new Set(componentMap.keys())
          )
        : baselineCandidates.find(isFromFile) ??
          (baselineCandidates.length === 1 ? baselineCandidates[0] : undefined);
      const componentWarnings: string[] = [];
      if (baselineCandidates.length > 1 && !baseline) {
        componentWarnings.push(
          `Ambiguous baseline metadata for component "${componentName}" in "${normalizedFile}". Falling back to checker-derived prop metadata.`
        );
      }
      const propSymbols = checker
        .getPropertiesOfType(propsType)
        .sort((a, b) => a.getName().localeCompare(b.getName()));

      const propDocs: PropDoc[] = propSymbols.map((symbol) => {
        const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
        const propType = checker.getTypeOfSymbolAtLocation(
          symbol,
          declaration ?? propsType.symbol?.valueDeclaration ?? program.getSourceFile(file)!
        );
        const deep = mapPropType(checker, propType, options.maxDepth);
        const baselineProp = baseline?.props?.[symbol.getName()];
        const baselineTypeName = baselineProp?.type?.name;
        const checkerDescription = sanitizeDescription(
          ts.displayPartsToString(symbol.getDocumentationComment(checker))
        );
        const description =
          checkerDescription ?? sanitizeDescription(baselineProp?.description);
        const annotations = getSymbolAnnotations(symbol, checker);

        return {
          name: symbol.getName(),
          required: baselineProp
            ? baselineProp.required
            : (symbol.getFlags() & ts.SymbolFlags.Optional) === 0,
          description,
          defaultValue: baselineProp?.defaultValue?.value,
          docgenType:
            baselineTypeName && baselineTypeName !== DOCGEN_UNION_TYPE_NAME
              ? baselineTypeName
              : checker.typeToString(propType),
          deepType: deep.node,
          typeRefs: deep.typeRefs,
          warnings:
            componentWarnings.length > 0 || deep.warnings.length > 0
              ? [...componentWarnings, ...deep.warnings]
              : undefined,
          annotations
        };
      });

      output.push({
        name: componentName,
        description: baseline?.description || undefined,
        sourceFile: file,
        props: propDocs
      });
    }
  }

  output.sort((a, b) =>
    a.name === b.name
      ? a.sourceFile.localeCompare(b.sourceFile)
      : a.name.localeCompare(b.name)
  );

  return output;
}
