import crypto from "node:crypto";
import { callProviderJson, describeAiError, PROVIDER_ENDPOINTS } from "./aiClient.js";
import type { ByokProvider } from "./byokVault.js";

export type TaskPriority = "HIGH" | "MEDIUM" | "LOW";

export interface BriefInput {
  text?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  teamMembers?: string[];
}

export interface RawSprintTask {
  id?: string;
  title: string;
  estimatedHours: number;
  priority?: TaskPriority;
}

export interface SprintTask {
  id: string;
  title: string;
  estimatedHours: number;
  priority: TaskPriority;
  assignee: string;
}

export interface ParsedBriefResult {
  mode: "ai" | "heuristic";
  title?: string | null;
  summary: string;
  weightPct: number | null;
  dueAt: string | null;
  requirements: string[];
  tasks: SprintTask[];
  memberLoads: Record<string, number>;
  warning?: string;
}

export interface CatchUpInput {
  assignmentTitle: string;
  docContent?: string;
  messages?: Array<{ author: string; text: string; createdAt?: string }>;
}

export interface CatchUpSummary {
  mode: "ai" | "heuristic";
  headline: string;
  keyDecisions: string[];
  actionItems: string[];
  blockers: string[];
  messageCount: number;
}

export type AuditItemStatus = "DONE" | "PARTIAL" | "MISSING";

export interface ReportAuditRubricResult {
  id: string;
  text: string;
  status: AuditItemStatus;
  suggestedChecked: boolean;
  evidence: string;
}

export interface ReportAuditTaskResult {
  id: string;
  title: string;
  status: AuditItemStatus;
  suggestedCompleted: boolean;
  evidence: string;
}

export interface ReportAuditInput {
  assignmentTitle: string;
  reportText: string;
  rubricItems: Array<{ id: string; text: string; checked?: boolean }>;
  tasks: Array<{ id: string; title: string; completed?: boolean }>;
}

export interface ReportAuditResult {
  mode: "ai" | "heuristic";
  overallProgressPct: number;
  wordCount: number;
  summary: string;
  strengths: string[];
  missingGaps: string[];
  rubricResults: ReportAuditRubricResult[];
  taskResults: ReportAuditTaskResult[];
  checkedAt: string;
  warning?: string;
}

export interface AiGenerator {
  providerLabel?: string;
  parseBrief(input: BriefInput): Promise<{
    title?: string | null;
    summary: string;
    weightPct: number | null;
    dueAt: string | null;
    requirements: string[];
    tasks: RawSprintTask[];
  }>;
  summarizeCatchUp(input: CatchUpInput): Promise<{
    headline: string;
    keyDecisions: string[];
    actionItems: string[];
    blockers: string[];
  }>;
  auditReport?(input: ReportAuditInput): Promise<
    Omit<ReportAuditResult, "mode" | "wordCount" | "checkedAt">
  >;
}

