import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  buildGoogleCalendarUrl,
  detectConflicts,
  generateIcsCalendar,
  parseIcsCalendar,
  parseIcsDate,
  type CalendarEvent,
} from "../src/lib/calendarSync.js";

function createInMemoryCalendarRepo() {
  const courses = [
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
              title: "Raft Consensus Lab",
              description: "Leader election & log replication",
              dueAt: "2026-10-24T15:00:00.000Z",
              weightPct: 25,
              status: "IN_PROGRESS",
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
              title: "Unscheduled Reading",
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
  let seq = 10;

  return {
    async listCourses() {
      return courses;
    },
    async createCourse(input: { code: string; title: string }) {
      const c = { id: `c${seq++}`, code: input.code, title: input.title, topics: [] };
      courses.push(c);
      return c;
    },
    async updateCourse() {
      return null;
    },
    async deleteCourse() {
      return false;
    },
    async createTopic() {
      return null;
    },
    async updateTopic() {
      return null;
    },
    async deleteTopic() {
      return false;
    },
    async createAssignment(
      topicId: string,
      input: {
        title: string;
        description?: string | null;
        weightPct?: number;
        dueAt?: string | null;
      }
    ) {
      for (const course of courses) {
        const topic = course.topics.find((t) => t.id === topicId);
        if (topic) {
          const a = {
            id: `a${seq++}`,
            title: input.title,
            description: input.description ?? null,
            dueAt: input.dueAt ?? null,
            weightPct: input.weightPct ?? 0,
            status: "TODO",
            topicId,
          };
          topic.assignments.push(a);
          return a;
        }
      }
      return null;
    },
    async getAssignment(assignmentId: string) {
      for (const course of courses) {
        for (const topic of course.topics) {
          const found = topic.assignments.find((a) => a.id === assignmentId);
          if (found) return found;
        }
      }
      return null;
    },
    async updateAssignment() {
      return null;
    },
    async deleteAssignment() {
      return false;
    },
  };
}

describe("calendarSync engine", () => {
  it("generates RFC 5545 .ics output with CRLF, folding, and escaped characters", () => {
    const events: CalendarEvent[] = [
      {
        uid: "uid-1",
        title: "Raft, Lab; Part\\1",
        description:
          "Line 1\nLine 2 with a very long description that definitely exceeds seventy five characters in total length for RFC folding",
        start: "2026-10-24T14:00:00.000Z",
        end: "2026-10-24T15:00:00.000Z",
        source: "assignment",
        assignmentId: "a1",
      },
    ];

    const ics = generateIcsCalendar(events);
    expect(ics).toContain("\r\n");
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("VERSION:2.0\r\n");
    expect(ics).toContain("PRODID:-//Synqronize//Calendar Sync//EN\r\n");
    expect(ics).toContain("SUMMARY:Raft\\, Lab\\; Part\\\\1\r\n");
    expect(ics).toContain("DTSTART:20261024T140000Z\r\n");
    expect(ics).toContain("DTEND:20261024T150000Z\r\n");
    expect(ics).toContain("\r\n ");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("parses UTC, TZID, and DATE timestamps plus folded/escaped .ics events", () => {
    expect(parseIcsDate("20261024T235900Z")).toBe("2026-10-24T23:59:00.000Z");
    expect(parseIcsDate("20261025")).toBe("2026-10-25T00:00:00.000Z");
    expect(parseIcsDate("20260115T090000", "America/New_York")).toBe(
      "2026-01-15T14:00:00.000Z"
    );

    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:ext-1",
      "DTSTART;TZID=America/New_York:20260115T090000",
      "SUMMARY:Team\\, Sync\\; Kickoff",
      "DESCRIPTION:First line\\nSecond",
      "  line",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcsCalendar(sampleIcs);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].uid).toBe("ext-1");
    expect(parsed[0].title).toBe("Team, Sync; Kickoff");
    expect(parsed[0].description).toBe("First line\nSecond line");
    expect(parsed[0].start).toBe("2026-01-15T14:00:00.000Z");
    expect(parsed[0].end).toBe("2026-01-15T15:00:00.000Z");
  });

  it("builds Google Calendar deep links and detects overlapping intervals", () => {
    const url = buildGoogleCalendarUrl({
      uid: "u1",
      title: "CSCI 3302: Raft Lab",
      description: "Leader election",
      start: "2026-10-24T14:00:00.000Z",
      end: "2026-10-24T15:00:00.000Z",
      source: "assignment",
    });

    expect(url).toContain("https://calendar.google.com/calendar/render?");
    expect(url).toContain("action=TEMPLATE");
    expect(url).toContain("dates=20261024T140000Z%2F20261024T150000Z");
    expect(url).toContain("CSCI+3302");

    const noOverlap = detectConflicts([
      {
        uid: "e1",
        title: "Event 1",
        description: null,
        start: "2026-10-24T14:00:00.000Z",
        end: "2026-10-24T15:00:00.000Z",
        source: "assignment",
      },
      {
        uid: "e2",
        title: "Event 2",
        description: null,
        start: "2026-10-24T15:00:00.000Z",
        end: "2026-10-24T16:00:00.000Z",
        source: "assignment",
      },
    ]);
    expect(noOverlap).toEqual([]);

    const overlap = detectConflicts([
      {
        uid: "e1",
        title: "Event 1",
        description: null,
        start: "2026-10-24T14:00:00.000Z",
        end: "2026-10-24T15:00:00.000Z",
        source: "assignment",
      },
      {
        uid: "e2",
        title: "Event 2",
        description: null,
        start: "2026-10-24T14:30:00.000Z",
        end: "2026-10-24T15:30:00.000Z",
        source: "import",
      },
    ]);
    expect(overlap).toHaveLength(1);
    expect(overlap[0].overlapMinutes).toBe(30);
  });
});

describe("Calendar REST API", () => {
  it("exports workspace and single-assignment .ics feeds", async () => {
    const app = createApp({ repo: createInMemoryCalendarRepo() });

    const fullRes = await request(app).get("/api/calendar/export.ics");
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers["content-type"]).toContain("text/calendar");
    expect(fullRes.text).toContain("Raft Consensus Lab");
    expect(fullRes.text).toContain("Paxos Quiz");
    expect(fullRes.text).not.toContain("Unscheduled Reading");

    const singleRes = await request(app).get("/api/calendar/export.ics?assignmentId=a1");
    expect(singleRes.status).toBe(200);
    expect(singleRes.text).toContain("Raft Consensus Lab");
    expect(singleRes.text).not.toContain("Paxos Quiz");

    const missingRes = await request(app).get("/api/calendar/export.ics?assignmentId=missing");
    expect(missingRes.status).toBe(404);
  });

  it("imports .ics events in preview mode and persist mode, and reports conflicts", async () => {
    const app = createApp({ repo: createInMemoryCalendarRepo() });

    const badImport = await request(app).post("/api/calendar/import").send({ icsContent: "" });
    expect(badImport.status).toBe(400);

    const icsPayload = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:study-1",
      "DTSTART:20261024T143000Z",
      "DTEND:20261024T153000Z",
      "SUMMARY:Team Study Session",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const previewRes = await request(app)
      .post("/api/calendar/import")
      .send({ icsContent: icsPayload });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.importedCount).toBe(0);
    expect(previewRes.body.events).toHaveLength(1);
    expect(previewRes.body.conflictFree).toBe(false);
    expect(previewRes.body.conflicts.length).toBeGreaterThanOrEqual(1);

    const missingTopicRes = await request(app)
      .post("/api/calendar/import")
      .send({ icsContent: icsPayload, topicId: "missing" });
    expect(missingTopicRes.status).toBe(404);

    const persistRes = await request(app)
      .post("/api/calendar/import")
      .send({ icsContent: icsPayload, topicId: "t1" });
    expect(persistRes.status).toBe(201);
    expect(persistRes.body.importedCount).toBe(1);
    expect(persistRes.body.assignments[0].title).toBe("Team Study Session");

    const conflictsRes = await request(app).post("/api/calendar/conflicts").send({});
    expect(conflictsRes.status).toBe(200);
    expect(conflictsRes.body.conflictFree).toBe(false);
    expect(conflictsRes.body.conflicts.length).toBeGreaterThanOrEqual(1);
  });
});
