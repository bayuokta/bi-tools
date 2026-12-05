import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import type { Edge, Node, NodeProps, NodeTypes } from "@xyflow/react";
import {
  Download,
  Network,
  RefreshCw,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import "@xyflow/react/dist/style.css";

import {
  exportLineageCsv,
  fetchLineageNode,
  fetchLineageState,
  searchLineage,
} from "../api/endpoints";
import type {
  LineageGraphNode,
  LineageNodeItem,
  LineageNodePayload,
} from "../api/types";
import { toast } from "../state/toast";
import { formatDateTime } from "../utils/format";
import { layoutLineageGraph, type GraphLayout } from "../lineage/layout";

const NODE_W = 190;
const NODE_H = 66;

interface LineageData extends Record<string, unknown> {
  label: string;
  type: string;
  workspace: string;
  side: string;
  dimmed: boolean;
  reroot: () => void;
}

type LineageFlowNode = Node<LineageData, "lineage">;

const nodeTypes: NodeTypes = {
  lineage: LineageCard,
};

function LineageCard({ data }: NodeProps<LineageFlowNode>) {
  return (
    <div
      className={s(`lineage-node type-${data.type.toLowerCase()} side-${data.side}${
        data.dimmed ? " is-dimmed" : ""
      }`)}
      title={`${data.type}: ${data.label}${data.workspace ? `\n${data.workspace}` : ""}`}
      onDoubleClick={(event) => {
        event.stopPropagation();
        data.reroot();
      }}
    >
      <Handle type="target" position={Position.Left} className={s("lineage-handle")} />
      <div className={s("lineage-node-type")}>{data.type}</div>
      <div className={s("lineage-node-name")}>{data.label}</div>
      {data.workspace ? (
        <div className={s("lineage-node-workspace")}>{data.workspace}</div>
      ) : null}
      <Handle type="source" position={Position.Right} className={s("lineage-handle")} />
    </div>
  );
}

function graphNodes(
  payload: LineageNodePayload,
  layout: Map<string, { x: number; y: number }>,
  typeFilter: string,
  direction: string,
  onReroot: (nodeId: string) => void,
): LineageFlowNode[] {
  return payload.graph.nodes
    .filter((node) => !typeFilter || node.type === typeFilter)
    .map((node) => ({
      id: node.id,
      type: "lineage",
      position: layout.get(node.id) ?? { x: 0, y: 0 },
      style: { width: NODE_W, height: NODE_H },
      data: {
        label: node.name,
        type: node.type,
        workspace: node.workspace || "",
        side: node.side || "",
        dimmed:
          node.side !== "root" &&
          ((direction === "upstream" && node.side === "downstream") ||
            (direction === "downstream" && node.side === "upstream")),
        reroot: () => onReroot(node.id),
      },
    }));
}

function graphEdges(
  payload: LineageNodePayload,
  visible: Set<string>,
  direction: string,
): Edge[] {
  const sides = new Map(payload.graph.nodes.map((node) => [node.id, node.side]));
  const hiddenSide = direction === "upstream" ? "downstream" : direction === "downstream" ? "upstream" : "";
  return payload.graph.edges
    .filter((edge) => visible.has(edge.source) && visible.has(edge.target))
    .map((edge, index) => {
      const dimmed =
        Boolean(hiddenSide) &&
        (sides.get(edge.source) === hiddenSide || sides.get(edge.target) === hiddenSide);
      return {
        id: `${edge.source}->${edge.target}:${index}`,
        source: edge.source,
        target: edge.target,
        type: "smoothstep",
        label: edge.type,
        className: dimmed ? s("is-dimmed") : undefined,
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
        style: { stroke: "#64748b", strokeWidth: 1.5 },
        labelStyle: { fill: "#7f93ad", fontSize: 9 },
      };
    });
}

function FitOnMount({ graphKey }: { graphKey: string }) {
  const { fitView } = useReactFlow<LineageFlowNode, Edge>();
  useEffect(() => {
    let cancelled = false;
    const timers = [120, 320].map((delay) =>
      window.setTimeout(() => {
        if (!cancelled) void fitView({ padding: "8%" });
      }, delay),
    );
    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [fitView, graphKey]);
  return null;
}

function LineageCanvas({
  payload,
  direction,
  typeFilter,
  onSelect,
  onReroot,
}: {
  payload: LineageNodePayload;
  direction: string;
  typeFilter: string;
  onSelect: (nodeId: string) => void;
  onReroot: (nodeId: string) => void;
}) {
  const [layout, setLayout] = useState<GraphLayout | null>(null);
  const [layoutError, setLayoutError] = useState("");

  const visibleNodes = useMemo(
    () => payload.graph.nodes.filter((node) => !typeFilter || node.type === typeFilter),
    [payload, typeFilter],
  );
  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((node) => node.id)),
    [visibleNodes],
  );

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    setLayoutError("");
    const edges = payload.graph.edges.filter(
      (edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target),
    );
    void layoutLineageGraph(
      visibleNodes.map((node) => ({
        id: node.id,
        side: node.side || "",
        width: NODE_W,
        height: NODE_H,
      })),
      edges.map((edge, index) => ({
        id: `${edge.source}->${edge.target}:${index}`,
        source: edge.source,
        target: edge.target,
      })),
    )
      .then((result) => {
        if (!cancelled) setLayout(result);
      })
      .catch((cause) => {
        if (!cancelled) {
          setLayoutError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [payload, visibleIds, visibleNodes]);

  const graphKey = [
    payload.graph.root,
    typeFilter,
    direction,
    payload.graph.nodes.map((node) => node.id).join("|"),
  ].join("::");

  const nodes = useMemo(
    () =>
      layout
        ? graphNodes(payload, layout.positions, typeFilter, direction, onReroot)
        : [],
    [layout, payload, typeFilter, direction, onReroot],
  );
  const edges = useMemo(
    () => (layout ? graphEdges(payload, visibleIds, direction) : []),
    [layout, payload, visibleIds, direction],
  );

  if (layoutError) {
    return <p className={s("error-text")}>Layout failed: {layoutError}</p>;
  }
  if (!layout) {
    return <p className={s("muted")}>Computing layout...</p>;
  }

  return (
    <ReactFlow<LineageFlowNode, Edge>
      key={graphKey}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: "8%" }}
      minZoom={0.02}
      maxZoom={1.8}
      nodesConnectable={false}
      nodesDraggable={false}
      zoomOnDoubleClick={false}
      onNodeClick={(_event, node) => onSelect(node.id)}
      onNodeDoubleClick={(_event, node) => onReroot(node.id)}
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={2} />
      <FitOnMount graphKey={graphKey} />
    </ReactFlow>
  );
}