export function splitWorkloadFairly(
  rawTasks: RawSprintTask[],
  teamMembers: string[]
): { tasks: SprintTask[]; memberLoads: Record<string, number> } {
  const members = teamMembers.map((m) => m.trim()).filter(Boolean);
  const memberLoads: Record<string, number> = {};
  for (const m of members) {
    memberLoads[m] = 0;
  }

  const normalized = rawTasks.map((t, idx) => ({
    id: t.id ?? `task-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
    title: (t.title.trim() || `Task ${idx + 1}`).slice(0, 160),
    estimatedHours:
      typeof t.estimatedHours === "number" && Number.isFinite(t.estimatedHours)
        ? Math.max(0.5, Math.round(t.estimatedHours * 10) / 10)
        : 2,
    priority: t.priority ?? "MEDIUM",
  }));

  if (members.length === 0) {
    return {
      tasks: normalized.map((t) => ({ ...t, assignee: "Unassigned" })),
      memberLoads,
    };
  }

  // LPT (Longest Processing Time first) greedy balancing
  const sorted = [...normalized].sort((a, b) => b.estimatedHours - a.estimatedHours);
  const assigned = new Map<string, SprintTask>();

  for (const task of sorted) {
    let bestMember = members[0];
    let bestLoad = memberLoads[bestMember];
    for (let i = 1; i < members.length; i++) {
      const candidate = members[i];
      if (memberLoads[candidate] < bestLoad) {
        bestMember = candidate;
        bestLoad = memberLoads[candidate];
      }
    }
    memberLoads[bestMember] = Math.round((memberLoads[bestMember] + task.estimatedHours) * 10) / 10;
    assigned.set(task.id, { ...task, assignee: bestMember });
  }

  return {
    tasks: normalized.map((t) => assigned.get(t.id)!),
    memberLoads,
  };
}

export function parseBriefHeuristic(input: BriefInput): ParsedBriefResult {
  const text = (input.text ?? "").trim();
  const weightMatch = /(\d{1,3})\s*%/.exec(text);
  const weightPct = weightMatch ? Math.min(100, Math.max(0, Number(weightMatch[1]))) : null;

  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const bulletPattern = /^(?:[-*•]|\d+[.)])\s+/;
  const bulletLines = rawLines
    .filter((line) => bulletPattern.test(line))
    .map((line) => line.replace(bulletPattern, "").trim())
    .filter((line) => line.length >= 6);

  const lines =
    bulletLines.length >= 2
      ? bulletLines
      : rawLines
          .filter((line) => !/^(?:weight|due(?:\s+date)?|course)\s*[:=-]/i.test(line))
          .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
          .filter((line) => line.length >= 6);

  const requirements =
    lines.length > 0
      ? lines.slice(0, 8)
      : input.fileName
        ? [`Review uploaded brief: ${input.fileName}`, "Confirm deliverables and grading rubric"]
        : ["Review assignment specification", "Implement core deliverables and tests"];

  const rawTasks: RawSprintTask[] = requirements.slice(0, 6).map((req, idx) => ({
    id: `sprint-${idx + 1}`,
    title: req.length > 90 ? `${req.slice(0, 87)}...` : req,
    estimatedHours: idx < 2 ? 4 : 2,
    priority: idx < 2 ? "HIGH" : idx < 4 ? "MEDIUM" : "LOW",
  }));

  const { tasks, memberLoads } = splitWorkloadFairly(rawTasks, input.teamMembers ?? []);
  const summary = input.fileName
    ? `Extracted ${requirements.length} requirement(s) from ${input.fileName} (heuristic mode).`
    : `Extracted ${requirements.length} requirement(s) and split into ${tasks.length} sprint task(s).`;

  return {
    mode: "heuristic",
    summary,
    weightPct,
    dueAt: null,
    requirements,
    tasks,
    memberLoads,
  };
}

export function summarizeCatchUpHeuristic(input: CatchUpInput): CatchUpSummary {
  const messages = input.messages ?? [];
  const keyDecisions: string[] = [];
  const actionItems: string[] = [];
  const blockers: string[] = [];

  const allLines = [
    ...(input.docContent ? input.docContent.split(/\r?\n/) : []),
    ...messages.map((m) => `${m.author}: ${m.text}`),
  ];

  for (const raw of allLines) {
    const line = raw.trim();
    if (!line) continue;
    const lower = line.toLowerCase();
    if (lower.includes("decided") || lower.includes("agreed") || lower.includes("decision")) {
      keyDecisions.push(line);
    } else if (
      lower.includes("blocker") ||
      lower.includes("blocked") ||
      lower.includes("waiting on") ||
      lower.includes("stuck")
    ) {
      blockers.push(line);
    } else if (
      lower.includes("todo") ||
      lower.includes("action") ||
      lower.includes("need to") ||
      lower.includes("will ")
    ) {
      actionItems.push(line);
    }
  }

  if (keyDecisions.length === 0 && input.docContent?.trim()) {
    keyDecisions.push("Live Doc contains active draft notes.");
  }
  if (actionItems.length === 0 && messages.length > 0) {
    actionItems.push(`Review ${messages.length} recent team message(s).`);
  }

  return {
    mode: "heuristic",
    headline: `${input.assignmentTitle}: ${messages.length} message(s), ${keyDecisions.length} decision(s), ${actionItems.length} action item(s)`,
    keyDecisions: keyDecisions.slice(0, 5),
    actionItems: actionItems.slice(0, 5),
    blockers: blockers.slice(0, 5),
    messageCount: messages.length,
  };
}

export function createVercelAiGenerator(options?: {
  provider?: ByokProvider;
  apiKey?: string;
  model?: string;
}): AiGenerator | null {
  let activeProvider: ByokProvider | undefined = options?.provider;
  let activeKey: string | undefined = options?.apiKey;

  if (!activeKey) {
    if (!activeProvider && process.env.GEMINI_API_KEY) {
      activeProvider = "google";
      activeKey = process.env.GEMINI_API_KEY;
    } else if (activeProvider === "google" && process.env.GEMINI_API_KEY) {
      activeKey = process.env.GEMINI_API_KEY;
    } else if (activeProvider === "openai" && process.env.OPENAI_API_KEY) {
      activeKey = process.env.OPENAI_API_KEY;
    } else if (!activeProvider && process.env.OPENAI_API_KEY) {
      activeProvider = "openai";
      activeKey = process.env.OPENAI_API_KEY;
    }
  }

  if (!activeKey) return null;

  const provider: ByokProvider = activeProvider ?? "google";
  const apiKey = activeKey;
  const model = options?.model;

  return {
    providerLabel: PROVIDER_ENDPOINTS[provider].label,
    async parseBrief(input) {
      const todayIso = new Date().toISOString().slice(0, 10);
      const briefSlice = (input.text ?? "").slice(0, 12_000);
      const systemPrompt =
        `You are an academic assignment brief extractor. Today's date is ${todayIso}. ` +
        `Extract structured metadata, rubric deliverables, and 3 to 8 concrete workflow tasks (0.5h to 4.0h each). ` +
        `Never write any part of the assignment. Return STRICT JSON only with keys: ` +
        `title (string|null), summary (string), weightPct (number|null), dueAt (ISO 8601 string|null), ` +
        `requirements (string[]), tasks (Array<{title: string, estimatedHours: number, priority: "HIGH"|"MEDIUM"|"LOW"}>).`;

      const parsed = await callProviderJson({
        provider,
        apiKey,
        model,
        systemPrompt,
        userText: briefSlice
          ? `Read this assignment brief and return structured JSON only:\n\n${briefSlice}`
          : "Read the attached assignment brief file and return structured JSON only.",
        fileBase64: input.fileBase64,
        mimeType: input.mimeType,
        maxTokens: 4096,
        timeoutMs: 50_000,
      });

      return {
        title:
          typeof parsed.title === "string" && parsed.title.trim()
            ? parsed.title.trim().slice(0, 150)
            : null,
        summary: typeof parsed.summary === "string" ? parsed.summary : "Parsed assignment brief.",
        weightPct:
          typeof parsed.weightPct === "number" && Number.isFinite(parsed.weightPct)
            ? Math.min(100, Math.max(0, Math.round(parsed.weightPct)))
            : null,
        dueAt: typeof parsed.dueAt === "string" ? parsed.dueAt : null,
        requirements: Array.isArray(parsed.requirements)
          ? parsed.requirements
              .filter((r): r is string => typeof r === "string")
              .map((r) => r.trim().slice(0, 400))
              .filter(Boolean)
              .slice(0, 20)
          : [],
        tasks: Array.isArray(parsed.tasks) ? (parsed.tasks as RawSprintTask[]) : [],
      };
    },

    async summarizeCatchUp(input) {
      const parsed = await callProviderJson({
        provider,
        apiKey,
        model,
        systemPrompt:
          `Summarize team progress as strict JSON with keys: ` +
          `headline (string), keyDecisions (string[]), actionItems (string[]), blockers (string[]).`,
        userText:
          `Project: "${input.assignmentTitle}"\n\nLive Doc:\n${(input.docContent ?? "(empty)").slice(0, 8000)}\n\n` +
          `Chat:\n${(input.messages ?? []).map((m) => `${m.author}: ${m.text}`).join("\n")}`,
        maxTokens: 1024,
        timeoutMs: 18_000,
      });

      return {
        headline:
          typeof parsed.headline === "string"
            ? parsed.headline
            : `Catch-up for ${input.assignmentTitle}`,
        keyDecisions: Array.isArray(parsed.keyDecisions)
          ? parsed.keyDecisions.filter((x): x is string => typeof x === "string")
          : [],
        actionItems: Array.isArray(parsed.actionItems)
          ? parsed.actionItems.filter((x): x is string => typeof x === "string")
          : [],
        blockers: Array.isArray(parsed.blockers)
          ? parsed.blockers.filter((x): x is string => typeof x === "string")
          : [],
      };
    },

    async auditReport(input) {
      const reportSlice = input.reportText.slice(0, 18_000);
      const parsed = await callProviderJson({
        provider,
        apiKey,
        model,
        systemPrompt:
          `You are an academic project progress auditor. Evaluate the student team's draft report against the rubric deliverables and sprint tasks. ` +
          `Return STRICT JSON only with keys: overallProgressPct (number 0-100), summary (1-2 sentences), strengths (string[]), missingGaps (string[]), ` +
          `rubricResults (Array<{ id: string, status: "DONE"|"PARTIAL"|"MISSING", evidence: string }>), ` +
          `taskResults (Array<{ id: string, status: "DONE"|"PARTIAL"|"MISSING", evidence: string }>).`,
        userText:
          `Assignment: "${input.assignmentTitle}"\n\n` +
          `Rubric Deliverables:\n${JSON.stringify(input.rubricItems.map((r) => ({ id: r.id, text: r.text })))}\n\n` +
          `Sprint Tasks:\n${JSON.stringify(input.tasks.map((t) => ({ id: t.id, title: t.title })))}\n\n` +
          `Draft Report Text:\n${reportSlice}`,
        maxTokens: 4096,
        timeoutMs: 50_000,
      });
      const normalizeStatus = (val: unknown): AuditItemStatus =>
        val === "DONE" || val === "PARTIAL" || val === "MISSING" ? val : "MISSING";

      const rawRubricMap = new Map<string, { status: AuditItemStatus; evidence: string }>();
      if (Array.isArray(parsed.rubricResults)) {
        for (const item of parsed.rubricResults) {
          if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") {
            const rec = item as { id: string; status?: unknown; evidence?: unknown };
            rawRubricMap.set(rec.id, {
              status: normalizeStatus(rec.status),
              evidence: typeof rec.evidence === "string" ? rec.evidence : "",
            });
          }
        }
      }

      const rawTaskMap = new Map<string, { status: AuditItemStatus; evidence: string }>();
      if (Array.isArray(parsed.taskResults)) {
        for (const item of parsed.taskResults) {
          if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") {
            const rec = item as { id: string; status?: unknown; evidence?: unknown };
            rawTaskMap.set(rec.id, {
              status: normalizeStatus(rec.status),
              evidence: typeof rec.evidence === "string" ? rec.evidence : "",
            });
          }
        }
      }

      const rubricResults: ReportAuditRubricResult[] = input.rubricItems.map((r) => {
        const hit = rawRubricMap.get(r.id);
        const status = hit?.status ?? "MISSING";
        return {
          id: r.id,
          text: r.text,
          status,
          suggestedChecked: status === "DONE",
          evidence:
            hit?.evidence ||
            (status === "DONE"
              ? "Addressed in draft report."
              : status === "PARTIAL"
                ? "Partially covered; needs more detail."
                : "Not found yet in draft report."),
        };
      });

      const taskResults: ReportAuditTaskResult[] = input.tasks.map((t) => {
        const hit = rawTaskMap.get(t.id);
        const status = hit?.status ?? "MISSING";
        return {
          id: t.id,
          title: t.title,
          status,
          suggestedCompleted: status === "DONE",
          evidence:
            hit?.evidence ||
            (status === "DONE"
              ? "Completed in draft report."
              : status === "PARTIAL"
                ? "In progress in draft report."
                : "No evidence in draft yet."),
        };
      });

      const pctRaw =
        typeof parsed.overallProgressPct === "number" && Number.isFinite(parsed.overallProgressPct)
          ? parsed.overallProgressPct
          : computeWeightedProgressPct(rubricResults, taskResults);

      return {
        overallProgressPct: Math.min(100, Math.max(0, Math.round(pctRaw))),
        summary:
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary.trim()
            : `Audited ${rubricResults.length} rubric item(s) and ${taskResults.length} task(s).`,
        strengths: Array.isArray(parsed.strengths)
          ? parsed.strengths.filter((x): x is string => typeof x === "string").slice(0, 5)
          : [],
        missingGaps: Array.isArray(parsed.missingGaps)
          ? parsed.missingGaps.filter((x): x is string => typeof x === "string").slice(0, 5)
          : [],
        rubricResults,
        taskResults,
      };
    },
  };
}

