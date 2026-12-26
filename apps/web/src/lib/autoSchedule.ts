import type { CourseNode } from "./workspaceState.js";

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Mon .. 6 = Sun

export const WEEKDAY_SHORT: readonly string[] = [
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
  "SUN",
];

export const WEEKDAY_FULL: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export interface WeeklyClassBlock {
  id: string;
  day: WeekdayIndex;
  start: string; // HH:MM
  end: string; // HH:MM
  name: string;
  venue?: string;
}

export interface UserTimetable {
  version: 1;
  studyWindow: {
    start: string; // HH:MM
    end: string; // HH:MM
  };
  maxHoursPerDay: number;
  breakMinutes: number;
  bufferDays: number;
  classes: WeeklyClassBlock[];
}

export const DEFAULT_USER_TIMETABLE: UserTimetable = {
  version: 1,
  studyWindow: { start: "08:00", end: "22:00" },
  maxHoursPerDay: 4,
  breakMinutes: 15,
  bufferDays: 1,
  classes: [],
};

export const SAMPLE_UNI_CLASSES: WeeklyClassBlock[] = [
  { id: "cls-sample-1", day: 0, start: "09:00", end: "11:00", name: "BIIT 1301 · Database Lecture", venue: "ICT Lab 2" },
  { id: "cls-sample-2", day: 1, start: "10:00", end: "12:00", name: "CSCI 3302 · Distributed Sys Lecture", venue: "LT 4" },
  { id: "cls-sample-3", day: 2, start: "09:00", end: "11:00", name: "BIIT 1301 · Database Lab", venue: "ICT Lab 2" },
  { id: "cls-sample-4", day: 3, start: "10:00", end: "12:00", name: "INFO 4105 · HCI Design Studio", venue: "Studio B" },
  { id: "cls-sample-5", day: 4, start: "14:00", end: "16:00", name: "CSCI 3302 · Tutorial", venue: "CR 3.2" },
];

export interface FreeBlock {
  date: string; // YYYY-MM-DD
  startMin: number;
  endMin: number;
  start: string;
  end: string;
  durationMin: number;
}

export interface ScheduledSession {
  id: string;
  date: string; // YYYY-MM-DD
  day: WeekdayIndex;
  start: string; // HH:MM
  end: string; // HH:MM
  startMin: number;
  endMin: number;
  durationMin: number;
  taskId: string;
  taskTitle: string;
  assignmentId: string;
  assignmentTitle: string;
  courseId: string;
  courseCode: string;
  assignee: string;
}

export interface UnscheduledTaskSummary {
  taskId: string;
  taskTitle: string;
  courseCode: string;
  assignmentId: string;
  remainingHours: number;
}

export interface AutoScheduleResult {
  sessions: ScheduledSession[];
  unscheduledTasks: UnscheduledTaskSummary[];
  totalScheduledHours: number;
  totalUnscheduledHours: number;
  weeklyBlockedHours: number;
  weeklyFreeHours: number;
}

const MIN_SESSION_MIN = 30;
const MAX_CHUNK_MIN = 120;
const STORAGE_KEY = "synqronize:user-timetable:v1";

export function timeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return 0;
  return Math.max(0, Math.min(24 * 60, Number(m[1]) * 60 + Number(m[2])));
}

export function minutesToTime(totalMin: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMin)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function snapUp15(min: number): number {
  return Math.ceil(min / 15) * 15;
}

export function snapDown15(min: number): number {
  return Math.floor(min / 15) * 15;
}

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysStr(dateStr: string, delta: number): string {
  const dt = parseLocalDateStr(dateStr);
  dt.setDate(dt.getDate() + delta);
  return toLocalDateStr(dt);
}