function detailText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function NodeDetails({ node }: { node: LineageGraphNode }) {
  const payload = node.payload as Record<string, unknown>;
  const rows: Array<[string, string]> = [
    ["Name", node.name],
    ["Type", node.type],
    ["Workspace", node.workspace || "-"],
    ["Owner", detailText(payload.owner)],
    ["Endorsement", detailText(payload.endorsement)],
    ["Last modified", formatDateTime(payload.last_modified_at)],
    ["Active", Number(payload.is_active) === 1 ? "Yes" : "No"],
    ["Source", detailText(payload.datasource_type)],
    ["Server", detailText(payload.server)],
    ["Database", detailText(payload.database_name)],
    ["Path / URL", detailText(payload.path_or_url)],
    ["Edge", detailText(payload.edge_type)],
  ];
  const connection = payload.connection_details;
  const connectionText =
    connection && typeof connection === "object" && Object.keys(connection).length
      ? JSON.stringify(connection, null, 2)
      : "";

  return (
    <article className={s("card card-wide")}>
      <div className={s("card-head")}>
        <Network size={16} /> Node details
      </div>
      <dl className={s("detail-list")}>
        {rows.map(([label, value]) => (
          <div key={label} className={s("detail-row")}>
            <dt>{label}</dt>
            <dd title={value}>{value}</dd>
          </div>
        ))}
      </dl>
      {connectionText ? (
        <>
          <p className={s("helper")}>Connection details</p>
          <pre className={s("payload-json")}>{connectionText}</pre>
        </>
      ) : null}
      <details className={s("detail-more")}>
        <summary>Raw JSON</summary>
        <pre className={s("payload-json")}>{JSON.stringify(payload, null, 2)}</pre>
      </details>
    </article>
  );
}