const AUDIT_STOP_WORDS = new Set([
  "with",
  "from",
  "that",
  "this",
  "into",
  "your",
  "have",
  "will",
  "must",
  "should",
  "using",
  "based",
  "about",
  "across",
  "write",
  "build",
  "create",
  "implement",
  "section",
  "report",
  "project",
  "deliverable",
]);

function extractAuditKeywords(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !AUDIT_STOP_WORDS.has(w));
  return Array.from(new Set(tokens));
}

function findBestEvidenceLine(lines: string[], keywords: string[]): string {
  if (keywords.length === 0) return "";
  let bestLine = "";
  let bestHits = 0;
  for (const line of lines) {
    const lower = line.toLowerCase();
    let hits = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestLine = line;
    }
  }
  if (!bestLine) return "";
  return bestLine.length > 140 ? `${bestLine.slice(0, 137)}...` : bestLine;
}

function evaluateTextAgainstTarget(
  targetText: string,
  lowerReport: string,
  reportLines: string[]
): { status: AuditItemStatus; evidence: string } {
  const keywords = extractAuditKeywords(targetText);
  if (keywords.length === 0) {
    return { status: "MISSING", evidence: "No keywords to match yet." };
  }

  const matched = keywords.filter((kw) => lowerReport.includes(kw));
  const ratio = matched.length / keywords.length;
  const isDone =
    (keywords.length === 1 && matched.length === 1) ||
    (ratio >= 0.55 && matched.length >= 2);
  const isPartial = !isDone && ratio >= 0.25 && matched.length >= 1;

  const status: AuditItemStatus = isDone ? "DONE" : isPartial ? "PARTIAL" : "MISSING";
  const lineQuote = matched.length > 0 ? findBestEvidenceLine(reportLines, matched) : "";
  const evidence =
    status === "MISSING"
      ? `Missing coverage for: ${keywords.slice(0, 3).join(", ")}`
      : lineQuote
        ? `"${lineQuote}"`
        : `Matched ${matched.length}/${keywords.length} key terms (${matched.slice(0, 3).join(", ")})`;

  return { status, evidence };
}