export function diffDaysStr(fromDateStr: string, toDateStr: string): number {
  const a = parseLocalDateStr(fromDateStr);
  const b = parseLocalDateStr(toDateStr);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** 0 = Mon .. 6 = Sun */
export function getWeekdayIndex(dateStr: string): WeekdayIndex {
  const jsDay = parseLocalDateStr(dateStr).getDay(); // 0=Sun..6=Sat
  return ((jsDay + 6) % 7) as WeekdayIndex;
}

export function getMondayOfWeek(dateStr: string): string {
  const idx = getWeekdayIndex(dateStr);
  return addDaysStr(dateStr, -idx);
}

export function sanitizeTimetable(raw: unknown): UserTimetable {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_USER_TIMETABLE, classes: [] };
  }
  const obj = raw as Record<string, unknown>;
  const win = (obj.studyWindow && typeof obj.studyWindow === "object"
    ? obj.studyWindow
    : {}) as Record<string, unknown>;
  const start =
    typeof win.start === "string" && /^\d{2}:\d{2}$/.test(win.start)
      ? win.start
      : DEFAULT_USER_TIMETABLE.studyWindow.start;
  const end =
    typeof win.end === "string" && /^\d{2}:\d{2}$/.test(win.end)
      ? win.end
      : DEFAULT_USER_TIMETABLE.studyWindow.end;

  const maxHoursPerDay =
    typeof obj.maxHoursPerDay === "number" &&
    Number.isFinite(obj.maxHoursPerDay) &&
    obj.maxHoursPerDay >= 1 &&
    obj.maxHoursPerDay <= 12
      ? obj.maxHoursPerDay
      : DEFAULT_USER_TIMETABLE.maxHoursPerDay;

  const breakMinutes =
    typeof obj.breakMinutes === "number" &&
    Number.isFinite(obj.breakMinutes) &&
    obj.breakMinutes >= 0 &&
    obj.breakMinutes <= 60
      ? obj.breakMinutes
      : DEFAULT_USER_TIMETABLE.breakMinutes;

  const bufferDays =
    typeof obj.bufferDays === "number" &&
    Number.isFinite(obj.bufferDays) &&
    obj.bufferDays >= 0 &&
    obj.bufferDays <= 7
      ? Math.round(obj.bufferDays)
      : DEFAULT_USER_TIMETABLE.bufferDays;

  const rawClasses = Array.isArray(obj.classes) ? obj.classes : [];
  const classes: WeeklyClassBlock[] = [];
  for (let i = 0; i < rawClasses.length; i++) {
    const c = rawClasses[i] as Record<string, unknown>;
    if (!c || typeof c !== "object") continue;
    const day = Number(c.day);
    const cStart = typeof c.start === "string" ? c.start : "";
    const cEnd = typeof c.end === "string" ? c.end : "";
    const name = typeof c.name === "string" ? c.name.trim() : "";
    if (
      !Number.isInteger(day) ||
      day < 0 ||
      day > 6 ||
      !/^\d{2}:\d{2}$/.test(cStart) ||
      !/^\d{2}:\d{2}$/.test(cEnd) ||
      !name ||
      timeToMinutes(cEnd) <= timeToMinutes(cStart)
    ) {
      continue;
    }
    classes.push({
      id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : `cls-${i + 1}`,
      day: day as WeekdayIndex,
      start: cStart,
      end: cEnd,
      name: name.slice(0, 100),
      venue: typeof c.venue === "string" && c.venue.trim() ? c.venue.trim().slice(0, 60) : undefined,
    });
  }

  return {
    version: 1,
    studyWindow:
      timeToMinutes(end) > timeToMinutes(start)
        ? { start, end }
        : { ...DEFAULT_USER_TIMETABLE.studyWindow },
    maxHoursPerDay,
    breakMinutes,
    bufferDays,
    classes,
  };
}

export function loadCachedTimetable(storage: Storage | null | undefined): UserTimetable {
  if (!storage) return { ...DEFAULT_USER_TIMETABLE, classes: [] };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_TIMETABLE, classes: [] };
    return sanitizeTimetable(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_USER_TIMETABLE, classes: [] };
  }
}

export function saveCachedTimetable(
  storage: Storage | null | undefined,
  timetable: UserTimetable
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(timetable));
  } catch {
    // ignore quota errors
  }
}

interface Interval {
  startMin: number;
  endMin: number;
}

function subtractIntervals(base: Interval[], removals: Interval[]): Interval[] {
  let current = [...base];
  for (const rem of removals) {
    if (rem.endMin <= rem.startMin) continue;
    const next: Interval[] = [];
    for (const seg of current) {
      if (rem.endMin <= seg.startMin || rem.startMin >= seg.endMin) {
        next.push(seg);
      } else {
        if (rem.startMin > seg.startMin) {
          next.push({ startMin: seg.startMin, endMin: rem.startMin });
        }
        if (rem.endMin < seg.endMin) {
          next.push({ startMin: rem.endMin, endMin: seg.endMin });
        }
      }
    }
    current = next;
  }
  return current.sort((a, b) => a.startMin - b.startMin);
}

