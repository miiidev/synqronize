import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  parseBriefHeuristic,
  splitWorkloadFairly,
  summarizeCatchUpHeuristic,
  type AiGenerator,
} from "../src/lib/aiPipeline.js";

describe("aiPipeline core logic", () => {
  it("distributes workload fairly across team members using LPT balancing", () => {
    const result = splitWorkloadFairly(
      [
        { id: "1", title: "Leader Election", estimatedHours: 6, priority: "HIGH" },
        { id: "2", title: "Log Replication", estimatedHours: 5, priority: "HIGH" },
        { id: "3", title: "Snapshot Compaction", estimatedHours: 4, priority: "MEDIUM" },
        { id: "4", title: "RPC Unit Tests", estimatedHours: 3, priority: "MEDIUM" },
        { id: "5", title: "README & Demo", estimatedHours: 2, priority: "LOW" },
      ],
      ["Syahmi", "Aina", "Faris"]
    );

    expect(result.tasks).toHaveLength(5);
    expect(result.tasks.every((t) => ["Syahmi", "Aina", "Faris"].includes(t.assignee))).toBe(
      true
    );

    const loads = Object.values(result.memberLoads);
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(2);

    const unassigned = splitWorkloadFairly(
      [{ id: "1", title: "Solo", estimatedHours: 4, priority: "HIGH" }],
      []
    );
    expect(unassigned.tasks[0].assignee).toBe("Unassigned");
  });

  it("extracts requirements, weight percentage, and tasks heuristically when no AI key is active", () => {
    const parsed = parseBriefHeuristic({
      text: `Raft Consensus Lab (Weight: 25%)
- Implement RequestVote RPC and leader election timeout
- Replicate AppendEntries log entries across 5 nodes
- Write deterministic fault-injection tests`,
      teamMembers: ["Syahmi", "Aina"],
    });

    expect(parsed.mode).toBe("heuristic");
    expect(parsed.weightPct).toBe(25);
    expect(parsed.requirements.length).toBeGreaterThanOrEqual(3);
    expect(parsed.tasks.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(parsed.memberLoads)).toEqual(["Syahmi", "Aina"]);
  });

  it("builds structured catch-up summaries from chat logs and Live Doc", () => {
    const summary = summarizeCatchUpHeuristic({
      assignmentTitle: "Raft Consensus Lab",
      docContent: "Decided to use gRPC for node-to-node transport.",
      messages: [
        { author: "Syahmi", text: "We decided to cap election timeout at 300ms." },
        { author: "Aina", text: "TODO: write integration tests for split-brain recovery." },
        { author: "Faris", text: "Blocker: waiting on Docker Redis port mapping." },
      ],
    });

    expect(summary.mode).toBe("heuristic");
    expect(summary.messageCount).toBe(3);
    expect(summary.keyDecisions.length).toBeGreaterThanOrEqual(1);
    expect(summary.actionItems.length).toBeGreaterThanOrEqual(1);
    expect(summary.blockers.length).toBeGreaterThanOrEqual(1);
  });
});

describe("AI Brief, Workload & Catch-Up REST API", () => {
  it("validates /api/ai/parse-brief and supports mocked multimodal AI generation", async () => {
    const mockedGenerator: AiGenerator = {
      async parseBrief(input) {
        expect(input.fileBase64).toBe("JVBERi0xLjQK");
        expect(input.mimeType).toBe("application/pdf");
        return {
          summary: "Parsed Raft PDF spec with 2 core milestones.",
          weightPct: 30,
          dueAt: "2026-10-24T23:59:00.000Z",
          requirements: ["Leader election", "Log replication"],
          tasks: [
            { title: "Implement RequestVote", estimatedHours: 5, priority: "HIGH" },
            { title: "Implement AppendEntries", estimatedHours: 5, priority: "HIGH" },
          ],
        };
      },
      async summarizeCatchUp(input) {
        return {
          headline: `Catch-up for ${input.assignmentTitle}`,
          keyDecisions: ["Use Raft term numbers"],
          actionItems: ["Run chaos test"],
          blockers: [],
        };
      },
    };

    const app = createApp({ aiGenerator: mockedGenerator });

    const emptyRes = await request(app).post("/api/ai/parse-brief").send({});
    expect(emptyRes.status).toBe(400);

    const parsedRes = await request(app)
      .post("/api/ai/parse-brief")
      .send({
        fileBase64: "JVBERi0xLjQK",
        mimeType: "application/pdf",
        fileName: "Lab3_Raft_Spec.pdf",
        teamMembers: ["Syahmi", "Aina"],
      });

    expect(parsedRes.status).toBe(200);
    expect(parsedRes.body.mode).toBe("ai");
    expect(parsedRes.body.weightPct).toBe(30);
    expect(parsedRes.body.requirements).toEqual(["Leader election", "Log replication"]);
    expect(parsedRes.body.tasks).toHaveLength(2);
    expect(parsedRes.body.memberLoads).toEqual({ Syahmi: 5, Aina: 5 });
  });

  it("handles /api/ai/split-workload and /api/ai/catch-up", async () => {
    const app = createApp();

    const badSplit = await request(app)
      .post("/api/ai/split-workload")
      .send({ tasks: [], teamMembers: ["Syahmi"] });
    expect(badSplit.status).toBe(400);

    const splitRes = await request(app)
      .post("/api/ai/split-workload")
      .send({
        tasks: [
          { title: "Backend API", estimatedHours: 4, priority: "HIGH" },
          { title: "Frontend UI", estimatedHours: 4, priority: "MEDIUM" },
        ],
        teamMembers: ["Syahmi", "Aina"],
      });
    expect(splitRes.status).toBe(200);
    expect(splitRes.body.memberLoads).toEqual({ Syahmi: 4, Aina: 4 });

    const badCatchUp = await request(app).post("/api/ai/catch-up").send({});
    expect(badCatchUp.status).toBe(400);

    const catchUpRes = await request(app)
      .post("/api/ai/catch-up")
      .send({
        assignmentTitle: "Raft Consensus Lab",
        messages: [{ author: "Syahmi", text: "TODO: finish leader election" }],
      });
    expect(catchUpRes.status).toBe(200);
    expect(catchUpRes.body.headline).toContain("Raft Consensus Lab");
    expect(catchUpRes.body.actionItems.length).toBeGreaterThanOrEqual(1);
  });
});
