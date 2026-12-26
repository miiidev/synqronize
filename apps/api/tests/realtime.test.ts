import http from "node:http";
import type { AddressInfo } from "node:net";
import { io as createClient, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  attachRealtimeServer,
  createInMemoryPubSub,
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

async function startTestServer(pubSub = createInMemoryPubSub(), instanceId?: string) {
  const app = createApp({ checkDb: async () => true });
  const httpServer = http.createServer(app);
  const realtime = attachRealtimeServer(httpServer, {
    pubSub,
    instanceId,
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

describe("Socket.io Realtime Presence & Synced To-Do Server", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("tracks room presence and broadcasts tasks:updated between teammates", async () => {
    const server = await startTestServer();
    cleanups.push(() => server.close());

    const clientA = createClient(server.url, { transports: ["websocket"] });
    const clientB = createClient(server.url, { transports: ["websocket"] });
    cleanups.push(async () => {
      clientA.disconnect();
      clientB.disconnect();
    });

    await Promise.all([
      waitForEvent(clientA, "connect"),
      waitForEvent(clientB, "connect"),
    ]);

    const roomAState = waitForEvent<RoomSnapshot>(clientA, "room:state");
    clientA.emit("room:join", {
      roomId: "assign-1",
      userName: "Syahmi J.",
      initials: "SJ",
    });
    const snapA = await roomAState;
    expect(snapA.presence).toHaveLength(1);

    const presenceBoth = waitForEvent<{ roomId: string; members: PresenceMember[] }>(
      clientA,
      "presence:update"
    );
    clientB.emit("room:join", {
      roomId: "assign-1",
      userName: "Aina R.",
      initials: "AR",
    });
    const joined = await presenceBoth;
    expect(joined.members.map((m) => m.userName)).toEqual(["Syahmi J.", "Aina R."]);

    const taskSync = waitForEvent<{ roomId: string; updatedBy: string }>(
      clientB,
      "tasks:updated"
    );
    clientA.emit("tasks:notify", {
      roomId: "assign-1",
      userName: "Syahmi J.",
    });
    const synced = await taskSync;
    expect(synced.roomId).toBe("assign-1");
    expect(synced.updatedBy).toBe("Syahmi J.");

    const afterLeave = waitForEvent<{ roomId: string; members: PresenceMember[] }>(
      clientA,
      "presence:update"
    );
    clientB.emit("room:leave", { roomId: "assign-1" });
    const remaining = await afterLeave;
    expect(remaining.members).toHaveLength(1);
    expect(remaining.members[0].userName).toBe("Syahmi J.");
  });

  it("fans out tasks:updated across separate server instances via pub/sub", async () => {
    const sharedPubSub = createInMemoryPubSub();
    const server1 = await startTestServer(sharedPubSub, "inst-1");
    const server2 = await startTestServer(sharedPubSub, "inst-2");
    cleanups.push(() => server1.close(), () => server2.close());

    const client1 = createClient(server1.url, { transports: ["websocket"] });
    const client2 = createClient(server2.url, { transports: ["websocket"] });
    cleanups.push(async () => {
      client1.disconnect();
      client2.disconnect();
    });

    await Promise.all([
      waitForEvent(client1, "connect"),
      waitForEvent(client2, "connect"),
    ]);

    client1.emit("room:join", { roomId: "assign-2", userName: "Syahmi" });
    client2.emit("room:join", { roomId: "assign-2", userName: "Faris" });
    await Promise.all([
      waitForEvent(client1, "room:state"),
      waitForEvent(client2, "room:state"),
    ]);

    const synced = waitForEvent<{ roomId: string; updatedBy: string }>(
      client2,
      "tasks:updated"
    );
    client1.emit("tasks:notify", {
      roomId: "assign-2",
      userName: "Syahmi",
    });
    const result = await synced;
    expect(result.roomId).toBe("assign-2");
    expect(result.updatedBy).toBe("Syahmi");
  });
});
