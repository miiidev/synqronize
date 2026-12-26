import { describe, expect, it } from "vitest";
import {
  filterResources,
  isSafeExternalUrl,
  type ResourceItemDto,
} from "../src/lib/resourceView.js";

const sampleResources: ResourceItemDto[] = [
  {
    id: "r1",
    assignmentId: "a1",
    kind: "CODE",
    title: "Raft RequestVote RPC",
    content: "export function requestVote() {}",
    url: null,
    language: "typescript",
    createdAt: "2026-10-24T10:00:00.000Z",
  },
  {
    id: "r2",
    assignmentId: "a1",
    kind: "DIAGRAM",
    title: "State Machine Transitions",
    content: "Follower -> Candidate -> Leader",
    url: null,
    language: "mermaid",
    createdAt: "2026-10-24T10:05:00.000Z",
  },
  {
    id: "r3",
    assignmentId: "a1",
    kind: "LINK",
    title: "Raft Paper PDF",
    content: null,
    url: "https://raft.github.io/raft.pdf",
    language: null,
    createdAt: "2026-10-24T10:10:00.000Z",
  },
];

describe("resourceView helpers", () => {
  it("validates safe http/https URLs and rejects javascript/data URIs", () => {
    expect(isSafeExternalUrl("https://raft.github.io")).toBe(true);
    expect(isSafeExternalUrl("http://localhost:3001")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
  });

  it("filters resources by kind and case-insensitive search query", () => {
    expect(filterResources(sampleResources, "ALL", "")).toHaveLength(3);
    expect(filterResources(sampleResources, "CODE", "")).toHaveLength(1);
    expect(filterResources(sampleResources, "ALL", "raft")).toHaveLength(2);
    expect(filterResources(sampleResources, "LINK", "raft")).toHaveLength(1);
    expect(filterResources(sampleResources, "DIAGRAM", "leader")).toHaveLength(1);
  });
});
