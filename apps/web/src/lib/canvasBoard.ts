export type CanvasNodeBadge = "LEADER" | "SYNCED" | "WARN" | "INFO";

export interface CanvasNode {
  id: string;
  title: string;
  badge: CanvasNodeBadge;
  line1: string;
  line2: string;
  x: number;
  y: number;
}

export interface CanvasEdge {
  id: string;
  fromId: string;
  toId: string;
  label: string;
}

export interface CanvasSticky {
  id: string;
  text: string;
  isAi?: boolean;
  x: number;
  y: number;
}

export interface CanvasBoardState {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  stickies: CanvasSticky[];
}

export function createEmptyBoard(): CanvasBoardState {
  return { nodes: [], edges: [], stickies: [] };
}

export function createRaftSampleBoard(): CanvasBoardState {
  return {
    nodes: [
      {
        id: "n-leader",
        title: "Node 1 · Leader",
        badge: "LEADER",
        line1: "Term 4 · Heartbeat 50ms",
        line2: "Commit idx: 14",
        x: 270,
        y: 36,
      },
      {
        id: "n-follower-a",
        title: "Node 2 · Follower A",
        badge: "SYNCED",
        line1: "Term 4 · Log idx: 14",
        line2: "Synced · 8ms RTT",
        x: 48,
        y: 196,
      },
      {
        id: "n-follower-b",
        title: "Node 3 · Follower B",
        badge: "SYNCED",
        line1: "Term 4 · Log idx: 14",
        line2: "Synced · 11ms RTT",
        x: 270,
        y: 196,
      },
      {
        id: "n-partitioned",
        title: "Node 4 · Partitioned",
        badge: "WARN",
        line1: "Election timeout: 290ms",
        line2: "Split-brain risk",
        x: 492,
        y: 196,
      },
    ],
    edges: [
      {
        id: "e-1",
        fromId: "n-leader",
        toId: "n-follower-a",
        label: "AppendEntries",
      },
      {
        id: "e-2",
        fromId: "n-leader",
        toId: "n-partitioned",
        label: "RequestVote?",
      },
    ],
    stickies: [
      {
        id: "s-ai",
        text: "Add split-brain recovery edge from Partitioned -> Follower when Term 5 arrives.",
        isAi: true,
        x: 492,
        y: 36,
      },
    ],
  };
}

export function addNode(
  board: CanvasBoardState,
  input: Omit<CanvasNode, "id"> & { id?: string }
): CanvasBoardState {
  const node: CanvasNode = {
    id: input.id ?? `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title,
    badge: input.badge,
    line1: input.line1,
    line2: input.line2,
    x: input.x,
    y: input.y,
  };
  return {
    ...board,
    nodes: [...board.nodes, node],
  };
}

export function moveNode(
  board: CanvasBoardState,
  nodeId: string,
  x: number,
  y: number
): CanvasBoardState {
  return {
    ...board,
    nodes: board.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
  };
}

export function removeNode(
  board: CanvasBoardState,
  nodeId: string
): CanvasBoardState {
  return {
    ...board,
    nodes: board.nodes.filter((n) => n.id !== nodeId),
    edges: board.edges.filter((e) => e.fromId !== nodeId && e.toId !== nodeId),
  };
}

export function addEdge(
  board: CanvasBoardState,
  fromId: string,
  toId: string,
  label: string
): CanvasBoardState {
  if (fromId === toId) return board;
  const hasFrom = board.nodes.some((n) => n.id === fromId);
  const hasTo = board.nodes.some((n) => n.id === toId);
  if (!hasFrom || !hasTo) return board;

  const edge: CanvasEdge = {
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fromId,
    toId,
    label: label.trim() || "Link",
  };
  return {
    ...board,
    edges: [...board.edges, edge],
  };
}

export function addSticky(
  board: CanvasBoardState,
  input: Omit<CanvasSticky, "id"> & { id?: string }
): CanvasBoardState {
  const sticky: CanvasSticky = {
    id: input.id ?? `sticky-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text: input.text,
    isAi: input.isAi,
    x: input.x,
    y: input.y,
  };
  return {
    ...board,
    stickies: [...board.stickies, sticky],
  };
}

export function moveSticky(
  board: CanvasBoardState,
  stickyId: string,
  x: number,
  y: number
): CanvasBoardState {
  return {
    ...board,
    stickies: board.stickies.map((s) => (s.id === stickyId ? { ...s, x, y } : s)),
  };
}

