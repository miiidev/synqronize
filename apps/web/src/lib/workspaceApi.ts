import type { ByokProvider } from "./byokClient.js";
import type {
  AssignmentNode,
  AssignmentStatus,
  AuthUser,
  CourseInviteNode,
  CourseMemberNode,
  CourseNode,
  QuickLinkNode,
  RubricItemNode,
  SprintTaskNode,
  TopicNode,
} from "./workspaceState.js";

export interface InvitePreviewDto {
  token: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  invitedEmail: string | null;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  db: string;
}

export interface CoursesResult {
  courses: CourseNode[];
  fromCache: boolean;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message =
      res.status === 503
        ? "Server timed out processing the request (503). Try a smaller brief or faster model."
        : `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json()) as unknown;
  // Keep-alive JSON endpoints flush 200 headers early and emit { error } on failure
  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    typeof (data as { error?: unknown }).error === "string" &&
    Object.keys(data as Record<string, unknown>).length === 1
  ) {
    throw new Error((data as { error: string }).error);
  }
  return data as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  return (await res.json()) as HealthResponse;
}

export async function fetchCourses(): Promise<CoursesResult> {
  const res = await fetch("/api/courses", { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(`Failed to load courses (${res.status})`);
  }
  const courses = (await res.json()) as CourseNode[];
  return {
    courses,
    fromCache: res.headers.get("X-Synqronize-Cache") === "HIT",
  };
}

export function createCourse(input: { code: string; title: string }): Promise<CourseNode> {
  return requestJson<CourseNode>("/api/courses", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function seedSampleWorkspaceApi(): Promise<{
  course: CourseNode;
  topic: TopicNode;
  primaryAssignment: AssignmentNode;
  courses: CourseNode[];
}> {
  return requestJson("/api/courses/seed", { method: "POST" });
}

export function updateCourse(
  courseId: string,
  input: { code?: string; title?: string }
): Promise<CourseNode> {
  return requestJson<CourseNode>(`/api/courses/${encodeURIComponent(courseId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCourse(courseId: string): Promise<void> {
  return requestJson<void>(`/api/courses/${encodeURIComponent(courseId)}`, {
    method: "DELETE",
  });
}

export function createTopic(
  courseId: string,
  input: { title: string; order?: number }
): Promise<TopicNode> {
  return requestJson<TopicNode>(
    `/api/courses/${encodeURIComponent(courseId)}/topics`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function updateTopic(
  topicId: string,
  input: { title?: string; order?: number }
): Promise<TopicNode> {
  return requestJson<TopicNode>(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteTopic(topicId: string): Promise<void> {
  return requestJson<void>(`/api/topics/${encodeURIComponent(topicId)}`, {
    method: "DELETE",
  });
}

export function createCourseAssignment(
  courseId: string,
  input: {
    title: string;
    description?: string | null;
    weightPct?: number;
    dueAt?: string | null;
    status?: AssignmentStatus;
    rubricItems?: RubricItemNode[];
    quickLinks?: QuickLinkNode[];
  }
): Promise<AssignmentNode> {
  return requestJson<AssignmentNode>(
    `/api/courses/${encodeURIComponent(courseId)}/assignments`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function createAssignment(
  topicId: string,
  input: {
    title: string;
    description?: string | null;
    weightPct?: number;
    dueAt?: string | null;
    status?: AssignmentStatus;
  }
): Promise<AssignmentNode> {
  return requestJson<AssignmentNode>(
    `/api/topics/${encodeURIComponent(topicId)}/assignments`,
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export function updateAssignment(
  assignmentId: string,
  input: {
    title?: string;
    description?: string | null;
    weightPct?: number;
    dueAt?: string | null;
    status?: AssignmentStatus;
    rubricItems?: RubricItemNode[];
    quickLinks?: QuickLinkNode[];
  }
): Promise<AssignmentNode> {
  return requestJson<AssignmentNode>(
    `/api/assignments/${encodeURIComponent(assignmentId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    }
  );
}

export function deleteAssignment(assignmentId: string): Promise<void> {
  return requestJson<void>(`/api/assignments/${encodeURIComponent(assignmentId)}`, {
    method: "DELETE",
  });
}

export interface CalendarConflictResponse {
  conflictFree: boolean;
  conflicts: Array<{
    eventA: { uid: string; title: string; start: string; end: string };
    eventB: { uid: string; title: string; start: string; end: string };
    overlapMinutes: number;
  }>;
  events: Array<{
    uid: string;
    title: string;
    description: string | null;
    start: string;
    end: string;
    source: "assignment" | "import";
  }>;
}

export function getIcsExportUrl(assignmentId?: string): string {
  if (!assignmentId) return "/api/calendar/export.ics";
  return `/api/calendar/export.ics?assignmentId=${encodeURIComponent(assignmentId)}`;
}

export function fetchCalendarConflicts(
  icsContent?: string
): Promise<CalendarConflictResponse> {
  return requestJson<CalendarConflictResponse>("/api/calendar/conflicts", {
    method: "POST",
    body: JSON.stringify(icsContent !== undefined ? { icsContent } : {}),
  });
}

export function createSprintTasks(
  assignmentId: string,
  tasks: Array<{
    title: string;
    assignee?: string;
    estimatedHours?: number;
    priority?: "HIGH" | "MEDIUM" | "LOW";
    completed?: boolean;
  }>
): Promise<SprintTaskNode[]> {
  return requestJson<SprintTaskNode[]>(
    `/api/assignments/${encodeURIComponent(assignmentId)}/tasks`,
    {
      method: "POST",
      body: JSON.stringify({ tasks }),
    }
  );
}

export function updateSprintTask(
  taskId: string,
  patch: Partial<Omit<SprintTaskNode, "id" | "assignmentId">>
): Promise<SprintTaskNode> {
  return requestJson<SprintTaskNode>(`/api/tasks/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteSprintTask(taskId: string): Promise<void> {
  return requestJson<void>(`/api/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
  });
}

export interface SprintTaskDto {
  id: string;
  title: string;
  estimatedHours: number;
  priority: "HIGH" | "MEDIUM" | "LOW";
  assignee: string;
}

export interface ParsedBriefDto {
  mode: "ai" | "heuristic";
  title?: string | null;
  summary: string;
  weightPct: number | null;
  dueAt: string | null;
  requirements: string[];
  tasks: SprintTaskDto[];
  memberLoads: Record<string, number>;
  warning?: string;
}

export interface CatchUpSummaryDto {
  mode: "ai" | "heuristic";
  headline: string;
  keyDecisions: string[];
  actionItems: string[];
  blockers: string[];
  messageCount: number;
}

export function parseAssignmentBrief(
  input: {
    text?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    teamMembers?: string[];
  },
  headers?: Record<string, string>
): Promise<ParsedBriefDto> {
  return requestJson<ParsedBriefDto>("/api/ai/parse-brief", {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
}

export function rebalanceWorkload(input: {
  tasks: Array<{ id?: string; title: string; estimatedHours: number; priority?: "HIGH" | "MEDIUM" | "LOW" }>;
  teamMembers: string[];
}): Promise<{ tasks: SprintTaskDto[]; memberLoads: Record<string, number> }> {
  return requestJson<{ tasks: SprintTaskDto[]; memberLoads: Record<string, number> }>(
    "/api/ai/split-workload",
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export interface ReportAuditRubricResultDto {
  id: string;
  text: string;
  status: "DONE" | "PARTIAL" | "MISSING";
  suggestedChecked: boolean;
  evidence: string;
}

export interface ReportAuditTaskResultDto {
  id: string;
  title: string;
  status: "DONE" | "PARTIAL" | "MISSING";
  suggestedCompleted: boolean;
  evidence: string;
}

export interface ReportAuditResponseDto {
  mode: "ai" | "heuristic";
  overallProgressPct: number;
  wordCount: number;
  summary: string;
  strengths: string[];
  missingGaps: string[];
  rubricResults: ReportAuditRubricResultDto[];
  taskResults: ReportAuditTaskResultDto[];
  checkedAt: string;
  sourceType: "google-docs" | "word-online" | "github" | "upload";
  sourceUrl: string | null;
  warning?: string;
}

export function checkReportProgress(
  input: {
    reportUrl?: string;
    reportText?: string;
    fileBase64?: string;
    fileName?: string;
    assignmentTitle: string;
    rubricItems: Array<{ id: string; text: string; checked?: boolean }>;
    tasks: Array<{ id: string; title: string; completed?: boolean }>;
  },
  headers?: Record<string, string>
): Promise<ReportAuditResponseDto> {
  return requestJson<ReportAuditResponseDto>("/api/ai/check-report", {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
}

export interface ParsedTimetableResponseDto {
  mode: "ai" | "heuristic";
  classes: Array<{
    id: string;
    day: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    start: string;
    end: string;
    name: string;
    venue?: string;
  }>;
  warnings: string[];
  warning?: string;
}

export function parseTimetableApi(
  input: {
    text?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
  },
  headers?: Record<string, string>
): Promise<ParsedTimetableResponseDto> {
  return requestJson<ParsedTimetableResponseDto>("/api/ai/parse-timetable", {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });
}

export function fetchUserTimetable(): Promise<{ timetable: Record<string, unknown> }> {
  return requestJson<{ timetable: Record<string, unknown> }>("/api/schedule/timetable");
}

export function saveUserTimetable(
  timetable: Record<string, unknown>
): Promise<{ timetable: Record<string, unknown> }> {
  return requestJson<{ timetable: Record<string, unknown> }>("/api/schedule/timetable", {
    method: "PUT",
    body: JSON.stringify({ timetable }),
  });
}

export interface TeamAvailabilityMemberDto {
  userId: string;
  name: string;
  avatarInitials: string;
  hasTimetable: boolean;
  timetable: Record<string, unknown>;
}

export function fetchTeamAvailability(courseId: string): Promise<{
  courseId: string;
  members: TeamAvailabilityMemberDto[];
}> {
  return requestJson<{
    courseId: string;
    members: TeamAvailabilityMemberDto[];
  }>(`/api/courses/${encodeURIComponent(courseId)}/team-availability`);
}

export interface ByokKeyMetadataDto {
  provider: ByokProvider;
  maskedKey: string;
  model: string | null;
  updatedAt: string;
}

export function listByokKeys(userId: string): Promise<{ keys: ByokKeyMetadataDto[] }> {
  return requestJson<{ keys: ByokKeyMetadataDto[] }>("/api/byok/keys", {
    headers: { "X-User-Id": userId },
  });
}

export function saveServerByokKey(
  userId: string,
  input: { provider: ByokProvider; apiKey: string; model?: string }
): Promise<{ key: ByokKeyMetadataDto }> {
  return requestJson<{ key: ByokKeyMetadataDto }>("/api/byok/keys", {
    method: "POST",
    headers: { "X-User-Id": userId },
    body: JSON.stringify(input),
  });
}

export function revokeServerByokKey(
  userId: string,
  provider: ByokProvider
): Promise<void> {
  return requestJson<void>(`/api/byok/keys/${encodeURIComponent(provider)}`, {
    method: "DELETE",
    headers: { "X-User-Id": userId },
  });
}

export function testByokKey(
  userId: string,
  input: { provider: ByokProvider; apiKey?: string; model?: string }
): Promise<{ ok: boolean; provider: string; latencyMs?: number; error?: string }> {
  return requestJson<{ ok: boolean; provider: string; latencyMs?: number; error?: string }>(
    "/api/byok/test",
    {
      method: "POST",
      headers: { "X-User-Id": userId },
      body: JSON.stringify(input),
    }
  );
}

export function fetchAuthConfig(): Promise<{ neonAuthBaseUrl: string }> {
  return requestJson<{ neonAuthBaseUrl: string }>("/api/auth/config");
}

export function fetchCurrentUser(): Promise<{ user: AuthUser | null }> {
  return requestJson<{ user: AuthUser | null }>("/api/auth/me");
}

export function signInWithEmailApi(input: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>("/api/auth/sign-in", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function signUpWithEmailApi(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>("/api/auth/sign-up", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function exchangeNeonTokenApi(input: {
  jwt?: string;
  sessionToken?: string;
  verifier?: string;
}): Promise<{ user: AuthUser }> {
  return requestJson<{ user: AuthUser }>("/api/auth/exchange", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function signOutApi(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/api/auth/sign-out", {
    method: "POST",
  });
}

export function fetchInvitePreview(token: string): Promise<InvitePreviewDto> {
  return requestJson<InvitePreviewDto>(`/api/invites/${encodeURIComponent(token)}`);
}

export function acceptInviteApi(
  token: string
): Promise<{ courseId: string; courseCode: string; courseTitle: string }> {
  return requestJson(`/api/invites/${encodeURIComponent(token)}/accept`, {
    method: "POST",
  });
}

export function fetchCourseMembers(
  courseId: string
): Promise<{ members: CourseMemberNode[]; invites: CourseInviteNode[] }> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/members`);
}

export function addCourseMemberByEmail(
  courseId: string,
  email: string
): Promise<
  | { status: "added"; member: CourseMemberNode }
  | { status: "invited"; invite: CourseInviteNode }
> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/members`, {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function removeCourseMember(courseId: string, userId: string): Promise<void> {
  return requestJson<void>(
    `/api/courses/${encodeURIComponent(courseId)}/members/${encodeURIComponent(userId)}`,
    { method: "DELETE" }
  );
}

export function createCourseInviteLink(
  courseId: string
): Promise<{ invite: CourseInviteNode; invitePath: string }> {
  return requestJson(`/api/courses/${encodeURIComponent(courseId)}/invites`, {
    method: "POST",
  });
}

export function revokeCourseInvite(courseId: string, inviteId: string): Promise<void> {
  return requestJson<void>(
    `/api/courses/${encodeURIComponent(courseId)}/invites/${encodeURIComponent(inviteId)}`,
    { method: "DELETE" }
  );
}
