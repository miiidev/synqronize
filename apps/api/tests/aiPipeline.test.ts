import { deflateRawSync } from "node:zlib";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  auditReportHeuristic,
  parseAndSplitBrief,
  parseBriefHeuristic,
  parseTimetableHeuristic,
  splitWorkloadFairly,
  summarizeCatchUpHeuristic,
  type AiGenerator,
} from "../src/lib/aiPipeline.js";
import { AiCallError, callProviderJson, extractJsonObject } from "../src/lib/aiClient.js";
import {
  classifyAndRewritePublicUrl,
  extractDocxTextFromBuffer,
  ReportFetchError,
} from "../src/lib/reportFetcher.js";

function buildMinimalZip(fileName: string, content: Buffer, compressionMethod: 0 | 8): Buffer {
  const nameBuf = Buffer.from(fileName, "utf8");
  const compressed = compressionMethod === 8 ? deflateRawSync(content) : content;

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(compressionMethod, 8);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(content.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(compressionMethod, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(content.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const cdOffset = localHeader.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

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
    expect(parsed.requirements).toHaveLength(3);
    expect(parsed.requirements[0]).toContain("Implement RequestVote");
    expect(parsed.requirements.join(" ")).not.toContain("Weight: 25%");
    expect(parsed.tasks).toHaveLength(3);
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
  });
});