function computeWeightedProgressPct(
  rubricResults: ReportAuditRubricResult[],
  taskResults: ReportAuditTaskResult[]
): number {
  const source =
    rubricResults.length > 0
      ? rubricResults.map((r) => r.status)
      : taskResults.map((t) => t.status);
  if (source.length === 0) return 0;
  const score = source.reduce(
    (sum, s) => sum + (s === "DONE" ? 1 : s === "PARTIAL" ? 0.5 : 0),
    0
  );
  return Math.round((score / source.length) * 100);
}

export function auditReportHeuristic(input: ReportAuditInput): ReportAuditResult {
  const text = input.reportText.trim();
  const lowerReport = text.toLowerCase();
  const reportLines = text
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 8);
  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;

  const rubricResults: ReportAuditRubricResult[] = input.rubricItems.map((r) => {
    const { status, evidence } = evaluateTextAgainstTarget(r.text, lowerReport, reportLines);
    return {
      id: r.id,
      text: r.text,
      status,
      suggestedChecked: status === "DONE",
      evidence,
    };
  });

  const taskResults: ReportAuditTaskResult[] = input.tasks.map((t) => {
    const { status, evidence } = evaluateTextAgainstTarget(t.title, lowerReport, reportLines);
    return {
      id: t.id,
      title: t.title,
      status,
      suggestedCompleted: status === "DONE",
      evidence,
    };
  });

  const overallProgressPct = computeWeightedProgressPct(rubricResults, taskResults);
  const doneCount = rubricResults.filter((r) => r.status === "DONE").length;
  const partialCount = rubricResults.filter((r) => r.status === "PARTIAL").length;

  const strengths = rubricResults
    .filter((r) => r.status === "DONE")
    .map((r) => r.text)
    .slice(0, 4);
  const missingGaps = rubricResults
    .filter((r) => r.status === "MISSING")
    .map((r) => r.text)
    .slice(0, 4);

  const summary =
    rubricResults.length > 0
      ? `${doneCount}/${rubricResults.length} rubric deliverables met (${partialCount} partial) across ${wordCount} words.`
      : `Scanned ${wordCount} words against ${taskResults.length} sprint task(s).`;

  return {
    mode: "heuristic",
    overallProgressPct,
    wordCount,
    summary,
    strengths,
    missingGaps,
    rubricResults,
    taskResults,
    checkedAt: new Date().toISOString(),
  };
}

