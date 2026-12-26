import { describe, expect, it } from "vitest";
import {
  appendChatMessage,
  appendStroke,
  applyDocSync,
  formatPresenceLabel,
  type CanvasStroke,
  type ChatMessage,
  type CollabDocState,
} from "../src/lib/collabState.js";

describe("collabState", () => {
  it("applies doc sync only when incoming version >= local version", () => {
    const local: CollabDocState = {
      content: "v2 content",
      version: 2,
      updatedAt: "2026-10-24T10:00:00.000Z",
      updatedBy: "Syahmi",
    };

    const stale = applyDocSync(local, {
      content: "stale v1",
      version: 1,
      updatedAt: "2026-10-24T09:59:00.000Z",
      updatedBy: "Aina",
    });
    expect(stale).toEqual(local);

    const newer = applyDocSync(local, {
      content: "v3 content",
      version: 3,
      updatedAt: "2026-10-24T10:01:00.000Z",
      updatedBy: "Aina",
    });
    expect(newer.version).toBe(3);
    expect(newer.content).toBe("v3 content");
  });

  it("appends canvas strokes immutably and deduplicates by id", () => {
    const stroke1: CanvasStroke = {
      id: "s1",
      points: [{ x: 0.1, y: 0.1 }],
      color: "#4338ca",
      width: 3,
      author: "Syahmi",
    };
    const list1 = appendStroke([], stroke1);
    expect(list1).toHaveLength(1);
    expect(appendStroke(list1, stroke1)).toHaveLength(1);
  });

  it("appends chat messages, deduplicates by id, and caps history at 100", () => {
    const base: ChatMessage[] = Array.from({ length: 100 }, (_, i) => ({
      id: `m-${i}`,
      author: "Syahmi",
      initials: "SJ",
      text: `msg ${i}`,
      createdAt: "2026-10-24T10:00:00.000Z",
    }));

    expect(appendChatMessage(base, base[0])).toHaveLength(100);

    const next = appendChatMessage(base, {
      id: "m-100",
      author: "Aina",
      initials: "AN",
      text: "msg 100",
      createdAt: "2026-10-24T10:01:00.000Z",
    });
    expect(next).toHaveLength(100);
    expect(next[0].id).toBe("m-1");
    expect(next[99].id).toBe("m-100");
  });

  it("formats presence label cleanly", () => {
    expect(formatPresenceLabel(3, false)).toBe("Offline");
    expect(formatPresenceLabel(0, true)).toBe("1 live");
    expect(formatPresenceLabel(4, true)).toBe("4 live");
  });
});