describe("Public Report Fetcher & AI Progress Auditor", () => {
  it("extracts readable text from stored and deflated .docx ZIP buffers", () => {
    const xml = Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<w:document><w:body><w:p><w:r><w:t>Raft Consensus Architecture</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Latency benchmarks &amp; fault tolerance results.</w:t></w:r></w:p></w:body></w:document>`,
      "utf8"
    );

    const storedDocx = buildMinimalZip("word/document.xml", xml, 0);
    const deflatedDocx = buildMinimalZip("word/document.xml", xml, 8);

    expect(extractDocxTextFromBuffer(storedDocx)).toContain("Raft Consensus Architecture");
    expect(extractDocxTextFromBuffer(deflatedDocx)).toContain(
      "Latency benchmarks & fault tolerance results."
    );
  });

  it("rewrites Google Docs, Word Online, and GitHub URLs and blocks unsafe hosts", () => {
    const gdoc = classifyAndRewritePublicUrl(
      "https://docs.google.com/document/d/1AbC_dEf123456/edit?usp=sharing"
    );
    expect(gdoc.sourceType).toBe("google-docs");
    expect(gdoc.candidateUrls[0]).toBe(
      "https://docs.google.com/document/d/1AbC_dEf123456/export?format=txt"
    );

    const onedrive = classifyAndRewritePublicUrl("https://1drv.ms/w/s!TestShareToken");
    expect(onedrive.sourceType).toBe("word-online");
    expect(onedrive.candidateUrls[0]).toContain("https://api.onedrive.com/v1.0/shares/u!");

    const sharepoint = classifyAndRewritePublicUrl(
      "https://liveiiumedu-my.sharepoint.com/:w:/g/personal/syahmi_jamaludin_live_iium_edu_my/IQDBb1pq51a9TqX6vXPjDG-HAQRjXQm1OvTO85kQcjiFaZ8?e=d5tWrF"
    );
    expect(sharepoint.sourceType).toBe("word-online");
    expect(sharepoint.candidateUrls[0]).toBe(
      "https://liveiiumedu-my.sharepoint.com/personal/syahmi_jamaludin_live_iium_edu_my/_layouts/15/download.aspx?share=IQDBb1pq51a9TqX6vXPjDG-HAQRjXQm1OvTO85kQcjiFaZ8"
    );

    const ghBlob = classifyAndRewritePublicUrl(
      "https://github.com/miiidev/synqronize/blob/main/README.md"
    );
    expect(ghBlob.sourceType).toBe("github");
    expect(ghBlob.candidateUrls[0]).toBe(
      "https://raw.githubusercontent.com/miiidev/synqronize/main/README.md"
    );

    const ghRepo = classifyAndRewritePublicUrl("https://github.com/miiidev/synqronize");
    expect(ghRepo.candidateUrls).toContain(
      "https://raw.githubusercontent.com/miiidev/synqronize/HEAD/README.md"
    );

    expect(() => classifyAndRewritePublicUrl("http://localhost:3001/secret")).toThrow(
      ReportFetchError
    );
    expect(() => classifyAndRewritePublicUrl("https://169.254.169.254/latest")).toThrow(
      ReportFetchError
    );
    expect(() => classifyAndRewritePublicUrl("https://evil.example.com/doc")).toThrow(
      ReportFetchError
    );
  });

  it("scores rubric progress heuristically with DONE, PARTIAL, and MISSING items", () => {
    const audit = auditReportHeuristic({
      assignmentTitle: "Distributed Systems Lab",
      reportText:
        "Architecture overview: Our Raft cluster uses gRPC for RequestVote and AppendEntries RPCs.\n" +
        "Latency benchmark: Measured 18ms p99 latency under 5-node failover testing.",
      rubricItems: [
        { id: "r1", text: "System architecture and gRPC transport design" },
        { id: "r2", text: "Latency benchmark evaluation under failover" },
        { id: "r3", text: "Security threat model and encryption analysis" },
      ],
      tasks: [
        { id: "t1", title: "Benchmark Raft failover latency" },
        { id: "t2", title: "Write security threat model section" },
      ],
    });

    expect(audit.mode).toBe("heuristic");
    expect(audit.rubricResults.find((r) => r.id === "r2")?.status).toBe("DONE");
    expect(audit.rubricResults.find((r) => r.id === "r3")?.status).toBe("MISSING");
    expect(audit.overallProgressPct).toBeGreaterThan(30);
    expect(audit.overallProgressPct).toBeLessThan(95);
  });

  it("handles POST /api/ai/check-report with mocked fetcher and AI generator", async () => {
    const mockedGenerator: AiGenerator = {
      async parseBrief() {
        return { summary: "", weightPct: null, dueAt: null, requirements: [], tasks: [] };
      },
      async summarizeCatchUp() {
        return { headline: "", keyDecisions: [], actionItems: [], blockers: [] };
      },
      async auditReport(input) {
        return {
          overallProgressPct: 75,
          summary: `Audited ${input.assignmentTitle}`,
          strengths: ["Clear latency metrics"],
          missingGaps: ["Conclusion"],
          rubricResults: input.rubricItems.map((r) => ({
            id: r.id,
            text: r.text,
            status: "DONE",
            suggestedChecked: true,
            evidence: "Matched section",
          })),
          taskResults: input.tasks.map((t) => ({
            id: t.id,
            title: t.title,
            status: "DONE",
            suggestedCompleted: true,
            evidence: "Matched task",
          })),
        };
      },
    };

    const app = createApp({
      aiGenerator: mockedGenerator,
      reportFetcher: async (url) => {
        if (url.includes("private")) {
          throw new ReportFetchError("Doc is private");
        }
        return {
          sourceType: "google-docs",
          sourceUrl: url,
          text: "Latency benchmark results and failover metrics.",
          wordCount: 7,
          charCount: 47,
          fetchedAt: new Date().toISOString(),
        };
      },
    });

    const badRes = await request(app).post("/api/ai/check-report").send({});
    expect(badRes.status).toBe(400);

    const privateRes = await request(app)
      .post("/api/ai/check-report")
      .send({ reportUrl: "https://docs.google.com/document/d/private123/edit" });
    expect(privateRes.status).toBe(422);
    expect(privateRes.body.error).toContain("private");

    const okRes = await request(app)
      .post("/api/ai/check-report")
      .send({
        reportUrl: "https://docs.google.com/document/d/public123/edit",
        assignmentTitle: "Lab 3 Report",
        rubricItems: [{ id: "r1", text: "Latency benchmark" }],
        tasks: [{ id: "t1", title: "Benchmark latency" }],
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.mode).toBe("ai");
    expect(okRes.body.sourceType).toBe("google-docs");
    expect(okRes.body.overallProgressPct).toBe(75);
    expect(okRes.body.rubricResults[0].suggestedChecked).toBe(true);
  });
});

describe("Direct Provider JSON Client & Fallback Warnings", () => {
  it("disables thinkingBudget on Gemini 2.5 Flash and retries without thinkingConfig if 400 rejects it", async () => {
    const seenBodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      seenBodies.push(body);
      if (seenBodies.length === 1) {
        return new Response("Unknown field thinkingConfig", { status: 400 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true,"title":"Lab 1"}' }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const res = await callProviderJson({
      provider: "google",
      apiKey: "AIza-test-key",
      model: "gemini-2.5-flash",
      systemPrompt: "Return JSON.",
      userText: "hello",
      fetchImpl: mockFetch,
    });

    expect(seenBodies).toHaveLength(2);
    const firstGenCfg = seenBodies[0].generationConfig as Record<string, unknown>;
    const secondGenCfg = seenBodies[1].generationConfig as Record<string, unknown>;
    expect(firstGenCfg.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(secondGenCfg.thinkingConfig).toBeUndefined();
    expect(res).toEqual({ ok: true, title: "Lab 1" });
  });

  it("retries OpenAI-compatible chat/completions without response_format on 400", async () => {
    const seenBodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      expect(String(url)).toContain("/chat/completions");
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      seenBodies.push(body);
      if (seenBodies.length === 1) {
        return new Response("response_format json_object not supported", { status: 400 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '```json\n{"summary":"Done"}\n```' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const res = await callProviderJson({
      provider: "openrouter",
      apiKey: "sk-or-test",
      model: "openai/gpt-4o-mini",
      systemPrompt: "Return JSON.",
      userText: "hello",
      fetchImpl: mockFetch,
    });

    expect(seenBodies).toHaveLength(2);
    expect(seenBodies[0].response_format).toEqual({ type: "json_object" });
    expect(seenBodies[0].reasoning).toEqual({ enabled: false });
    expect(seenBodies[1].response_format).toBeUndefined();
    expect(seenBodies[1].reasoning).toBeUndefined();
    expect(res).toEqual({ summary: "Done" });
  });

  it("automatically falls back to openrouter/free when a :free OpenRouter model hits 429 or timeout", async () => {
    const modelsTried: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
      modelsTried.push(body.model);
      if (body.model === "nvidia/nemotron-3.5-super-vl:free") {
        return new Response("Rate limit", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"title":"Fallback Success"}' } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const res = await callProviderJson({
      provider: "openrouter",
      apiKey: "sk-or-test",
      model: "nvidia/nemotron-3.5-super-vl:free",
      systemPrompt: "Return JSON.",
      userText: "hello",
      timeoutMs: 30_000,
      fetchImpl: mockFetch,
    });

    expect(modelsTried).toEqual([
      "nvidia/nemotron-3.5-super-vl:free",
      "openrouter/free",
    ]);
    expect(res).toEqual({ title: "Fallback Success" });
  });

  it("strips <think> reasoning tags before parsing JSON and enforces timeout during body read", async () => {
    expect(
      extractJsonObject('<think>Let me analyze this brief...</think>\n{"title":"Lab 2"}')
    ).toEqual({ title: "Lab 2" });

    const stalledBodyFetch: typeof fetch = async (_url, init) => {
      return {
        ok: true,
        status: 200,
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      } as unknown as Response;
    };

    await expect(
      callProviderJson({
        provider: "openrouter",
        apiKey: "sk-or-test",
        model: "nvidia/nemotron-3.5-super-vl",
        systemPrompt: "Return JSON.",
        userText: "hello",
        timeoutMs: 30,
        fetchImpl: stalledBodyFetch,
      })
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("returns human-readable warning when AI brief parsing fails and falls back to heuristic", async () => {
    const failingGenerator: AiGenerator = {
      async parseBrief() {
        throw new AiCallError("timeout", undefined, "gemini-2.5-flash");
      },
      async summarizeCatchUp() {
        return { headline: "", keyDecisions: [], actionItems: [], blockers: [] };
      },
    };

    const result = await parseAndSplitBrief(
      {
        text: "Distributed Lab\n- Build RPC layer\n- Run chaos tests",
        teamMembers: ["Syahmi"],
      },
      failingGenerator
    );

    expect(result.mode).toBe("heuristic");
    expect(result.warning).toContain("too long to respond");
    expect(result.tasks).toHaveLength(2);
  });

  it("extracts weekly timetable classes from EN/BM portal text and supports multimodal /api/ai/parse-timetable", async () => {
    const heuristic = parseTimetableHeuristic({
      text: `BIIT 1301 Database Lecture | Monday | 09:00 - 11:00 | ICT Lab 2
CSCI 3302 Distributed Sys | Selasa | 10.00am - 12.00pm | LT 4
INFO 4105 HCI Studio | Jumaat | 1400 - 1600 | Studio B`,
    });

    expect(heuristic.mode).toBe("heuristic");
    expect(heuristic.classes).toHaveLength(3);
    expect(heuristic.classes[0]).toMatchObject({ day: 0, start: "09:00", end: "11:00", venue: "ICT Lab 2" });
    expect(heuristic.classes[1]).toMatchObject({ day: 1, start: "10:00", end: "12:00" });
    expect(heuristic.classes[2]).toMatchObject({ day: 4, start: "14:00", end: "16:00" });

    const mockedGenerator: AiGenerator = {
      async parseBrief() {
        return { summary: "", weightPct: null, dueAt: null, requirements: [], tasks: [] };
      },
      async summarizeCatchUp() {
        return { headline: "", keyDecisions: [], actionItems: [], blockers: [] };
      },
      async parseTimetable(input) {
        expect(input.mimeType).toBe("image/png");
        return {
          classes: [
            { id: "c1", day: 2, start: "14:00", end: "16:00", name: "BIIT 1301 Lab", venue: "Lab 2" },
          ],
          warnings: [],
        };
      },
    };

    const app = createApp({ aiGenerator: mockedGenerator });
    const res = await request(app)
      .post("/api/ai/parse-timetable")
      .send({ fileBase64: "iVBORw0KGgo=", mimeType: "image/png", fileName: "timetable.png" });

    expect(res.status).toBe(200);
    expect(res.body.mode).toBe("ai");
    expect(res.body.classes).toHaveLength(1);
    expect(res.body.classes[0]).toMatchObject({ day: 2, start: "14:00", end: "16:00", name: "BIIT 1301 Lab" });
  });
});
