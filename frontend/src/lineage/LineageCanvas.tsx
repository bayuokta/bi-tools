import { s } from "../styles/classes";
import { useCallback, useEffect, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import type { Edge, NodeTypes } from "@xyflow/react";

import { layoutLineage, type FlowNode } from "./elk";
import { LineageCard, LineageGroup } from "./nodes";
import { sampleLineage } from "./sampleGraph";
import "./lineage.css";

const nodeTypes: NodeTypes = {
  lineage: LineageCard,
  group: LineageGroup,
};

type Status = "loading" | "ready" | "error";

function FitOnLayout({ version }: { version: number }) {
  const { fitView } = useReactFlow<FlowNode, Edge>();
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (!initialized || version === 0) return;
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.16, duration: 260 });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [fitView, initialized, version]);
  return null;
}

function Flow() {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  const runLayout = useCallback(async () => {
    setStatus("loading");
    setError("");
    try {
      const result = await layoutLineage(sampleLineage);
      setNodes(result.nodes);
      setEdges(result.edges);
      setVersion((value) => value + 1);
      setStatus("ready");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setStatus("error");
    }
  }, [setEdges, setNodes]);

  useEffect(() => {
    void runLayout();
  }, [runLayout]);

  return (
    <ReactFlow<FlowNode, Edge>
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      fitView
      minZoom={0.15}
      maxZoom={1.8}
      nodesConnectable={false}
      proOptions={{ hideAttribution: false }}
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
      <Controls showInteractive={false} />
      <MiniMap pannable zoomable nodeStrokeWidth={2} />
      <FitOnLayout version={version} />
      <Panel position="top-left" className={s("lineage-toolbar")}>
        <button type="button" onClick={() => void runLayout()} disabled={status === "loading"}>
          {status === "loading" ? "Laying out..." : "Re-layout"}
        </button>
        <span className={s("lineage-status")}>
          {status === "error"
            ? error
            : status === "loading"
              ? "Computing ELK layout"
              : `${nodes.length} nodes · ${edges.length} edges`}
        </span>
      </Panel>
    </ReactFlow>
  );
}

export function LineageCanvas() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