/**
 * Computes real free ("lapang") blocks on `dateStr` after subtracting fixed weekly
 * classes and already-reserved study sessions from the user's study window.
 */
export function computeDayFreeBlocks(params: {
  date: string;
  timetable: UserTimetable;
  today: string;
  nowTime?: string;
  reserved?: Array<{ date: string; startMin: number; endMin: number }>;
}): FreeBlock[] {
  const { date, timetable, today, nowTime = "08:00", reserved = [] } = params;
  if (date < today) return [];

  let winStart = timeToMinutes(timetable.studyWindow.start);
  const winEnd = timeToMinutes(timetable.studyWindow.end);
  if (date === today) {
    winStart = Math.max(winStart, snapUp15(timeToMinutes(nowTime)));
  }
  if (winEnd <= winStart) return [];

  const weekday = getWeekdayIndex(date);
  const removals: Interval[] = [];

  for (const cls of timetable.classes) {
    if (cls.day === weekday) {
      removals.push({
        startMin: timeToMinutes(cls.start),
        endMin: timeToMinutes(cls.end),
      });
    }
  }
  for (const r of reserved) {
    if (r.date === date) {
      removals.push({ startMin: r.startMin, endMin: r.endMin });
    }
  }

  const freeSegs = subtractIntervals([{ startMin: winStart, endMin: winEnd }], removals);
  const out: FreeBlock[] = [];
  for (const seg of freeSegs) {
    const s = snapUp15(seg.startMin);
    const e = snapDown15(seg.endMin);
    if (e - s >= MIN_SESSION_MIN) {
      out.push({
        date,
        startMin: s,
        endMin: e,
        start: minutesToTime(s),
        end: minutesToTime(e),
        durationMin: e - s,
      });
    }
  }
  return out;
}

function matchesUser(assignee: string, userName: string, isSoloProject: boolean): boolean {
  const a = assignee.trim().toLowerCase();
  const u = userName.trim().toLowerCase();
  if (!a || a === "unassigned" || a === "owner" || a === "you") {
    return isSoloProject;
  }
  if (!u) return true;
  const uFirst = u.split(/\s+/)[0];
  const aFirst = a.split(/\s+/)[0];
  return a === u || a.startsWith(uFirst) || u.startsWith(aFirst);
}

/**
 * Lapang-style deterministic auto-scheduler:
 * Places each incomplete SprintTask assigned to `userName` into real free time blocks
 * around their weekly classes, respecting daily study cap, max 2h chunks, and break buffers.
 */
