import { Handle, Position } from "@xyflow/react";
import type { Node, NodeProps } from "@xyflow/react";

import type { CardData, GroupData } from "./types";

export type CardNode = Node<CardData, "lineage">;
export type GroupNode = Node<GroupData, "group">;

export function LineageCard({ data }: NodeProps<CardNode>) {
  return (
    <div className={`lineage-card kind-${data.kind} status-${data.status ?? "idle"}`}>
      <Handle type="target" position={Position.Left} className="lineage-handle" />
      <div className="lineage-card-kind">{data.kindLabel}</div>
      <div className="lineage-card-label">{data.label}</div>
      {data.subtitle ? <div className="lineage-card-subtitle">{data.subtitle}</div> : null}
      <Handle type="source" position={Position.Right} className="lineage-handle" />
    </div>
  );
}

export function LineageGroup({ data }: NodeProps<GroupNode>) {
  return (
    <div className="lineage-group">
      <span className="lineage-group-title">{data.label}</span>
    </div>
  );
}
