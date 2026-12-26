import { describe, expect, it } from "vitest";
import {
  buildGoogleCalendarUrl,
  detectAssignmentConflicts,
} from "../src/lib/calendarLinks.js";
import type { CourseNode } from "../src/lib/workspaceState.js";

describe("calendarLinks", () => {
  it("builds a Google Calendar deep link for scheduled assignments and returns null when unscheduled", () => {
    const unscheduled = buildGoogleCalendarUrl(
      {
        id: "a0",
        title: "No Due Date",
        description: null,
        dueAt: null,
        weightPct: 10,
        status: "TODO",
        topicId: "t1",
      },
      "CSCI 3302"
    );
    expect(unscheduled).toBeNull();

    const url = buildGoogleCalendarUrl(
      {
        id: "a1",
        title: "Raft Consensus Lab",
        description: "Leader election & log replication",
        dueAt: "2026-10-24T15:00:00.000Z",
        weightPct: 25,
        status: "IN_PROGRESS",
        topicId: "t1",
      },
      "CSCI 3302"
    );

    expect(url).toContain("https://calendar.google.com/calendar/render?");
    expect(url).toContain("action=TEMPLATE");
    expect(url).toContain("dates=20261024T140000Z%2F20261024T150000Z");
    expect(url).toContain("CSCI+3302");
  });

  it("detects overlapping 60-minute assignment windows and ignores back-to-back or unscheduled ones", () => {
    const courses: CourseNode[] = [
      {
        id: "c1",
        code: "CSCI 3302",
        title: "Distributed Systems",
        topics: [
          {
            id: "t1",
            title: "Consensus",
            order: 1,
            courseId: "c1",
            assignments: [
              {
                id: "a1",
                title: "Raft Lab",
                description: null,
                dueAt: "2026-10-24T15:00:00.000Z",
                weightPct: 25,
                status: "TODO",
                topicId: "t1",
              },
              {
                id: "a2",
                title: "Paxos Quiz",
                description: null,
                dueAt: "2026-10-24T15:30:00.000Z",
                weightPct: 10,
                status: "TODO",
                topicId: "t1",
              },
              {
                id: "a3",
                title: "Back-to-back Essay",
                description: null,
                dueAt: "2026-10-24T16:30:00.000Z",
                weightPct: 15,
                status: "TODO",
                topicId: "t1",
              },
              {
                id: "a4",
                title: "Unscheduled",
                description: null,
                dueAt: null,
                weightPct: 0,
                status: "TODO",
                topicId: "t1",
              },
            ],
          },
        ],
      },
    ];

    const result = detectAssignmentConflicts(courses);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0].overlapMinutes).toBe(30);
    expect(result.conflictingIds.has("a1")).toBe(true);
    expect(result.conflictingIds.has("a2")).toBe(true);
    expect(result.conflictingIds.has("a3")).toBe(false);
    expect(result.conflictingIds.has("a4")).toBe(false);
  });
});