export function autoScheduleUserTasks(params: {
  courses: CourseNode[];
  userName: string;
  timetable: UserTimetable;
  today?: string;
  nowTime?: string;
}): AutoScheduleResult {
  const now = new Date();
  const today = params.today ?? toLocalDateStr(now);
  const nowTime =
    params.nowTime ??
    `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const { courses, userName, timetable } = params;

  // Weekly capacity metrics across Mon..Sun of current week
  const weeklyBlockedMin = timetable.classes.reduce(
    (sum, c) => sum + Math.max(0, timeToMinutes(c.end) - timeToMinutes(c.start)),
    0
  );
  const dailyWindowMin = Math.max(
    0,
    timeToMinutes(timetable.studyWindow.end) - timeToMinutes(timetable.studyWindow.start)
  );
  const dailyCapMin = Math.max(MIN_SESSION_MIN, snapDown15(Math.round(timetable.maxHoursPerDay * 60)));
  let weeklyFreeMin = 0;
  const monday = getMondayOfWeek(today);
  for (let d = 0; d < 7; d++) {
    const dayDate = addDaysStr(monday, d);
    const weekday = getWeekdayIndex(dayDate);
    const dayBlocked = timetable.classes
      .filter((c) => c.day === weekday)
      .reduce((s, c) => s + Math.max(0, timeToMinutes(c.end) - timeToMinutes(c.start)), 0);
    weeklyFreeMin += Math.min(dailyCapMin, Math.max(0, dailyWindowMin - dayBlocked));
  }

  // Collect incomplete tasks belonging to this user
  interface CandidateTask {
    taskId: string;
    taskTitle: string;
    assignmentId: string;
    assignmentTitle: string;
    courseId: string;
    courseCode: string;
    assignee: string;
    remainingMin: number;
    dueDate: string; // YYYY-MM-DD
    priorityRank: number;
  }

  const candidates: CandidateTask[] = [];
  for (const course of courses) {
    const memberCount = course.members?.length ?? 1;
    for (const topic of course.topics) {
      for (const assignment of topic.assignments) {
        if (assignment.status === "DONE") continue;
        const dueDate = assignment.dueAt
          ? toLocalDateStr(new Date(assignment.dueAt))
          : addDaysStr(today, 7);
        for (const task of assignment.sprintTasks ?? []) {
          if (task.completed) continue;
          if (!matchesUser(task.assignee, userName, memberCount <= 1)) continue;
          const estMin = Math.max(MIN_SESSION_MIN, snapUp15(Math.round((task.estimatedHours || 1) * 60)));
          const priorityRank =
            task.priority === "HIGH" ? 0 : task.priority === "MEDIUM" ? 1 : 2;
          candidates.push({
            taskId: task.id,
            taskTitle: task.title,
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            courseId: course.id,
            courseCode: course.code,
            assignee: task.assignee,
            remainingMin: estMin,
            dueDate,
            priorityRank,
          });
        }
      }
    }
  }

  // Earliest deadline first, then higher priority
  candidates.sort((a, b) =>
    a.dueDate === b.dueDate
      ? a.priorityRank - b.priorityRank
      : a.dueDate.localeCompare(b.dueDate)
  );

  const reserved: Array<{ date: string; startMin: number; endMin: number }> = [];
  const usedMinByDate = new Map<string, number>();
  const sessions: ScheduledSession[] = [];
  const unscheduledTasks: UnscheduledTaskSummary[] = [];
  let sessionSeq = 1;

  for (const task of candidates) {
    let remaining = task.remainingMin;
    // Target working range: [today, max(today, dueDate - bufferDays)]
    let lastDay = addDaysStr(task.dueDate, -timetable.bufferDays);
    if (lastDay < today) lastDay = task.dueDate >= today ? task.dueDate : addDaysStr(today, 6);
    const span = Math.min(28, Math.max(0, diffDaysStr(today, lastDay)));

    // Walk forward from today -> lastDay placing <= 2h chunks into open free slots
    // (gives immediate visibility on this week's grid!)
    for (let pass = 0; pass < 2 && remaining > 0; pass++) {
      const chunkCap = pass === 0 ? MAX_CHUNK_MIN : dailyCapMin;
      for (let offset = 0; offset <= span && remaining > 0; offset++) {
        const date = addDaysStr(today, offset);
        const usedToday = usedMinByDate.get(date) ?? 0;
        const capLeft = dailyCapMin - usedToday;
        if (capLeft < MIN_SESSION_MIN) continue;

        const freeBlocks = computeDayFreeBlocks({
          date,
          timetable,
          today,
          nowTime,
          reserved,
        });

        for (const blk of freeBlocks) {
          if (remaining <= 0) break;
          const currentCapLeft = dailyCapMin - (usedMinByDate.get(date) ?? 0);
          if (currentCapLeft < MIN_SESSION_MIN) break;

          const take = Math.min(blk.durationMin, remaining, chunkCap, currentCapLeft);
          const snappedTake = snapDown15(take);
          if (snappedTake < MIN_SESSION_MIN) continue;

          const sMin = blk.startMin;
          const eMin = sMin + snappedTake;
          sessions.push({
            id: `sess-${sessionSeq++}`,
            date,
            day: getWeekdayIndex(date),
            start: minutesToTime(sMin),
            end: minutesToTime(eMin),
            startMin: sMin,
            endMin: eMin,
            durationMin: snappedTake,
            taskId: task.taskId,
            taskTitle: task.taskTitle,
            assignmentId: task.assignmentId,
            assignmentTitle: task.assignmentTitle,
            courseId: task.courseId,
            courseCode: task.courseCode,
            assignee: task.assignee,
          });

          // Reserve session + break buffer so next session doesn't touch back-to-back
          reserved.push({
            date,
            startMin: sMin,
            endMin: eMin + timetable.breakMinutes,
          });
          usedMinByDate.set(date, (usedMinByDate.get(date) ?? 0) + snappedTake);
          remaining -= snappedTake;
        }
      }
    }

    if (remaining >= MIN_SESSION_MIN) {
      unscheduledTasks.push({
        taskId: task.taskId,
        taskTitle: task.taskTitle,
        courseCode: task.courseCode,
        assignmentId: task.assignmentId,
        remainingHours: Math.round((remaining / 60) * 10) / 10,
      });
    }
  }

  sessions.sort((a, b) =>
    a.date === b.date ? a.startMin - b.startMin : a.date.localeCompare(b.date)
  );

  const totalScheduledMin = sessions.reduce((s, x) => s + x.durationMin, 0);
  const totalUnscheduledHours =
    Math.round(unscheduledTasks.reduce((s, x) => s + x.remainingHours, 0) * 10) / 10;

  return {
    sessions,
    unscheduledTasks,
    totalScheduledHours: Math.round((totalScheduledMin / 60) * 10) / 10,
    totalUnscheduledHours,
    weeklyBlockedHours: Math.round((weeklyBlockedMin / 60) * 10) / 10,
    weeklyFreeHours: Math.round((weeklyFreeMin / 60) * 10) / 10,
  };
}

const BYDAY_MAP: Record<string, WeekdayIndex> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

/**
 * Deterministic RFC 5545 .ics timetable importer (adapted from Lapang).
 * Collapses semester-long recurring class VEVENTs into unique weekly class blocks.
 */
export function parseTimetableIcs(rawIcs: string): WeeklyClassBlock[] {
  const lines = rawIcs
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const dedup = new Map<string, WeeklyClassBlock>();
  let inEvent = false;
  let props: Record<string, string> = {};
  let seq = 1;

  const parseDt = (raw: string): { date: string; time: string } | null => {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(raw.trim());
    if (!m) return null;
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
  };

  for (const line of lines) {
    if (line.toUpperCase() === "BEGIN:VEVENT") {
      inEvent = true;
      props = {};
      continue;
    }
    if (line.toUpperCase() === "END:VEVENT") {
      inEvent = false;
      const summary = (props.SUMMARY ?? "")
        .replace(/\\n/gi, " ")
        .replace(/\\,/g, ",")
        .replace(/\\;/g, ";")
        .trim();
      const location = (props.LOCATION ?? "").replace(/\\,/g, ",").trim();
      const dtStart = props.DTSTART ? parseDt(props.DTSTART) : null;
      const dtEnd = props.DTEND ? parseDt(props.DTEND) : null;

      if (summary && dtStart && dtEnd) {
        const sMin = Math.round(timeToMinutes(dtStart.time) / 15) * 15;
        const eMin = Math.round(timeToMinutes(dtEnd.time) / 15) * 15;
        if (eMin > sMin) {
          const days: WeekdayIndex[] = [];
          const byDay = /BYDAY=([A-Z,]+)/i.exec(props.RRULE ?? "");
          if (byDay) {
            for (const tok of byDay[1].toUpperCase().split(",")) {
              const two = tok.slice(-2);
              if (BYDAY_MAP[two] !== undefined) days.push(BYDAY_MAP[two]);
            }
          }
          if (days.length === 0) {
            days.push(getWeekdayIndex(dtStart.date));
          }
          const start = minutesToTime(sMin);
          const end = minutesToTime(eMin);
          for (const day of days) {
            const key = `${day}|${start}|${end}|${summary.toLowerCase()}`;
            if (!dedup.has(key)) {
              dedup.set(key, {
                id: `ics-${Date.now().toString(36)}-${seq++}`,
                day,
                start,
                end,
                name: summary.slice(0, 100),
                venue: location ? location.slice(0, 60) : undefined,
              });
            }
          }
        }
      }
      continue;
    }
    if (inEvent) {
      const colonIdx = line.indexOf(":");
      if (colonIdx > 0) {
        const key = line.slice(0, colonIdx).split(";")[0].toUpperCase();
        props[key] = line.slice(colonIdx + 1);
      }
    }
  }

  return [...dedup.values()].sort((a, b) =>
    a.day === b.day ? a.start.localeCompare(b.start) : a.day - b.day
  );
}

/**
 * Exports auto-scheduled study sessions to a downloadable RFC 5545 .ics string.
 */
export function buildScheduledPlanIcs(sessions: ScheduledSession[]): string {
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");
  const fmtDt = (dateStr: string, timeStr: string) =>
    `${dateStr.replace(/-/g, "")}T${timeStr.replace(":", "")}00`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Synqronize//Weekly Study Plan//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const s of sessions) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${s.id}@synqronize.app`,
      `DTSTART:${fmtDt(s.date, s.start)}`,
      `DTEND:${fmtDt(s.date, s.end)}`,
      `SUMMARY:${esc(`[${s.courseCode}] ${s.taskTitle}`)}`,
      `DESCRIPTION:${esc(`Auto-scheduled for ${s.assignmentTitle} via Synqronize`)}`,
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export interface TeamOverlapSlot {
  day: WeekdayIndex;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  durationMin: number;
}

export interface TeamOverlapResult {
  slots: TeamOverlapSlot[];
  memberCount: number;
  membersWithTimetable: number;
}

function intersectIntervals(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const startMin = Math.max(a[i].startMin, b[j].startMin);
    const endMin = Math.min(a[i].endMin, b[j].endMin);
    if (endMin > startMin) {
      out.push({ startMin, endMin });
    }
    if (a[i].endMin < b[j].endMin) i += 1;
    else j += 1;
  }
  return out;
}

