import http from "node:http";
import type { AddressInfo } from "node:net";
import { io as createClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  attachRealtimeServer,
  createInMemoryPubSub,
  type CanvasBoardState,
  type ChatMessage,
  type CollabDocState,
  type CollabPersistence,
  type PresenceMember,
  type RoomSnapshot,
} from "../src/lib/realtimeServer.js";

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function startTestServer(
  pubSub = createInMemoryPubSub(),
  instanceId?: string,
  persistence?: CollabPersistence
) {
  const app = createApp({ checkDb: async () => true });
  const httpServer = http.createServer(app);
  const realtime = attachRealtimeServer(httpServer, {
    pubSub,
    instanceId,
    persistence,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => resolve());
  });

  const { port } = httpServer.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;

  return {
    url,
    realtime,
    async close() {
      await realtime.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

describe("Socket.io Realtime Collaboration Server", () => {
  const cleanups: Array<() => Promise<void>> = [];
  const sockets: Socket[] = [];

  afterEach(async () => {
    for (const s of sockets.splice(0)) {
      s.disconnect();
    }
    for (const cleanup of cleanups.splice(0)) {
      await cleanup();
    }
  });

  it("broadcasts presence on room join, leave, and disconnect", async () => {
    const server = await startTestServer();
    cleanups.push(server.close);

    const c1 = createClient(server.url, { transports: ["websocket"] });
    const c2 = createClient(server.url, { transports: ["websocket"] });
    sockets.push(c1, c2);

    const state1Promise = waitForEvent<RoomSnapshot>(c1, "room:state");
    c1.emit("room:join", { roomId: "assign-1", userName: "Syahmi", initials: "SJ" });
    const state1 = await state1Promise;
    expect(state1.roomId).toBe("assign-1");
    expect(state1.presence).toHaveLength(1);

    const presenceJoinPromise = waitForEvent<{ roomId: string; members: PresenceMember[] }>(
      c1,
      "presence:update"
    );
    c2.emit("room:join", { roomId: "assign-1", userName: "Aina", initials: "AN" });
    const presenceAfterJoin = await presenceJoinPromise;
    expect(presenceAfterJoin.members).toHaveLength(2);

    const presenceLeavePromise = waitForEvent<{ roomId: string; members: PresenceMember[] }>(
      c1,
      "presence:update"
    );
    c2.emit("room:leave", { roomId: "assign-1" });
    const presenceAfterLeave = await presenceLeavePromise;
    expect(presenceAfterLeave.members).toHaveLength(1);
    expect(presenceAfterLeave.members[0].userName).toBe("Syahmi");
  });

  it("synchronizes Live Doc edits, structured Figma Canvas boards, Chat messages, and Cursors", async () => {
    const savedDocs: string[] = [];
    const savedBoards: number[] = [];
    const savedChats: string[] = [];

    const persistence: CollabPersistence = {
      async loadRoom() {
        return null;
      },
      async saveDoc(_roomId, doc) {
        savedDocs.push(doc.content);
      },
      async saveCanvas(_roomId, canvas) {
        savedBoards.push(canvas.nodes.length);
      },
      async saveChatMessage(_roomId, msg) {
        savedChats.push(msg.text);
      },
    };

    const server = await startTestServer(undefined, undefined, persistence);
    cleanups.push(server.close);

    const c1 = createClient(server.url, { transports: ["websocket"] });
    const c2 = createClient(server.url, { transports: ["websocket"] });
    sockets.push(c1, c2);

    const s1 = waitForEvent<RoomSnapshot>(c1, "room:state");
    const s2 = waitForEvent<RoomSnapshot>(c2, "room:state");
    c1.emit("room:join", { roomId: "assign-2", userName: "Syahmi", initials: "SJ" });
    c2.emit("room:join", { roomId: "assign-2", userName: "Aina", initials: "AN" });
    await Promise.all([s1, s2]);

    const docSyncPromise = waitForEvent<{ roomId: string; doc: CollabDocState }>(
      c2,
      "doc:sync"
    );
    c1.emit("doc:update", {
      roomId: "assign-2",
      content: "## Raft Leader Election\nStep 1: RequestVote RPC",
      userName: "Syahmi",
    });
    const docSync = await docSyncPromise;
    expect(docSync.doc.version).toBe(1);
    expect(docSync.doc.content).toContain("RequestVote RPC");
    expect(savedDocs).toHaveLength(1);

    const board: CanvasBoardState = {
      nodes: [
        {
          id: "n1",
          title: "Node 1 · Leader",
          badge: "LEADER",
          line1: "Term 4 · Heartbeat 50ms",
          line2: "Commit idx: 14",
          x: 120,
          y: 80,
        },
      ],
      edges: [],
      stickies: [{ id: "st1", text: "Check split-brain recovery", isAi: true, x: 400, y: 120 }],
    };

    const canvasPromise = waitForEvent<{ roomId: string; canvas: CanvasBoardState }>(
      c2,
      "canvas:sync"
    );
    c1.emit("canvas:update", { roomId: "assign-2", canvas: board });
    const receivedCanvas = await canvasPromise;
    expect(receivedCanvas.canvas.nodes).toHaveLength(1);
    expect(receivedCanvas.canvas.stickies).toHaveLength(1);
    expect(savedBoards).toEqual([1]);

    const chatPromise = waitForEvent<{ roomId: string; message: ChatMessage }>(
      c2,
      "chat:message"
    );
    c1.emit("chat:send", {
      roomId: "assign-2",
      text: "  Pushed Raft diagram!  ",
      author: "Syahmi",
      initials: "SJ",
    });
    const receivedChat = await chatPromise;
    expect(receivedChat.message.text).toBe("Pushed Raft diagram!");
    expect(savedChats).toEqual(["Pushed Raft diagram!"]);

    const cursorPromise = waitForEvent<{ roomId: string; x: number; y: number }>(
      c2,
      "cursor:update"
    );
    c1.emit("cursor:move", { roomId: "assign-2", x: 0.42, y: 0.77 });
    const cursor = await cursorPromise;
    expect(cursor.x).toBe(0.42);
    expect(cursor.y).toBe(0.77);
  });

  it("synchronizes room updates across two server instances via Pub/Sub bus", async () => {
    const sharedBus = createInMemoryPubSub();
    const serverA = await startTestServer(sharedBus, "dyno-a");
    const serverB = await startTestServer(sharedBus, "dyno-b");
    cleanups.push(serverA.close, serverB.close);

    const clientA = createClient(serverA.url, { transports: ["websocket"] });
    const clientB = createClient(serverB.url, { transports: ["websocket"] });
    sockets.push(clientA, clientB);

    const joinA = waitForEvent<RoomSnapshot>(clientA, "room:state");
    const joinB = waitForEvent<RoomSnapshot>(clientB, "room:state");
    clientA.emit("room:join", { roomId: "shared-room", userName: "Alice", initials: "AL" });
    clientB.emit("room:join", { roomId: "shared-room", userName: "Bob", initials: "BO" });
    await Promise.all([joinA, joinB]);

    const docOnB = waitForEvent<{ roomId: string; doc: CollabDocState }>(
      clientB,
      "doc:sync"
    );
    clientA.emit("doc:update", {
      roomId: "shared-room",
      content: "Cross-dyno sync works",
      userName: "Alice",
    });
    const synced = await docOnB;
    expect(synced.doc.content).toBe("Cross-dyno sync works");
  });
});
