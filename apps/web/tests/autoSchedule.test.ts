import { describe, expect, it } from "vitest";
import {
  autoScheduleUserTasks,
  buildScheduledPlanIcs,
  buildTeamMeetingGCalUrl,
  computeDayFreeBlocks,
  DEFAULT_USER_TIMETABLE,
  findTeamFreeOverlaps,
  parseTimetableIcs,
  type UserTimetable,
} from "../src/lib/autoSchedule.js";
import type { CourseNode } from "../src/lib/workspaceState.js";

describe("autoSchedule (Lapang-style free-block engine)", () => {
  it("subtracts fixed weekly classes from study window to compute free blocks", () => {
    const timetable: UserTimetable = {
      ...DEFAULT_USER_TIMETABLE,
      studyWindow: { start: "08:00", end: "18:00" },
      classes: [
        { id: "c1", day: 0, start: "09:00", end: "11:00", name: "BIIT 1301 Lecture" },
        { id: "c2", day: 0, start: "14:00", end: "16:00", name: "CSCI 3302 Lab" },
      ],
    };

    // 2026-11-09 is a Monday (day 0)
    const free = computeDayFreeBlocks({
      date: "2026-11-09",
      timetable,
      today: "2026-11-09",
      nowTime: "08:00",
    });

    expect(free.map((b) => `${b.start}-${b.end}`)).toEqual([
      "08:00-09:00",
      "11:00-14:00",
      "16:00-18:00",
    ]);
  });

  it("auto-schedules a user's assigned sprint tasks into free slots without overlapping classes", () => {
    const timetable: UserTimetable = {
      ...DEFAULT_USER_TIMETABLE,
      studyWindow: { start: "08:00", end: "20:00" },
      maxHoursPerDay: 4,
      breakMinutes: 15,
      bufferDays: 1,
      classes: [
        { id: "c1", day: 0, start: "09:00", end: "12:00", name: "Morning Lecture" },
      ],
    };

    const courses: CourseNode[] = [
      {
        id: "course-1",
        code: "BIIT 1301",
        title: "Database Programming",
        members: [
          { userId: "u1", email: "syahmi@uni.edu", name: "Syahmi J.", avatarInitials: "SJ", role: "OWNER", joinedAt: "" },
          { userId: "u2", email: "aina@uni.edu", name: "Aina K.", avatarInitials: "AK", role: "MEMBER", joinedAt: "" },
        ],
        topics: [
          {
            id: "t1",
            courseId: "course-1",
            title: "Main",
            order: 1,
            assignments: [
              {
                id: "a1",
                topicId: "t1",
                title: "Final Report",
                description: null,
                weightPct: 25,
                dueAt: "2026-11-15T23:59:00.000Z",
                status: "IN_PROGRESS",
                sprintTasks: [
                  { id: "st1", assignmentId: "a1", title: "ER Diagram", assignee: "Syahmi J.", estimatedHours: 3, priority: "HIGH", completed: false },
                  { id: "st2", assignmentId: "a1", title: "Aina Task", assignee: "Aina K.", estimatedHours: 4, priority: "HIGH", completed: false },
                  { id: "st3", assignmentId: "a1", title: "Done Task", assignee: "Syahmi J.", estimatedHours: 2, priority: "LOW", completed: true },
                ],
              },
            ],
          },
        ],
      },
    ];

    const res = autoScheduleUserTasks({
      courses,
      userName: "Syahmi J.",
      timetable,
      today: "2026-11-09",
      nowTime: "08:00",
    });

    // Only Syahmi's incomplete 3h task should be scheduled
    expect(res.totalScheduledHours).toBe(3);
    expect(res.unscheduledTasks).toHaveLength(0);
    expect(res.sessions.every((s) => s.taskId === "st1")).toBe(true);
    // Must not overlap Monday 09:00-12:00 class
    for (const s of res.sessions.filter((x) => x.date === "2026-11-09")) {
      expect(s.endMin <= 9 * 60 || s.startMin >= 12 * 60).toBe(true);
    }

    const ics = buildScheduledPlanIcs(res.sessions);
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("[BIIT 1301] ER Diagram");
  });

  it("parses RFC 5545 .ics university timetable into deduplicated weekly classes", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "SUMMARY:BIIT 1301 Lecture",
      "LOCATION:ICT Lab 2",
      "DTSTART:20261109T090000",
      "DTEND:20261109T110000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const classes = parseTimetableIcs(ics);
    expect(classes).toHaveLength(2);
    expect(classes[0]).toMatchObject({ day: 0, start: "09:00", end: "11:00", name: "BIIT 1301 Lecture", venue: "ICT Lab 2" });
    expect(classes[1]).toMatchObject({ day: 2, start: "09:00", end: "11:00", name: "BIIT 1301 Lecture" });
  });

  it("intersects member timetables to find mutual 1h+ free team meeting slots", () => {
    const syahmiTt: UserTimetable = {
      ...DEFAULT_USER_TIMETABLE,
      studyWindow: { start: "09:00", end: "17:00" },
      classes: [
        { id: "s1", day: 0, start: "09:00", end: "12:00", name: "Databases" },
      ],
    };
    const ainaTt: UserTimetable = {
      ...DEFAULT_USER_TIMETABLE,
      studyWindow: { start: "09:00", end: "17:00" },
      classes: [
        { id: "a1", day: 0, start: "11:00", end: "14:00", name: "Networks" },
        { id: "a2", day: 0, start: "16:00", end: "17:00", name: "Lab" },
      ],
    };

    const res = findTeamFreeOverlaps({
      members: [
        { userId: "u1", name: "Syahmi", timetable: syahmiTt },
        { userId: "u2", name: "Aina", timetable: ainaTt },
      ],
      minDurationMin: 60,
    });

    expect(res.memberCount).toBe(2);
    expect(res.membersWithTimetable).toBe(2);
    const monSlots = res.slots.filter((s) => s.day === 0);
    expect(monSlots).toHaveLength(1);
    expect(monSlots[0]).toMatchObject({ start: "14:00", end: "16:00", durationMin: 120 });

    const gcal = buildTeamMeetingGCalUrl({
      title: "CS401 Team Sync",
      details: "Mutual free slot",
      slot: monSlots[0],
      today: "2026-11-08", // Sunday -> next Monday is 2026-11-09
    });
    expect(gcal).toContain("dates=20261109T140000%2F20261109T150000");
  });
});
