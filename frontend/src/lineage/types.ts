export type SourceKind =
  | "datasource"
  | "mstep"
  | "table"
  | "column"
  | "measure"
  | "page"
  | "visual"
  | "filter"
  | "report"
  | "model";

export type SourceStatus = "used" | "unused" | "protected";

export interface SourceNode {
  id: string;
  label: string;
  kind: SourceKind;
  subtitle?: string;
  status?: SourceStatus;
  children?: SourceNode[];
  width?: number;
  height?: number;
}

export interface SourceEdge {
  id: string;
  source: string;
  target: string;
}

export interface SourceGraph {
  nodes: SourceNode[];
  edges: SourceEdge[];
}

export interface CardData extends Record<string, unknown> {
  label: string;
  kind: SourceKind;
  kindLabel: string;
  subtitle?: string;
  status?: SourceStatus;
}

export interface GroupData extends Record<string, unknown> {
  label: string;
}