export async function auditReportProgress(
  input: ReportAuditInput,
  generator?: AiGenerator | null
): Promise<ReportAuditResult> {
  const activeGenerator = generator ?? createVercelAiGenerator();
  const wordCount = input.reportText.trim()
    ? input.reportText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  if (!activeGenerator?.auditReport) {
    return auditReportHeuristic(input);
  }

  try {
    const aiResult = await activeGenerator.auditReport(input);
    return {
      mode: "ai",
      wordCount,
      checkedAt: new Date().toISOString(),
      ...aiResult,
    };
  } catch (err) {
    return {
      ...auditReportHeuristic(input),
      warning: describeAiError(err, activeGenerator.providerLabel),
    };
  }
}

export async function parseAndSplitBrief(
  input: BriefInput,
  generator?: AiGenerator | null
): Promise<ParsedBriefResult> {
  const activeGenerator = generator ?? createVercelAiGenerator();
  if (!activeGenerator) {
    return parseBriefHeuristic(input);
  }

  try {
    const aiResult = await activeGenerator.parseBrief(input);
    const { tasks, memberLoads } = splitWorkloadFairly(
      aiResult.tasks,
      input.teamMembers ?? []
    );
    return {
      mode: "ai",
      title: aiResult.title ?? null,
      summary: aiResult.summary,
      weightPct: aiResult.weightPct,
      dueAt: aiResult.dueAt,
      requirements: aiResult.requirements,
      tasks,
      memberLoads,
    };
  } catch (err) {
    return {
      ...parseBriefHeuristic(input),
      warning: describeAiError(err, activeGenerator.providerLabel),
    };
  }
}

export async function generateCatchUpSummary(
  input: CatchUpInput,
  generator?: AiGenerator | null
): Promise<CatchUpSummary> {
  const activeGenerator = generator ?? createVercelAiGenerator();
  const messageCount = (input.messages ?? []).length;

  if (!activeGenerator) {
    return summarizeCatchUpHeuristic(input);
  }

  try {
    const aiResult = await activeGenerator.summarizeCatchUp(input);
    return {
      mode: "ai",
      headline: aiResult.headline,
      keyDecisions: aiResult.keyDecisions,
      actionItems: aiResult.actionItems,
      blockers: aiResult.blockers,
      messageCount,
    };
  } catch {
    return summarizeCatchUpHeuristic(input);
  }
}
