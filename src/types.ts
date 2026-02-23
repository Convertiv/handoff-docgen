export type TypeNodeKind =
  | "primitive"
  | "object"
  | "array"
  | "union"
  | "intersection"
  | "record"
  | "set"
  | "map"
  | "enum"
  | "literal"
  | "ref"
  | "function"
  | "unknown";

export interface DocAnnotation {
  name: string;
  text?: string;
}

export interface TypeNodeProperty {
  name: string;
  optional: boolean;
  type: TypeNode;
  description?: string;
  annotations?: DocAnnotation[];
}

export interface TypeNode {
  kind: TypeNodeKind;
  display: string;
  refName?: string;
  children?: TypeNode[];
  properties?: TypeNodeProperty[];
  indexSignature?: { key: TypeNode; value: TypeNode };
  elementType?: TypeNode;
  keyType?: TypeNode;
  valueType?: TypeNode;
  members?: string[];
  cycleDetected?: boolean;
  truncated?: boolean;
}

export interface PropDoc {
  name: string;
  required: boolean;
  description?: string;
  defaultValue?: string;
  docgenType: string;
  deepType?: TypeNode;
  typeRefs?: string[];
  warnings?: string[];
  annotations?: DocAnnotation[];
}

export interface ComponentDoc {
  name: string;
  description?: string;
  sourceFile: string;
  props: PropDoc[];
}

export interface GeneratedDocs {
  metadata: {
    generatedAt: string;
    inputDirectory: string;
    fileCount: number;
    maxDepth: number;
    versions: {
      typescript: string;
      reactDocgenTypescript?: string;
    };
  };
  components: ComponentDoc[];
}

export interface GenerateDocsOptions {
  componentDirectory: string;
  tsconfigPath: string;
  maxDepth?: number;
  projectRoot?: string;
  pathMode?: "absolute" | "relative";
  excludeDirectories?: string[];
}

export interface DocGenerator {
  generate(overrides?: Partial<GenerateDocsOptions>): Promise<GeneratedDocs>;
}

export interface BaselineDocgenProp {
  required: boolean;
  description: string;
  type: { name: string };
  defaultValue?: { value: string };
}

export interface BaselineDocgenComponent {
  displayName: string;
  description: string;
  filePath?: string;
  props: Record<string, BaselineDocgenProp>;
}
