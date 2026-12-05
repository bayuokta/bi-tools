import { s } from "../styles/classes";
import { Handle, Position } from "@xyflow/react";
import type { Node, NodeProps } from "@xyflow/react";

import type { CardData, GroupData } from "./types";

export type CardNode = Node<CardData, "lineage">;
export type GroupNode = Node<GroupData, "group">;

export function LineageCard({ data }: NodeProps<CardNode>) {
  return (
    <div className={s(`lineage-card kind-${data.kind} status-${data.status ?? "idle"}`)}>
      <Handle type="target" position={Position.Left} className={s("lineage-handle")} />
      <div className={s("lineage-card-kind")}>{data.kindLabel}</div>
      <div className={s("lineage-card-label")}>{data.label}</div>
      {data.subtitle ? <div className={s("lineage-card-subtitle")}>{data.subtitle}</div> : null}
      <Handle type="source" position={Position.Right} className={s("lineage-handle")} />
    </div>
  );
}

export function LineageGroup({ data }: NodeProps<GroupNode>) {
  return (
    <div className={s("lineage-group")}>
      <span className={s("lineage-group-title")}>{data.label}</span>
    </div>
  );
}
