import { s } from "../styles/classes";
import { layoutAnalysisLineage } from "../lineage/layout";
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
import { ListTree, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import "@xyflow/react/dist/style.css";

import { fetchAnalysisLineage } from "../api/endpoints";
import type {
  AnalysisItemKind,
  AnalysisLineageBox,
  AnalysisLineageEdge,
  AnalysisLineageOutlineItem,
  AnalysisLineagePayload,
} from "../api/types";
import { Modal } from "../components/Modal";
import { itemLabel } from "./analysis-utils";

const DIRECTIONS: Array<[string, string]> = [
  ["both", "Both"],
  ["upstream", "Upstream"],
  ["downstream", "Downstream"],
];

const CATEGORIES: Array<[string, string]> = [
  ["all", "All dependencies"],
  ["measures", "Measures"],
  ["columns", "Columns"],
  ["relationships", "Relationships"],
  ["sorting", "Sorting"],
  ["security", "Security"],
  ["field-parameters", "Field parameters"],
  ["reports", "Reports"],
  ["calculations", "Calculations"],
];

const DEPTHS = [1, 2, 3, 4, 5, 6, 8];

interface CardData extends Record<string, unknown> {
  label: string;
  kind: string;
  context: string;
  status: string;
  hidden: boolean;
  dimmed: boolean;
  head: boolean;
}

type CardNode = Node<CardData, "card">;

interface BoxData extends Record<string, unknown> {
  title: string;
  sub: string;
  kind: string;
  artifact: boolean;
  showTitle: boolean;
}

type BoxNode = Node<BoxData, "box">;

const nodeTypes: NodeTypes = {
  card: Card,
  box: Box,
};

function Card({ data }: NodeProps<CardNode>) {
  return (
    <div
      className={s(`al-node kind-${data.kind}${data.hidden ? " is-hidden" : ""}${
        data.dimmed ? " is-dimmed" : ""
      }${data.head ? " is-head" : ""}`)}
      title={`${data.kind}: ${data.label}${data.context ? `\n${data.context}` : ""}`}
    >
      <Handle type="target" position={Position.Left} className={s("al-handle")} />
      <div className={s("al-node-kind")}>{data.kind}</div>
      <div className={s("al-node-label")}>{data.label}</div>
      {data.context ? <div className={s("al-node-context")}>{data.context}</div> : null}
      <Handle type="source" position={Position.Right} className={s("al-handle")} />
    </div>
  );
}

function Box({ data }: NodeProps<BoxNode>) {
  return (
    <div
      className={s(`al-box${data.artifact ? " al-artifact" : ""} kind-${data.kind}`)}
    >
      {data.showTitle && (data.title || data.sub) ? (
        <div className={s("al-box-head")}>
          <strong>{data.title}</strong>
          {data.sub ? <span>{data.sub}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function boxTitle(box: AnalysisLineageBox, artifact: boolean): string {
  const key = box.label || box.label_key || (artifact ? box.sub_key : box.sub) || "";
  return String(key || box.id);
}

function buildNodes(
  payload: AnalysisLineagePayload,
  selectedId: string,
): Array<CardNode | BoxNode> {
  const nodeIds = new Set(payload.nodes.map((node) => node.id));
  const nodes: Array<CardNode | BoxNode> = [];

  for (const artifact of payload.artifacts) {
    const showTitle = !artifact.head_id || !nodeIds.has(artifact.head_id);
    nodes.push({
      id: `artifact:${artifact.id}`,
      type: "box",
      position: { x: Number(artifact.x), y: Number(artifact.y) },
      style: { width: Number(artifact.w), height: Number(artifact.h) },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: 0,
      data: {
        title: boxTitle(artifact, true),
        sub: artifact.sub_key || artifact.sub || "",
        kind: `artifact-${artifact.kind}`,
        artifact: true,
        showTitle,
      },
    });
  }

  for (const group of payload.groups) {
    if (payload.artifacts.some((artifact) => artifact.id === group.id)) continue;
    const showTitle = !group.head_id || !nodeIds.has(group.head_id);
    nodes.push({
      id: `group:${group.id}`,
      type: "box",
      position: { x: Number(group.x), y: Number(group.y) },
      style: { width: Number(group.w), height: Number(group.h) },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: 1,
      data: {
        title: boxTitle(group, false),
        sub: group.sub_key || group.sub || "",
        kind: `group-${group.kind}`,
        artifact: false,
        showTitle,
      },
    });
  }

  for (const node of payload.nodes) {
    const connected =
      !selectedId ||
      node.id === selectedId ||
      payload.canvas_edges.some(
        (edge) =>
          (edge.from === selectedId && edge.to === node.id) ||
          (edge.to === selectedId && edge.from === node.id),
      );
    nodes.push({
      id: node.id,
      type: "card",
      position: { x: Number(node.x), y: Number(node.y) },
      style: { width: Number(node.w), height: Number(node.h) },
      draggable: false,
      zIndex: 2,
      data: {
        label: String(node.label || node.id),
        kind: String(node.kind || "node"),
        context: String(node.context || ""),
        status: String(node.status || ""),
        hidden: Boolean(node.hidden),
        dimmed: Boolean(selectedId) && !connected,
        head: node.role === "artifact-head" || node.role === "group-head",
      },
    });
  }
  return nodes;
}

function buildEdges(
  payload: AnalysisLineagePayload,
  nodeIds: Set<string>,
  selectedId: string,
): Edge[] {
  const edges: Edge[] = [];
  const add = (edge: AnalysisLineageEdge, tree: boolean, index: number) => {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) return;
    const connected =
      !selectedId || edge.from === selectedId || edge.to === selectedId;
    edges.push({
      id: `${tree ? "tree" : "edge"}:${edge.from}->${edge.to}:${index}`,
      source: edge.from,
      target: edge.to,
      type: "smoothstep",
      className: s(tree ? "al-edge-tree" : "al-edge"),
      markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12 },
      style: {
        stroke: tree ? "#475569" : "#64748b",
        strokeWidth: tree ? 1 : 1.4,
        strokeDasharray: tree ? "4 4" : undefined,
        opacity: connected ? 1 : 0.12,
      },
    });
  };
  payload.canvas_edges.forEach((edge, index) => add(edge, false, index));
  payload.tree_edges.forEach((edge, index) => add(edge, true, index));
  return edges;
}

function FitOnMount({ graphKey }: { graphKey: string }) {
  const { fitView } = useReactFlow<CardNode | BoxNode, Edge>();
  useEffect(() => {
    let cancelled = false;
    const timers = [120, 320].map((delay) =>
      window.setTimeout(() => {
        if (!cancelled) void fitView({ padding: "6%" });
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
  selectedId,
  onSelect,
}: {
  payload: AnalysisLineagePayload;
  selectedId: string;
  onSelect: (nodeId: string) => void;
}) {
  const nodes = useMemo(() => buildNodes(payload, selectedId), [payload, selectedId]);
  const nodeIds = useMemo(() => new Set(payload.nodes.map((node) => node.id)), [payload]);
  const edges = useMemo(
    () => buildEdges(payload, nodeIds, selectedId),
    [nodeIds, payload, selectedId],
  );
  const graphKey = `${payload.seed.id}:${payload.direction}:${payload.depth}:${payload.category}:${payload.nodes.length}`;

  return (
    <ReactFlow<CardNode | BoxNode, Edge>
      key={graphKey}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: "6%" }}
      minZoom={0.02}
      maxZoom={1.6}
      nodesConnectable={false}
      nodesDraggable={false}
      zoomOnDoubleClick={false}
      onNodeClick={(_event, node) => {
        if (node.type === "card") onSelect(node.id);
      }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={2} />
      <FitOnMount graphKey={graphKey} />
    </ReactFlow>
  );
}

function OutlineTree({
  items,
  selectedId,
  onSelect,
}: {
  items: AnalysisLineageOutlineItem[];
  selectedId: string;
  onSelect: (nodeId: string) => void;
}) {
  if (!items.length) return <p className={s("muted")}>No items on this side.</p>;
  return (
    <ul className={s("al-outline-list")}>
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className={s(`al-outline-item${selectedId === item.id ? " is-active" : ""}`)}
            onClick={() => onSelect(item.id)}
            title={item.detail || item.context || item.label}
          >
            <span className={s(`al-outline-kind kind-${item.kind}`)}>{item.kind}</span>
            <span className={s("al-outline-label")}>{item.label}</span>
            {item.context ? <span className={s("al-outline-context")}>{item.context}</span> : null}
            {item.count ? <span className={s("tab-count")}>{item.count}</span> : null}
          </button>
          {item.children?.length ? (
            <OutlineTree
              items={item.children}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function AnalysisLineageDialog({
  datasetId,
  kind,
  table,
  name,
  initialView = "graph",
  initialCategory = "all",
  onClose,
}: {
  datasetId: string;
  kind: AnalysisItemKind;
  table: string;
  name: string;
  initialView?: "graph" | "outline";
  initialCategory?: string;
  onClose: () => void;
}) {
  const [direction, setDirection] = useState("both");
  const [depth, setDepth] = useState(4);
  const [category, setCategory] = useState(initialCategory);
  const [outlineMode, setOutlineMode] = useState("compact");
  const [view, setView] = useState<"graph" | "outline">(initialView);
  const [selectedId, setSelectedId] = useState("");

  const query = useQuery({
    queryKey: [
      "analysis-lineage",
      datasetId,
      kind,
      table,
      name,
      direction,
      depth,
      category,
      outlineMode,
    ],
    queryFn: () =>
      fetchAnalysisLineage({
        dataset_id: datasetId,
        kind,
        table,
        name,
        direction,
        depth,
        category: kind === "table" ? "all" : category,
        outline_mode: outlineMode,
      }),
    retry: false,
  });

  const payload = query.data;
  const selected = payload?.nodes.find((node) => node.id === selectedId) ?? null;

  const [graphPayload, setGraphPayload] = useState(payload ?? null);
  const [layoutFallback, setLayoutFallback] = useState(false);

  useEffect(() => {
    if (!payload) return;
    setSelectedId(String(payload.seed.id || ""));
  }, [payload]);

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    setLayoutFallback(false);
    setGraphPayload(null);
    void layoutAnalysisLineage(payload)
      .then((layout) => {
        if (cancelled) return;
        if (!layout) {
          setGraphPayload(payload);
          setLayoutFallback(true);
          return;
        }
        setGraphPayload({
          ...payload,
          nodes: payload.nodes.map((node) => ({
            ...node,
            ...(layout.positions.get(node.id) ?? {}),
          })),
          groups: payload.groups.map((group) => ({
            ...group,
            ...(layout.groups.get(group.id) ?? {}),
          })),
          artifacts: payload.artifacts.map((artifact) => ({
            ...artifact,
            ...(layout.artifacts.get(artifact.id) ?? {}),
          })),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setGraphPayload(payload);
          setLayoutFallback(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  return (
    <Modal
      title={`${itemLabel(kind, table, name)} · Lineage`}
      subtitle="Dependencies from the current analysis result"
      onClose={onClose}
      wide
    >
      <div className={s("filter-row al-toolbar")}>
        <label className={s("inline-field")}>
          <span>Direction</span>
          <Select value={direction} onChange={(event) => setDirection(event.target.value)}>
            {DIRECTIONS.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </Select>
        </label>
        <label className={s("inline-field")}>
          <span>Depth</span>
          <Select
            value={depth}
            onChange={(event) => setDepth(Number(event.target.value))}
          >
            {DEPTHS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </label>
        {kind !== "table" ? (
          <label className={s("inline-field")}>
            <span>Category</span>
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              {CATEGORIES.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <span className={s("card-head-spacer")} />
        <button
          className={s(`button${view === "graph" ? " is-active" : ""}`)}
          type="button"
          onClick={() => setView("graph")}
        >
          Graph
        </button>
        <button
          className={s(`button${view === "outline" ? " is-active" : ""}`)}
          type="button"
          onClick={() => setView("outline")}
        >
          <ListTree size={14} /> Outline
        </button>
        {view === "outline" ? (
          <label className={s("inline-field")}>
            <span>Mode</span>
            <Select
              value={outlineMode}
              onChange={(event) => setOutlineMode(event.target.value)}
            >
              <option value="compact">Compact</option>
              <option value="full">Full</option>
            </Select>
          </label>
        ) : null}
        <button
          className={s("button")}
          type="button"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {query.isLoading ? <p className={s("muted")}>Building lineage...</p> : null}
      {query.error ? (
        <p className={s("error-text")}>
          {query.error instanceof Error ? query.error.message : String(query.error)}
        </p>
      ) : null}

      {payload ? (
        <>
          <p className={s("helper")}>
            {payload.nodes.length} node(s) · {payload.canvas_edges.length} edge(s)
            {payload.truncated ? ` · ${payload.truncated} truncated` : ""}
            {payload.m_lineage?.status ? ` · M lineage: ${String(payload.m_lineage.status)}` : ""}
          </p>
          {payload.notices.length ? (
            <ul className={s("warning-list")}>
              {payload.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          ) : null}

          {view === "graph" ? (
            <div className={s("al-canvas")}>
              {layoutFallback ? (
                <p className={s("helper")}>
                  Client layout could not keep groups consistent; the server layout is shown.
                </p>
              ) : null}
              {graphPayload ? (
              <ReactFlowProvider>
                <LineageCanvas
                  payload={graphPayload}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
              </ReactFlowProvider>
              ) : (
                <p className={s("muted")}>Computing layout...</p>
              )}
            </div>
          ) : (
            <div className={s("al-outline")}>
              <section>
                <h4>Upstream</h4>
                <OutlineTree
                  items={payload.outline.upstream}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
              </section>
              <section>
                <h4>Downstream</h4>
                <OutlineTree
                  items={payload.outline.downstream}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
              </section>
            </div>
          )}

          {selected ? (
            <p className={s("al-selected")}>
              <span className={s(`al-outline-kind kind-${selected.kind}`)}>
                {selected.kind}
              </span>
              <strong>{selected.label}</strong>
              {selected.context ? <span>{selected.context}</span> : null}
              {selected.status ? <span className={s("muted")}>{selected.status}</span> : null}
              {selected.hidden ? <span className={s("chip")}>Hidden</span> : null}
            </p>
          ) : (
            <p className={s("muted")}>Select a node to highlight its direct dependencies.</p>
          )}
        </>
      ) : null}
    </Modal>
  );
}