export function removeSticky(
  board: CanvasBoardState,
  stickyId: string
): CanvasBoardState {
  return {
    ...board,
    stickies: board.stickies.filter((s) => s.id !== stickyId),
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportBoardToSvg(board: CanvasBoardState): string {
  const nodeWidth = 196;
  const nodeHeight = 88;
  const width = Math.max(
    760,
    ...board.nodes.map((n) => n.x + nodeWidth + 40),
    ...board.stickies.map((s) => s.x + 210)
  );
  const height = Math.max(
    400,
    ...board.nodes.map((n) => n.y + nodeHeight + 40),
    ...board.stickies.map((s) => s.y + 110)
  );

  const edgeSvgs = board.edges
    .map((edge) => {
      const from = board.nodes.find((n) => n.id === edge.fromId);
      const to = board.nodes.find((n) => n.id === edge.toId);
      if (!from || !to) return "";
      const x1 = from.x + nodeWidth / 2;
      const y1 = from.y + nodeHeight / 2;
      const x2 = to.x + nodeWidth / 2;
      const y2 = to.y + nodeHeight / 2;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      return `
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#6366f1" stroke-width="2" />
        <rect x="${mx - 44}" y="${my - 11}" width="88" height="22" rx="11" fill="#ffffff" stroke="#c7d2fe" />
        <text x="${mx}" y="${my + 4}" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" font-weight="600" fill="#4338ca">${escapeXml(edge.label)}</text>
      `;
    })
    .join("\n");

  const nodeSvgs = board.nodes
    .map(
      (n) => `
      <rect x="${n.x}" y="${n.y}" width="${nodeWidth}" height="${nodeHeight}" rx="12" fill="#ffffff" stroke="#c7d2fe" stroke-width="1.5" />
      <text x="${n.x + 12}" y="${n.y + 24}" font-family="Inter, sans-serif" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(n.title)}</text>
      <text x="${n.x + 12}" y="${n.y + 42}" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="#4338ca">${escapeXml(n.badge)}</text>
      <text x="${n.x + 12}" y="${n.y + 60}" font-family="Inter, sans-serif" font-size="10" fill="#475569">${escapeXml(n.line1)}</text>
      <text x="${n.x + 12}" y="${n.y + 76}" font-family="Inter, sans-serif" font-size="10" fill="#64748b">${escapeXml(n.line2)}</text>
    `
    )
    .join("\n");

  const stickySvgs = board.stickies
    .map(
      (s) => `
      <rect x="${s.x}" y="${s.y}" width="196" height="84" rx="10" fill="${s.isAi ? "#eef2ff" : "#fef9c3"}" stroke="${s.isAi ? "#c7d2fe" : "#fde047"}" />
      <text x="${s.x + 12}" y="${s.y + 22}" font-family="Inter, sans-serif" font-size="10" font-weight="700" fill="${s.isAi ? "#4338ca" : "#854d0e"}">${s.isAi ? "AI Canvas Note" : "Team Sticky"}</text>
      <text x="${s.x + 12}" y="${s.y + 42}" font-family="Inter, sans-serif" font-size="10" fill="#0f172a">${escapeXml(s.text.slice(0, 48))}</text>
    `
    )
    .join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#f8fafc" />
  ${edgeSvgs}
  ${nodeSvgs}
  ${stickySvgs}
</svg>`;
}

export interface FlowDiagramNodeData extends Record<string, unknown> {
  title: string;
  badge: CanvasNodeBadge;
  line1: string;
  line2: string;
}

export interface FlowStickyNodeData extends Record<string, unknown> {
  text: string;
  isAi?: boolean;
}

export type FlowNodeRecord =
  | {
      id: string;
      type: "diagramNode";
      position: { x: number; y: number };
      data: FlowDiagramNodeData;
    }
  | {
      id: string;
      type: "stickyNode";
      position: { x: number; y: number };
      data: FlowStickyNodeData;
    };

export interface FlowEdgeRecord {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: string;
  animated?: boolean;
}

export function boardToFlowNodes(board: CanvasBoardState): FlowNodeRecord[] {
  const diagramNodes: FlowNodeRecord[] = board.nodes.map((node) => ({
    id: node.id,
    type: "diagramNode",
    position: { x: node.x, y: node.y },
    data: {
      title: node.title,
      badge: node.badge,
      line1: node.line1,
      line2: node.line2,
    },
  }));
  const stickyNodes: FlowNodeRecord[] = board.stickies.map((sticky) => ({
    id: sticky.id,
    type: "stickyNode",
    position: { x: sticky.x, y: sticky.y },
    data: {
      text: sticky.text,
      isAi: sticky.isAi,
    },
  }));
  return [...diagramNodes, ...stickyNodes];
}

export function boardToFlowEdges(board: CanvasBoardState): FlowEdgeRecord[] {
  return board.edges.map((edge) => ({
    id: edge.id,
    source: edge.fromId,
    target: edge.toId,
    label: edge.label,
    type: "smoothstep",
  }));
}

export function flowToBoardState(
  flowNodes: ReadonlyArray<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>,
  flowEdges: ReadonlyArray<{
    id: string;
    source: string;
    target: string;
    label?: unknown;
  }>
): CanvasBoardState {
  const nodes: CanvasNode[] = [];
  const stickies: CanvasSticky[] = [];

  for (const node of flowNodes) {
    const x = Math.round(node.position.x);
    const y = Math.round(node.position.y);
    if (node.type === "stickyNode") {
      stickies.push({
        id: node.id,
        text: String(node.data.text ?? ""),
        isAi: Boolean(node.data.isAi),
        x,
        y,
      });
    } else {
      nodes.push({
        id: node.id,
        title: String(node.data.title ?? "Node"),
        badge: (node.data.badge as CanvasNodeBadge) ?? "INFO",
        line1: String(node.data.line1 ?? ""),
        line2: String(node.data.line2 ?? ""),
        x,
        y,
      });
    }
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: CanvasEdge[] = flowEdges
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    .map((edge) => ({
      id: edge.id,
      fromId: edge.source,
      toId: edge.target,
      label: typeof edge.label === "string" && edge.label.trim() ? edge.label : "Link",
    }));

  return { nodes, edges, stickies };
}
