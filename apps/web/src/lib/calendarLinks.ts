import type { AssignmentNode, CourseNode } from "./workspaceState.js";

export interface AssignmentConflict {
  aId: string;
  bId: string;
  overlapMinutes: number;
}

export interface ConflictSummary {
  conflictingIds: Set<string>;
  conflicts: AssignmentConflict[];
}

const ONE_HOUR_MS = 60 * 60 * 1000;

function formatUtcCompact(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

export function buildGoogleCalendarUrl(
  assignment: AssignmentNode,
  courseCode?: string
): string | null {
  if (!assignment.dueAt) return null;
  const end = new Date(assignment.dueAt);
  if (Number.isNaN(end.getTime())) return null;
  const start = new Date(end.getTime() - ONE_HOUR_MS);

  const title = courseCode ? `${courseCode}: ${assignment.title}` : assignment.title;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${formatUtcCompact(start)}/${formatUtcCompact(end)}`,
  });
  if (assignment.description) {
    params.set("details", assignment.description);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function detectAssignmentConflicts(courses: CourseNode[]): ConflictSummary {
  const scheduled: Array<{ id: string; startMs: number; endMs: number }> = [];

  for (const course of courses) {
    for (const topic of course.topics) {
      for (const assignment of topic.assignments) {
        if (!assignment.dueAt) continue;
        const endMs = new Date(assignment.dueAt).getTime();
        if (Number.isNaN(endMs)) continue;
        scheduled.push({
          id: assignment.id,
          startMs: endMs - ONE_HOUR_MS,
          endMs,
        });
      }
    }
  }

  scheduled.sort((a, b) => a.startMs - b.startMs);

  const conflictingIds = new Set<string>();
  const conflicts: AssignmentConflict[] = [];

  for (let i = 0; i < scheduled.length; i++) {
    const a = scheduled[i];
    for (let j = i + 1; j < scheduled.length; j++) {
      const b = scheduled[j];
      if (b.startMs >= a.endMs) break;

      const overlapMs = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
      const overlapMinutes = Math.round(overlapMs / 60000);
      if (overlapMinutes > 0) {
        conflictingIds.add(a.id);
        conflictingIds.add(b.id);
        conflicts.push({ aId: a.id, bId: b.id, overlapMinutes });
      }
    }
  }

  return { conflictingIds, conflicts };
}
