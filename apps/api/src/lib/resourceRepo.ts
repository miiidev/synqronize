import crypto from "node:crypto";

export const RESOURCE_KINDS = ["CODE", "DIAGRAM", "LINK"] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export interface ResourceItem {
  id: string;
  assignmentId: string;
  kind: ResourceKind;
  title: string;
  content: string | null;
  url: string | null;
  language: string | null;
  createdAt: string;
}

export interface CreateResourceInput {
  kind: ResourceKind;
  title: string;
  content?: string | null;
  url?: string | null;
  language?: string | null;
}

export interface ResourceRepository {
  listByAssignment(assignmentId: string, kind?: ResourceKind): Promise<ResourceItem[]>;
  create(assignmentId: string, input: CreateResourceInput): Promise<ResourceItem>;
  delete(resourceId: string): Promise<boolean>;
}

export function parseResourceKind(value: unknown): ResourceKind | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  return RESOURCE_KINDS.includes(upper as ResourceKind)
    ? (upper as ResourceKind)
    : null;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function createInMemoryResourceRepo(): ResourceRepository {
  const items: ResourceItem[] = [];

  return {
    async listByAssignment(assignmentId, kind) {
      return items.filter(
        (item) =>
          item.assignmentId === assignmentId && (!kind || item.kind === kind)
      );
    },

    async create(assignmentId, input) {
      const record: ResourceItem = {
        id: `res-${crypto.randomUUID().slice(0, 8)}`,
        assignmentId,
        kind: input.kind,
        title: input.title,
        content: input.content ?? null,
        url: input.url ?? null,
        language: input.language ?? null,
        createdAt: new Date().toISOString(),
      };
      items.push(record);
      return record;
    },

    async delete(resourceId) {
      const idx = items.findIndex((item) => item.id === resourceId);
      if (idx === -1) return false;
      items.splice(idx, 1);
      return true;
    },
  };
}
