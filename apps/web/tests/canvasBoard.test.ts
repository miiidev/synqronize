import { describe, expect, it } from "vitest";
import {
  addEdge,
  addNode,
  addSticky,
  boardToFlowEdges,
  boardToFlowNodes,
  createEmptyBoard,
  createRaftSampleBoard,
  exportBoardToSvg,
  flowToBoardState,
  moveNode,
  removeNode,
  removeSticky,
} from "../src/lib/canvasBoard.js";

describe("canvasBoard (Figma Node + Connector + Sticky engine)", () => {
  it("builds Raft sample board matching Figma nodes, edges, and AI sticky", () => {
    const board = createRaftSampleBoard();
    expect(board.nodes).toHaveLength(4);
    expect(board.edges).toHaveLength(2);
    expect(board.stickies).toHaveLength(1);
    expect(board.stickies[0].isAi).toBe(true);
  });

  it("adds, moves, connects, and removes nodes and stickies cleanly", () => {
    let board = createEmptyBoard();
    board = addNode(board, {
      id: "n1",
      title: "API Gateway",
      badge: "LEADER",
      line1: "Express 5",
      line2: "Port 3001",
      x: 40,
      y: 40,
    });
    board = addNode(board, {
      id: "n2",
      title: "Neon Postgres",
      badge: "SYNCED",
      line1: "Prisma ORM",
      line2: "SSL Pooled",
      x: 300,
      y: 40,
    });
    board = addEdge(board, "n1", "n2", "SQL");
    expect(board.edges).toHaveLength(1);

    board = moveNode(board, "n1", 80, 90);
    expect(board.nodes[0].x).toBe(80);
    expect(board.nodes[0].y).toBe(90);

    board = addSticky(board, {
      id: "s1",
      text: "Verify connection pool",
      x: 100,
      y: 200,
    });
    expect(board.stickies).toHaveLength(1);

    const svg = exportBoardToSvg(board);
    expect(svg).toContain("<svg");
    expect(svg).toContain("API Gateway");
    expect(svg).toContain("SQL");
    expect(svg).toContain("Verify connection pool");

    board = removeNode(board, "n1");
    expect(board.nodes).toHaveLength(1);
    expect(board.edges).toHaveLength(0);

    board = removeSticky(board, "s1");
    expect(board.stickies).toHaveLength(0);
  });

  it("converts CanvasBoardState to React Flow nodes/edges and round-trips cleanly", () => {
    const sample = createRaftSampleBoard();
    const flowNodes = boardToFlowNodes(sample);
    const flowEdges = boardToFlowEdges(sample);

    expect(flowNodes).toHaveLength(5);
    expect(flowNodes.filter((n) => n.type === "diagramNode")).toHaveLength(4);
    expect(flowNodes.filter((n) => n.type === "stickyNode")).toHaveLength(1);
    expect(flowEdges).toHaveLength(2);
    expect(flowEdges[0]).toMatchObject({
      source: "n-leader",
      target: "n-follower-a",
      label: "AppendEntries",
      type: "smoothstep",
    });

    const roundTripped = flowToBoardState(flowNodes, flowEdges);
    expect(roundTripped).toEqual(sample);
  });
});
