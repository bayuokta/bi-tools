import ELK from "elkjs/lib/elk-api";
import type { ElkNode } from "elkjs/lib/elk-api";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";

let client: InstanceType<typeof ELK> | null = null;

function elk(): InstanceType<typeof ELK> {
  if (!client) client = new ELK({ workerUrl });
  return client;
}

export interface LayoutNodeInput {
  id: string;
  side: string;
  width: number;
  height: number;
}

export interface LayoutEdgeInput {
  id: string;
  source: string;
  target: string;
}

export interface LayoutPosition {
  x: number;
  y: number;
}

export interface GraphLayout {
  positions: Map<string, LayoutPosition>;
  width: number;
  height: number;
}

const SIDE_RANK: Record<string, number> = {
  upstream: -1,
  root: 0,
  downstream: 1,
};

/**
 * Lay out a lineage graph with ELK in a Web Worker. Edges are oriented from
 * lower to higher side rank so upstream stays left, the root in the middle, and
 * downstream to the right regardless of the edge direction returned by the API.
 */
export async function layoutLineageGraph(
  nodes: LayoutNodeInput[],
  edges: LayoutEdgeInput[],
): Promise<GraphLayout> {
  if (!nodes.length) {
    return { positions: new Map(), width: 0, height: 0 };
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const oriented = edges
    .filter((edge) => byId.has(edge.source) && byId.has(edge.target))
    .map((edge) => {
      const source = byId.get(edge.source);
      const target = byId.get(edge.target);
      if (!source || !target) return edge;
      const sourceRank = SIDE_RANK[source.side] ?? 0;
      const targetRank = SIDE_RANK[target.side] ?? 0;
      if (sourceRank > targetRank) {
        return { ...edge, source: edge.target, target: edge.source };
      }
      return edge;
    });

  const root: ElkNode = {
    id: "lineage-root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      "elk.spacing.nodeNode": "26",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.padding": "[top=24,left=24,bottom=24,right=24]",
    },
    children: nodes.map((node) => ({
      id: node.id,
      width: node.width,
      height: node.height,
    })),
    edges: oriented.map((edge) => ({
      id: edge.id,
      sources: [edge.source],
      targets: [edge.target],
    })),
  };

  const result = await elk().layout(root);
  const positions = new Map<string, LayoutPosition>();
  for (const child of result.children ?? []) {
    positions.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
  }

  return {
    positions,
    width: result.width ?? 0,
    height: result.height ?? 0,
  };
}
