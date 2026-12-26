export interface CalendarEvent {
  uid: string;
  title: string;
  description: string | null;
  start: string;
  end: string;
  source: "assignment" | "import";
  assignmentId?: string;
  courseCode?: string;
}

export interface ConflictPair {
  eventA: { uid: string; title: string; start: string; end: string };
  eventB: { uid: string; title: string; start: string; end: string };
  overlapMinutes: number;
}

export interface AssignmentLike {
  id: string;
  title: string;
  description: string | null;
  dueAt: Date | string | null;
  weightPct: number;
  status: string;
}

export interface CourseTreeLike {
  id: string;
  code: string;
  title: string;
  topics: Array<{
    id: string;
    title: string;
    assignments: AssignmentLike[];
  }>;
}

const DEFAULT_DURATION_MS = 60 * 60 * 1000;

export function formatIcsDateUtc(isoOrDate: Date | string): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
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

export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function unescapeIcsText(text: string): string {
  return text
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

export function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  parts.push(line.slice(0, 75));
  let offset = 75;
  while (offset < line.length) {
    parts.push(" " + line.slice(offset, offset + 74));
    offset += 74;
  }
  return parts.join("\r\n");
}

export function unfoldIcsLines(icsContent: string): string[] {
  const normalized = icsContent.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n");
  const unfolded: string[] = [];

  for (const line of rawLines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}

function resolveZonedDateToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tzid: string
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tzid,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(utcGuess));
    const lookup = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);

    const tzHour = lookup("hour") === 24 ? 0 : lookup("hour");
    const tzAsUtc = Date.UTC(
      lookup("year"),
      lookup("month") - 1,
      lookup("day"),
      tzHour,
      lookup("minute"),
      lookup("second")
    );
    const offsetMs = tzAsUtc - utcGuess;
    return new Date(utcGuess - offsetMs);
  } catch {
    return new Date(utcGuess);
  }
}

export function parseIcsDate(rawValue: string, tzid?: string): string | null {
  const value = rawValue.trim();

  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0)).toISOString();
  }

  const dateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(value);
  if (!dateTime) return null;

  const [, y, m, d, hh, mm, ss, zFlag] = dateTime;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const hour = Number(hh);
  const minute = Number(mm);
  const second = Number(ss);

  if (zFlag || !tzid) {
    return new Date(Date.UTC(year, month - 1, day, hour, minute, second)).toISOString();
  }

  return resolveZonedDateToUtc(year, month, day, hour, minute, second, tzid).toISOString();
}

export function generateIcsCalendar(events: CalendarEvent[]): string {
  const nowStamp = formatIcsDateUtc(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Synqronize//Calendar Sync//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(foldIcsLine(`UID:${escapeIcsText(event.uid)}`));
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART:${formatIcsDateUtc(event.start)}`);
    lines.push(`DTEND:${formatIcsDateUtc(event.end)}`);
    lines.push(foldIcsLine(`SUMMARY:${escapeIcsText(event.title)}`));
    if (event.description) {
      lines.push(foldIcsLine(`DESCRIPTION:${escapeIcsText(event.description)}`));
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export function parseIcsCalendar(icsContent: string): CalendarEvent[] {
  const lines = unfoldIcsLines(icsContent);
  const events: CalendarEvent[] = [];

  let inEvent = false;
  let uid = "";
  let title = "";
  let description: string | null = null;
  let start: string | null = null;
  let end: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      title = "";
      description = null;
      start = null;
      end = null;
      continue;
    }

    if (trimmed === "END:VEVENT") {
      if (inEvent && start && title) {
        const startMs = new Date(start).getTime();
        const computedEnd =
          end ?? new Date(startMs + DEFAULT_DURATION_MS).toISOString();
        events.push({
          uid: uid || `import-${events.length + 1}@synqronize.app`,
          title,
          description,
          start,
          end: computedEnd,
          source: "import",
        });
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const keyPart = line.slice(0, colonIdx);
    const valuePart = line.slice(colonIdx + 1);
    const [propName, ...params] = keyPart.split(";");
    const upperProp = propName.toUpperCase();

    let tzid: string | undefined;
    for (const param of params) {
      const [pKey, pVal] = param.split("=");
      if (pKey?.toUpperCase() === "TZID" && pVal) {
        tzid = pVal.trim();
      }
    }

    if (upperProp === "UID") {
      uid = unescapeIcsText(valuePart.trim());
    } else if (upperProp === "SUMMARY") {
      title = unescapeIcsText(valuePart.trim());
    } else if (upperProp === "DESCRIPTION") {
      description = unescapeIcsText(valuePart.trim());
    } else if (upperProp === "DTSTART") {
      start = parseIcsDate(valuePart, tzid);
    } else if (upperProp === "DTEND") {
      end = parseIcsDate(valuePart, tzid);
    }
  }

  return events;
}

export function buildGoogleCalendarUrl(event: CalendarEvent): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${formatIcsDateUtc(event.start)}/${formatIcsDateUtc(event.end)}`,
  });
  if (event.description) {
    params.set("details", event.description);
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function assignmentToCalendarEvent(
  assignment: AssignmentLike,
  courseCode?: string
): CalendarEvent | null {
  if (!assignment.dueAt) return null;
  const endDate =
    typeof assignment.dueAt === "string" ? new Date(assignment.dueAt) : assignment.dueAt;
  if (Number.isNaN(endDate.getTime())) return null;
  const startDate = new Date(endDate.getTime() - DEFAULT_DURATION_MS);

  const title = courseCode ? `${courseCode}: ${assignment.title}` : assignment.title;

  return {
    uid: `synqronize-${assignment.id}@synqronize.app`,
    title,
    description: assignment.description,
    start: startDate.toISOString(),
    end: endDate.toISOString(),
    source: "assignment",
    assignmentId: assignment.id,
    courseCode,
  };
}

export function coursesToCalendarEvents(courses: CourseTreeLike[]): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const course of courses) {
    for (const topic of course.topics) {
      for (const assignment of topic.assignments) {
        const evt = assignmentToCalendarEvent(assignment, course.code);
        if (evt) events.push(evt);
      }
    }
  }
  return events;
}

export function detectConflicts(events: CalendarEvent[]): ConflictPair[] {
  const sorted = [...events].sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );
  const conflicts: ConflictPair[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const aStart = new Date(a.start).getTime();
    const aEnd = new Date(a.end).getTime();

    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      const bStart = new Date(b.start).getTime();
      const bEnd = new Date(b.end).getTime();

      if (bStart >= aEnd) break;

      const overlapStart = Math.max(aStart, bStart);
      const overlapEnd = Math.min(aEnd, bEnd);
      const overlapMinutes = Math.round((overlapEnd - overlapStart) / 60000);

      if (overlapMinutes > 0) {
        conflicts.push({
          eventA: { uid: a.uid, title: a.title, start: a.start, end: a.end },
          eventB: { uid: b.uid, title: b.title, start: b.start, end: b.end },
          overlapMinutes,
        });
      }
    }
  }

  return conflicts;
}
