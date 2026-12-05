import ELK from "elkjs/lib/elk-api";
import type { ElkNode } from "elkjs/lib/elk-api";

import type { AnalysisLineagePayload } from "../api/types";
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


interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AnalysisGraphLayout {
  positions: Map<string, LayoutPosition>;
  groups: Map<string, Box>;
  artifacts: Map<string, Box>;
  width: number;
  height: number;
}

function boxOf(
  ids: string[],
  positions: Map<string, LayoutPosition>,
  sizes: Map<string, { w: number; h: number }>,
  extraBoxes: Box[],
  padTop: number,
  pad: number,
): Box | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let found = false;

  for (const id of ids) {
    const position = positions.get(id);
    if (!position) continue;
    const size = sizes.get(id) ?? { w: 170, h: 64 };
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + size.w);
    maxY = Math.max(maxY, position.y + size.h);
    found = true;
  }
  for (const box of extraBoxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
    found = true;
  }
  if (!found) return null;
  return {
    x: minX - pad,
    y: minY - padTop,
    w: maxX - minX + pad * 2,
    h: maxY - minY + padTop + pad,
  };
}

export async function layoutAnalysisLineage(
  payload: AnalysisLineagePayload,
): Promise<AnalysisGraphLayout | null> {
  const nodes = payload.nodes ?? [];
  if (!nodes.length) return null;

  const sizes = new Map(
    nodes.map((node) => [
      node.id,
      { w: Number(node.w) || 170, h: Number(node.h) || 64 },
    ]),
  );
  const rank: Record<string, number> = {
    upstream: -1,
    root: 0,
    downstream: 1,
  };

  const edges = [...(payload.canvas_edges ?? []), ...(payload.tree_edges ?? [])]
    .filter((edge) => sizes.has(edge.from) && sizes.has(edge.to))
    .map((edge) => {
      const from = nodes.find((node) => node.id === edge.from);
      const to = nodes.find((node) => node.id === edge.to);
      const fromRank = rank[from?.side ?? "root"] ?? 0;
      const toRank = rank[to?.side ?? "root"] ?? 0;
      return fromRank > toRank
        ? { id: `${edge.from}->${edge.to}`, sources: [edge.to], targets: [edge.from] }
        : { id: `${edge.from}->${edge.to}`, sources: [edge.from], targets: [edge.to] };
    });

  const root: ElkNode = {
    id: "analysis-lineage-root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "60",
      "elk.spacing.nodeNode": "24",
      "elk.padding": "[top=20,left=20,bottom=20,right=20]",
    },
    children: nodes.map((node) => ({
      id: node.id,
      width: sizes.get(node.id)?.w,
      height: sizes.get(node.id)?.h,
    })),
    edges,
  };

  let result;
  try {
    result = await elk().layout(root);
  } catch {
    return null;
  }

  const raw = new Map<string, LayoutPosition>();
  for (const child of result.children ?? []) {
    raw.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
  }
  if (raw.size !== nodes.length) return null;

  const groups = new Map<string, Box>();
  for (const group of payload.groups ?? []) {
    const ids = [
      ...(group.members ?? []),
      ...(group.head_id ? [group.head_id] : []),
    ];
    const box = boxOf(ids, raw, sizes, [], group.head_id ? 34 : 14, 14);
    if (box) groups.set(group.id, box);
  }

  const artifacts = new Map<string, Box>();
  for (const artifact of payload.artifacts ?? []) {
    const ids = [
      ...(artifact.members ?? []),
      ...(artifact.head_id ? [artifact.head_id] : []),
    ];
    const nested = (artifact.members ?? [])
      .map((id) => groups.get(id))
      .filter((box): box is Box => Boolean(box));
    const box = boxOf(ids, raw, sizes, nested, 34, 18);
    if (box) artifacts.set(artifact.id, box);
  }

  const allBoxes = [...groups.values(), ...artifacts.values()];
  let minX = Math.min(...[...raw.values()].map((position) => position.x), ...allBoxes.map((box) => box.x));
  let minY = Math.min(...[...raw.values()].map((position) => position.y), ...allBoxes.map((box) => box.y));
  const offsetX = 24 - minX;
  const offsetY = 24 - minY;

  const positions = new Map<string, LayoutPosition>();
  for (const [id, position] of raw) {
    positions.set(id, { x: position.x + offsetX, y: position.y + offsetY });
  }
  for (const box of groups.values()) {
    box.x += offsetX;
    box.y += offsetY;
  }
  for (const box of artifacts.values()) {
    box.x += offsetX;
    box.y += offsetY;
  }

  const artifactBoxes = [...artifacts.values()];
  const intersects = (a: Box, b: Box) =>
    a.x < b.x + b.w &&
    b.x < a.x + a.w &&
    a.y < b.y + b.h &&
    b.y < a.y + a.h;
  for (let index = 0; index < artifactBoxes.length; index += 1) {
    for (let other = index + 1; other < artifactBoxes.length; other += 1) {
      if (intersects(artifactBoxes[index], artifactBoxes[other])) return null;
    }
  }

  let maxX = 0;
  let maxY = 0;
  for (const position of positions.values()) maxX = Math.max(maxX, position.x);
  for (const box of allBoxes) {
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  for (const position of positions.values()) {
    maxY = Math.max(maxY, position.y + 100);
  }

  return { positions, groups, artifacts, width: maxX, height: maxY };
}
