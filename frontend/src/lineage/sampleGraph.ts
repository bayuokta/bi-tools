import type { SourceGraph } from "./types";

export const KIND_LABELS: Record<string, string> = {
  datasource: "Datasource",
  mstep: "M step",
  table: "Table",
  column: "Column",
  measure: "Measure",
  page: "Page",
  visual: "Visual",
  filter: "Filter",
  report: "Report",
  model: "Model",
};

export const sampleLineage: SourceGraph = {
  nodes: [
    {
      id: "model",
      label: "Semantic Model",
      kind: "model",
      children: [
        {
          id: "mquery",
          label: "M query",
          kind: "model",
          children: [
            {
              id: "ds",
              label: "SQL Server",
              kind: "datasource",
              subtitle: "srv / db",
            },
            {
              id: "m1",
              label: "Source",
              kind: "mstep",
              subtitle: "Sql.Database",
            },
            {
              id: "m2",
              label: "Renamed Columns",
              kind: "mstep",
              subtitle: "Table.RenameColumns",
            },
          ],
        },
        {
          id: "deps",
          label: "Model dependencies",
          kind: "model",
          children: [
            {
              id: "table",
              label: "Sales",
              kind: "table",
              subtitle: "dbo.Sales",
              status: "used",
            },
            {
              id: "col",
              label: "Amount",
              kind: "column",
              subtitle: "Decimal",
              status: "used",
            },
            {
              id: "measure",
              label: "Total Sales",
              kind: "measure",
              subtitle: "SUM(Sales[Amount])",
              status: "protected",
            },
          ],
        },
      ],
    },
    {
      id: "report",
      label: "Sales Overview",
      kind: "report",
      children: [
        {
          id: "page",
          label: "Overview",
          kind: "page",
          subtitle: "4 visuals",
        },
        {
          id: "visual",
          label: "Sales by Region",
          kind: "visual",
          subtitle: "barChart",
        },
        {
          id: "filter",
          label: "Region = East",
          kind: "filter",
          subtitle: "Page level filter",
          status: "unused",
        },
      ],
    },
  ],
  edges: [
    { id: "e1", source: "ds", target: "m1" },
    { id: "e2", source: "m1", target: "m2" },
    { id: "e3", source: "m2", target: "table" },
    { id: "e4", source: "table", target: "col" },
    { id: "e5", source: "col", target: "measure" },
    { id: "e6", source: "measure", target: "visual" },
    { id: "e7", source: "visual", target: "page" },
    { id: "e8", source: "page", target: "filter" },
  ],
};
