import crypto from "node:crypto";
import { generateText } from "ai";
import { createByokLanguageModel, type ByokProvider } from "./byokVault.js";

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
  summary: string;
  weightPct: number | null;
  dueAt: string | null;
  requirements: string[];
  tasks: SprintTask[];
  memberLoads: Record<string, number>;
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

export interface AiGenerator {
  parseBrief(input: BriefInput): Promise<{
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
    title: t.title.trim() || `Task ${idx + 1}`,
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

  const lines = text
    .split(/\r?\n/)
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

function extractJsonObject(raw: string): Record<string, unknown> {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model response did not contain valid JSON");
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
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

  const model = createByokLanguageModel(
    activeProvider ?? "google",
    activeKey,
    options?.model
  );

  return {
    async parseBrief(input) {
      const contentParts: Array<
        | { type: "text"; text: string }
        | { type: "image"; image: string; mimeType?: string }
        | { type: "file"; data: string; mediaType: string }
      > = [
        {
          type: "text",
          text:
            `Extract assignment requirements and actionable sprint tasks as strict JSON with keys: ` +
            `summary (string), weightPct (number|null), dueAt (ISO string|null), requirements (string[]), ` +
            `tasks (Array<{title: string, estimatedHours: number, priority: "HIGH"|"MEDIUM"|"LOW"}>).\n\n` +
            `Brief text:\n${input.text ?? "(see attached file)"}`,
        },
      ];

      if (input.fileBase64 && input.mimeType) {
        if (input.mimeType.startsWith("image/")) {
          contentParts.push({
            type: "image",
            image: input.fileBase64,
            mimeType: input.mimeType,
          });
        } else {
          contentParts.push({
            type: "file",
            data: input.fileBase64,
            mediaType: input.mimeType,
          });
        }
      }

      const { text } = await generateText({
        model,
        messages: [{ role: "user", content: contentParts }],
      });

      const parsed = extractJsonObject(text);
      return {
        summary: typeof parsed.summary === "string" ? parsed.summary : "Parsed assignment brief.",
        weightPct: typeof parsed.weightPct === "number" ? parsed.weightPct : null,
        dueAt: typeof parsed.dueAt === "string" ? parsed.dueAt : null,
        requirements: Array.isArray(parsed.requirements)
          ? parsed.requirements.filter((r): r is string => typeof r === "string")
          : [],
        tasks: Array.isArray(parsed.tasks) ? (parsed.tasks as RawSprintTask[]) : [],
      };
    },

    async summarizeCatchUp(input) {
      const { text } = await generateText({
        model,
        prompt:
          `Summarize the team's progress for "${input.assignmentTitle}" as strict JSON with keys: ` +
          `headline (string), keyDecisions (string[]), actionItems (string[]), blockers (string[]).\n\n` +
          `Live Doc:\n${input.docContent ?? "(empty)"}\n\n` +
          `Chat:\n${(input.messages ?? []).map((m) => `${m.author}: ${m.text}`).join("\n")}`,
      });
      const parsed = extractJsonObject(text);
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
  };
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
      summary: aiResult.summary,
      weightPct: aiResult.weightPct,
      dueAt: aiResult.dueAt,
      requirements: aiResult.requirements,
      tasks,
      memberLoads,
    };
  } catch {
    return parseBriefHeuristic(input);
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
