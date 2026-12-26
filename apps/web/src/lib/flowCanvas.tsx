import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  addEdge,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnDelete,
  type OnEdgesChange,
  type OnNodesChange,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  boardToFlowEdges,
  boardToFlowNodes,
  flowToBoardState,
  type CanvasBoardState,
  type CanvasNodeBadge,
  type FlowDiagramNodeData,
  type FlowStickyNodeData,
} from "./canvasBoard";

export interface FlowCanvasHandle {
  setBoard(board: CanvasBoardState): void;
  unmount(): void;
}

interface FlowActionsContextValue {
  removeElement: (id: string) => void;
}

const FlowActionsContext = createContext<FlowActionsContextValue>({
  removeElement: () => {},
});

const BADGE_STYLES: Record<CanvasNodeBadge, string> = {
  LEADER: "bg-[#eef2ff] text-[#4338ca]",
  SYNCED: "bg-[#ecfdf5] text-[#047857]",
  WARN: "bg-[#fef2f2] text-[#b91c1c]",
  INFO: "bg-[#f1f5f9] text-[#475569]",
};

const EDGE_STYLE = { stroke: "#6366f1", strokeWidth: 2 };
const EDGE_LABEL_STYLE = { fill: "#4338ca", fontWeight: 600, fontSize: 10 };
const EDGE_LABEL_BG_STYLE = { fill: "#ffffff", fillOpacity: 0.95 };
const EDGE_MARKER = { type: MarkerType.ArrowClosed, color: "#6366f1" };

function buildStyledEdges(board: CanvasBoardState): Edge[] {
  return boardToFlowEdges(board).map((edge) => ({
    ...edge,
    type: "smoothstep",
    style: EDGE_STYLE,
    labelStyle: EDGE_LABEL_STYLE,
    labelBgStyle: EDGE_LABEL_BG_STYLE,
    labelBgPadding: [6, 3] as [number, number],
    labelBgBorderRadius: 999,
    markerEnd: EDGE_MARKER,
  }));
}