/**
 * Intersects weekly free windows across all course members to find mutual
 * meeting slots (default >= 60 minutes) when everyone is free from classes.
 */
export function findTeamFreeOverlaps(params: {
  members: Array<{
    userId: string;
    name: string;
    timetable: UserTimetable;
    hasTimetable?: boolean;
  }>;
  minDurationMin?: number;
}): TeamOverlapResult {
  const minDurationMin = params.minDurationMin ?? 60;
  const members = params.members;
  if (members.length === 0) {
    return { slots: [], memberCount: 0, membersWithTimetable: 0 };
  }

  const membersWithTimetable = members.filter(
    (m) => m.hasTimetable ?? m.timetable.classes.length > 0
  ).length;

  const slots: TeamOverlapSlot[] = [];
  for (let day = 0 as WeekdayIndex; day <= 6; day = (day + 1) as WeekdayIndex) {
    let common: Interval[] | null = null;
    for (const m of members) {
      const winStart = timeToMinutes(m.timetable.studyWindow.start);
      const winEnd = timeToMinutes(m.timetable.studyWindow.end);
      const busy = m.timetable.classes
        .filter((c) => c.day === day)
        .map((c) => ({ startMin: timeToMinutes(c.start), endMin: timeToMinutes(c.end) }));
      const free = subtractIntervals(
        winEnd > winStart ? [{ startMin: winStart, endMin: winEnd }] : [],
        busy
      );
      common = common === null ? free : intersectIntervals(common, free);
      if (common.length === 0) break;
    }

    for (const seg of common ?? []) {
      const s = snapUp15(seg.startMin);
      const e = snapDown15(seg.endMin);
      if (e - s >= minDurationMin) {
        slots.push({
          day,
          start: minutesToTime(s),
          end: minutesToTime(e),
          startMin: s,
          endMin: e,
          durationMin: e - s,
        });
      }
    }
  }

  // Prefer Mon–Fri daytime slots (09:00–20:00) with generous duration first
  slots.sort((a, b) => {
    const aWeekday = a.day <= 4 ? 0 : 1;
    const bWeekday = b.day <= 4 ? 0 : 1;
    if (aWeekday !== bWeekday) return aWeekday - bWeekday;
    const aPrime = a.startMin >= 9 * 60 && a.startMin <= 19 * 60 ? 0 : 1;
    const bPrime = b.startMin >= 9 * 60 && b.startMin <= 19 * 60 ? 0 : 1;
    if (aPrime !== bPrime) return aPrime - bPrime;
    if (a.day !== b.day) return a.day - b.day;
    return a.startMin - b.startMin;
  });

  return {
    slots,
    memberCount: members.length,
    membersWithTimetable,
  };
}

/**
 * Builds a Google Calendar deep link for a 1-hour team meeting on the next
 * upcoming occurrence of `slot.day` at `slot.start`.
 */
export function buildTeamMeetingGCalUrl(params: {
  title: string;
  details: string;
  slot: TeamOverlapSlot;
  today?: string;
}): string {
  const todayStr = params.today ?? toLocalDateStr(new Date());
  const todayIdx = getWeekdayIndex(todayStr);
  let delta = params.slot.day - todayIdx;
  if (delta <= 0) delta += 7;
  const targetDate = addDaysStr(todayStr, delta);
  const startMin = params.slot.startMin;
  const endMin = Math.min(params.slot.endMin, startMin + 60);
  const fmt = (mins: number) => {
    const hh = String(Math.floor(mins / 60)).padStart(2, "0");
    const mm = String(mins % 60).padStart(2, "0");
    return `${targetDate.replace(/-/g, "")}T${hh}${mm}00`;
  };
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: params.title,
    details: params.details,
    dates: `${fmt(startMin)}/${fmt(endMin)}`,
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