export function LineageView() {
  const state = useQuery({ queryKey: ["lineage-state"], queryFn: fetchLineageState });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LineageNodeItem[]>([]);
  const [searchMessage, setSearchMessage] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [payload, setPayload] = useState<LineageNodePayload | null>(null);
  const [rootId, setRootId] = useState("");
  const [direction, setDirection] = useState("upstream");
  const [depth, setDepth] = useState(3);
  const [typeFilter, setTypeFilter] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadNode = useCallback(
    async (nodeId: string, nextDirection = direction, nextDepth = depth) => {
      if (!nodeId) return;
      setLoading(true);
      setError("");
      try {
        const next = await fetchLineageNode(nodeId, nextDirection, nextDepth);
        setPayload(next);
        setRootId(nodeId);
        setSelectedId(nodeId);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setLoading(false);
      }
    },
    [depth, direction],
  );

  const reroot = useCallback(
    (nodeId: string) => {
      void loadNode(nodeId);
    },
    [loadNode],
  );

  const search = async () => {
    const text = query.trim();
    if (!text) {
      setSearchMessage("Enter a keyword or filter first.");
      setResults([]);
      return;
    }
    setSearching(true);
    setSearchError("");
    try {
      const data = await searchLineage(text, typeFilter, 100);
      setResults(data.results);
      setSearchMessage(data.message);
    } catch (cause) {
      setSearchError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSearching(false);
    }
  };

  const changeDirection = (value: string) => {
    setDirection(value);
    if (rootId) void loadNode(rootId, value, depth);
  };

  const changeDepth = (value: number) => {
    setDepth(value);
    if (rootId) void loadNode(rootId, direction, value);
  };

  const exportCsv = async () => {
    if (!rootId) return;
    try {
      const data = await exportLineageCsv({
        node_id: rootId,
        direction,
        depth,
      });
      toast(`CSV written: ${data.path}`);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const selected = useMemo(
    () => payload?.graph.nodes.find((node) => node.id === selectedId) ?? null,
    [payload, selectedId],
  );
  const visibleCount = payload
    ? payload.graph.nodes.filter((node) => !typeFilter || node.type === typeFilter)
        .length
    : 0;

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Lineage</h2>
          <p>
            Trace an item's origin and impact: reports, semantic models, tables,
            measures, down to dataflows.
          </p>
        </div>
        <div className={s("card-actions")}>
          <button className={s("button")} type="button" disabled={!rootId} onClick={() => void exportCsv()}>
            <Download size={14} /> Export CSV
          </button>
          <button
            className={s("button")}
            type="button"
            onClick={() => void state.refetch()}
            disabled={state.isFetching}
          >
            <RefreshCw size={14} /> Reload
          </button>
        </div>
      </header>

      {state.isLoading ? <p className={s("muted")}>Loading lineage state...</p> : null}
      {state.error ? <p className={s("error-text")}>{String(state.error)}</p> : null}
      {state.data ? (
        <>
          <div className={s("lineage-status-bar")}>
            <span className={s(state.data.readable ? "tone-ok" : "tone-warn")}>
              {state.data.status}
            </span>
            {state.data.last_scan ? (
              <span className={s("muted")}>Last scan: {state.data.last_scan}</span>
            ) : null}
            <span className={s("muted mono")}>{state.data.database}</span>
          </div>

          <div className={s("card-grid")}>
            <article className={s("card card-wide")}>
              <div className={s("card-head")}>
                <Search size={16} /> Search
              </div>
              <div className={s("filter-row")}>
                <label className={s("field grow")}>
                  <span>Keyword</span>
                  <span className={s("search-field")}>
                    <Search size={13} />
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") void search();
                      }}
                      placeholder="Report, dataset, workspace..."
                      disabled={!state.data.readable}
                    />
                  </span>
                </label>
                <button
                  className={s("button")}
                  type="button"
                  disabled={searching || !state.data.readable}
                  onClick={() => void search()}
                >
                  {searching ? "Searching..." : "Search"}
                </button>
                <label className={s("field")}>
                  <span>Node type</span>
                  <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                    <option value="">All types</option>
                    {state.data.node_types.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              {searchError ? <p className={s("error-text")}>{searchError}</p> : null}
              {searchMessage ? <p className={s("helper")}>{searchMessage}</p> : null}
              {results.length ? (
                <div className={s("lineage-results")}>
                  {results.map((item) => (
                    <button
                      key={item.node_id}
                      type="button"
                      className={s("lineage-result")}
                      onClick={() => void loadNode(item.node_id)}
                    >
                      <span className={s("lineage-result-type")}>{item.node_type}</span>
                      <span>{item.name}</span>
                      <span className={s("muted")}>{item.workspace_name || ""}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </article>

            <article className={s("card card-wide lineage-canvas-card")}>
              <div className={s("card-head")}>
                <Network size={16} /> Canvas
                <span className={s("card-head-spacer")} />
                <label className={s("inline-field")}>
                  <span>Direction</span>
                  <Select value={direction} onChange={(event) => changeDirection(event.target.value)}>
                    <option value="upstream">Upstream</option>
                    <option value="downstream">Downstream</option>
                  </Select>
                </label>
                <label className={s("inline-field")}>
                  <span>Depth</span>
                  <Select value={depth} onChange={(event) => changeDepth(Number(event.target.value))}>
                    {[1, 2, 3, 4, 5, 6, 8, 10, 15].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              {error ? <p className={s("error-text")}>{error}</p> : null}
              {loading ? <p className={s("muted")}>Reading lineage...</p> : null}
              {payload ? (
                <>
                  <p className={s("helper")}>
                    Root: <strong>{payload.root.name}</strong> ·{" "}
                    {payload.upstream_count} upstream · {payload.downstream_count}{" "}
                    downstream · {visibleCount} shown
                    {payload.truncated ? ` · ${payload.truncated} truncated` : ""}
                  </p>
                  <div className={s("lineage-flow")}>
                    <ReactFlowProvider>
                      <LineageCanvas
                        key={`${payload.graph.root}:${direction}:${depth}:${typeFilter}:${payload.graph.nodes.length}:${payload.graph.edges.length}`}
                        payload={payload}
                        direction={direction}
                        typeFilter={typeFilter}
                        onSelect={setSelectedId}
                        onReroot={reroot}
                      />
                    </ReactFlowProvider>
                  </div>
                </>
              ) : (
                <p className={s("muted")}>
                  Search for a report, dataset, or workspace to start.
                </p>
              )}
            </article>

            {selected ? <NodeDetails node={selected} /> : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
