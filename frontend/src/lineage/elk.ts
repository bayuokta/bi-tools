import type { Edge, Node } from "@xyflow/react";
import ELK from "elkjs/lib/elk-api";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";

import { KIND_LABELS } from "./sampleGraph";
import type { CardData, GroupData, SourceGraph, SourceNode } from "./types";

const elk = new ELK({ workerUrl });

export type FlowNode = Node<CardData | GroupData>;

export interface LayoutResult {
  nodes: FlowNode[];
  edges: Edge[];
}

function toElk(node: SourceNode): ElkNode {
  if (node.children?.length) {
    return {
      id: node.id,
      children: node.children.map(toElk),
      layoutOptions: {
        "elk.padding": "[top=34,left=16,bottom=16,right=16]",
      },
    };
  }
  return {
    id: node.id,
    width: node.width ?? 200,
    height: node.height ?? 62,
  };
}

function sourceMap(nodes: SourceNode[], target = new Map<string, SourceNode>()): Map<string, SourceNode> {
  for (const node of nodes) {
    target.set(node.id, node);
    if (node.children?.length) sourceMap(node.children, target);
  }
  return target;
}

function walk(
  parent: ElkNode,
  parentId: string | undefined,
  sources: Map<string, SourceNode>,
  nodes: FlowNode[],
): void {
  for (const child of parent.children ?? []) {
    const source = sources.get(child.id);
    const isGroup = (child.children?.length ?? 0) > 0;
    const common = {
      id: child.id,
      position: { x: child.x ?? 0, y: child.y ?? 0 },
      style: {
        width: child.width ?? 200,
        height: child.height ?? 62,
      },
      parentId,
      extent: parentId ? ("parent" as const) : undefined,
      draggable: !isGroup,
    };
    if (isGroup) {
      nodes.push({
        ...common,
        type: "group",
        zIndex: 0,
        selectable: false,
        connectable: false,
        data: { label: source?.label ?? child.id } satisfies GroupData,
      });
      walk(child, child.id, sources, nodes);
      continue;
    }
    nodes.push({
      ...common,
      type: "lineage",
      zIndex: 1,
      data: {
        label: source?.label ?? child.id,
        kind: source?.kind ?? "table",
        kindLabel: KIND_LABELS[source?.kind ?? "table"] ?? "Object",
        subtitle: source?.subtitle,
        status: source?.status,
      } satisfies CardData,
    });
  }
}

export async function layoutLineage(graph: SourceGraph): Promise<LayoutResult> {
  const root: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "76",
      "elk.spacing.nodeNode": "28",
      "elk.padding": "[top=30,left=20,bottom=20,right=20]",
    },
    children: graph.nodes.map(toElk),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    })),
  };

  const result = await elk.layout(root);
  const sources = sourceMap(graph.nodes);
  const nodes: FlowNode[] = [];
  walk(result, undefined, sources, nodes);

  const edges: Edge[] = (result.edges ?? []).map((edge: ElkExtendedEdge) => ({
    id: edge.id,
    source: edge.sources[0],
    target: edge.targets[0],
    type: "smoothstep",
    style: { stroke: "#64748b", strokeWidth: 1.6 },
  }));

  return { nodes, edges };
}