function DiagramNode({ id, data, selected }: NodeProps<Node<FlowDiagramNodeData>>) {
  const { removeElement } = useContext(FlowActionsContext);
  const badgeClass = BADGE_STYLES[data.badge] ?? BADGE_STYLES.INFO;

  return (
    <div
      data-canvas-node={id}
      className={`w-[196px] select-none rounded-xl border bg-white p-3 text-xs shadow-xs transition-shadow ${
        selected ? "border-[#4338ca] ring-2 ring-[#c7d2fe]" : "border-[#e2e8f0]"
      }`}
    >
      <Handle
        id="top"
        type="source"
        position={Position.Top}
        className="!h-2 !w-2 !border !border-white !bg-[#6366f1]"
      />
      <Handle
        id="left"
        type="source"
        position={Position.Left}
        className="!h-2 !w-2 !border !border-white !bg-[#6366f1]"
      />
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate font-semibold text-[#0f172a]">{data.title}</span>
        <div className="flex items-center gap-1">
          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${badgeClass}`}>
            {data.badge}
          </span>
          <button
            type="button"
            title="Remove node"
            onClick={(e) => {
              e.stopPropagation();
              removeElement(id);
            }}
            className="nodrag nopan rounded px-1 text-[10px] text-[#64748b] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
          >
            ✕
          </button>
        </div>
      </div>
      <div className="mt-1.5 truncate text-[11px] text-[#475569]">{data.line1}</div>
      <div className="truncate text-[11px] text-[#64748b]">{data.line2}</div>
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border !border-white !bg-[#6366f1]"
      />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="!h-2 !w-2 !border !border-white !bg-[#6366f1]"
      />
    </div>
  );
}

function StickyNode({ id, data, selected }: NodeProps<Node<FlowStickyNodeData>>) {
  const { removeElement } = useContext(FlowActionsContext);

  return (
    <div
      data-canvas-sticky={id}
      className={`w-[196px] select-none rounded-xl border p-3 text-xs shadow-xs ${
        data.isAi
          ? "border-[#c7d2fe] bg-[#eef2ff] text-[#0f172a]"
          : "border-[#fde047] bg-[#fef9c3] text-[#0f172a]"
      } ${selected ? "ring-2 ring-[#6366f1]" : ""}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`text-[10px] font-bold ${
            data.isAi ? "text-[#4338ca]" : "text-[#854d0e]"
          }`}
        >
          {data.isAi ? "✦ AI Canvas Note" : "Team Sticky"}
        </span>
        <button
          type="button"
          title="Remove sticky"
          onClick={(e) => {
            e.stopPropagation();
            removeElement(id);
          }}
          className="nodrag nopan rounded px-1 text-[10px] text-[#64748b] hover:text-[#b91c1c]"
        >
          ✕
        </button>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-[#0f172a]">{data.text}</p>
    </div>
  );
}

const NODE_TYPES = {
  diagramNode: DiagramNode,
  stickyNode: StickyNode,
};

interface FlowBridge {
  setBoard: (board: CanvasBoardState) => void;
}

interface FlowCanvasAppProps {
  initialBoard: CanvasBoardState;
  bridge: FlowBridge;
  onBoardChange: (board: CanvasBoardState) => void;
}

function FlowCanvasApp({ initialBoard, bridge, onBoardChange }: FlowCanvasAppProps) {
  const [nodes, setNodes] = useState<Node[]>(() => boardToFlowNodes(initialBoard) as Node[]);
  const [edges, setEdges] = useState<Edge[]>(() => buildStyledEdges(initialBoard));

  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const rfInstanceRef = useRef<ReactFlowInstance<Node, Edge> | null>(null);
  const onBoardChangeRef = useRef(onBoardChange);
  onBoardChangeRef.current = onBoardChange;

  useEffect(() => {
    bridge.setBoard = (nextBoard: CanvasBoardState) => {
      const prevCount = nodesRef.current.length;
      const nextNodes = boardToFlowNodes(nextBoard) as Node[];
      const nextEdges = buildStyledEdges(nextBoard);
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      setNodes(nextNodes);
      setEdges(nextEdges);
      if (prevCount === 0 && nextNodes.length > 0) {
        window.requestAnimationFrame(() => {
          rfInstanceRef.current?.fitView({ padding: 0.2, duration: 200 });
        });
      }
    };
  }, [bridge]);

  const emitBoard = useCallback((nextNodes: Node[], nextEdges: Edge[]) => {
    onBoardChangeRef.current(
      flowToBoardState(
        nextNodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: n.position,
          data: (n.data ?? {}) as Record<string, unknown>,
        })),
        nextEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.label,
        }))
      )
    );
  }, []);

  const onNodesChange: OnNodesChange<Node> = useCallback((changes) => {
    setNodes((prev) => {
      const next = changes.applyTo(prev);
      nodesRef.current = next;
      return next;
    });
  }, []);

  const onEdgesChange: OnEdgesChange<Edge> = useCallback((changes) => {
    setEdges((prev) => {
      const next = changes.applyTo(prev);
      edgesRef.current = next;
      return next;
    });
  }, []);

  const onDelete: OnDelete<Node, Edge> = useCallback(
    ({ nodes: deletedNodes, edges: deletedEdges }) => {
      const deletedNodeIds = new Set(deletedNodes.map((n) => n.id));
      const deletedEdgeIds = new Set(deletedEdges.map((e) => e.id));
      const nextNodes = nodesRef.current.filter((n) => !deletedNodeIds.has(n.id));
      const nextEdges = edgesRef.current.filter(
        (e) =>
          !deletedEdgeIds.has(e.id) &&
          !deletedNodeIds.has(e.source) &&
          !deletedNodeIds.has(e.target)
      );
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      emitBoard(nextNodes, nextEdges);
    },
    [emitBoard]
  );

  const onNodeDragStop = useCallback(() => {
    emitBoard(nodesRef.current, edgesRef.current);
  }, [emitBoard]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target || connection.source === connection.target) {
        return;
      }
      setEdges((prev) => {
        const next = addEdge(
          {
            ...connection,
            id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            label: "RPC",
            type: "smoothstep",
            style: EDGE_STYLE,
            labelStyle: EDGE_LABEL_STYLE,
            labelBgStyle: EDGE_LABEL_BG_STYLE,
            labelBgPadding: [6, 3],
            labelBgBorderRadius: 999,
            markerEnd: EDGE_MARKER,
          },
          prev
        );
        edgesRef.current = next;
        emitBoard(nodesRef.current, next);
        return next;
      });
    },
    [emitBoard]
  );

  const removeElement = useCallback(
    (id: string) => {
      const nextNodes = nodesRef.current.filter((n) => n.id !== id);
      const nextEdges = edgesRef.current.filter((e) => e.source !== id && e.target !== id);
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      setNodes(nextNodes);
      setEdges(nextEdges);
      emitBoard(nextNodes, nextEdges);
    },
    [emitBoard]
  );

  const actionsValue = useMemo(() => ({ removeElement }), [removeElement]);

  return (
    <FlowActionsContext.Provider value={actionsValue}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onDelete={onDelete}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onInit={(instance) => {
          rfInstanceRef.current = instance;
        }}
        connectionMode={ConnectionMode.Loose}
        snapToGrid
        snapGrid={[12, 12]}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
        className="bg-[#f8fafc]"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#cbd5e1" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n: Node) => (n.type === "stickyNode" ? "#fde047" : "#6366f1")}
          maskColor="rgba(248, 250, 252, 0.72)"
        />
      </ReactFlow>
    </FlowActionsContext.Provider>
  );
}

export function mountFlowCanvas(
  container: HTMLElement,
  options: {
    initialBoard: CanvasBoardState;
    onBoardChange: (board: CanvasBoardState) => void;
  }
): FlowCanvasHandle {
  const bridge: FlowBridge = {
    setBoard: () => {},
  };
  const root: Root = createRoot(container);
  root.render(
    <FlowCanvasApp
      initialBoard={options.initialBoard}
      bridge={bridge}
      onBoardChange={options.onBoardChange}
    />
  );

  return {
    setBoard(board: CanvasBoardState) {
      bridge.setBoard(board);
    },
    unmount() {
      root.unmount();
    },
  };
}
