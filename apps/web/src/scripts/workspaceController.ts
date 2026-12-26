import {
  addDaysStr,
  autoScheduleUserTasks,
  buildScheduledPlanIcs,
  buildTeamMeetingGCalUrl,
  computeDayFreeBlocks,
  findTeamFreeOverlaps,
  getMondayOfWeek,
  loadCachedTimetable,
  parseLocalDateStr,
  parseTimetableIcs,
  SAMPLE_UNI_CLASSES,
  sanitizeTimetable,
  saveCachedTimetable,
  timeToMinutes,
  toLocalDateStr,
  WEEKDAY_FULL,
  WEEKDAY_SHORT,
  type TeamOverlapResult,
  type UserTimetable,
  type WeekdayIndex,
} from "../lib/autoSchedule.js";
import {
  BYOK_PROVIDER_OPTIONS,
  buildByokRequestHeaders,
  clearBrowserByokKey,
  formatByokBadge,
  loadByokConfig,
  saveByokConfig,
  type ByokLocalConfig,
  type ByokProvider,
} from "../lib/byokClient.js";
import {
  buildGoogleCalendarUrl,
  detectAssignmentConflicts,
} from "../lib/calendarLinks.js";
import {
  formatPresenceLabel,
  type PresenceMember,
} from "../lib/collabState.js";
import { extractBriefFileClient } from "../lib/docExtract.js";
import {
  buildMemberColorMap,
  getMemberColor,
  memberSelectStyle,
} from "../lib/memberColors.js";
import { RealtimeClient } from "../lib/realtimeClient.js";
import {
  computeWorkloadPercentages,
  parseTeamMembersInput,
} from "../lib/sprintView.js";
import {
  acceptInviteApi,
  addCourseMemberByEmail,
  checkReportProgress,
  createCourse,
  createCourseAssignment,
  createCourseInviteLink,
  createSprintTasks,
  deleteAssignment,
  deleteCourse,
  deleteSprintTask,
  exchangeNeonTokenApi,
  fetchAuthConfig,
  fetchCourseMembers,
  fetchCourses,
  fetchCurrentUser,
  fetchHealth,
  fetchInvitePreview,
  fetchTeamAvailability,
  fetchUserTimetable,
  getIcsExportUrl,
  listByokKeys,
  parseAssignmentBrief,
  parseTimetableApi,
  rebalanceWorkload,
  removeCourseMember,
  type ReportAuditResponseDto,
  revokeCourseInvite,
  revokeServerByokKey,
  saveServerByokKey,
  saveUserTimetable,
  seedSampleWorkspaceApi,
  signInWithEmailApi,
  signOutApi,
  signUpWithEmailApi,
  testByokKey,
  updateAssignment,
  updateCourse,
  updateSprintTask,
  type ByokKeyMetadataDto,
  type ParsedBriefDto,
} from "../lib/workspaceApi.js";
import {
  filterHierarchy,
  loadCachedCourses,
  loadWorkspaceState,
  reconcileSelection,
  saveCachedCourses,
  saveWorkspaceState,
  toggleIdInList,
  type AssignmentNode,
  type AssignmentStatus,
  type AuthUser,
  type CourseInviteNode,
  type CourseMemberNode,
  type CourseNode,
  type MobilePane,
  type QuickLinkNode,
  type RubricItemNode,
  type WorkspacePersistedState,
} from "../lib/workspaceState.js";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type ActiveView = "home" | "studio" | "workspace" | "schedule" | "settings";
type TaskFilter = "all" | "mine" | "remaining";

interface StudioDraft {
  courseId: string;
  title: string;
  fileName: string;
  briefText: string;
  weightPct: number;
  dueAt: string | null;
  teamMembers: string[];
  parsed: ParsedBriefDto;
  rubricItems: RubricItemNode[];
}

type ModalMode =
  | { kind: "create-course" }
  | { kind: "edit-course"; course: CourseNode }
  | { kind: "create-assignment"; courseId: string }
  | { kind: "edit-assignment"; assignment: AssignmentNode }
  | { kind: "manage-members"; course: CourseNode }
  | { kind: "confirm-delete"; entityType: "course" | "assignment"; id: string; label: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeExternalUrl(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return "#";
}

function renderAvatarCircle(opts: {
  name: string;
  initials: string;
  avatarUrl?: string | null;
  sizeClass: string;
  textClass: string;
  bgHex?: string;
  extraClass?: string;
}): string {
  const safeUrl =
    opts.avatarUrl && opts.avatarUrl.startsWith("https://") ? opts.avatarUrl : null;
  const bgStyle = opts.bgHex ? `style="background:${escapeHtml(opts.bgHex)}"` : "";
  const extra = opts.extraClass ? ` ${opts.extraClass}` : "";
  if (safeUrl) {
    return `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(opts.name)}" title="${escapeHtml(opts.name)}" referrerpolicy="no-referrer" class="${opts.sizeClass} shrink-0 rounded-full border border-[#e8e6e1] object-cover${extra}" />`;
  }
  return `<span title="${escapeHtml(opts.name)}" class="font-mono-code inline-flex ${opts.sizeClass} shrink-0 items-center justify-center rounded-full ${opts.textClass} font-semibold text-white${extra}" ${bgStyle}>${escapeHtml(opts.initials)}</span>`;
}

function formatShortDue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatFullDue(iso: string | null): string {
  if (!iso) return "No deadline set";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "No deadline set";
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatRelativeDue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffDays = Math.ceil((date.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`;
  if (diffDays === 0) return "Due today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays <= 7) return `In ${diffDays}d`;
  return formatShortDue(iso);
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 18) return "Good afternoon";
  return "Good evening";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "TM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function isSamePerson(a: string, b: string): boolean {
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (!na || !nb) return false;
  return na === nb || na.startsWith(nb.split(" ")[0]) || nb.startsWith(na.split(" ")[0]);
}

async function readFileAsBase64(file: File): Promise<{
  fileBase64: string;
  mimeType: string;
  fileName: string;
}> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return {
    fileBase64: btoa(binary),
    mimeType: file.type || "application/octet-stream",
    fileName: file.name,
  };
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

const ICON_CHEVRON_DOWN = `<svg class="h-4 w-4 shrink-0 text-[#52514d]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8l4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHEVRON_RIGHT = `<svg class="h-4 w-4 shrink-0 text-[#52514d]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 6l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_PLUS = `<svg class="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke-linecap="round"/></svg>`;
const ICON_EDIT = `<svg class="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.85" aria-hidden="true"><path d="M13.5 3.5l3 3L6.5 16.5H3.5v-3L13.5 3.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_TRASH = `<svg class="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.85" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2M7 6v10h6V6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHECK = `<svg class="h-3.5 w-3.5 shrink-0 text-[#245b35]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 10.5l3.5 3.5L15 7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_SPARKLES = `<svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3l1.5 4.5L16 9l-4.5 1.5L10 15l-1.5-4.5L4 9l4.5-1.5L10 3z" stroke-linejoin="round"/></svg>`;

export function initWorkspace(): void {
  const shellEl = document.getElementById("workspace-shell");
  const leftPaneEl = document.getElementById("pane-left");
  const centerPaneEl = document.getElementById("pane-center");
  const treeContainerEl = document.getElementById("hierarchy-tree");
  const searchInputEl = document.getElementById("hierarchy-search") as HTMLInputElement | null;
  const healthPillEl = document.getElementById("api-health-pill");
  const offlineBannerEl = document.getElementById("offline-banner");
  const toastEl = document.getElementById("workspace-toast");
  const centerHeaderEl = document.getElementById("center-breadcrumb");
  const centerHeaderExtraEl = document.getElementById("center-header-extra");
  const centerBodyEl = document.getElementById("center-workspace-body");

  const modalBackdropEl = document.getElementById("crud-modal-backdrop");
  const modalTitleEl = document.getElementById("crud-modal-title");
  const modalFormEl = document.getElementById("crud-modal-form") as HTMLFormElement | null;
  const modalFieldsEl = document.getElementById("crud-modal-fields");
  const modalSubmitEl = document.getElementById("crud-modal-submit") as HTMLButtonElement | null;
  const modalErrorEl = document.getElementById("crud-modal-error");
  const modalCloseEl = document.getElementById("crud-modal-close");
  const modalCancelEl = document.getElementById("crud-modal-cancel");

  if (
    !shellEl ||
    !leftPaneEl ||
    !centerPaneEl ||
    !treeContainerEl ||
    !centerHeaderEl ||
    !centerBodyEl
  ) {
    return;
  }

  let currentUser: AuthUser | null = null;
  let authMode: "signin" | "signup" = "signin";
  let neonAuthBaseUrl = "";
  let currentMembers: CourseMemberNode[] = [];
  let currentInvites: CourseInviteNode[] = [];

  const cachedCourses = loadCachedCourses(window.localStorage);
  let courses: CourseNode[] = cachedCourses ?? [];
  let isInitialLoading = cachedCourses === null;
  let searchQuery = "";
  let state: WorkspacePersistedState = reconcileSelection(
    courses,
    loadWorkspaceState(window.localStorage)
  );

  let activeModal: ModalMode | null = null;
  let activeView: ActiveView = "home";
  let activeTaskFilter: TaskFilter = "all";
  let activeMobileWorkspaceTab: "tasks" | "report" | "rubric" | "team" = "tasks";
  let activeScheduleTab: "plan" | "timetable" | "deadlines" = "plan";
  let userTimetable: UserTimetable = loadCachedTimetable(window.localStorage);
  let scheduleWeekStart: string = getMondayOfWeek(toLocalDateStr(new Date()));
  let mobileSelectedDate: string = toLocalDateStr(new Date());
  let studioDraft: StudioDraft | null = null;
  let serverByokKeys: ByokKeyMetadataDto[] = [];
  let byokConfig: ByokLocalConfig = loadByokConfig(window.localStorage);
  let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  let isOffline = !navigator.onLine;
  let toastTimer: number | undefined;
  let socketConnected = false;
  let presenceMembers: PresenceMember[] = [];
  const reportAuditByAssignment = new Map<
    string,
    { audit: ReportAuditResponseDto; prevWordCount: number | null; error?: string }
  >();
  const teamOverlapByCourse = new Map<
    string,
    { result: TeamOverlapResult; memberNames: string[] }
  >();
  let autoCheckOnReportScan = true;
  let reportAutoSyncAssignmentId: string | null = null;
  let reportAutoSyncTimer: number | undefined;
  let isScanningReport = false;

  function stopReportAutoSync(): void {
    if (reportAutoSyncTimer !== undefined) {
      window.clearInterval(reportAutoSyncTimer);
      reportAutoSyncTimer = undefined;
    }
    reportAutoSyncAssignmentId = null;
  }

  function findLinkedReportUrl(assignment: AssignmentNode): string {
    const links = Array.isArray(assignment.quickLinks) ? assignment.quickLinks : [];
    const explicit = links.find((l) => l.label.trim().toLowerCase() === "live report");
    if (explicit?.url) return explicit.url;
    const supported = links.find((l) =>
      /docs\.google\.com|1drv\.ms|onedrive\.live\.com|sharepoint\.com|github\.com|raw\.githubusercontent\.com/i.test(
        l.url
      )
    );
    return supported?.url ?? "";
  }

  function formatReportSourceLabel(sourceType: ReportAuditResponseDto["sourceType"] | undefined): string {
    if (sourceType === "google-docs") return "Google Docs";
    if (sourceType === "word-online") return "Word Online";
    if (sourceType === "github") return "GitHub";
    if (sourceType === "upload") return "Uploaded Draft";
    return "Public Link";
  }

  async function applyReportAuditToWorkspace(
    assignment: AssignmentNode,
    audit: ReportAuditResponseDto,
    silent = false
  ): Promise<{ rubricChecked: number; tasksChecked: number }> {
    const suggestedRubricIds = new Set(
      audit.rubricResults.filter((r) => r.suggestedChecked).map((r) => r.id)
    );
    let rubricChecked = 0;
    const nextRubric = (assignment.rubricItems ?? []).map((item) => {
      if (suggestedRubricIds.has(item.id) && !item.checked) {
        rubricChecked += 1;
        return { ...item, checked: true };
      }
      return item;
    });

    if (rubricChecked > 0) {
      assignment.rubricItems = nextRubric;
      await updateAssignment(assignment.id, { rubricItems: nextRubric }).catch(() => {});
    }

    const suggestedTaskIds = new Set(
      audit.taskResults.filter((t) => t.suggestedCompleted).map((t) => t.id)
    );
    const tasksToComplete = (assignment.sprintTasks ?? []).filter(
      (t) => suggestedTaskIds.has(t.id) && !t.completed
    );

    if (tasksToComplete.length > 0) {
      for (const task of tasksToComplete) {
        task.completed = true;
      }
      await Promise.all(
        tasksToComplete.map((t) => updateSprintTask(t.id, { completed: true }))
      ).catch(() => {});
      realtime.notifyTasksUpdated();
    }

    if (rubricChecked > 0 || tasksToComplete.length > 0) {
      saveCachedCourses(window.localStorage, courses);
      if (!silent) {
        showToast(
          `Synced progress: checked ${rubricChecked} rubric item(s) & ${tasksToComplete.length} task(s)`
        );
      }
    } else if (!silent) {
      showToast("All matched items are already checked");
    }

    return { rubricChecked, tasksChecked: tasksToComplete.length };
  }

  async function runReportScan(
    assignment: AssignmentNode,
    input: { reportUrl?: string; fileBase64?: string; fileName?: string; reportText?: string },
    options?: { silent?: boolean; autoCheck?: boolean }
  ): Promise<void> {
    if (isScanningReport) return;
    isScanningReport = true;
    const prevEntry = reportAuditByAssignment.get(assignment.id);
    const loader = !options?.silent
      ? startProgressiveLoader(
          "report-audit-progress",
          input.reportUrl
            ? [
                "Fetching public report document…",
                "Auditing draft against rubric criteria…",
                "Matching completed sprint tasks…",
              ]
            : [
                "Reading uploaded report draft…",
                "Auditing draft against rubric criteria…",
                "Matching completed sprint tasks…",
              ],
          2600
        )
      : null;

    try {
      const audit = await checkReportProgress(
        {
          ...input,
          assignmentTitle: assignment.title,
          rubricItems: (assignment.rubricItems ?? []).map((r) => ({
            id: r.id,
            text: r.text,
            checked: r.checked,
          })),
          tasks: (assignment.sprintTasks ?? []).map((t) => ({
            id: t.id,
            title: t.title,
            completed: t.completed,
          })),
        },
        buildByokRequestHeaders(byokConfig)
      );

      reportAuditByAssignment.set(assignment.id, {
        audit,
        prevWordCount: prevEntry?.audit.wordCount ?? null,
      });

      if (options?.autoCheck ?? autoCheckOnReportScan) {
        await applyReportAuditToWorkspace(assignment, audit, true);
      }

      if (!options?.silent) {
        showToast(`Report scanned (${audit.overallProgressPct}% rubric ready)`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to scan report";
      if (prevEntry) {
        reportAuditByAssignment.set(assignment.id, { ...prevEntry, error: message });
      } else {
        reportAuditByAssignment.set(assignment.id, {
          audit: {
            mode: "heuristic",
            overallProgressPct: 0,
            wordCount: 0,
            summary: message,
            strengths: [],
            missingGaps: [],
            rubricResults: [],
            taskResults: [],
            checkedAt: new Date().toISOString(),
            sourceType: "upload",
            sourceUrl: input.reportUrl ?? null,
          },
          prevWordCount: null,
          error: message,
        });
      }
      if (!options?.silent) {
        showToast(message, "error");
      }
    } finally {
      loader?.stop();
      isScanningReport = false;
      if (activeView === "workspace" && state.selectedAssignmentId === assignment.id) {
        renderProjectWorkspace();
      }
    }
  }

  function computeFairnessMetrics(
    memberStats: Map<string, { hours: number; total: number; done: number }>
  ): { scorePct: number; gapHours: number; label: string; badgeClass: string } | null {
    const entries = Array.from(memberStats.entries()).filter(
      ([name, st]) => name !== "Unassigned" || st.total > 0
    );
    if (entries.length < 2) return null;
    const hours = entries.map(([, st]) => st.hours);
    const maxH = Math.max(...hours);
    const minH = Math.min(...hours);
    const totalH = hours.reduce((a, b) => a + b, 0);
    if (totalH === 0) return null;
    const avgH = totalH / entries.length;
    const gapHours = Math.round((maxH - minH) * 10) / 10;
    const scorePct = Math.max(0, Math.min(100, Math.round((1 - gapHours / (avgH * 2)) * 100)));

    if (scorePct >= 80) {
      return {
        scorePct,
        gapHours,
        label: `${scorePct}% Fair`,
        badgeClass: "bg-[#edf5ee] text-[#245b35] border-[#d2e5d5]",
      };
    }
    if (scorePct >= 60) {
      return {
        scorePct,
        gapHours,
        label: `${scorePct}% Skewed · ${gapHours}h gap`,
        badgeClass: "bg-[#fbf4e2] text-[#8a5a00] border-[#efe0b8]",
      };
    }
    return {
      scorePct,
      gapHours,
      label: `${scorePct}% Unbalanced · ${gapHours}h gap`,
      badgeClass: "bg-[#fcecec] text-[#9e2a2b] border-[#f3d0d0]",
    };
  }

  function persistLinkedReportUrl(assignment: AssignmentNode, reportUrl: string): void {
    const existingLinks = Array.isArray(assignment.quickLinks)
      ? [...assignment.quickLinks]
      : [];
    const liveIdx = existingLinks.findIndex(
      (l) => l.label.trim().toLowerCase() === "live report"
    );
    if (liveIdx >= 0) {
      if (existingLinks[liveIdx].url !== reportUrl) {
        existingLinks[liveIdx] = { ...existingLinks[liveIdx], url: reportUrl };
        assignment.quickLinks = existingLinks;
        saveCachedCourses(window.localStorage, courses);
        void updateAssignment(assignment.id, { quickLinks: existingLinks }).catch(() => {});
      }
    } else {
      const nextLinks: QuickLinkNode[] = [
        { id: `l-report-${Date.now().toString(36)}`, label: "Live Report", url: reportUrl },
        ...existingLinks,
      ];
      assignment.quickLinks = nextLinks;
      saveCachedCourses(window.localStorage, courses);
      void updateAssignment(assignment.id, { quickLinks: nextLinks }).catch(() => {});
    }
  }

const ICON_SPINNER = `<svg class="h-3.5 w-3.5 shrink-0 animate-spin" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-opacity="0.25" stroke-width="2.2"/><path d="M17.5 10a7.5 7.5 0 0 0-7.5-7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;

function startProgressiveLoader(
  elId: string,
  stages: string[],
  stepIntervalMs = 2800
): { setStage(idx: number): void; stop(): void } {
  let stageIdx = 0;
  const startedAt = Date.now();
  let stopped = false;

  const render = () => {
    if (stopped) return;
    const el = document.getElementById(elId);
    if (!el) return;
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const label = stages[Math.min(stageIdx, stages.length - 1)] ?? "Working…";
    const stepDots = stages
      .map(
        (_, i) =>
          `<span class="h-1.5 w-1.5 rounded-full ${i <= stageIdx ? "bg-[#141413]" : "bg-[#d6d3cb]"}"></span>`
      )
      .join("");
    el.className = "space-y-2 border-t border-[#e8e6e1] bg-[#f7f6f3] px-4 py-3";
    el.innerHTML = `
      <div class="flex items-center justify-between gap-2 text-[13px]">
        <span class="flex min-w-0 items-center gap-2 font-medium text-[#141413]">
          ${ICON_SPINNER}
          <span class="truncate">${escapeHtml(label)}</span>
        </span>
        <span class="flex shrink-0 items-center gap-2">
          <span class="flex items-center gap-1">${stepDots}</span>
          <span class="font-mono-code tabular-nums text-[12px] text-[#52514d]">${elapsedSec}s</span>
        </span>
      </div>
      <div class="synq-progress-track"><div class="synq-progress-bar"></div></div>
    `;
  };

  render();
  const tickTimer = window.setInterval(render, 250);
  const stageTimer = window.setInterval(() => {
    if (stageIdx < stages.length - 1) {
      stageIdx += 1;
      render();
    }
  }, stepIntervalMs);

  return {
    setStage(idx: number) {
      stageIdx = Math.max(0, Math.min(idx, stages.length - 1));
      render();
    },
    stop() {
      stopped = true;
      window.clearInterval(tickTimer);
      window.clearInterval(stageTimer);
      const el = document.getElementById(elId);
      if (el) {
        el.innerHTML = "";
        el.className = "hidden";
      }
    },
  };
}

  function setButtonBusy(
    btn: HTMLButtonElement | null | undefined,
    busy: boolean,
    busyLabel?: string
  ): void {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      btn.disabled = true;
      btn.classList.add("opacity-75", "cursor-wait");
      if (busyLabel) {
        btn.innerHTML = `<span class="inline-flex items-center justify-center gap-1.5">${ICON_SPINNER}<span>${escapeHtml(busyLabel)}</span></span>`;
      }
    } else {
      btn.disabled = false;
      btn.classList.remove("opacity-75", "cursor-wait");
      if (btn.dataset.origHtml !== undefined) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
    }
  }

  function persistState(next: WorkspacePersistedState): void {
    state = next;
    saveWorkspaceState(window.localStorage, state);
  }

  function showToast(message: string, tone: "info" | "error" = "info"): void {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.className =
      tone === "error"
        ? "fixed bottom-16 right-4 z-50 rounded-lg border border-[#f3d0d0] bg-[#fcecec] px-3.5 py-2 text-[13px] font-medium text-[#9e2a2b] shadow-sm lg:bottom-4"
        : "fixed bottom-16 right-4 z-50 rounded-lg border border-[#d6d3cb] bg-[#f1f0ec] px-3.5 py-2 text-[13px] font-medium text-[#141413] shadow-sm lg:bottom-4";
    toastEl.classList.remove("hidden");
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.add("hidden");
    }, 3200);
  }

  function findSelectedContext(): {
    course: CourseNode;
    assignment: AssignmentNode;
  } | null {
    if (!state.selectedAssignmentId) return null;
    for (const course of courses) {
      for (const topic of course.topics) {
        for (const assignment of topic.assignments) {
          if (assignment.id === state.selectedAssignmentId) {
            return { course, assignment };
          }
        }
      }
    }
    return null;
  }

  function renderPresence(): void {
    const pill = document.getElementById("presence-pill");
    const avatars = document.getElementById("presence-avatars");
    const showPresence = activeView === "workspace";
    if (pill) {
      pill.textContent = formatPresenceLabel(presenceMembers.length, socketConnected);
      pill.className = showPresence
        ? socketConnected
          ? "font-mono-code tabular-nums rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2.5 py-0.5 text-[12px] font-medium text-[#245b35]"
          : "font-mono-code tabular-nums rounded-full border border-[#e8e6e1] bg-[#f1f0ec] px-2.5 py-0.5 text-[12px] font-medium text-[#5c5b57]"
        : "hidden";
    }
    if (avatars) {
      if (!showPresence) {
        avatars.innerHTML = "";
      } else {
        const selected = findSelectedContext();
        const rosterNames = selected
          ? [
              ...(selected.course.members?.map((m) => m.name) ?? []),
              ...(selected.assignment.sprintTasks?.map((t) => t.assignee) ?? []),
              ...presenceMembers.map((p) => p.userName),
            ]
          : presenceMembers.map((p) => p.userName);
        const colorMap = buildMemberColorMap(rosterNames);
        avatars.innerHTML = presenceMembers
          .slice(0, 4)
          .map((m) => {
            const mc = getMemberColor(colorMap, m.userName);
            const bg = mc.solid !== "#A8A6A0" ? mc.solid : m.color;
            const matchedMember = selected?.course.members?.find((cm) =>
              isSamePerson(cm.name, m.userName)
            );
            const avatarUrl =
              matchedMember?.avatarUrl ??
              (currentUser && isSamePerson(currentUser.name, m.userName)
                ? currentUser.avatarUrl
                : null);
            return renderAvatarCircle({
              name: m.userName,
              initials: m.initials,
              avatarUrl,
              sizeClass: "h-7 w-7",
              textClass: "text-[11px]",
              bgHex: bg,
              extraClass: "border-2 border-white",
            });
          })
          .join("");
      }
    }
  }

  const realtime = new RealtimeClient(
    {
      onConnectChange(connected) {
        socketConnected = connected;
        renderPresence();
      },
      onRoomState(snapshot) {
        presenceMembers = snapshot.presence;
        renderPresence();
      },
      onPresenceUpdate(members) {
        presenceMembers = members;
        renderPresence();
      },
      onTasksUpdated(payload) {
        void refreshCourses();
        showToast(`${payload.updatedBy} updated the to-do list`);
      },
    },
    { userName: "Student", initials: "ST" }
  );

  function renderNavHighlights(): void {
    const homeBtn = document.getElementById("nav-home-btn");
    const schedBtn = document.getElementById("nav-schedule-btn");
    const gearBtn = document.getElementById("sidebar-settings-btn");

    if (homeBtn) {
      const active = activeView === "home" || activeView === "studio";
      homeBtn.className = active
        ? "flex w-full items-center justify-between rounded-md bg-[#eceae4] px-2.5 py-2 text-[14px] font-semibold text-[#141413]"
        : "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[14px] font-medium text-[#5c5b57] hover:bg-[#eceae4]/70 hover:text-[#141413]";
    }
    if (schedBtn) {
      const active = activeView === "schedule";
      schedBtn.className = active
        ? "flex w-full items-center justify-between rounded-md bg-[#eceae4] px-2.5 py-2 text-[14px] font-semibold text-[#141413]"
        : "flex w-full items-center justify-between rounded-md px-2.5 py-2 text-[14px] font-medium text-[#5c5b57] hover:bg-[#eceae4]/70 hover:text-[#141413]";
    }
    if (gearBtn) {
      gearBtn.className =
        activeView === "settings"
          ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#d6d3cb] bg-[#eceae4] text-[#141413]"
          : "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#e8e6e1] bg-white text-[#5c5b57] hover:border-[#d6d3cb] hover:text-[#141413]";
    }

    const conflictSummary = detectAssignmentConflicts(courses);
    const navBadge = document.getElementById("nav-conflict-badge");
    if (navBadge) {
      if (conflictSummary.conflicts.length > 0) {
        navBadge.textContent = String(conflictSummary.conflicts.length);
        navBadge.classList.remove("hidden");
      } else {
        navBadge.classList.add("hidden");
      }
    }
  }

  async function syncServerByokKeys(): Promise<void> {
    try {
      const res = await listByokKeys(byokConfig.userId);
      serverByokKeys = res.keys;
      const firstOrActive =
        serverByokKeys.find((k) => k.provider === byokConfig.provider) ?? serverByokKeys[0];
      if (firstOrActive) {
        byokConfig = {
          ...byokConfig,
          provider: firstOrActive.provider,
          model: firstOrActive.model ?? byokConfig.model,
          storageMode: "server",
          browserApiKey: "",
          serverHasKey: true,
        };
      } else {
        byokConfig = {
          ...byokConfig,
          storageMode: "server",
          browserApiKey: "",
          serverHasKey: false,
        };
      }
      saveByokConfig(window.localStorage, byokConfig);
      if (activeView === "home" || activeView === "settings") {
        renderMainCanvas();
      }
    } catch {
      // ignore if offline or unauthenticated
    }
  }

  function applyResponsiveLayout(): void {
    const isDesktop = window.innerWidth >= 1024;
    if (isDesktop) {
      shellEl!.style.gridTemplateColumns = state.leftPaneCollapsed
        ? "0px minmax(0, 1fr)"
        : "248px minmax(0, 1fr)";
      leftPaneEl!.classList.remove("hidden");
      leftPaneEl!.classList.add("flex");
      leftPaneEl!.classList.toggle("invisible", state.leftPaneCollapsed);
      leftPaneEl!.classList.toggle("border-r-0", state.leftPaneCollapsed);
      centerPaneEl!.classList.remove("hidden");
      centerPaneEl!.classList.add("flex");
    } else {
      shellEl!.style.gridTemplateColumns = "minmax(0, 1fr)";
      leftPaneEl!.classList.remove("invisible", "border-r-0");
      leftPaneEl!.classList.toggle("hidden", state.activeMobilePane !== "hierarchy");
      leftPaneEl!.classList.toggle("flex", state.activeMobilePane === "hierarchy");
      centerPaneEl!.classList.toggle("hidden", state.activeMobilePane === "hierarchy");
      centerPaneEl!.classList.toggle("flex", state.activeMobilePane !== "hierarchy");
    }

    document.querySelectorAll<HTMLButtonElement>("[data-mobile-pane]").forEach((btn) => {
      const target = btn.dataset.mobilePane ?? "";
      const active =
        target === "schedule"
          ? state.activeMobilePane !== "hierarchy" && activeView === "schedule"
          : target === "settings"
            ? state.activeMobilePane !== "hierarchy" && activeView === "settings"
            : target === "workspace"
              ? state.activeMobilePane !== "hierarchy" &&
                activeView !== "schedule" &&
                activeView !== "settings"
              : state.activeMobilePane === "hierarchy";
      btn.className = active
        ? "flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold text-[#141413]"
        : "flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-[#52514d]";
    });

    const toggleLeftBtn = document.getElementById("toggle-left-pane");
    if (toggleLeftBtn) {
      toggleLeftBtn.textContent = state.leftPaneCollapsed ? "Show Sidebar" : "Hide Sidebar";
    }
  }

  function renderHierarchyTree(): void {
    if (isInitialLoading && courses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="space-y-2.5 p-1" aria-busy="true" aria-label="Loading workspace">
          <div class="skeleton-bar h-7 w-full"></div>
          <div class="ml-3 space-y-1.5">
            <div class="skeleton-bar h-7 w-5/6"></div>
            <div class="skeleton-bar h-7 w-4/5"></div>
          </div>
          <div class="skeleton-bar h-7 w-11/12"></div>
        </div>
      `;
      return;
    }

    const visibleCourses = filterHierarchy(courses, searchQuery);

    if (courses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="rounded-lg border border-dashed border-[#d6d3cb] bg-white p-3.5 text-center">
          <p class="text-[13px] font-semibold text-[#141413]">No courses yet</p>
          <p class="mt-1 text-[12px] text-[#5c5b57]">Drop a brief on Home or load a sample course.</p>
          <div class="mt-3 flex flex-col gap-1.5">
            <button type="button" data-action="seed-sample" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-2.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#2f2e2b]">
              ${ICON_SPARKLES}
              <span>Load Sample Course</span>
            </button>
            <button type="button" data-action="new-course" class="rounded-lg border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#141413] hover:bg-[#f7f6f3]">
              + Add Course
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (visibleCourses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="rounded-lg border border-[#e8e6e1] bg-white p-3 text-center text-[13px] text-[#5c5b57]">
          No matches for "<span class="font-semibold text-[#141413]">${escapeHtml(searchQuery)}</span>"
        </div>
      `;
      return;
    }

    const html = visibleCourses
      .map((course) => {
        const courseExpanded =
          searchQuery.trim().length > 0 || state.expandedCourseIds.includes(course.id);
        const courseAssignments = course.topics.flatMap((t) => t.assignments);

        const assignmentsHtml = courseExpanded
          ? courseAssignments.length === 0
            ? `<div class="py-1.5 pl-6">
                <button type="button" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="py-1 text-[13px] font-medium text-[#141413] hover:underline">+ Add project</button>
               </div>`
            : `<div class="mt-1 space-y-1 pl-4">${courseAssignments
                .map((assignment) => {
                  const isSelected =
                    activeView === "workspace" && assignment.id === state.selectedAssignmentId;
                  const dueLabel = formatShortDue(assignment.dueAt);
                  const statusBadge =
                    assignment.status === "DONE"
                      ? `<span class="font-mono-code text-[12px] font-semibold text-[#245b35]">✓</span>`
                      : dueLabel
                        ? `<span class="font-mono-code shrink-0 text-[12px] font-medium text-[#52514d]">${escapeHtml(dueLabel)}</span>`
                        : `<span class="font-mono-code shrink-0 text-[12px] font-medium text-[#52514d]">${assignment.weightPct}%</span>`;

                  return `
                    <div class="group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors ${
                      isSelected
                        ? "border-[#d6d3cb] bg-white font-semibold text-[#141413]"
                        : "border-transparent bg-transparent text-[#3f3e3a] hover:border-[#e8e6e1] hover:bg-white/80 hover:text-[#141413]"
                    }">
                      <button
                        type="button"
                        data-action="select-assignment"
                        data-id="${escapeHtml(assignment.id)}"
                        class="flex-1 truncate py-0.5 text-left text-[14px]"
                      >
                        ${escapeHtml(assignment.title)}
                      </button>
                      <div class="flex shrink-0 items-center gap-1.5">
                        ${statusBadge}
                        <button
                          type="button"
                          title="Delete project"
                          aria-label="Delete project"
                          data-action="delete-assignment"
                          data-id="${escapeHtml(assignment.id)}"
                          data-label="${escapeHtml(assignment.title)}"
                          class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#52514d] hover:bg-[#fcecec] hover:text-[#9e2a2b] lg:hidden lg:group-hover:inline-flex"
                        >${ICON_TRASH}</button>
                      </div>
                    </div>
                  `;
                })
                .join("")}</div>`
          : "";

        return `
          <div class="space-y-1">
            <div class="group flex items-center justify-between gap-1 rounded-md px-2 py-2 hover:bg-[#eceae4]/50">
              <button
                type="button"
                data-action="toggle-course"
                data-id="${escapeHtml(course.id)}"
                class="flex min-w-0 flex-1 items-center gap-2 truncate text-left"
              >
                ${courseExpanded ? ICON_CHEVRON_DOWN : ICON_CHEVRON_RIGHT}
                <span class="font-mono-code shrink-0 text-[13px] font-semibold text-[#141413]">${escapeHtml(course.code)}</span>
                <span class="truncate text-[14px] font-medium text-[#3f3e3a]">${escapeHtml(course.title)}</span>
              </button>
              <div class="flex shrink-0 items-center gap-1">
                <button type="button" title="Team members" data-action="manage-members" data-course-id="${escapeHtml(course.id)}" class="inline-flex h-8 items-center rounded-md border border-[#e8e6e1] bg-white px-2.5 text-[12px] font-semibold text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f1f0ec] lg:hidden lg:group-hover:inline-flex">Team</button>
                <button type="button" title="Add project" aria-label="Add project" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#141413] hover:bg-[#eceae4]">${ICON_PLUS}</button>
                <button type="button" title="Edit course" aria-label="Edit course" data-action="edit-course" data-id="${escapeHtml(course.id)}" class="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#454440] hover:bg-white lg:hidden lg:group-hover:inline-flex">${ICON_EDIT}</button>
                <button type="button" title="Delete course" aria-label="Delete course" data-action="delete-course" data-id="${escapeHtml(course.id)}" data-label="${escapeHtml(`${course.code} ${course.title}`)}" class="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#52514d] hover:bg-[#fcecec] hover:text-[#9e2a2b] lg:hidden lg:group-hover:inline-flex">${ICON_TRASH}</button>
              </div>
            </div>
            ${assignmentsHtml}
          </div>
        `;
      })
      .join("");

    treeContainerEl!.innerHTML = `<div class="space-y-2">${html}</div>`;
  }

  function renderHomeView(): void {
    const manageMembersBtn = document.getElementById("manage-members-btn");
    manageMembersBtn?.classList.add("hidden");
    manageMembersBtn?.classList.remove("inline-flex");
    if (centerHeaderExtraEl) centerHeaderExtraEl.innerHTML = "";

    const aiOpt =
      BYOK_PROVIDER_OPTIONS.find((p) => p.id === byokConfig.provider) ??
      BYOK_PROVIDER_OPTIONS[0];
    const aiLabel = byokConfig.serverHasKey
      ? `AI Ready · ${aiOpt.shortLabel} (${byokConfig.model || aiOpt.defaultModel})`
      : "Smart Split · Add AI Key";

    centerHeaderEl!.innerHTML = `
      <div class="flex min-w-0 items-center gap-2.5">
        <img src="/icons/icon-192.svg?v=3" alt="Synqronize" class="h-7 w-7 rounded-lg lg:hidden" />
        <span class="truncate text-[15px] font-semibold text-[#141413] lg:text-[14px] lg:font-medium lg:text-[#52514d]">
          <span class="lg:hidden">Synqronize</span>
          <span class="hidden lg:inline">${getGreeting()}${currentUser ? `, ${escapeHtml(currentUser.name.split(" ")[0])}` : ""}</span>
        </span>
      </div>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        <button type="button" data-action="open-settings" id="byok-status-badge" class="font-mono-code rounded-full border ${
          byokConfig.serverHasKey
            ? "border-[#d2e5d5] bg-[#edf5ee] text-[#245b35]"
            : "border-[#e8e6e1] bg-[#f7f6f3] text-[#5c5b57]"
        } px-3 py-1 text-[12px] font-medium hover:bg-white">
          ${escapeHtml(aiLabel)}
        </button>
      `;
    }

    const allProjects = courses.flatMap((course) =>
      course.topics.flatMap((t) =>
        t.assignments.map((assignment) => ({ course, assignment }))
      )
    );
    const conflictSummary = detectAssignmentConflicts(courses);

    const courseOptionsHtml =
      courses.length === 0
        ? `<option value="__new__">+ Create default course (PROJ 101)</option>`
        : [
            ...courses.map(
              (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.code)} · ${escapeHtml(c.title)}</option>`
            ),
            `<option value="__new__">+ Create new course…</option>`,
          ].join("");

    const projectsGridHtml =
      allProjects.length === 0
        ? `
          <div class="rounded-lg border border-dashed border-[#d6d3cb] bg-[#f7f6f3] p-8 text-center text-[14px] text-[#5c5b57]">
            <p class="font-semibold text-[#141413]">No group projects yet</p>
            <p class="mt-1 text-[13px]">Drop a brief above to launch your first project, or load a sample Distributed Systems workspace.</p>
            <button type="button" data-action="seed-sample" class="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[#e8e6e1] bg-white px-3.5 py-2 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb]">
              ${ICON_SPARKLES}
              <span>Load Sample Course</span>
            </button>
          </div>
        `
        : `
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            ${allProjects
              .map(({ course, assignment }) => {
                const tasks = assignment.sprintTasks ?? [];
                const done = tasks.filter((t) => t.completed).length;
                const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;
                const hasConflict = conflictSummary.conflictingIds.has(assignment.id);
                const relDue = formatRelativeDue(assignment.dueAt);
                const duePill =
                  assignment.status === "DONE"
                    ? `<span class="font-mono-code rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2.5 py-0.5 text-[12px] font-medium text-[#245b35]">Done</span>`
                    : hasConflict
                      ? `<span class="font-mono-code rounded-full border border-[#f3d0d0] bg-[#fcecec] px-2.5 py-0.5 text-[12px] font-medium text-[#9e2a2b]">Conflict · ${escapeHtml(relDue)}</span>`
                      : relDue
                        ? `<span class="font-mono-code rounded-full border border-[#efe0b8] bg-[#fbf4e2] px-2.5 py-0.5 text-[12px] font-medium text-[#8a5a00]">${escapeHtml(relDue)}</span>`
                        : `<span class="font-mono-code rounded-full border border-[#e8e6e1] bg-[#f7f6f3] px-2.5 py-0.5 text-[12px] font-medium text-[#5c5b57]">No due date</span>`;

                const projRoster = Array.from(
                  new Set([
                    ...(course.members?.map((m) => m.name) ?? []),
                    ...tasks.map((t) => t.assignee).filter((a) => a && a !== "Unassigned"),
                  ])
                );
                const projColors = buildMemberColorMap(projRoster);
                const memberDotsHtml = projRoster
                  .slice(0, 6)
                  .map((name) => {
                    const mc = getMemberColor(projColors, name);
                    return `<span title="${escapeHtml(name)}" class="inline-block h-2.5 w-2.5 rounded-full" style="background:${mc.solid}"></span>`;
                  })
                  .join("");

                return `
                  <button
                    type="button"
                    data-action="select-assignment"
                    data-id="${escapeHtml(assignment.id)}"
                    class="flex flex-col justify-between rounded-xl border border-[#e8e6e1] bg-white p-5 text-left hover:border-[#d6d3cb] hover:bg-[#f7f6f3]/60"
                  >
                    <div class="w-full space-y-2.5">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-mono-code text-[12px] font-medium text-[#5c5b57]">${escapeHtml(course.code)}</span>
                        ${duePill}
                      </div>
                      <h3 class="line-clamp-2 text-[15px] font-semibold leading-snug text-[#141413]">${escapeHtml(assignment.title)}</h3>
                    </div>
                    <div class="mt-5 w-full space-y-2.5">
                      <div class="h-1 w-full overflow-hidden rounded-full bg-[#eceae4]">
                        <div class="h-full ${assignment.status === "DONE" || pct === 100 ? "bg-[#245b35]" : "bg-[#141413]"}" style="width:${pct}%"></div>
                      </div>
                      <div class="flex items-center justify-between text-[12px] text-[#5c5b57]">
                        <span class="font-mono-code tabular-nums">${done} / ${tasks.length} tasks</span>
                        <span class="flex items-center gap-1">${memberDotsHtml || `${course.members?.length ?? 1}m`}</span>
                      </div>
                    </div>
                  </button>
                `;
              })
              .join("")}
          </div>
        `;

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-[860px] space-y-9 px-6 py-9 sm:px-10">
        <!-- Editorial Hero Heading -->
        <div class="space-y-2">
          <h1 class="font-display text-[30px] leading-tight text-[#141413] sm:text-[32px]">Drop a brief. Leave with a fair team plan.</h1>
          <p class="text-[14px] text-[#5c5b57]">Upload any assignment PDF, Word brief, or rubric. Synqronize extracts deliverables, deadlines, and balances workload fairly.</p>
        </div>

        <!-- Unified Flat Brief Composer -->
        <form id="home-brief-form" class="overflow-hidden rounded-xl border border-[#e8e6e1] bg-white">
          <div class="p-4 sm:p-5">
            <label class="brief-dropzone block cursor-pointer rounded-md p-6 text-center sm:p-7">
              <span class="font-mono-code inline-block text-[12px] font-semibold tracking-wider text-[#75736d]">PDF · DOCX · SCREENSHOT</span>
              <span class="mt-2 block text-[15px] font-semibold text-[#141413]">Drop your assignment brief here, or click to browse</span>
              <span class="mt-1 block text-[13px] text-[#5c5b57]">Extracts title, due date, weight %, rubric checklist, and balanced tasks automatically</span>
              <input id="home-brief-file" type="file" accept=".pdf,.docx,.txt,.md,image/*" class="mx-auto mt-3.5 block w-full max-w-xs text-[13px] text-[#5c5b57] file:mr-2.5 file:rounded-md file:border file:border-[#e8e6e1] file:bg-white file:px-3 file:py-1.5 file:text-[13px] file:font-medium file:text-[#141413] hover:file:border-[#d6d3cb]" />
            </label>
          </div>

          <div class="border-t border-[#e8e6e1]">
            <textarea
              id="home-brief-text"
              name="briefText"
              rows="3"
              placeholder="Or paste assignment brief, rubric criteria, weight %, or milestones directly…"
              class="block w-full resize-none bg-white px-5 py-3.5 text-[13px] text-[#141413] placeholder-[#75736d] focus:outline-none"
            ></textarea>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t border-[#e8e6e1] bg-[#fbfbfa] px-5 py-3">
            <div class="flex min-w-0 max-w-full flex-wrap items-center gap-3">
              <label class="flex min-w-0 max-w-full items-center gap-2 text-[13px]">
                <span class="shrink-0 text-[#75736d]">Course:</span>
                <select id="home-course-select" name="courseId" class="min-w-0 max-w-full flex-1 truncate rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#141413] focus:border-[#141413] focus:outline-none sm:max-w-[220px]">
                  ${courseOptionsHtml}
                </select>
              </label>
              <button
                type="button"
                data-action="new-blank-project"
                class="text-[13px] font-medium text-[#5c5b57] hover:text-[#141413]"
              >
                + Blank
              </button>
              <span class="hidden text-[#d6d3cb] sm:inline">·</span>
              <div class="flex flex-wrap items-center gap-1.5 font-mono-code text-[12px] text-[#52514d]">
                <span>Try:</span>
                <button type="button" data-action="fill-sample-brief" data-sample-id="raft" class="rounded-full border border-[#d6d3cb] bg-white px-2.5 py-0.5 font-medium text-[#141413] hover:bg-[#f1f0ec]">Raft</button>
                <button type="button" data-action="fill-sample-brief" data-sample-id="ml" class="rounded-full border border-[#d6d3cb] bg-white px-2.5 py-0.5 font-medium text-[#141413] hover:bg-[#f1f0ec]">ML</button>
                <button type="button" data-action="fill-sample-brief" data-sample-id="hci" class="rounded-full border border-[#d6d3cb] bg-white px-2.5 py-0.5 font-medium text-[#141413] hover:bg-[#f1f0ec]">HCI</button>
              </div>
            </div>
            <button
              type="submit"
              class="inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#2f2e2b]"
            >
              <span>Build Gameplan →</span>
            </button>
          </div>
          <div id="home-brief-progress" class="hidden"></div>
        </form>

        <!-- Active Group Projects -->
        <section class="space-y-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">ACTIVE PROJECTS · ${allProjects.length}</h2>
            ${
              conflictSummary.conflicts.length > 0
                ? `<button type="button" data-action="nav-schedule" class="font-mono-code rounded-full border border-[#f3d0d0] bg-[#fcecec] px-3 py-0.5 text-[12px] font-medium text-[#9e2a2b] hover:bg-white">${conflictSummary.conflicts.length} deadline overlap${conflictSummary.conflicts.length === 1 ? "" : "s"} →</button>`
                : ""
            }
          </div>
          ${projectsGridHtml}
        </section>
      </div>
    `;

    const homeCourseSel = document.getElementById("home-course-select") as HTMLSelectElement | null;
    homeCourseSel?.addEventListener("change", () => {
      if (homeCourseSel.value === "__new__" && courses.length > 0) {
        openModal({ kind: "create-course" });
      }
    });

    const homeForm = document.getElementById("home-brief-form") as HTMLFormElement | null;
    homeForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(homeForm);
      const briefText = String(fd.get("briefText") ?? "").trim();
      const fileEl = document.getElementById("home-brief-file") as HTMLInputElement | null;
      const file = fileEl?.files?.[0];
      if (!file && !briefText) {
        showToast("Drop a PDF/screenshot or paste your assignment brief first.", "error");
        return;
      }

      const submitBtn = homeForm.querySelector<HTMLButtonElement>("button[type='submit']");
      setButtonBusy(submitBtn, true, file ? "Reading file…" : "Analyzing…");
      const loader = startProgressiveLoader(
        "home-brief-progress",
        file
          ? [
              "Reading & extracting document…",
              "Analyzing rubric deliverables & deadlines…",
              "Balancing sprint tasks fairly across team…",
            ]
          : [
              "Analyzing brief & rubric deliverables…",
              "Estimating hours & priority levels…",
              "Balancing sprint tasks fairly across team…",
            ],
        2800
      );

      try {
        let selectedCourseId = String(fd.get("courseId") ?? "");
        const needsNewCourse = !selectedCourseId || selectedCourseId === "__new__";

        const [createdCourse, extracted] = await Promise.all([
          needsNewCourse
            ? createCourse({ code: "PROJ 101", title: "Group Projects" })
            : Promise.resolve(null),
          file ? extractBriefFileClient(file) : Promise.resolve(null),
        ]);

        if (createdCourse) {
          selectedCourseId = createdCourse.id;
          courses = [...courses, createdCourse];
          saveCachedCourses(window.localStorage, courses);
        }

        const targetCourse = courses.find((c) => c.id === selectedCourseId) ?? courses[0];
        const defaultMembers =
          targetCourse?.members && targetCourse.members.length > 0
            ? targetCourse.members.map((m) => m.name)
            : currentUser
              ? [currentUser.name]
              : ["You"];

        const extractedText = extracted?.extractedText ?? "";
        const fileBase64 = extracted?.fileBase64;
        const mimeType = extracted?.mimeType;
        const fileName = extracted?.fileName ?? "Pasted Brief";
        if (file) {
          setButtonBusy(submitBtn, true, "Analyzing…");
          loader.setStage(1);
        }

        const combinedText = [briefText, extractedText].filter(Boolean).join("\n\n").trim();

        const parsed = await parseAssignmentBrief(
          {
            text: combinedText || undefined,
            fileBase64,
            mimeType,
            fileName,
            teamMembers: defaultMembers,
          },
          buildByokRequestHeaders(byokConfig)
        );

        const rawFirstLine = (combinedText.split(/\r?\n/)[0] ?? "")
          .replace(/\s*\((?:weight|due)[^)]*\)\s*/gi, " ")
          .replace(/\s+/g, " ")
          .slice(0, 80)
          .trim();
        const inferredTitle =
          parsed.title?.trim() ||
          (file?.name
            ? file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ")
            : rawFirstLine || "New Group Project");

        studioDraft = {
          courseId: targetCourse.id,
          title: inferredTitle,
          fileName,
          briefText: combinedText,
          weightPct: parsed.weightPct ?? 20,
          dueAt: parsed.dueAt ?? null,
          teamMembers: defaultMembers,
          parsed,
          rubricItems: parsed.requirements.map((req, idx) => ({
            id: `rubric-${idx + 1}-${Date.now().toString(36)}`,
            text: req,
            checked: false,
          })),
        };
        activeView = "studio";
        renderMainCanvas();
        if (parsed.warning) {
          showToast(parsed.warning, "error");
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to analyze brief", "error");
      } finally {
        loader.stop();
        setButtonBusy(submitBtn, false);
      }
    });
  }

  function renderStudioView(): void {
    if (!studioDraft) {
      activeView = "home";
      renderHomeView();
      return;
    }

    const manageMembersBtn = document.getElementById("manage-members-btn");
    manageMembersBtn?.classList.add("hidden");
    manageMembersBtn?.classList.remove("inline-flex");

    centerHeaderEl!.innerHTML = `
      <span class="font-mono-code text-[#75736d]">New Project</span>
      <span class="text-[#d6d3cb]">/</span>
      <span class="truncate font-semibold text-[#141413]">Review AI Gameplan (${escapeHtml(studioDraft.fileName)})</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        <button type="button" data-action="nav-home" class="rounded-lg border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[13px] font-medium text-[#5c5b57] hover:bg-[#f7f6f3] sm:px-3">
          <span class="sm:hidden">← Back</span><span class="hidden sm:inline">← Re-upload</span>
        </button>
        <button type="button" data-action="launch-studio-project" class="rounded-lg bg-[#141413] px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-[#2f2e2b] sm:px-3.5">
          <span class="sm:hidden">Launch →</span><span class="hidden sm:inline">Launch Project &amp; Copy Invite Link →</span>
        </button>
      `;
    }

    const bars = computeWorkloadPercentages(studioDraft.parsed.memberLoads);
    const studioColorMap = buildMemberColorMap(studioDraft.teamMembers);
    const courseOptionsHtml = courses
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === studioDraft!.courseId ? "selected" : ""}>${escapeHtml(c.code)} · ${escapeHtml(c.title)}</option>`
      )
      .join("");

    const memberChipsHtml = studioDraft.teamMembers
      .map((m, idx) => {
        const isYou = currentUser && isSamePerson(m, currentUser.name);
        const mc = getMemberColor(studioColorMap, m);
        return `
          <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium" style="background:${mc.bg};border:1px solid ${mc.border};color:${mc.fg}">
            <span class="h-2 w-2 shrink-0 rounded-full" style="background:${mc.solid}"></span>
            <span>${escapeHtml(m)}${isYou ? " (You)" : ""}</span>
            ${
              studioDraft!.teamMembers.length > 1
                ? `<button type="button" data-action="studio-remove-member" data-index="${idx}" class="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[14px] opacity-75 hover:bg-black/10 hover:opacity-100" aria-label="Remove member">×</button>`
                : ""
            }
          </span>
        `;
      })
      .join("");

    const barsHtml = bars
      .map((b) => {
        const mc = getMemberColor(studioColorMap, b.name);
        return `
        <div class="min-w-0 rounded-md border border-[#e8e6e1] bg-white p-3.5 text-[13px]">
          <div class="flex items-center justify-between gap-2">
            <span class="flex min-w-0 items-center gap-2 font-semibold text-[#141413]">
              <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${mc.solid}"></span>
              <span class="truncate">${escapeHtml(b.name)}</span>
            </span>
            <span class="font-mono-code shrink-0 text-[12px] text-[#5c5b57]">${b.hours}h (${b.pct}%)</span>
          </div>
          <div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#eceae4]">
            <div class="h-full rounded-full" style="width:${b.pct}%;background:${mc.solid}"></div>
          </div>
        </div>
      `;
      })
      .join("");

    const tasksHtml = studioDraft.parsed.tasks
      .map((t, idx) => {
        const mc = getMemberColor(studioColorMap, t.assignee);
        const ownerOpts = studioDraft!.teamMembers
          .map(
            (m) =>
              `<option value="${escapeHtml(m)}" ${m === t.assignee ? "selected" : ""}>${escapeHtml(m)}</option>`
          )
          .join("");
        return `
          <div class="flex min-w-0 items-center justify-between gap-3 border-b border-[#e8e6e1] py-3 text-[14px]">
            <span class="min-w-0 flex-1 truncate font-medium text-[#141413]">${escapeHtml(t.title)}</span>
            <div class="flex shrink-0 items-center gap-2.5">
              <select data-action="studio-reassign-task" data-index="${idx}" class="member-select" style="${memberSelectStyle(mc)}">
                ${ownerOpts}
              </select>
              <span class="font-mono-code w-10 text-right text-[12px] text-[#75736d]">${t.estimatedHours}h</span>
            </div>
          </div>
        `;
      })
      .join("");

    const rubricHtml = studioDraft.rubricItems
      .map(
        (r, idx) => `
        <div class="flex min-w-0 items-start justify-between gap-2.5 border-b border-[#e8e6e1] py-2.5 text-[13px]">
          <span class="min-w-0 flex-1 break-words leading-relaxed text-[#141413]">${escapeHtml(r.text)}</span>
          <button type="button" data-action="studio-remove-rubric" data-index="${idx}" class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[16px] text-[#75736d] hover:bg-[#fcecec] hover:text-[#9e2a2b]" aria-label="Remove deliverable">×</button>
        </div>
      `
      )
      .join("");

    const totalStudioHours = Math.round(
      studioDraft.parsed.tasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0) * 10
    ) / 10;

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-[1080px] space-y-6 px-6 py-8 sm:px-9">
        <!-- Clean Document Header -->
        <section class="space-y-3 border-b border-[#e8e6e1] pb-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <input
              id="studio-title-input"
              type="text"
              value="${escapeHtml(studioDraft.title)}"
              class="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[24px] font-semibold tracking-tight text-[#141413] hover:border-[#e8e6e1] focus:border-[#141413] focus:outline-none"
            />
            <span class="font-mono-code rounded-full border border-[#d0e2f5] bg-[#edf4fc] px-3 py-1 text-[12px] font-medium text-[#1d5689]">
              ${studioDraft.parsed.mode === "ai" ? "Extracted by AI" : "Smart Split"}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2.5 text-[12px]">
            <label class="flex items-center gap-2 rounded-md border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-1.5">
              <span class="text-[#75736d]">Course</span>
              <select id="studio-course-select" class="font-mono-code bg-transparent font-medium text-[#141413] focus:outline-none">${courseOptionsHtml}</select>
            </label>
            <label class="flex items-center gap-2 rounded-md border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-1.5">
              <span class="text-[#75736d]">Due</span>
              <input id="studio-due-input" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(studioDraft.dueAt))}" class="font-mono-code bg-transparent font-medium text-[#141413] focus:outline-none" />
            </label>
            <label class="flex items-center gap-2 rounded-md border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-1.5">
              <span class="text-[#75736d]">Weight</span>
              <input id="studio-weight-input" type="number" min="0" max="100" value="${studioDraft.weightPct}" class="font-mono-code w-12 bg-transparent font-medium text-[#141413] focus:outline-none" />
              <span class="text-[#75736d]">%</span>
            </label>
          </div>
        </section>

        <!-- Group Members & Live Split -->
        <section class="space-y-4 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">TEAM</span>
              ${memberChipsHtml}
              <form id="studio-add-member-form" class="inline-flex items-center gap-1.5">
                <input name="memberName" placeholder="Add teammate…" class="w-32 rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                <button type="submit" class="rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#141413] hover:border-[#d6d3cb]">+ Add</button>
              </form>
            </div>
            <button type="button" data-action="studio-rebalance" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb]">
              ↻ Auto-Rebalance
            </button>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">${barsHtml}</div>
        </section>

        <!-- 62/38 Tasks & Persisted Rubric -->
        <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section class="min-w-0">
            <div class="flex items-center justify-between border-b border-[#e8e6e1] pb-3">
              <h2 class="text-[16px] font-semibold text-[#141413]">Proposed Sprint Tasks (${studioDraft.parsed.tasks.length})</h2>
              <span class="font-mono-code text-[12px] text-[#75736d]">${totalStudioHours}h TOTAL</span>
            </div>
            <div>${tasksHtml}</div>
          </section>

          <section class="min-w-0 space-y-2 lg:border-l lg:border-[#e8e6e1] lg:pl-7">
            <div class="pb-1">
              <h2 class="text-[16px] font-semibold text-[#141413]">Persisted Rubric Deliverables (${studioDraft.rubricItems.length})</h2>
              <p class="mt-0.5 text-[13px] text-[#75736d]">Saved automatically to your project workspace.</p>
            </div>
            <div>${rubricHtml}</div>
          </section>
        </div>
      </div>
    `;

    document.getElementById("studio-title-input")?.addEventListener("input", (e) => {
      if (studioDraft) studioDraft.title = (e.target as HTMLInputElement).value;
    });
    document.getElementById("studio-course-select")?.addEventListener("change", (e) => {
      if (studioDraft) studioDraft.courseId = (e.target as HTMLSelectElement).value;
    });
    document.getElementById("studio-due-input")?.addEventListener("change", (e) => {
      if (studioDraft) {
        const val = (e.target as HTMLInputElement).value.trim();
        studioDraft.dueAt = val ? new Date(val).toISOString() : null;
      }
    });
    document.getElementById("studio-weight-input")?.addEventListener("input", (e) => {
      if (studioDraft) studioDraft.weightPct = Number((e.target as HTMLInputElement).value || 0);
    });

    document.getElementById("studio-add-member-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!studioDraft) return;
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const name = String(fd.get("memberName") ?? "").trim();
      if (!name || studioDraft.teamMembers.includes(name)) return;
      studioDraft.teamMembers = [...studioDraft.teamMembers, name];
      await rebalanceStudioDraft();
    });
  }

  async function rebalanceStudioDraft(): Promise<void> {
    if (!studioDraft) return;
    try {
      const res = await rebalanceWorkload({
        tasks: studioDraft.parsed.tasks,
        teamMembers: studioDraft.teamMembers,
      });
      studioDraft.parsed = {
        ...studioDraft.parsed,
        tasks: res.tasks,
        memberLoads: res.memberLoads,
      };
      renderStudioView();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Re-balance failed", "error");
    }
  }

  function renderProjectWorkspace(): void {
    const selected = findSelectedContext();
    if (!selected) {
      activeView = "home";
      renderHomeView();
      return;
    }

    const { course, assignment } = selected;
    const manageMembersBtn = document.getElementById("manage-members-btn");
    if (manageMembersBtn) {
      const count = course.members?.length ?? 1;
      manageMembersBtn.textContent = `Invite Team · ${count}`;
      manageMembersBtn.classList.remove("hidden");
      manageMembersBtn.classList.add("inline-flex");
    }

    const gcalUrl = buildGoogleCalendarUrl(assignment, course.code);
    const exportUrl = getIcsExportUrl(assignment.id);

    centerHeaderEl!.innerHTML = `
      <button type="button" data-action="mobile-back-projects" class="mr-1 inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[14px] font-medium text-[#141413] hover:bg-[#f1f0ec] lg:hidden">
        <span>‹</span><span>Projects</span>
      </button>
      <span class="font-mono-code shrink-0 font-medium text-[#52514d]">${escapeHtml(course.code)}</span>
      <span class="hidden text-[#d6d3cb] lg:inline">/</span>
      <span class="hidden truncate font-semibold text-[#141413] lg:inline">${escapeHtml(assignment.title)}</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        ${
          gcalUrl
            ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="hidden rounded-lg border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b57] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] sm:inline-flex">GCal ↗</a>`
            : ""
        }
        <a href="${escapeHtml(exportUrl)}" download="assignment-${escapeHtml(assignment.id)}.ics" class="hidden rounded-lg border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b57] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] sm:inline-flex">Export .ics</a>
      `;
    }

    const sprintTasks = assignment.sprintTasks ?? [];
    const completedCount = sprintTasks.filter((t) => t.completed).length;
    const totalHours = sprintTasks.reduce((sum, t) => sum + (t.estimatedHours || 0), 0);

    // Compute live Team Fairness directly from sprintTasks
    const memberStats = new Map<string, { hours: number; total: number; done: number }>();
    for (const m of course.members ?? []) {
      memberStats.set(m.name, { hours: 0, total: 0, done: 0 });
    }
    for (const t of sprintTasks) {
      const owner = t.assignee || "Unassigned";
      const cur = memberStats.get(owner) ?? { hours: 0, total: 0, done: 0 };
      cur.hours = Math.round((cur.hours + t.estimatedHours) * 10) / 10;
      cur.total += 1;
      if (t.completed) cur.done += 1;
      memberStats.set(owner, cur);
    }

    const assigneeChoices = Array.from(
      new Set([
        ...(course.members?.map((m) => m.name) ?? []),
        ...sprintTasks.map((t) => t.assignee).filter(Boolean),
        ...(currentUser ? [currentUser.name] : []),
      ])
    );

    // Zero-collision distinct per-member color map for this project
    const memberColorMap = buildMemberColorMap(assigneeChoices);

    const workloadBarsHtml = Array.from(memberStats.entries())
      .map(([name, st]) => {
        const donePct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
        const mc = getMemberColor(memberColorMap, name);
        return `
          <div class="min-w-0 space-y-1.5">
            <div class="flex items-center justify-between gap-2 text-[13px]">
              <span class="flex min-w-0 items-center gap-2 font-medium text-[#141413]">
                <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:${mc.solid}"></span>
                <span class="truncate">${escapeHtml(name)}</span>
              </span>
              <span class="font-mono-code shrink-0 text-[12px] text-[#5c5b57]">${st.hours}h · ${st.done}/${st.total}</span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#eceae4]">
              <div class="h-full rounded-full" style="width:${st.total === 0 ? 0 : Math.max(10, donePct)}%;background:${mc.solid}"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const myTasks = currentUser
      ? sprintTasks.filter((t) => isSamePerson(t.assignee, currentUser!.name))
      : [];
    const remainingTasks = sprintTasks.filter((t) => !t.completed);
    const filteredTasks =
      activeTaskFilter === "mine"
        ? myTasks
        : activeTaskFilter === "remaining"
          ? remainingTasks
          : sprintTasks;

    const tasksListHtml =
      filteredTasks.length === 0
        ? `<div class="border-b border-[#e8e6e1] py-8 text-center text-[13px] text-[#75736d]">No tasks in this view. Add a task below or re-parse your brief PDF.</div>`
        : filteredTasks
            .map((t) => {
              const mc = getMemberColor(memberColorMap, t.assignee);
              const ownerOpts = Array.from(new Set([...assigneeChoices, t.assignee]))
                .map(
                  (name) =>
                    `<option value="${escapeHtml(name)}" ${name === t.assignee ? "selected" : ""}>${escapeHtml(name)}</option>`
                )
                .join("");
              return `
                <div class="group flex min-w-0 flex-col gap-2.5 rounded-xl border border-[#e8e6e1] bg-white px-4 py-3 text-[14px] transition-colors hover:border-[#d6d3cb] sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-3 sm:items-center">
                    <input
                      type="checkbox"
                      data-action="toggle-sprint-task"
                      data-task-id="${escapeHtml(t.id)}"
                      ${t.completed ? "checked" : ""}
                      class="mt-0.5 h-4.5 w-4.5 shrink-0 rounded border-[#d6d3cb] accent-[#141413] sm:mt-0"
                    />
                    <span class="min-w-0 flex-1 break-words leading-snug sm:truncate ${t.completed ? "text-[#52514d] line-through" : "font-medium text-[#141413]"}">${escapeHtml(t.title)}</span>
                  </label>
                  <div class="flex shrink-0 items-center justify-between gap-2.5 pl-7 sm:justify-end sm:pl-0">
                    <select
                      data-action="reassign-task"
                      data-task-id="${escapeHtml(t.id)}"
                      aria-label="Task assignee"
                      class="member-select max-w-[160px] truncate"
                      style="${memberSelectStyle(mc)}"
                    >
                      ${ownerOpts}
                    </select>
                    <div class="flex items-center gap-2">
                      <span class="font-mono-code w-10 text-right text-[12px] font-medium text-[#52514d]">${t.estimatedHours}h</span>
                      <button type="button" data-action="delete-sprint-task" data-task-id="${escapeHtml(t.id)}" title="Delete task" aria-label="Delete task" class="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] text-[#52514d] hover:border-[#f3d0d0] hover:bg-[#fcecec] hover:text-[#9e2a2b]">${ICON_TRASH}</button>
                    </div>
                  </div>
                </div>
              `;
            })
            .join("");

    const linkedReportUrl = findLinkedReportUrl(assignment);
    const reportAuditEntry = reportAuditByAssignment.get(assignment.id);
    const isAutoSyncing = reportAutoSyncAssignmentId === assignment.id;

    // Map Live Report audit results onto the single unified Rubric list on the right (no duplication!)
    const auditByRubricId = new Map<
      string,
      { status: "DONE" | "PARTIAL" | "MISSING"; evidence?: string }
    >();
    if (reportAuditEntry && reportAuditEntry.audit.wordCount > 0) {
      for (const rr of reportAuditEntry.audit.rubricResults) {
        auditByRubricId.set(rr.id, { status: rr.status, evidence: rr.evidence });
      }
    }

    const rubricItems: RubricItemNode[] = Array.isArray(assignment.rubricItems)
      ? assignment.rubricItems
      : [];
    const rubricCheckedCount = rubricItems.filter((r) => r.checked).length;
    const rubricHtml =
      rubricItems.length === 0
        ? `<p class="py-2 text-[13px] text-[#75736d]">No rubric deliverables yet. Add one below or re-parse a brief PDF.</p>`
        : rubricItems
            .map((r) => {
              const ev = auditByRubricId.get(r.id);
              const statusPill = ev
                ? ev.status === "DONE"
                  ? `<span class="font-mono-code shrink-0 rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2 py-0.5 text-[12px] font-medium text-[#245b35]">Met</span>`
                  : ev.status === "PARTIAL"
                    ? `<span class="font-mono-code shrink-0 rounded-full border border-[#efe0b8] bg-[#fbf4e2] px-2 py-0.5 text-[12px] font-medium text-[#8a5a00]">Partial</span>`
                    : `<span class="font-mono-code shrink-0 rounded-full border border-[#f3d0d0] bg-[#fcecec] px-2 py-0.5 text-[12px] font-medium text-[#9e2a2b]">Missing</span>`
                : "";
              return `
                <div class="min-w-0 border-b border-[#e8e6e1] py-2.5 text-[13px]">
                  <div class="flex min-w-0 items-start justify-between gap-2">
                    <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                      <input type="checkbox" data-action="toggle-rubric-item" data-rubric-id="${escapeHtml(r.id)}" ${r.checked ? "checked" : ""} class="mt-0.5 h-4 w-4 shrink-0 rounded border-[#d6d3cb] accent-[#141413]" />
                      <span class="min-w-0 flex-1 break-words leading-snug ${r.checked ? "text-[#75736d] line-through" : "font-medium text-[#141413]"}">${escapeHtml(r.text)}</span>
                    </label>
                    <div class="flex shrink-0 items-center gap-1.5">
                      ${statusPill}
                      <button type="button" data-action="delete-rubric-item" data-rubric-id="${escapeHtml(r.id)}" class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#e8e6e1] bg-white text-[16px] text-[#52514d] hover:border-[#f3d0d0] hover:bg-[#fcecec] hover:text-[#9e2a2b]" aria-label="Delete deliverable">×</button>
                    </div>
                  </div>
                  ${
                    ev?.evidence
                      ? `<p class="mt-1 break-words pl-6.5 text-[12px] text-[#75736d]">${escapeHtml(ev.evidence)}</p>`
                      : ""
                  }
                </div>
              `;
            })
            .join("");

    const quickLinks: QuickLinkNode[] = Array.isArray(assignment.quickLinks)
      ? assignment.quickLinks
      : [];
    const quickLinksHtml =
      quickLinks.length === 0
        ? `<p class="text-[13px] text-[#75736d]">Pin your GitHub repo, Google Doc, or Slides here.</p>`
        : quickLinks
            .map((lnk) => {
              let host = lnk.url;
              try {
                host = new URL(lnk.url).hostname.replace(/^www\./, "");
              } catch {
                // keep raw url
              }
              return `
                <div class="flex min-w-0 items-center justify-between gap-2 py-1.5 text-[13px]">
                  <a href="${escapeHtml(safeExternalUrl(lnk.url))}" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 truncate font-medium text-[#141413] hover:underline">
                    ${escapeHtml(lnk.label)}
                  </a>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <span class="font-mono-code text-[12px] text-[#52514d]">${escapeHtml(host)} ↗</span>
                    <button type="button" data-action="delete-quick-link" data-link-id="${escapeHtml(lnk.id)}" class="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#e8e6e1] bg-white text-[16px] text-[#52514d] hover:border-[#f3d0d0] hover:bg-[#fcecec] hover:text-[#9e2a2b]" aria-label="Remove link">×</button>
                  </div>
                </div>
              `;
            })
            .join("");

    const relDue = formatRelativeDue(assignment.dueAt);
    const statusLabel =
      assignment.status === "DONE"
        ? "Done"
        : assignment.status === "IN_PROGRESS"
          ? "In Progress"
          : "To Do";

    const addAssigneeOptions = assigneeChoices
      .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
      .join("");

    const fairnessMetrics = computeFairnessMetrics(memberStats);

    let reportAuditResultHtml = "";
    if (reportAuditEntry) {
      if (reportAuditEntry.error && reportAuditEntry.audit.wordCount === 0) {
        reportAuditResultHtml = `
          <div class="rounded-md border border-[#f3d0d0] bg-[#fcecec] px-3 py-2 text-[13px] text-[#9e2a2b]">
            ${escapeHtml(reportAuditEntry.error)}
          </div>
        `;
      } else {
        const { audit, prevWordCount, error } = reportAuditEntry;
        const wordDelta =
          prevWordCount !== null ? audit.wordCount - prevWordCount : null;
        const deltaStr =
          wordDelta !== null && wordDelta !== 0
            ? ` (${wordDelta > 0 ? `+${wordDelta}` : wordDelta})`
            : "";
        const checkedTime = new Date(audit.checkedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });

        reportAuditResultHtml = `
          <div class="space-y-2.5 pt-1">
            ${
              error
                ? `<div class="rounded-md border border-[#f3d0d0] bg-[#fcecec] px-3 py-1.5 text-[12px] text-[#9e2a2b]">${escapeHtml(error)}</div>`
                : ""
            }
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="tabular-nums text-[14px] font-semibold text-[#141413]">${audit.overallProgressPct}% Rubric Ready</span>
              <span class="font-mono-code text-[12px] text-[#245b35]">Synced ${escapeHtml(checkedTime)}${escapeHtml(deltaStr)} · Annotations applied to Rubric →</span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#e8e6e1]">
              <div class="h-full rounded-full bg-[#245b35] transition-all" style="width:${audit.overallProgressPct}%"></div>
            </div>
            <p class="break-words text-[13px] text-[#5c5b57]">${escapeHtml(audit.summary)}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label class="flex cursor-pointer items-center gap-2 text-[12px] text-[#5c5b57]">
                <input type="checkbox" data-action="toggle-report-autocheck" ${autoCheckOnReportScan ? "checked" : ""} class="h-3.5 w-3.5 rounded border-[#d6d3cb] accent-[#141413]" />
                <span>Auto-check matching rubric &amp; tasks</span>
              </label>
              <button type="button" data-action="apply-report-audit" class="text-[12px] font-medium text-[#141413] underline underline-offset-2 hover:text-[#5c5b57]">
                Apply Progress Now
              </button>
            </div>
          </div>
        `;
      }
    }

    const reportSourceBadge =
      reportAuditEntry && reportAuditEntry.audit.wordCount > 0
        ? `<span class="font-mono-code rounded-full border border-[#d0e2f5] bg-[#edf4fc] px-2.5 py-0.5 text-[12px] font-medium text-[#1d5689]">${escapeHtml(formatReportSourceLabel(reportAuditEntry.audit.sourceType))} · ${reportAuditEntry.audit.wordCount.toLocaleString()} words</span>`
        : `<span class="font-mono-code rounded-full border border-[#d0e2f5] bg-[#edf4fc] px-2.5 py-0.5 text-[12px] font-medium text-[#1d5689]">Google Docs · Word Online · GitHub</span>`;

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-[1120px] space-y-6 px-6 py-7 sm:px-9">
        <!-- Clean Document Header (No Nested Card Box) -->
        <section class="flex flex-wrap items-end justify-between gap-4 border-b border-[#e8e6e1] pb-5">
          <div class="min-w-0 space-y-2">
            <h1 class="min-w-0 break-words text-[24px] font-semibold leading-tight tracking-tight text-[#141413]">${escapeHtml(assignment.title)}</h1>
            <div class="font-mono-code flex flex-wrap items-center gap-2 text-[12px] text-[#5c5b57]">
              <span>${escapeHtml(course.code)}</span>
              <span class="text-[#d6d3cb]">·</span>
              <button type="button" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" class="font-medium ${assignment.dueAt ? "text-[#8a5a00]" : "text-[#75736d]"} hover:underline">
                ${assignment.dueAt ? `Due ${escapeHtml(formatShortDue(assignment.dueAt))}${relDue ? ` (${escapeHtml(relDue)})` : ""}` : "Set due date"}
              </button>
              <span class="text-[#d6d3cb]">·</span>
              <button type="button" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" class="hover:text-[#141413] hover:underline">
                Weight ${assignment.weightPct}%
              </button>
              <span class="text-[#d6d3cb]">·</span>
              <button type="button" data-action="cycle-assignment-status" class="font-medium text-[#141413] hover:underline">
                ${statusLabel} ▾
              </button>
            </div>
            <div class="flex flex-wrap items-center gap-2 pt-1 sm:hidden">
              ${
                gcalUrl
                  ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b57] hover:border-[#d6d3cb]">GCal ↗</a>`
                  : ""
              }
              <a href="${escapeHtml(exportUrl)}" download="assignment-${escapeHtml(assignment.id)}.ics" class="rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b57] hover:border-[#d6d3cb]">Export .ics</a>
            </div>
          </div>

          <!-- Compact Live Fairness Strip -->
          <div class="flex flex-wrap items-center gap-3">
            <span class="sr-only">TEAM FAIRNESS</span>
            ${
              fairnessMetrics
                ? `<span class="font-mono-code rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${fairnessMetrics.badgeClass}">${escapeHtml(fairnessMetrics.label)}</span>`
                : `<span class="font-mono-code rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2.5 py-0.5 text-[12px] font-medium text-[#245b35]">Balanced</span>`
            }
            <span class="font-mono-code tabular-nums text-[12px] text-[#5c5b57]">${completedCount} / ${sprintTasks.length} tasks done · ${Math.round(totalHours * 10) / 10}h</span>
            <button type="button" data-action="rebalance-workspace-tasks" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">
              Re-balance
            </button>
          </div>
        </section>

        <!-- Mobile / Tablet 4-Way Segmented Control (Matches Native Mobile App 02m) -->
        <div class="grid grid-cols-4 gap-1 rounded-xl border border-[#e8e6e1] bg-[#f7f6f3] p-1 xl:hidden">
          ${(
            [
              ["tasks", "Tasks"],
              ["report", "Report"],
              ["rubric", "Rubric"],
              ["team", "Team"],
            ] as const
          )
            .map(
              ([key, label]) => `
            <button
              type="button"
              data-action="switch-workspace-mobile-tab"
              data-tab="${key}"
              class="rounded-lg py-2 text-center text-[13px] transition-colors ${
                activeMobileWorkspaceTab === key
                  ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
                  : "font-medium text-[#52514d]"
              }"
            >
              ${label}
            </button>
          `
            )
            .join("")}
        </div>

        <!-- Balanced 65/35 Execution Split -->
        <section class="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px]">
          <!-- Left 65%: Sprint Task Cards + Flat Live Report Surface -->
          <div class="min-w-0 space-y-7">
            <!-- Sprint Tasks -->
            <div class="min-w-0 ${activeMobileWorkspaceTab === "tasks" ? "block" : "hidden xl:block"}">
              <div class="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div class="flex flex-wrap items-center gap-4 text-[14px]">
                  <button type="button" data-action="filter-tasks" data-filter="all" class="${activeTaskFilter === "all" ? "font-semibold text-[#141413]" : "font-medium text-[#52514d] hover:text-[#141413]"}">
                    All Tasks (${sprintTasks.length})
                  </button>
                  <button type="button" data-action="filter-tasks" data-filter="mine" class="${activeTaskFilter === "mine" ? "font-semibold text-[#141413]" : "font-medium text-[#52514d] hover:text-[#141413]"}">
                    My Tasks (${myTasks.length})
                  </button>
                  <button type="button" data-action="filter-tasks" data-filter="remaining" class="${activeTaskFilter === "remaining" ? "font-semibold text-[#141413]" : "font-medium text-[#52514d] hover:text-[#141413]"}">
                    Remaining (${remainingTasks.length})
                  </button>
                </div>
                <span class="font-mono-code text-[12px] font-semibold tracking-wider text-[#52514d]">SPRINT CHECKLIST</span>
              </div>

              <div class="space-y-2.5">${tasksListHtml}</div>

              <form id="inline-task-form" class="flex flex-col gap-2 pt-3.5 sm:flex-row sm:items-center">
                <input name="title" required maxlength="160" placeholder="+ Add a sprint task…" class="min-w-0 w-full flex-1 rounded-xl border border-[#e8e6e1] bg-[#f7f6f3] px-3.5 py-2.5 text-[13px] text-[#141413] placeholder-[#52514d] focus:border-[#141413] focus:bg-white focus:outline-none" />
                <div class="flex items-center gap-2">
                  <select name="assignee" class="min-w-0 flex-1 rounded-xl border border-[#e8e6e1] bg-white px-2.5 py-2.5 text-[13px] font-medium text-[#141413] focus:border-[#141413] focus:outline-none sm:flex-initial">
                    ${addAssigneeOptions}
                  </select>
                  <input name="estimatedHours" type="number" min="0.5" step="0.5" value="2" class="font-mono-code w-16 shrink-0 rounded-xl border border-[#e8e6e1] bg-white px-2 py-2.5 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
                  <button type="submit" class="shrink-0 rounded-xl bg-[#141413] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-[#2f2e2b]">
                    Add
                  </button>
                </div>
              </form>
            </div>

            <!-- Live Report Progress (Distinct #F7F6F3 Flat Surface — No Duplicated Rubric List) -->
            <section class="space-y-3.5 rounded-xl border border-[#e8e6e1] bg-[#f7f6f3] p-5 ${activeMobileWorkspaceTab === "report" ? "block" : "hidden xl:block"}">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2.5">
                  <h2 class="text-[15px] font-semibold text-[#141413]">Live Report Progress</h2>
                  ${reportSourceBadge}
                </div>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    data-action="toggle-report-autosync"
                    class="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium ${isAutoSyncing ? "border-[#d2e5d5] bg-[#edf5ee] text-[#245b35]" : "border-[#e8e6e1] bg-white text-[#141413] hover:border-[#d6d3cb]"}"
                  >
                    <span class="h-1.5 w-1.5 rounded-full ${isAutoSyncing ? "animate-pulse bg-[#245b35]" : "bg-[#a8a6a0]"}"></span>
                    <span>${isAutoSyncing ? "Auto-Sync ON" : "Auto-Sync"}</span>
                  </button>
                  <label class="cursor-pointer rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb]">
                    <span>Upload .docx</span>
                    <input id="report-audit-file" type="file" accept=".docx,.txt,.md" class="hidden" />
                  </label>
                </div>
              </div>

              <form id="report-audit-form" class="flex flex-wrap gap-2">
                <input
                  name="reportUrl"
                  type="url"
                  value="${escapeHtml(linkedReportUrl)}"
                  placeholder="Paste public Google Docs, Word Online / SharePoint, or GitHub URL…"
                  class="font-mono-code min-w-0 flex-1 rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[12px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none"
                />
                <button
                  type="submit"
                  class="inline-flex items-center gap-1.5 rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#2f2e2b]"
                >
                  <span>${linkedReportUrl ? "Scan Now" : "Link & Scan"}</span>
                </button>
              </form>

              <div id="report-audit-progress" class="hidden"></div>

              ${reportAuditResultHtml}
            </section>
          </div>

          <!-- Right 35% Inspector Rail: Unified Rubric + Team Workload + Quick Links -->
          <aside class="min-w-0 space-y-5 xl:border-l xl:border-[#e8e6e1] xl:pl-7">
            <!-- 1. Unified Rubric & Deliverables -->
            <section class="space-y-3 rounded-xl border border-[#e8e6e1] bg-white p-4 ${activeMobileWorkspaceTab === "rubric" ? "block" : "hidden xl:block"}">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-[15px] font-semibold text-[#141413]">Rubric &amp; Deliverables</h2>
                <span class="font-mono-code tabular-nums text-[12px] font-medium text-[#245b35]">${rubricCheckedCount} / ${rubricItems.length} met</span>
              </div>
              <div>${rubricHtml}</div>
              <form id="inline-rubric-form" class="flex gap-2 pt-1">
                <input name="text" required maxlength="240" placeholder="+ Add criterion…" class="min-w-0 flex-1 rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                <button type="submit" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[12px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">Add</button>
              </form>
              <label class="inline-block cursor-pointer font-mono-code text-[12px] text-[#75736d] hover:text-[#141413] hover:underline">
                <span>Re-parse brief PDF</span>
                <input id="workspace-reparse-file" type="file" accept=".pdf,.docx,.txt,.md,image/*" class="hidden" />
              </label>
            </section>

            <!-- 2. Team Workload Breakdown (Distinct Per-Member Colors) -->
            <section class="space-y-3 rounded-xl border border-[#e8e6e1] bg-white p-4 ${activeMobileWorkspaceTab === "team" ? "block" : "hidden xl:block"}">
              <h2 class="font-mono-code text-[12px] font-semibold tracking-wider text-[#52514d]">TEAM WORKLOAD</h2>
              <div class="space-y-3">${workloadBarsHtml}</div>
            </section>

            <!-- 2b. Team Free-Time Overlap Finder -->
            <section class="space-y-3 rounded-xl border border-[#e8e6e1] bg-white p-4 ${activeMobileWorkspaceTab === "team" ? "block" : "hidden xl:block"}">
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">TEAM MEETING SLOTS</h2>
                <button
                  type="button"
                  data-action="find-team-overlap"
                  data-course-id="${escapeHtml(course.id)}"
                  class="rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]"
                >
                  ${teamOverlapByCourse.has(course.id) ? "↻ Refresh" : "Find Free Slot"}
                </button>
              </div>
              ${(() => {
                const entry = teamOverlapByCourse.get(course.id);
                if (!entry) {
                  return `<p class="text-[13px] text-[#75736d]">Intersect everyone's weekly class timetables to find a mutual 1h meeting window.</p>`;
                }
                const { result, memberNames } = entry;
                if (result.slots.length === 0) {
                  return `<p class="text-[13px] text-[#9e2a2b]">No mutual 1h+ free slot found across ${result.memberCount} member(s).</p>`;
                }
                const topSlots = result.slots.slice(0, 3);
                const metaNote =
                  result.membersWithTimetable < result.memberCount
                    ? `Based on ${result.membersWithTimetable}/${result.memberCount} imported timetables · Ask teammates to import theirs in Schedule.`
                    : `All ${result.memberCount} teammate${result.memberCount === 1 ? "" : "s"} free (${memberNames.join(", ")}).`;
                return `
                  <p class="text-[12px] text-[#75736d]">${escapeHtml(metaNote)}</p>
                  <div class="space-y-2">
                    ${topSlots
                      .map((slot) => {
                        const hrs = Math.round((slot.durationMin / 60) * 10) / 10;
                        const meetUrl = buildTeamMeetingGCalUrl({
                          title: `${course.code}: ${assignment.title} Team Sync`,
                          details: `Mutual free slot found via Synqronize (${memberNames.join(", ")})`,
                          slot,
                        });
                        return `
                          <div class="flex items-center justify-between gap-2 rounded-md border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-2 text-[12px]">
                            <div class="min-w-0">
                              <span class="font-mono-code font-semibold text-[#141413]">${WEEKDAY_SHORT[slot.day]}</span>
                              <span class="font-mono-code ml-1.5 text-[#5c5b57]">${escapeHtml(slot.start)}–${escapeHtml(slot.end)}</span>
                              <span class="font-mono-code ml-1 text-[#75736d]">(${hrs}h)</span>
                            </div>
                            <a
                              href="${escapeHtml(meetUrl)}"
                              target="_blank"
                              rel="noopener noreferrer"
                              class="shrink-0 rounded border border-[#e8e6e1] bg-white px-2 py-0.5 text-[12px] font-medium text-[#141413] hover:border-[#d6d3cb]"
                            >
                              Book 1h ↗
                            </a>
                          </div>
                        `;
                      })
                      .join("")}
                  </div>
                `;
              })()}
            </section>

            <!-- 3. Quick Links -->
            <section class="space-y-2.5 rounded-xl border border-[#e8e6e1] bg-white p-4 ${activeMobileWorkspaceTab === "team" ? "block" : "hidden xl:block"}">
              <h2 class="font-mono-code text-[12px] font-semibold tracking-wider text-[#52514d]">QUICK LINKS</h2>
              <div class="divide-y divide-[#e8e6e1]/70">${quickLinksHtml}</div>
              <form id="inline-link-form" class="space-y-1.5 pt-2">
                <input name="label" required maxlength="80" placeholder="Label (e.g. GitHub Repo)" class="w-full rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                <div class="flex gap-1.5">
                  <input name="url" type="url" required placeholder="https://..." class="min-w-0 flex-1 rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1.5 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                  <button type="submit" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[12px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">Pin</button>
                </div>
              </form>
            </section>
          </aside>
        </section>
      </div>
    `;

    // Wire task form
    const inlineTaskForm = document.getElementById("inline-task-form") as HTMLFormElement | null;
    inlineTaskForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(inlineTaskForm);
      const title = String(fd.get("title") ?? "").trim();
      const assignee = String(fd.get("assignee") ?? "").trim() || "Unassigned";
      const estimatedHours = Number(fd.get("estimatedHours") ?? 2);
      if (!title) return;
      const submitBtn = inlineTaskForm.querySelector<HTMLButtonElement>("button[type='submit']");
      setButtonBusy(submitBtn, true, "Adding…");

      try {
        const created = await createSprintTasks(assignment.id, [
          { title, assignee, estimatedHours, priority: "MEDIUM" },
        ]);
        assignment.sprintTasks = [...(assignment.sprintTasks ?? []), ...created];
        saveCachedCourses(window.localStorage, courses);
        realtime.notifyTasksUpdated();
        showToast("Sprint task added");
        renderProjectWorkspace();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to add task", "error");
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });

    // Wire rubric form
    const rubricForm = document.getElementById("inline-rubric-form") as HTMLFormElement | null;
    rubricForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(rubricForm);
      const text = String(fd.get("text") ?? "").trim();
      if (!text) return;
      const nextItems: RubricItemNode[] = [
        ...(assignment.rubricItems ?? []),
        { id: `r-${Date.now().toString(36)}`, text, checked: false },
      ];
      assignment.rubricItems = nextItems;
      saveCachedCourses(window.localStorage, courses);
      renderProjectWorkspace();
      try {
        await updateAssignment(assignment.id, { rubricItems: nextItems });
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to save deliverable", "error");
      }
    });

    // Wire quick link form
    const linkForm = document.getElementById("inline-link-form") as HTMLFormElement | null;
    linkForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(linkForm);
      const label = String(fd.get("label") ?? "").trim();
      const url = String(fd.get("url") ?? "").trim();
      if (!label || !url) return;
      const nextLinks: QuickLinkNode[] = [
        ...(assignment.quickLinks ?? []),
        { id: `l-${Date.now().toString(36)}`, label, url },
      ];
      assignment.quickLinks = nextLinks;
      saveCachedCourses(window.localStorage, courses);
      renderProjectWorkspace();
      try {
        await updateAssignment(assignment.id, { quickLinks: nextLinks });
        showToast("Link pinned");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to pin link", "error");
      }
    });

    // Wire workspace re-parse file input
    const reparseInput = document.getElementById("workspace-reparse-file") as HTMLInputElement | null;
    reparseInput?.addEventListener("change", async () => {
      const file = reparseInput.files?.[0];
      if (!file) return;
      showToast("Reading & parsing brief…");
      try {
        const extracted = await extractBriefFileClient(file);
        const parsed = await parseAssignmentBrief(
          {
            text: extracted.extractedText || undefined,
            fileBase64: extracted.fileBase64,
            mimeType: extracted.mimeType,
            fileName: extracted.fileName,
            teamMembers: assigneeChoices,
          },
          buildByokRequestHeaders(byokConfig)
        );
        const nextRubric: RubricItemNode[] = [
          ...(assignment.rubricItems ?? []),
          ...parsed.requirements.map((req, idx) => ({
            id: `r-${Date.now().toString(36)}-${idx}`,
            text: req,
            checked: false,
          })),
        ];
        await updateAssignment(assignment.id, { rubricItems: nextRubric });
        if (parsed.tasks.length > 0) {
          await createSprintTasks(
            assignment.id,
            parsed.tasks.map((t) => ({
              title: t.title,
              assignee: t.assignee,
              estimatedHours: t.estimatedHours,
              priority: t.priority,
            }))
          );
        }
        await refreshCourses();
        showToast(`Added ${parsed.tasks.length} task(s) & ${parsed.requirements.length} deliverable(s)`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to parse brief", "error");
      }
    });

    // Wire Live Report Auditor form
    const reportAuditForm = document.getElementById("report-audit-form") as HTMLFormElement | null;
    reportAuditForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(reportAuditForm);
      const reportUrl = String(fd.get("reportUrl") ?? "").trim();
      if (!reportUrl) {
        showToast("Paste a public Google Docs, Word Online, or GitHub URL first.", "error");
        return;
      }

      const submitBtn = reportAuditForm.querySelector<HTMLButtonElement>("button[type='submit']");
      setButtonBusy(submitBtn, true, "Scanning…");

      try {
        persistLinkedReportUrl(assignment, reportUrl);
        await runReportScan(assignment, { reportUrl });
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });

    // Wire Live Report file upload fallback (.docx / .txt / .md)
    const reportAuditFileEl = document.getElementById("report-audit-file") as HTMLInputElement | null;
    reportAuditFileEl?.addEventListener("change", async () => {
      const file = reportAuditFileEl.files?.[0];
      if (!file) return;
      showToast(`Scanning ${file.name}…`);
      try {
        const { fileBase64, fileName } = await readFileAsBase64(file);
        await runReportScan(assignment, { fileBase64, fileName });
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to read report file", "error");
      }
    });
  }

  async function syncUserTimetable(): Promise<void> {
    try {
      const res = await fetchUserTimetable();
      if (res.timetable && Object.keys(res.timetable).length > 0) {
        userTimetable = sanitizeTimetable(res.timetable);
        saveCachedTimetable(window.localStorage, userTimetable);
        if (activeView === "schedule") renderScheduleView();
      }
    } catch {
      // keep cached timetable offline
    }
  }

  async function persistUserTimetable(next: UserTimetable, toastMsg?: string): Promise<void> {
    userTimetable = sanitizeTimetable(next);
    saveCachedTimetable(window.localStorage, userTimetable);
    if (activeView === "schedule") renderScheduleView();
    if (toastMsg) showToast(toastMsg);
    try {
      await saveUserTimetable(userTimetable as unknown as Record<string, unknown>);
    } catch {
      // saved locally; will sync when online
    }
  }

  function renderScheduleView(): void {
    const manageMembersBtn = document.getElementById("manage-members-btn");
    manageMembersBtn?.classList.add("hidden");
    manageMembersBtn?.classList.remove("inline-flex");

    const conflictSummary = detectAssignmentConflicts(courses);
    const conflictCount = conflictSummary.conflicts.length;
    const todayStr = toLocalDateStr(new Date());
    const userName = currentUser?.name ?? "";

    const scheduleResult = autoScheduleUserTasks({
      courses,
      userName,
      timetable: userTimetable,
      today: todayStr,
    });

    const tabItems: Array<{ key: "plan" | "timetable" | "deadlines"; label: string }> = [
      { key: "plan", label: "My Weekly Plan" },
      { key: "timetable", label: "My Timetable" },
      {
        key: "deadlines",
        label: conflictCount > 0 ? `Deadlines · ${conflictCount}` : "Deadlines",
      },
    ];

    const segTabsHtml = `
      <div class="inline-flex items-center gap-0.5 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-0.5">
        ${tabItems
          .map(
            (t) => `
          <button
            type="button"
            data-action="switch-schedule-tab"
            data-tab="${t.key}"
            class="rounded-md px-3 py-1 text-[13px] transition-colors ${
              activeScheduleTab === t.key
                ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
                : "font-medium text-[#5c5b57] hover:text-[#141413]"
            }"
          >
            ${escapeHtml(t.label)}
          </button>
        `
          )
          .join("")}
      </div>
    `;

    centerHeaderEl!.innerHTML = `
      <div class="flex min-w-0 items-center gap-4">
        <span class="text-[15px] font-semibold text-[#141413]">Schedule</span>
        <div class="hidden md:block">${segTabsHtml}</div>
      </div>
    `;

    if (centerHeaderExtraEl) {
      if (activeScheduleTab === "plan") {
        centerHeaderExtraEl.innerHTML = `
          <button type="button" data-action="schedule-export-plan-ics" class="hidden rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] sm:inline-flex">
            Export Plan (.ics)
          </button>
          <button type="button" data-action="schedule-reschedule" class="rounded-md bg-[#141413] px-3 py-1.5 text-[13px] font-medium text-white hover:bg-[#2f2e2b]">
            ↻ Re-schedule
          </button>
        `;
      } else if (activeScheduleTab === "timetable") {
        centerHeaderExtraEl.innerHTML = `
          <label class="cursor-pointer rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">
            <span>Upload Screenshot / PDF / .ics</span>
            <input id="timetable-ics-file" type="file" accept="image/*,.pdf,.docx,.ics,.txt,text/calendar" class="hidden" />
          </label>
          <button type="button" data-action="schedule-load-sample-timetable" class="hidden rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] sm:inline-flex">
            Load Sample Timetable
          </button>
        `;
      } else {
        centerHeaderExtraEl.innerHTML = `
          <a href="/api/calendar/export.ics" download="synqronize-schedule.ics" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">
            Export Full Semester (.ics)
          </a>
        `;
      }
    }

    const mobileTabsBar = `
      <div class="mb-4 md:hidden">
        <div class="grid grid-cols-3 gap-1 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-1">
          ${tabItems
            .map(
              (t) => `
            <button
              type="button"
              data-action="switch-schedule-tab"
              data-tab="${t.key}"
              class="rounded-md px-2 py-1.5 text-center text-[12px] ${
                activeScheduleTab === t.key
                  ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
                  : "font-medium text-[#5c5b57]"
              }"
            >
              ${escapeHtml(t.label.replace("My ", ""))}
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `;

    // =========================================================================
    // TAB 1: MY WEEKLY PLAN (Desktop 7-day grid + Mobile day pill timeline)
    // =========================================================================
    if (activeScheduleTab === "plan") {
      const courseCodes = Array.from(new Set(courses.map((c) => c.code)));
      const courseColorMap = buildMemberColorMap(courseCodes);

      const weekDates = Array.from({ length: 7 }, (_, i) => addDaysStr(scheduleWeekStart, i));
      const weekStartObj = parseLocalDateStr(weekDates[0]);
      const weekEndObj = parseLocalDateStr(weekDates[6]);
      const weekLabel = `${weekStartObj.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${weekEndObj.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

      // Map due counts per YYYY-MM-DD
      const dueCountByDate = new Map<string, number>();
      for (const c of courses) {
        for (const t of c.topics) {
          for (const a of t.assignments) {
            if (a.dueAt && a.status !== "DONE") {
              const ds = toLocalDateStr(new Date(a.dueAt));
              dueCountByDate.set(ds, (dueCountByDate.get(ds) ?? 0) + 1);
            }
          }
        }
      }

      // Keep mobileSelectedDate within visible week
      if (!weekDates.includes(mobileSelectedDate)) {
        mobileSelectedDate = weekDates.includes(todayStr) ? todayStr : weekDates[0];
      }

      const startHour = Math.max(6, Math.floor(timeToMinutes(userTimetable.studyWindow.start) / 60));
      const endHour = Math.min(23, Math.ceil(timeToMinutes(userTimetable.studyWindow.end) / 60));
      const totalHoursSpan = Math.max(8, endHour - startHour);
      const pxPerHour = 44;
      const gridHeightPx = totalHoursSpan * pxPerHour;

      const hourLinesHtml = Array.from({ length: totalHoursSpan }, (_, idx) => {
        const h = startHour + idx;
        if (idx % 2 !== 0) return "";
        const top = idx * pxPerHour;
        return `
          <div class="pointer-events-none absolute inset-x-0 flex items-start" style="top:${top}px">
            <span class="font-mono-code w-[62px] shrink-0 pr-2 pt-1 text-right text-[12px] text-[#75736d]">${String(h).padStart(2, "0")}:00</span>
            <div class="flex-1 ${idx > 0 ? "border-t border-[#e8e6e1]/80" : ""}"></div>
          </div>
        `;
      }).join("");

      const desktopColsHtml = weekDates
        .map((dateStr, dayIdx) => {
          const dayClasses = userTimetable.classes.filter((c) => c.day === dayIdx);
          const daySessions = scheduleResult.sessions.filter((s) => s.date === dateStr);

          const classBlocksHtml = dayClasses
            .map((cls) => {
              const sMin = timeToMinutes(cls.start);
              const eMin = timeToMinutes(cls.end);
              const top = Math.max(0, ((sMin - startHour * 60) / 60) * pxPerHour);
              const height = Math.max(36, ((eMin - sMin) / 60) * pxPerHour - 4);
              return `
                <div
                  class="absolute inset-x-1.5 overflow-hidden rounded-md border border-[#e8e6e1] bg-[#f1f0ec] px-2 py-1.5"
                  style="top:${top + 2}px;height:${height}px"
                  title="${escapeHtml(`${cls.start}–${cls.end} · ${cls.name}`)}"
                >
                  <div class="font-mono-code text-[11px] font-medium text-[#75736d]">${escapeHtml(cls.start)}–${escapeHtml(cls.end)}</div>
                  <div class="truncate text-[12px] font-semibold text-[#5c5b57]">${escapeHtml(cls.name)}</div>
                  ${height >= 64 ? `<div class="font-mono-code text-[11px] text-[#75736d]">Fixed Class</div>` : ""}
                </div>
              `;
            })
            .join("");

          const sessionBlocksHtml = daySessions
            .map((sess) => {
              const mc = getMemberColor(courseColorMap, sess.courseCode);
              const top = Math.max(0, ((sess.startMin - startHour * 60) / 60) * pxPerHour);
              const height = Math.max(40, (sess.durationMin / 60) * pxPerHour - 4);
              return `
                <button
                  type="button"
                  data-action="select-assignment"
                  data-id="${escapeHtml(sess.assignmentId)}"
                  class="absolute inset-x-1.5 overflow-hidden rounded-md px-2 py-1.5 text-left transition-opacity hover:opacity-90"
                  style="top:${top + 2}px;height:${height}px;background:${mc.bg};border:1px solid ${mc.border};border-left:3px solid ${mc.solid}"
                  title="${escapeHtml(`${sess.start}–${sess.end} · ${sess.taskTitle} (${sess.courseCode})`)}"
                >
                  <div class="font-mono-code text-[11px] font-medium" style="color:${mc.fg}">${escapeHtml(sess.start)}–${escapeHtml(sess.end)}</div>
                  <div class="truncate text-[12px] font-semibold text-[#141413]">${escapeHtml(sess.taskTitle)}</div>
                  ${height >= 64 ? `<div class="font-mono-code truncate text-[11px]" style="color:${mc.fg}">${escapeHtml(sess.courseCode)}</div>` : ""}
                </button>
              `;
            })
            .join("");

          return `
            <div class="relative border-l border-[#e8e6e1]" style="height:${gridHeightPx}px">
              ${classBlocksHtml}
              ${sessionBlocksHtml}
            </div>
          `;
        })
        .join("");

      const desktopDayHeadersHtml = weekDates
        .map((dateStr, idx) => {
          const dNum = parseLocalDateStr(dateStr).getDate();
          const isToday = dateStr === todayStr;
          const dueCnt = dueCountByDate.get(dateStr) ?? 0;
          return `
            <div class="flex items-center justify-between gap-1 border-l border-[#e8e6e1] px-2.5 py-2.5">
              <span class="font-mono-code flex items-center gap-1.5 text-[12px] ${isToday ? "font-semibold text-[#141413]" : "font-medium text-[#5c5b57]"}">
                ${isToday ? `<span class="h-2 w-2 rounded-full bg-[#141413]"></span>` : ""}
                <span>${WEEKDAY_SHORT[idx]} ${dNum}</span>
              </span>
              ${
                dueCnt > 0
                  ? `<span class="font-mono-code rounded-full border border-[#f3d0d0] bg-[#fcecec] px-1.5 py-0.5 text-[11px] font-medium text-[#9e2a2b]">${dueCnt} Due</span>`
                  : ""
              }
            </div>
          `;
        })
        .join("");

      // Mobile 7-day pill strip + selected day agenda
      const mobilePillsHtml = weekDates
        .map((dateStr, idx) => {
          const dNum = parseLocalDateStr(dateStr).getDate();
          const selected = dateStr === mobileSelectedDate;
          const daySess = scheduleResult.sessions.filter((s) => s.date === dateStr);
          const dueCnt = dueCountByDate.get(dateStr) ?? 0;
          const dotColor =
            dueCnt > 0
              ? "#9e2a2b"
              : daySess.length > 0
                ? getMemberColor(courseColorMap, daySess[0].courseCode).solid
                : "#d6d3cb";
          return `
            <button
              type="button"
              data-action="schedule-select-mobile-day"
              data-date="${dateStr}"
              class="flex flex-col items-center gap-1 rounded-lg border py-2 text-center ${
                selected
                  ? "border-[#141413] bg-[#141413] text-white"
                  : "border-[#e8e6e1] bg-[#f7f6f3] text-[#141413]"
              }"
            >
              <span class="font-mono-code text-[11px] ${selected ? "text-[#d6d3cb]" : "text-[#75736d]"}">${WEEKDAY_SHORT[idx][0]}</span>
              <span class="text-[14px] font-semibold">${dNum}</span>
              <span class="h-1.5 w-1.5 rounded-full" style="background:${selected ? "#ffffff" : dotColor}"></span>
            </button>
          `;
        })
        .join("");

      const selDayIdx = weekDates.indexOf(mobileSelectedDate);
      const selDateObj = parseLocalDateStr(mobileSelectedDate);
      const selDayLabel = `${WEEKDAY_FULL[selDayIdx >= 0 ? selDayIdx : 0]}, ${selDateObj.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
      const selClasses = userTimetable.classes
        .filter((c) => c.day === selDayIdx)
        .map((c) => ({
          kind: "class" as const,
          startMin: timeToMinutes(c.start),
          endMin: timeToMinutes(c.end),
          start: c.start,
          end: c.end,
          title: c.name,
          sub: c.venue ?? "Fixed Class",
        }));
      const selSessions = scheduleResult.sessions
        .filter((s) => s.date === mobileSelectedDate)
        .map((s) => ({
          kind: "session" as const,
          startMin: s.startMin,
          endMin: s.endMin,
          start: s.start,
          end: s.end,
          title: s.taskTitle,
          sub: `${s.assignmentTitle} · Tap to open →`,
          courseCode: s.courseCode,
          assignmentId: s.assignmentId,
        }));
      const selFree = computeDayFreeBlocks({
        date: mobileSelectedDate,
        timetable: userTimetable,
        today: mobileSelectedDate,
        nowTime: userTimetable.studyWindow.start,
        reserved: selSessions.map((s) => ({
          date: mobileSelectedDate,
          startMin: s.startMin,
          endMin: s.endMin,
        })),
      }).map((f) => ({
        kind: "free" as const,
        startMin: f.startMin,
        endMin: f.endMin,
        start: f.start,
        end: f.end,
        hours: Math.round((f.durationMin / 60) * 10) / 10,
      }));

      const mobileAgendaItems = [...selClasses, ...selSessions, ...selFree].sort(
        (a, b) => a.startMin - b.startMin
      );
      const mobileAgendaHtml =
        mobileAgendaItems.length === 0
          ? `<div class="rounded-lg border border-dashed border-[#e8e6e1] bg-[#f7f6f3] p-6 text-center text-[13px] text-[#75736d]">No classes or tasks scheduled on this day.</div>`
          : mobileAgendaItems
              .map((item) => {
                if (item.kind === "free") {
                  return `
                    <div class="flex items-center justify-between rounded-lg border border-dashed border-[#d6d3cb] bg-white px-3.5 py-2.5 font-mono-code text-[12px] text-[#75736d]">
                      <span>${escapeHtml(item.start)} – ${escapeHtml(item.end)}</span>
                      <span>${item.hours}h free window</span>
                    </div>
                  `;
                }
                if (item.kind === "class") {
                  return `
                    <div class="space-y-1 rounded-lg border border-[#e8e6e1] bg-[#f1f0ec] px-3.5 py-3">
                      <div class="flex items-center justify-between font-mono-code text-[12px] text-[#75736d]">
                        <span>${escapeHtml(item.start)} – ${escapeHtml(item.end)}</span>
                        <span>Fixed Class</span>
                      </div>
                      <div class="text-[14px] font-semibold text-[#5c5b57]">${escapeHtml(item.title)}</div>
                      <div class="text-[13px] text-[#75736d]">${escapeHtml(item.sub)}</div>
                    </div>
                  `;
                }
                const mc = getMemberColor(courseColorMap, item.courseCode);
                return `
                  <button
                    type="button"
                    data-action="select-assignment"
                    data-id="${escapeHtml(item.assignmentId)}"
                    class="block w-full space-y-1 rounded-lg px-3.5 py-3 text-left"
                    style="background:${mc.bg};border:1px solid ${mc.border};border-left:4px solid ${mc.solid}"
                  >
                    <div class="flex items-center justify-between font-mono-code text-[12px] font-medium" style="color:${mc.fg}">
                      <span>${escapeHtml(item.start)} – ${escapeHtml(item.end)}</span>
                      <span>${escapeHtml(item.courseCode)} · Auto</span>
                    </div>
                    <div class="text-[14px] font-semibold text-[#141413]">${escapeHtml(item.title)}</div>
                    <div class="text-[13px] text-[#5c5b57]">${escapeHtml(item.sub)}</div>
                  </button>
                `;
              })
              .join("");

      const legendHtml = courseCodes
        .slice(0, 5)
        .map((code) => {
          const mc = getMemberColor(courseColorMap, code);
          return `
            <span class="inline-flex items-center gap-1.5 text-[12px] text-[#5c5b57]">
              <span class="h-2.5 w-2.5 rounded-xs" style="background:${mc.solid}"></span>
              <span>${escapeHtml(code)}</span>
            </span>
          `;
        })
        .join("");

      const statusBadgeHtml =
        scheduleResult.unscheduledTasks.length > 0
          ? `<span class="font-mono-code rounded-full border border-[#efe0b8] bg-[#fbf4e2] px-3 py-1 text-[12px] font-medium text-[#8a5a00]">${scheduleResult.totalUnscheduledHours}h couldn't fit — raise daily cap</span>`
          : scheduleResult.totalScheduledHours > 0
            ? `<span class="font-mono-code rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-3 py-1 text-[12px] font-medium text-[#245b35]">All ${scheduleResult.totalScheduledHours}h fit before deadlines ✓</span>`
            : `<button type="button" data-action="switch-schedule-tab" data-tab="timetable" class="font-mono-code rounded-full border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-1 text-[12px] font-medium text-[#5c5b57] hover:text-[#141413]">Add your weekly classes in My Timetable →</button>`;

      centerBodyEl!.innerHTML = `
        <div class="mx-auto max-w-[1120px] space-y-5 px-5 py-6 sm:px-9 sm:py-7">
          ${mobileTabsBar}

          <!-- Editorial Header -->
          <div class="flex flex-wrap items-end justify-between gap-4 border-b border-[#e8e6e1] pb-4">
            <div class="space-y-1">
              <h1 class="font-display text-[28px] leading-tight text-[#141413] sm:text-[30px]">My Weekly Plan</h1>
              <p class="text-[13px] text-[#5c5b57]">Your assigned sprint tasks auto-placed into free gaps around your weekly classes.</p>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <span class="font-mono-code text-[12px] text-[#5c5b57]">${scheduleResult.totalScheduledHours}h scheduled · Cap ${userTimetable.maxHoursPerDay}h/day</span>
              <div class="inline-flex items-center gap-2 rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1.5">
                <button type="button" data-action="schedule-prev-week" aria-label="Previous week" class="px-1 text-[13px] text-[#5c5b57] hover:text-[#141413]">←</button>
                <button type="button" data-action="schedule-today-week" class="font-mono-code text-[12px] font-medium text-[#141413] hover:underline">${escapeHtml(weekLabel)}</button>
                <button type="button" data-action="schedule-next-week" aria-label="Next week" class="px-1 text-[13px] text-[#5c5b57] hover:text-[#141413]">→</button>
              </div>
            </div>
          </div>

          <!-- Desktop 7-Day Time-Block Grid -->
          <div class="hidden overflow-hidden rounded-lg border border-[#e8e6e1] bg-white lg:block">
            <div class="grid grid-cols-[62px_repeat(7,minmax(0,1fr))] border-b border-[#e8e6e1] bg-[#f7f6f3]">
              <div class="font-mono-code flex items-center justify-center text-[11px] font-medium text-[#75736d]">TIME</div>
              ${desktopDayHeadersHtml}
            </div>
            <div class="relative">
              ${hourLinesHtml}
              <div class="grid grid-cols-[62px_repeat(7,minmax(0,1fr))]">
                <div style="height:${gridHeightPx}px"></div>
                ${desktopColsHtml}
              </div>
            </div>
          </div>

          <!-- Mobile 7-Day Pill Strip + Vertical Day Timeline -->
          <div class="space-y-4 lg:hidden">
            <div class="grid grid-cols-7 gap-1.5">${mobilePillsHtml}</div>
            <div class="flex items-center justify-between border-b border-[#e8e6e1] pb-2">
              <span class="text-[15px] font-semibold text-[#141413]">${escapeHtml(selDayLabel)}</span>
              <span class="font-mono-code text-[12px] text-[#5c5b57]">${selSessions.length} task${selSessions.length === 1 ? "" : "s"} · ${selClasses.length} class${selClasses.length === 1 ? "" : "es"}</span>
            </div>
            <div class="space-y-2.5">${mobileAgendaHtml}</div>
          </div>

          <!-- Bottom Legend & Capacity Status -->
          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div class="flex flex-wrap items-center gap-4">
              <span class="inline-flex items-center gap-1.5 text-[12px] text-[#5c5b57]">
                <span class="h-2.5 w-2.5 rounded-xs bg-[#d6d3cb]"></span>
                <span>Fixed Class</span>
              </span>
              ${legendHtml}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" data-action="schedule-export-plan-ics" class="rounded-md border border-[#e8e6e1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#141413] sm:hidden">
                Export Plan (.ics)
              </button>
              ${statusBadgeHtml}
            </div>
          </div>
        </div>
      `;
      return;
    }

    // =========================================================================
    // TAB 2: MY TIMETABLE & FREE WINDOWS
    // =========================================================================
    if (activeScheduleTab === "timetable") {
      const sortedClasses = [...userTimetable.classes].sort((a, b) =>
        a.day === b.day ? a.start.localeCompare(b.start) : a.day - b.day
      );

      const classesListHtml =
        sortedClasses.length === 0
          ? `<div class="rounded-lg border border-dashed border-[#d6d3cb] bg-[#f7f6f3] p-6 text-center text-[13px] text-[#5c5b57]">
              <p class="font-medium text-[#141413]">No weekly classes added yet</p>
              <p class="mt-1">Add your recurring lectures below, import a university .ics file, or load a sample timetable.</p>
              <button type="button" data-action="schedule-load-sample-timetable" class="mt-3 rounded-md border border-[#e8e6e1] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb]">
                Load Sample Timetable
              </button>
            </div>`
          : sortedClasses
              .map(
                (cls) => `
              <div class="flex items-center justify-between gap-3 border-b border-[#e8e6e1] py-3.5">
                <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                  <div class="font-mono-code w-36 shrink-0 text-[12px]">
                    <span class="font-semibold text-[#141413]">${WEEKDAY_SHORT[cls.day]}</span>
                    <span class="ml-2 text-[#5c5b57]">${escapeHtml(cls.start)}–${escapeHtml(cls.end)}</span>
                  </div>
                  <span class="min-w-0 truncate text-[14px] font-medium text-[#141413]">${escapeHtml(cls.name)}</span>
                </div>
                <div class="flex shrink-0 items-center gap-3">
                  ${cls.venue ? `<span class="font-mono-code hidden text-[12px] text-[#75736d] sm:inline">${escapeHtml(cls.venue)}</span>` : ""}
                  <button type="button" data-action="schedule-delete-class" data-class-id="${escapeHtml(cls.id)}" aria-label="Remove class" class="inline-flex h-8 w-8 items-center justify-center rounded-md text-[18px] text-[#75736d] hover:bg-[#fcecec] hover:text-[#9e2a2b]">×</button>
                </div>
              </div>
            `
              )
              .join("");

      const spareHours = Math.max(
        0,
        Math.round((scheduleResult.weeklyFreeHours - scheduleResult.totalScheduledHours) * 10) / 10
      );
      const usedPct =
        scheduleResult.weeklyFreeHours > 0
          ? Math.min(100, Math.round((scheduleResult.totalScheduledHours / scheduleResult.weeklyFreeHours) * 100))
          : 0;

      centerBodyEl!.innerHTML = `
        <div class="mx-auto max-w-[1120px] space-y-6 px-5 py-6 sm:px-9 sm:py-8">
          ${mobileTabsBar}

          <div class="border-b border-[#e8e6e1] pb-4">
            <h1 class="font-display text-[28px] leading-tight text-[#141413] sm:text-[30px]">My Weekly Timetable</h1>
            <p class="mt-1 text-[14px] text-[#5c5b57]">Drop a timetable screenshot, PDF, DOCX, .ics file, or paste from your uni portal. Synqronize extracts your classes and schedules tasks around them.</p>
          </div>

          <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
            <!-- Left 68%: Universal Extractor + Fixed Weekly Classes + Manual Add -->
            <div class="min-w-0 space-y-6">
              <!-- Universal Timetable Extractor (Screenshot / PDF / DOCX / .ics / Portal Paste) -->
              <form id="timetable-extract-form" class="overflow-hidden rounded-lg border border-[#e8e6e1] bg-white">
                <div class="p-4">
                  <label class="brief-dropzone block cursor-pointer rounded-md p-4 text-center">
                    <span class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">SCREENSHOT · PDF · DOCX · .ICS · PORTAL PASTE</span>
                    <span class="mt-1 block text-[14px] font-semibold text-[#141413]">Drop your timetable screenshot or file here, or click to browse</span>
                    <span class="mt-0.5 block text-[12px] text-[#5c5b57]">Supports English &amp; BM timetables (Isnin–Ahad) · You can also paste an image with Ctrl+V</span>
                    <input id="timetable-extract-file" type="file" accept="image/*,.pdf,.docx,.ics,.txt,text/calendar" class="mx-auto mt-2.5 block w-full max-w-xs text-[12px] text-[#5c5b57] file:mr-2.5 file:rounded-md file:border file:border-[#e8e6e1] file:bg-white file:px-2.5 file:py-1 file:text-[12px] file:font-medium file:text-[#141413]" />
                  </label>
                </div>
                <div class="border-t border-[#e8e6e1]">
                  <textarea
                    id="timetable-extract-text"
                    name="timetableText"
                    rows="2"
                    placeholder="Or paste your university portal timetable text here (e.g. BIIT 1301 | Monday | 09:00 - 11:00 | Lab 2)…"
                    class="block w-full resize-none bg-white px-4 py-3 text-[13px] text-[#141413] placeholder-[#75736d] focus:outline-none"
                  ></textarea>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8e6e1] bg-[#fbfbfa] px-4 py-2.5">
                  <span class="font-mono-code text-[12px] text-[#75736d]">AI vision for screenshots · instant local parser for .ics &amp; text</span>
                  <button type="submit" class="rounded-md bg-[#141413] px-4 py-1.5 text-[13px] font-medium text-white hover:bg-[#2f2e2b]">
                    Extract Classes →
                  </button>
                </div>
                <div id="timetable-extract-progress" class="hidden"></div>
              </form>

              <div>
                <div class="flex items-center justify-between border-b border-[#e8e6e1] pb-2.5 font-mono-code text-[12px]">
                  <span class="font-semibold tracking-wider text-[#75736d]">FIXED WEEKLY CLASSES · ${sortedClasses.length}</span>
                  <span class="text-[#5c5b57]">${scheduleResult.weeklyBlockedHours}h / week blocked</span>
                </div>
                <div>${classesListHtml}</div>
              </div>

              <form id="timetable-add-class-form" class="space-y-3 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-5">
                <h2 class="text-[14px] font-semibold text-[#141413]">Add Weekly Class or Busy Block</h2>
                <div class="flex flex-wrap gap-2">
                  <select name="day" class="font-mono-code rounded-md border border-[#e8e6e1] bg-white px-2.5 py-2 text-[12px] text-[#141413] focus:border-[#141413] focus:outline-none">
                    ${WEEKDAY_SHORT.map((d, i) => `<option value="${i}">${d}</option>`).join("")}
                  </select>
                  <input name="start" type="time" value="09:00" required class="font-mono-code rounded-md border border-[#e8e6e1] bg-white px-2.5 py-2 text-[12px] text-[#141413] focus:border-[#141413] focus:outline-none" />
                  <input name="end" type="time" value="11:00" required class="font-mono-code rounded-md border border-[#e8e6e1] bg-white px-2.5 py-2 text-[12px] text-[#141413] focus:border-[#141413] focus:outline-none" />
                  <input name="name" required maxlength="100" placeholder="Class or commitment name…" class="min-w-[160px] flex-1 rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                  <input name="venue" maxlength="60" placeholder="Room (optional)" class="w-32 rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] placeholder-[#75736d] focus:border-[#141413] focus:outline-none" />
                  <button type="submit" class="rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#2f2e2b]">+ Add</button>
                </div>
              </form>
            </div>

            <!-- Right 32% Inspector: Study Window & Capacity -->
            <aside class="min-w-0 space-y-5 lg:border-l lg:border-[#e8e6e1] lg:pl-7">
              <div class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">STUDY WINDOW &amp; RULES</div>

              <div class="grid grid-cols-2 gap-3">
                <label class="block text-[13px]">
                  <span class="font-medium text-[#5c5b57]">Start Hour</span>
                  <input id="timetable-win-start" type="time" value="${escapeHtml(userTimetable.studyWindow.start)}" class="font-mono-code mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
                </label>
                <label class="block text-[13px]">
                  <span class="font-medium text-[#5c5b57]">End Hour</span>
                  <input id="timetable-win-end" type="time" value="${escapeHtml(userTimetable.studyWindow.end)}" class="font-mono-code mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
                </label>
              </div>

              <div class="space-y-2">
                <div class="text-[13px] font-medium text-[#5c5b57]">Daily Study Cap</div>
                <div class="grid grid-cols-4 gap-1 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-1">
                  ${[2, 3, 4, 6]
                    .map(
                      (h) => `
                    <button type="button" data-action="schedule-set-cap" data-hours="${h}" class="font-mono-code rounded-md py-1.5 text-[12px] ${
                      userTimetable.maxHoursPerDay === h
                        ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
                        : "font-medium text-[#5c5b57] hover:text-[#141413]"
                    }">${h}h</button>
                  `
                    )
                    .join("")}
                </div>
              </div>

              <div class="space-y-2">
                <div class="text-[13px] font-medium text-[#5c5b57]">Break Between Sessions</div>
                <div class="grid grid-cols-4 gap-1 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-1">
                  ${[0, 10, 15, 30]
                    .map(
                      (m) => `
                    <button type="button" data-action="schedule-set-break" data-minutes="${m}" class="font-mono-code rounded-md py-1.5 text-[12px] ${
                      userTimetable.breakMinutes === m
                        ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
                        : "font-medium text-[#5c5b57] hover:text-[#141413]"
                    }">${m}m</button>
                  `
                    )
                    .join("")}
                </div>
              </div>

              <div class="space-y-2.5 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-4">
                <div class="font-mono-code text-[12px] font-semibold tracking-wider text-[#75736d]">WEEKLY FREE CAPACITY</div>
                <div class="text-[18px] font-semibold text-[#141413]">${scheduleResult.weeklyFreeHours}h free this week</div>
                <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#e8e6e1]">
                  <div class="h-full rounded-full bg-[#245b35]" style="width:${usedPct}%"></div>
                </div>
                <div class="font-mono-code text-[12px] text-[#245b35]">${scheduleResult.totalScheduledHours}h assigned · ${spareHours}h spare buffer</div>
              </div>
            </aside>
          </div>
        </div>
      `;

      // Wire timetable forms & inputs
      document.getElementById("timetable-add-class-form")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const form = e.currentTarget as HTMLFormElement;
        const fd = new FormData(form);
        const day = Number(fd.get("day") ?? 0) as WeekdayIndex;
        const start = String(fd.get("start") ?? "").trim();
        const end = String(fd.get("end") ?? "").trim();
        const name = String(fd.get("name") ?? "").trim();
        const venue = String(fd.get("venue") ?? "").trim() || undefined;
        if (!name || !start || !end || timeToMinutes(end) <= timeToMinutes(start)) {
          showToast("End time must be after start time.", "error");
          return;
        }
        const next: UserTimetable = {
          ...userTimetable,
          classes: [
            ...userTimetable.classes,
            { id: `cls-${Date.now().toString(36)}`, day, start, end, name, venue },
          ],
        };
        void persistUserTimetable(next, "Class added to timetable");
      });

      const wireWindowChange = () => {
        const startEl = document.getElementById("timetable-win-start") as HTMLInputElement | null;
        const endEl = document.getElementById("timetable-win-end") as HTMLInputElement | null;
        if (!startEl?.value || !endEl?.value) return;
        if (timeToMinutes(endEl.value) <= timeToMinutes(startEl.value)) {
          showToast("Study window end must be after start.", "error");
          return;
        }
        void persistUserTimetable({
          ...userTimetable,
          studyWindow: { start: startEl.value, end: endEl.value },
        });
      };
      document.getElementById("timetable-win-start")?.addEventListener("change", wireWindowChange);
      document.getElementById("timetable-win-end")?.addEventListener("change", wireWindowChange);

      const mergeExtractedClasses = (
        extracted: Array<{
          id: string;
          day: WeekdayIndex;
          start: string;
          end: string;
          name: string;
          venue?: string;
        }>,
        modeLabel: string,
        warning?: string
      ) => {
        if (extracted.length === 0) {
          showToast(
            warning || "No weekly classes detected. Try a clearer screenshot or paste the text.",
            "error"
          );
          return;
        }
        const existingKeys = new Set(
          userTimetable.classes.map(
            (c) => `${c.day}|${c.start}|${c.end}|${c.name.toLowerCase()}`
          )
        );
        const fresh = extracted.filter(
          (c) => !existingKeys.has(`${c.day}|${c.start}|${c.end}|${c.name.toLowerCase()}`)
        );
        const addedCount = fresh.length;
        void persistUserTimetable(
          { ...userTimetable, classes: [...userTimetable.classes, ...fresh] },
          addedCount > 0
            ? `Extracted ${addedCount} class slot(s) (${modeLabel})`
            : `All ${extracted.length} extracted class(es) are already in your timetable`
        );
        if (warning) {
          showToast(warning, "error");
        }
      };

      const runTimetableFileOrTextExtract = async (
        file?: File | null,
        pastedText?: string,
        submitBtn?: HTMLButtonElement | null
      ) => {
        if (!file && !pastedText?.trim()) {
          showToast("Drop a timetable screenshot/file or paste timetable text first.", "error");
          return;
        }
        setButtonBusy(submitBtn, true, file ? "Extracting…" : "Parsing…");
        const loader = startProgressiveLoader(
          "timetable-extract-progress",
          file
            ? [
                "Reading & optimizing timetable file…",
                "Detecting days, class times & venues…",
                "Mapping free study windows around classes…",
              ]
            : [
                "Parsing timetable text…",
                "Detecting days, class times & venues…",
                "Mapping free study windows around classes…",
              ],
          2600
        );
        try {
          if (file && (file.name.toLowerCase().endsWith(".ics") || file.type === "text/calendar")) {
            const raw = await file.text();
            const parsed = parseTimetableIcs(raw);
            mergeExtractedClasses(parsed, ".ics");
            return;
          }

          let text = pastedText?.trim() || "";
          let fileBase64: string | undefined;
          let mimeType: string | undefined;
          let fileName = file?.name;

          if (file) {
            const pre = await extractBriefFileClient(file);
            if (pre.extractedText) {
              text = [text, pre.extractedText].filter(Boolean).join("\n\n");
            }
            fileBase64 = pre.fileBase64;
            mimeType = pre.mimeType;
            fileName = pre.fileName;
          }

          const res = await parseTimetableApi(
            { text: text || undefined, fileBase64, mimeType, fileName },
            buildByokRequestHeaders(byokConfig)
          );
          mergeExtractedClasses(
            res.classes,
            res.mode === "ai" ? "AI" : "Smart Parser",
            res.warning
          );
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Failed to extract timetable", "error");
        } finally {
          loader.stop();
          setButtonBusy(submitBtn, false);
        }
      };

      const extractForm = document.getElementById("timetable-extract-form") as HTMLFormElement | null;
      extractForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fileEl = document.getElementById("timetable-extract-file") as HTMLInputElement | null;
        const textEl = document.getElementById("timetable-extract-text") as HTMLTextAreaElement | null;
        const submitBtn = extractForm.querySelector<HTMLButtonElement>("button[type='submit']");
        await runTimetableFileOrTextExtract(fileEl?.files?.[0], textEl?.value, submitBtn);
      });

      // Allow Ctrl+V / Cmd+V screenshot paste directly into the extractor form
      extractForm?.addEventListener("paste", async (e: ClipboardEvent) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        for (const item of Array.from(items)) {
          if (item.type.startsWith("image/")) {
            const imgFile = item.getAsFile();
            if (imgFile) {
              e.preventDefault();
              showToast("Extracting timetable from pasted screenshot…");
              const submitBtn = extractForm.querySelector<HTMLButtonElement>("button[type='submit']");
              await runTimetableFileOrTextExtract(imgFile, undefined, submitBtn);
              return;
            }
          }
        }
      });

      const icsInput = document.getElementById("timetable-ics-file") as HTMLInputElement | null;
      icsInput?.addEventListener("change", async () => {
        const file = icsInput.files?.[0];
        if (!file) return;
        showToast(`Extracting ${file.name}…`);
        await runTimetableFileOrTextExtract(file);
      });

      return;
    }

    // =========================================================================
    // TAB 3: DEADLINES & CONFLICTS (Existing Conflict Radar)
    // =========================================================================
    const upcoming = courses
      .flatMap((course) =>
        course.topics.flatMap((t) =>
          t.assignments
            .filter((a) => a.dueAt)
            .map((a) => ({ course, assignment: a }))
        )
      )
      .sort((a, b) => new Date(a.assignment.dueAt!).getTime() - new Date(b.assignment.dueAt!).getTime());

    const conflictBanner =
      conflictCount > 0
        ? `
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#f3d0d0] bg-[#fcecec] px-5 py-4">
            <div>
              <h2 class="text-[14px] font-semibold text-[#9e2a2b]">${conflictCount} Deadline Collision${conflictCount === 1 ? "" : "s"} Detected</h2>
              <p class="mt-0.5 text-[13px] text-[#5c5b57]">Multiple assignments fall within 2 hours of each other. Consider shifting one due date.</p>
            </div>
            <span class="font-mono-code rounded-full border border-[#f3d0d0] bg-white px-3 py-0.5 text-[12px] font-medium text-[#9e2a2b]">Action Recommended</span>
          </div>
        `
        : `
          <div class="rounded-lg border border-[#d2e5d5] bg-[#edf5ee] px-5 py-4 text-[13px] font-medium text-[#245b35]">
            All scheduled deadlines are conflict-free.
          </div>
        `;

    const cardsHtml =
      upcoming.length === 0
        ? `<div class="rounded-lg border border-dashed border-[#e8e6e1] bg-[#f7f6f3] p-8 text-center text-[13px] text-[#75736d]">No scheduled deadlines yet. Add a due date to any project to track collisions here.</div>`
        : upcoming
            .map(({ course, assignment }) => {
              const hasConflict = conflictSummary.conflictingIds.has(assignment.id);
              const gcalUrl = buildGoogleCalendarUrl(assignment, course.code);
              const tasks = assignment.sprintTasks ?? [];
              const done = tasks.filter((t) => t.completed).length;
              const dObj = new Date(assignment.dueAt!);
              const dateLabel = dObj
                .toLocaleDateString(undefined, { month: "short", day: "numeric" })
                .toUpperCase();
              const timeLabel = dObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

              return `
                <div class="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e6e1] py-5">
                  <div class="flex min-w-0 items-center gap-5">
                    <div class="font-mono-code w-18 shrink-0">
                      <div class="text-[13px] font-semibold ${hasConflict ? "text-[#9e2a2b]" : "text-[#141413]"}">${escapeHtml(dateLabel)}</div>
                      <div class="text-[12px] text-[#75736d]">${escapeHtml(timeLabel)}</div>
                    </div>
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-mono-code text-[12px] font-medium text-[#5c5b57]">${escapeHtml(course.code)}</span>
                        <span class="text-[15px] font-semibold text-[#141413]">${escapeHtml(assignment.title)}</span>
                        ${hasConflict ? `<span class="font-mono-code rounded-full border border-[#f3d0d0] bg-[#fcecec] px-2.5 py-0.5 text-[12px] font-medium text-[#9e2a2b]">Overlap</span>` : ""}
                      </div>
                      <p class="font-mono-code text-[12px] text-[#75736d]">
                        ${done} / ${tasks.length} tasks · Weight ${assignment.weightPct}%
                      </p>
                    </div>
                  </div>
                  <div class="flex shrink-0 items-center gap-2">
                    ${
                      hasConflict
                        ? `<button type="button" data-action="resolve-conflict" data-id="${escapeHtml(assignment.id)}" class="rounded-md border border-[#f3d0d0] bg-[#fcecec] px-3 py-1.5 text-[13px] font-medium text-[#9e2a2b] hover:bg-white">Shift -24h</button>`
                        : ""
                    }
                    <button type="button" data-action="select-assignment" data-id="${escapeHtml(assignment.id)}" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">
                      Open
                    </button>
                    ${
                      gcalUrl
                        ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">GCal ↗</a>`
                        : ""
                    }
                  </div>
                </div>
              `;
            })
            .join("");

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-[860px] space-y-7 px-5 py-6 sm:px-10 sm:py-9">
        ${mobileTabsBar}
        <div class="space-y-1.5">
          <h1 class="font-display text-[32px] leading-tight text-[#141413]">Upcoming Deadlines</h1>
          <p class="text-[14px] text-[#5c5b57]">Automatic collision detection across all your group projects.</p>
        </div>
        ${conflictBanner}
        <div>
          <div class="font-mono-code border-b border-[#e8e6e1] pb-3 text-[12px] font-semibold tracking-wider text-[#75736d]">UPCOMING DEADLINES · ${upcoming.length} PROJECTS</div>
          ${cardsHtml}
        </div>
      </div>
    `;
  }

  function renderSettingsPage(): void {
    const manageMembersBtn = document.getElementById("manage-members-btn");
    manageMembersBtn?.classList.add("hidden");
    manageMembersBtn?.classList.remove("inline-flex");
    if (centerHeaderExtraEl) centerHeaderExtraEl.innerHTML = "";

    centerHeaderEl!.innerHTML = `
      <span class="font-mono-code font-medium text-[#75736d]">SYNQRONIZE</span>
      <span class="text-[#d6d3cb]">/</span>
      <span class="font-semibold text-[#141413]">Settings</span>
    `;

    const selectedOpt =
      BYOK_PROVIDER_OPTIONS.find((p) => p.id === byokConfig.provider) ??
      BYOK_PROVIDER_OPTIONS[0];
    const savedKeyMeta = serverByokKeys.find((k) => k.provider === selectedOpt.id);
    const activeModel =
      byokConfig.model || savedKeyMeta?.model || selectedOpt.defaultModel;
    const isPresetModel = selectedOpt.models.some((m) => m.id === activeModel);

    const providerPillsHtml = BYOK_PROVIDER_OPTIONS.map((p) => {
      const active = p.id === byokConfig.provider;
      const hasSaved = serverByokKeys.some((k) => k.provider === p.id);
      return `
        <button
          type="button"
          data-action="select-byok-provider"
          data-provider="${p.id}"
          class="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-[13px] transition-colors ${
            active
              ? "border border-[#e8e6e1] bg-white font-semibold text-[#141413]"
              : "font-medium text-[#5c5b57] hover:text-[#141413]"
          }"
        >
          ${hasSaved ? `<span class="h-2 w-2 rounded-full bg-[#245b35]" title="Encrypted key saved"></span>` : ""}
          <span>${escapeHtml(p.shortLabel)}</span>
        </button>
      `;
    }).join("");

    const providerOptionsHtml = BYOK_PROVIDER_OPTIONS.map(
      (p) =>
        `<option value="${p.id}" ${byokConfig.provider === p.id ? "selected" : ""}>${escapeHtml(p.label)}</option>`
    ).join("");

    const modelOptionsHtml = [
      ...selectedOpt.models.map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${activeModel === m.id ? "selected" : ""}>${escapeHtml(m.label)}</option>`
      ),
      `<option value="__custom__" ${!isPresetModel ? "selected" : ""}>Custom model ID…</option>`,
    ].join("");

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-[760px] space-y-7 px-6 py-9 sm:px-10">
        <div class="flex flex-wrap items-end justify-between gap-3 border-b border-[#e8e6e1] pb-5">
          <div class="space-y-1">
            <h1 class="font-display text-[32px] leading-tight text-[#141413]">Settings</h1>
            <p class="text-[14px] text-[#5c5b57]">Manage your account, encrypted BYOK AI provider keys, and offline cache.</p>
          </div>
          <button
            type="button"
            data-action="nav-home"
            class="rounded-md border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] font-medium text-[#5c5b57] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] hover:text-[#141413]"
          >
            ← Back to Home
          </button>
        </div>

        <section class="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8e6e1] pb-6">
          <div class="flex min-w-0 items-center gap-3.5">
            ${renderAvatarCircle({
              name: currentUser?.name ?? "Signed In",
              initials: currentUser?.avatarInitials ?? "SY",
              avatarUrl: currentUser?.avatarUrl,
              sizeClass: "h-11 w-11",
              textClass: "text-[15px]",
              bgHex: "#2563eb",
            })}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="truncate text-[15px] font-semibold text-[#141413]">${escapeHtml(currentUser?.name ?? "Signed In")}</h2>
                <span class="font-mono-code rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2.5 py-0.5 text-[12px] font-medium text-[#245b35]">Neon Auth</span>
              </div>
              <p class="font-mono-code mt-0.5 truncate text-[12px] text-[#75736d]">${escapeHtml(currentUser?.email ?? "")}</p>
            </div>
          </div>
          <button
            type="button"
            data-action="sign-out"
            class="rounded-md border border-[#f3d0d0] bg-[#fcecec] px-3.5 py-2 text-[13px] font-medium text-[#9e2a2b] hover:bg-white"
          >
            Sign Out
          </button>
        </section>

        <form id="settings-byok-form" class="space-y-4 border-b border-[#e8e6e1] pb-6">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-[16px] font-semibold text-[#141413]">Bring Your Own Key (BYOK) AI</h2>
            <span id="byok-status-badge" class="font-mono-code rounded-full border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-0.5 text-[12px] font-medium text-[#5c5b57]">${escapeHtml(formatByokBadge(byokConfig))}</span>
          </div>

          <div class="flex flex-wrap gap-1 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-1">${providerPillsHtml}</div>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="block text-[13px]">
              <span class="font-medium text-[#5c5b57]">Provider</span>
              <select id="settings-byok-provider" name="provider" class="mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none">
                ${providerOptionsHtml}
              </select>
            </label>
            <label class="block text-[13px]">
              <span class="font-medium text-[#5c5b57]">Model</span>
              <select id="settings-byok-model" name="model" class="mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none">
                ${modelOptionsHtml}
              </select>
            </label>
          </div>

          <label id="settings-byok-custom-model-wrap" class="${isPresetModel ? "hidden " : ""}block text-[13px]">
            <span class="font-medium text-[#5c5b57]">Custom Model ID</span>
            <input id="settings-byok-custom-model" name="customModel" type="text" value="${escapeHtml(isPresetModel ? "" : activeModel)}" placeholder="e.g. ${escapeHtml(selectedOpt.defaultModel)}" class="font-mono-code mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
          </label>

          <label class="block text-[13px]">
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-[#5c5b57]">API Key (${escapeHtml(selectedOpt.label)})</span>
              ${
                savedKeyMeta
                  ? `<span class="font-mono-code rounded-full border border-[#d2e5d5] bg-[#edf5ee] px-2.5 py-0.5 text-[12px] font-medium text-[#245b35]">Saved · ${escapeHtml(savedKeyMeta.maskedKey)}</span>`
                  : `<span class="font-mono-code text-[12px] text-[#75736d]">AES-256-GCM encrypted at rest</span>`
              }
            </div>
            <input id="byok-key-input" name="apiKey" type="password" value="" placeholder="${savedKeyMeta ? `Leave blank to keep ${savedKeyMeta.maskedKey}, or paste new key…` : escapeHtml(selectedOpt.placeholder)}" class="font-mono-code mt-1.5 w-full rounded-md border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
          </label>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div class="flex items-center gap-3">
              <button type="button" data-action="settings-byok-ping" class="rounded-md border border-[#e8e6e1] bg-white px-3.5 py-2 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]">
                Test Connection
              </button>
              <span id="byok-ping-status" class="hidden font-mono-code text-[12px]"></span>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" data-action="settings-byok-revoke" class="rounded-md border border-[#f3d0d0] bg-[#fcecec] px-3.5 py-2 text-[13px] font-medium text-[#9e2a2b] hover:bg-white">
                Revoke Key
              </button>
              <button type="submit" class="rounded-md bg-[#141413] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#2f2e2b]">
                Save Config
              </button>
            </div>
          </div>
        </form>

        <section class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 class="text-[15px] font-semibold text-[#141413]">Offline Workspace Cache</h2>
            <p class="mt-0.5 text-[13px] text-[#5c5b57]">Keep courses and deadlines accessible when campus Wi-Fi drops.</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              id="settings-pwa-install-btn"
              type="button"
              class="${deferredInstallPrompt ? "" : "hidden "}rounded-md border border-[#e8e6e1] bg-white px-3.5 py-2 text-[13px] font-medium text-[#141413] hover:border-[#d6d3cb] hover:bg-[#f7f6f3]"
            >
              Install App
            </button>
            <button
              type="button"
              data-action="clear-local-cache"
              class="rounded-md border border-[#e8e6e1] bg-white px-3.5 py-2 text-[13px] font-medium text-[#5c5b57] hover:border-[#d6d3cb] hover:bg-[#f7f6f3] hover:text-[#141413]"
            >
              Clear Cache
            </button>
          </div>
        </section>
      </div>
    `;

    const providerSelect = document.getElementById("settings-byok-provider") as HTMLSelectElement | null;
    providerSelect?.addEventListener("change", () => {
      const nextProv = providerSelect.value as ByokProvider;
      const nextMeta = serverByokKeys.find((k) => k.provider === nextProv);
      const nextOpt = BYOK_PROVIDER_OPTIONS.find((p) => p.id === nextProv);
      byokConfig = {
        ...byokConfig,
        provider: nextProv,
        model: nextMeta?.model ?? nextOpt?.defaultModel,
        serverHasKey: Boolean(nextMeta),
      };
      saveByokConfig(window.localStorage, byokConfig);
      renderSettingsPage();
    });

    const modelSelect = document.getElementById("settings-byok-model") as HTMLSelectElement | null;
    const customWrap = document.getElementById("settings-byok-custom-model-wrap");
    modelSelect?.addEventListener("change", () => {
      const isCustom = modelSelect.value === "__custom__";
      customWrap?.classList.toggle("hidden", !isCustom);
      if (!isCustom) {
        byokConfig = { ...byokConfig, model: modelSelect.value };
        saveByokConfig(window.localStorage, byokConfig);
      }
    });

    const settingsByokForm = document.getElementById("settings-byok-form") as HTMLFormElement | null;
    settingsByokForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(settingsByokForm);
      const provider = String(fd.get("provider") ?? "google") as ByokProvider;
      const rawModelSel = String(fd.get("model") ?? "");
      const customModel = String(fd.get("customModel") ?? "").trim();
      const resolvedOpt = BYOK_PROVIDER_OPTIONS.find((p) => p.id === provider);
      const model =
        rawModelSel === "__custom__"
          ? customModel || resolvedOpt?.defaultModel
          : rawModelSel || resolvedOpt?.defaultModel;
      const apiKey = String(fd.get("apiKey") ?? "").trim();
      const submitBtn = settingsByokForm.querySelector<HTMLButtonElement>("button[type='submit']");
      setButtonBusy(submitBtn, true, "Saving…");

      try {
        await saveServerByokKey(byokConfig.userId, { provider, apiKey, model });
        const serverKeys = await listByokKeys(byokConfig.userId);
        serverByokKeys = serverKeys.keys;
        byokConfig = {
          ...byokConfig,
          provider,
          model,
          storageMode: "server",
          browserApiKey: "",
          serverHasKey: serverByokKeys.some((k) => k.provider === provider),
        };
        saveByokConfig(window.localStorage, byokConfig);
        showToast(
          apiKey
            ? `Saved encrypted ${resolvedOpt?.shortLabel ?? provider} key`
            : `Updated ${resolvedOpt?.shortLabel ?? provider} model`
        );
        renderSettingsPage();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to save key", "error");
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });

    document.getElementById("settings-pwa-install-btn")?.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      await deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      renderSettingsPage();
    });
  }

  function renderMainCanvas(): void {
    if (
      activeView !== "workspace" ||
      (reportAutoSyncAssignmentId && reportAutoSyncAssignmentId !== state.selectedAssignmentId)
    ) {
      stopReportAutoSync();
    }
    renderNavHighlights();
    renderPresence();

    if (isInitialLoading && courses.length === 0) {
      centerHeaderEl!.innerHTML = `<div class="skeleton-bar h-4 w-48"></div>`;
      centerBodyEl!.innerHTML = `
        <div class="mx-auto max-w-4xl space-y-5 p-6" aria-busy="true">
          <div class="skeleton-bar h-40 w-full"></div>
          <div class="grid gap-3 sm:grid-cols-3">
            <div class="skeleton-bar h-28 w-full"></div>
            <div class="skeleton-bar h-28 w-full"></div>
            <div class="skeleton-bar h-28 w-full"></div>
          </div>
        </div>
      `;
      return;
    }

    if (activeView === "home") {
      renderHomeView();
    } else if (activeView === "studio") {
      renderStudioView();
    } else if (activeView === "schedule") {
      renderScheduleView();
    } else if (activeView === "settings") {
      renderSettingsPage();
    } else {
      renderProjectWorkspace();
    }
  }

  function renderAll(): void {
    applyResponsiveLayout();
    renderHierarchyTree();
    renderMainCanvas();
    realtime.joinRoom(activeView === "workspace" ? state.selectedAssignmentId : null);
  }

  function closeModal(): void {
    activeModal = null;
    modalBackdropEl?.classList.add("hidden");
    modalBackdropEl?.classList.remove("flex");
    modalErrorEl?.classList.add("hidden");
    if (activeView === "home") {
      const sel = document.getElementById("home-course-select") as HTMLSelectElement | null;
      if (sel && sel.value === "__new__" && courses.length > 0) {
        sel.value = courses[0].id;
      }
    }
  }

  function openModal(mode: ModalMode): void {
    if (!modalBackdropEl || !modalTitleEl || !modalFieldsEl || !modalSubmitEl) return;
    activeModal = mode;
    modalErrorEl?.classList.add("hidden");
    modalSubmitEl.className =
      "rounded-lg bg-[#141413] px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-[#2f2e2b]";

    if (mode.kind === "create-course") {
      modalTitleEl.textContent = "New Course";
      modalSubmitEl.textContent = "Create Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Course Code</span>
          <input name="code" required maxlength="32" placeholder="CSCI 3302" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Course Title</span>
          <input name="title" required maxlength="120" placeholder="Distributed Systems" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "edit-course") {
      modalTitleEl.textContent = "Edit Course";
      modalSubmitEl.textContent = "Save Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Course Code</span>
          <input name="code" required maxlength="32" value="${escapeHtml(mode.course.code)}" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Course Title</span>
          <input name="title" required maxlength="120" value="${escapeHtml(mode.course.title)}" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "create-assignment") {
      modalTitleEl.textContent = "New Blank Project";
      modalSubmitEl.textContent = "Create Project";
      modalFieldsEl.innerHTML = `
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Project / Assignment Title</span>
          <input name="title" required autofocus maxlength="160" placeholder="Raft Consensus Lab" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-[13px]">
            <span class="font-medium text-[#5c5b57]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="20" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
          </label>
          <label class="block text-[13px]">
            <span class="font-medium text-[#5c5b57]">Due Date</span>
            <input name="dueAt" type="datetime-local" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
          </label>
        </div>
      `;
    } else if (mode.kind === "edit-assignment") {
      modalTitleEl.textContent = "Edit Project Details";
      modalSubmitEl.textContent = "Save Changes";
      modalFieldsEl.innerHTML = `
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Title</span>
          <input name="title" required maxlength="160" value="${escapeHtml(mode.assignment.title)}" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-[13px]">
            <span class="font-medium text-[#5c5b57]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="${mode.assignment.weightPct}" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
          </label>
          <label class="block text-[13px]">
            <span class="font-medium text-[#5c5b57]">Status</span>
            <select name="status" class="mt-1 w-full rounded-lg border border-[#e8e6e1] bg-white px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none">
              <option value="TODO" ${mode.assignment.status === "TODO" ? "selected" : ""}>TODO</option>
              <option value="IN_PROGRESS" ${mode.assignment.status === "IN_PROGRESS" ? "selected" : ""}>IN_PROGRESS</option>
              <option value="DONE" ${mode.assignment.status === "DONE" ? "selected" : ""}>DONE</option>
            </select>
          </label>
        </div>
        <label class="block text-[13px]">
          <span class="font-medium text-[#5c5b57]">Due Date</span>
          <input name="dueAt" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(mode.assignment.dueAt))}" class="mt-1 w-full rounded-lg border border-[#e8e6e1] px-3 py-2 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "manage-members") {
      modalTitleEl.textContent = `Team · ${mode.course.code} ${mode.course.title}`;
      modalSubmitEl.classList.add("hidden");
      renderManageMembersModalBody(mode.course);
    } else if (mode.kind === "confirm-delete") {
      modalTitleEl.textContent = `Delete ${mode.entityType === "course" ? "Course" : "Project"}`;
      modalSubmitEl.textContent = "Delete";
      modalSubmitEl.className =
        "rounded-lg bg-[#9e2a2b] px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-[#9f1239]";
      modalFieldsEl.innerHTML = `
        <p class="text-[13px] text-[#5c5b57]">
          Are you sure you want to delete <strong class="text-[#141413]">${escapeHtml(mode.label)}</strong>?
          ${mode.entityType === "course" ? "This will also remove all projects inside it." : ""}
        </p>
      `;
    }

    modalBackdropEl.classList.remove("hidden");
    modalBackdropEl.classList.add("flex");
  }

  function renderManageMembersModalBody(course: CourseNode): void {
    if (!modalFieldsEl) return;
    const isOwner = course.role !== "MEMBER";
    const membersHtml =
      currentMembers.length === 0
        ? `<p class="text-[13px] text-[#75736d]">Loading members…</p>`
        : currentMembers
            .map((m) => {
              const isSelf = currentUser?.id === m.userId;
              const canRemove = (isOwner && m.role !== "OWNER") || (isSelf && m.role !== "OWNER");
              return `
                <div class="flex items-center justify-between gap-2 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] px-3 py-2 text-[13px]">
                  <div class="flex min-w-0 items-center gap-2.5">
                    ${renderAvatarCircle({
                      name: m.name,
                      initials: m.avatarInitials,
                      avatarUrl: m.avatarUrl,
                      sizeClass: "h-8 w-8",
                      textClass: "text-[12px]",
                      bgHex: "#141413",
                    })}
                    <div class="min-w-0">
                      <div class="truncate font-semibold text-[#141413]">${escapeHtml(m.name)}${isSelf ? " (You)" : ""}</div>
                      <div class="truncate text-[12px] text-[#75736d]">${escapeHtml(m.email)}</div>
                    </div>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <span class="rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                      m.role === "OWNER" ? "bg-[#f1f0ec] text-[#141413]" : "border border-[#e8e6e1] bg-white text-[#5c5b57]"
                    }">${m.role}</span>
                    ${
                      canRemove
                        ? `<button type="button" data-action="remove-course-member" data-course-id="${escapeHtml(course.id)}" data-user-id="${escapeHtml(m.userId)}" class="rounded px-1.5 py-0.5 text-[12px] font-medium text-[#9e2a2b] hover:bg-[#fcecec]">${isSelf ? "Leave" : "Remove"}</button>`
                        : ""
                    }
                  </div>
                </div>
              `;
            })
            .join("");

    const emailInvites = currentInvites.filter((i) => Boolean(i.email));
    const invitesHtml =
      emailInvites.length > 0
        ? `
          <div class="space-y-1.5 pt-2">
            <div class="text-[12px] font-semibold tracking-wider text-[#75736d]">PENDING EMAIL INVITES</div>
            ${emailInvites
              .map(
                (inv) => `
                <div class="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[#d6d3cb] px-3 py-1.5 text-[13px]">
                  <span class="truncate text-[#5c5b57]">${escapeHtml(inv.email ?? "")}</span>
                  <div class="flex items-center gap-2">
                    <span class="rounded bg-[#fbf4e2] px-1.5 py-0.5 text-[12px] font-medium text-[#8a5a00]">Pending</span>
                    ${
                      isOwner
                        ? `<button type="button" data-action="revoke-course-invite" data-course-id="${escapeHtml(course.id)}" data-invite-id="${escapeHtml(inv.id)}" class="text-[12px] text-[#75736d] hover:text-[#9e2a2b]">Revoke</button>`
                        : ""
                    }
                  </div>
                </div>
              `
              )
              .join("")}
          </div>
        `
        : "";

    modalFieldsEl.innerHTML = `
      ${
        isOwner
          ? `
        <div class="space-y-2 rounded-lg border border-[#e8e6e1] bg-[#f7f6f3] p-3">
          <div class="flex items-center gap-2">
            <input id="invite-email-input" type="email" placeholder="teammate@university.edu" class="flex-1 rounded-lg border border-[#e8e6e1] bg-white px-3 py-1.5 text-[13px] text-[#141413] focus:border-[#141413] focus:outline-none" />
            <button type="button" data-action="add-member-email" data-course-id="${escapeHtml(course.id)}" class="rounded-lg bg-[#141413] px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-[#2f2e2b]">
              Add
            </button>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1">
            <span class="text-[12px] text-[#75736d]">Or share an invite link with teammates:</span>
            <button type="button" id="copy-invite-link-btn" data-action="copy-invite-link" data-course-id="${escapeHtml(course.id)}" class="rounded-lg border border-[#d6d3cb] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#141413] hover:bg-[#f1f0ec]">
              Copy Invite Link
            </button>
          </div>
        </div>
      `
          : `<p class="text-[12px] text-[#75736d]">Only the course owner can invite or remove other teammates.</p>`
      }
      <div class="space-y-1.5">
        <div class="text-[12px] font-semibold tracking-wider text-[#75736d]">MEMBERS (${currentMembers.length})</div>
        <div class="max-h-56 space-y-1.5 overflow-y-auto">${membersHtml}</div>
      </div>
      ${invitesHtml}
    `;
  }

  async function openManageMembersForCourse(course: CourseNode): Promise<void> {
    currentMembers = course.members ?? [];
    currentInvites = [];
    openModal({ kind: "manage-members", course });
    try {
      const data = await fetchCourseMembers(course.id);
      currentMembers = data.members;
      currentInvites = data.invites;
      course.members = data.members;
      if (activeModal?.kind === "manage-members" && activeModal.course.id === course.id) {
        renderManageMembersModalBody(course);
      }
    } catch (err) {
      if (modalErrorEl) {
        modalErrorEl.textContent = err instanceof Error ? err.message : "Failed to load members";
        modalErrorEl.classList.remove("hidden");
      }
    }
  }

  async function seedSampleWorkspace(triggerBtn?: HTMLButtonElement | null): Promise<void> {
    setButtonBusy(triggerBtn, true, "Loading…");
    try {
      const seeded = await seedSampleWorkspaceApi();
      courses = seeded.courses;
      isInitialLoading = false;
      saveCachedCourses(window.localStorage, courses);
      const firstTopic = seeded.topic ?? seeded.course.topics?.[0];
      const firstAssignment = seeded.primaryAssignment ?? firstTopic?.assignments?.[0];
      activeView = "workspace";
      persistState({
        ...state,
        selectedAssignmentId: firstAssignment?.id ?? null,
        expandedCourseIds: [seeded.course.id],
        expandedTopicIds: firstTopic ? [firstTopic.id] : [],
      });
      showToast("Sample course loaded");
      renderAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to seed workspace", "error");
    } finally {
      setButtonBusy(triggerBtn, false);
    }
  }

  async function refreshCourses(): Promise<void> {
    try {
      const result = await fetchCourses();
      courses = result.courses;
      isInitialLoading = false;
      saveCachedCourses(window.localStorage, courses);
      persistState(reconcileSelection(courses, state));
      offlineBannerEl?.classList.toggle("hidden", !result.fromCache && !isOffline);
      renderAll();
    } catch (err) {
      isInitialLoading = false;
      showToast(err instanceof Error ? err.message : "Unable to load courses", "error");
      renderAll();
    }
  }

  async function refreshHealth(): Promise<void> {
    if (!healthPillEl) return;
    if (!navigator.onLine) {
      isOffline = true;
      healthPillEl.textContent = "Offline";
      offlineBannerEl?.classList.remove("hidden");
      return;
    }

    try {
      const data = await fetchHealth();
      isOffline = false;
      healthPillEl.textContent = data.status === "ok" ? "Live" : "Degraded";
      offlineBannerEl?.classList.add("hidden");
    } catch {
      isOffline = true;
      healthPillEl.textContent = "Offline";
      offlineBannerEl?.classList.remove("hidden");
    }
  }

  modalCloseEl?.addEventListener("click", closeModal);
  modalCancelEl?.addEventListener("click", closeModal);

  modalFormEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeModal || !modalFormEl) return;
    const fd = new FormData(modalFormEl);
    setButtonBusy(modalSubmitEl, true, "Working…");

    try {
      if (activeModal.kind === "create-course") {
        const created = await createCourse({
          code: String(fd.get("code") ?? "").trim(),
          title: String(fd.get("title") ?? "").trim(),
        });
        persistState({
          ...state,
          expandedCourseIds: state.expandedCourseIds.includes(created.id)
            ? state.expandedCourseIds
            : [...state.expandedCourseIds, created.id],
        });
        showToast("Course created");
      } else if (activeModal.kind === "edit-course") {
        await updateCourse(activeModal.course.id, {
          code: String(fd.get("code") ?? "").trim(),
          title: String(fd.get("title") ?? "").trim(),
        });
        showToast("Course updated");
      } else if (activeModal.kind === "create-assignment") {
        const targetCourseId = activeModal.courseId;
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        const created = await createCourseAssignment(targetCourseId, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct: Number(fd.get("weightPct") ?? 20),
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
        });
        activeView = "workspace";
        persistState({
          ...state,
          selectedAssignmentId: created.id,
          expandedCourseIds: state.expandedCourseIds.includes(targetCourseId)
            ? state.expandedCourseIds
            : [...state.expandedCourseIds, targetCourseId],
          activeMobilePane: "workspace",
        });
        showToast("Project created");
      } else if (activeModal.kind === "edit-assignment") {
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        await updateAssignment(activeModal.assignment.id, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct: Number(fd.get("weightPct") ?? 0),
          status: String(fd.get("status") ?? "TODO") as AssignmentStatus,
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
        });
        showToast("Project updated");
      } else if (activeModal.kind === "confirm-delete") {
        const snapshot = structuredClone(courses);
        const delId = activeModal.id;
        const entityType = activeModal.entityType;
        if (entityType === "course") {
          courses = courses.filter((c) => c.id !== delId);
        } else {
          courses = courses.map((c) => ({
            ...c,
            topics: c.topics.map((t) => ({
              ...t,
              assignments: t.assignments.filter((a) => a.id !== delId),
            })),
          }));
        }
        saveCachedCourses(window.localStorage, courses);
        persistState(reconcileSelection(courses, state));
        closeModal();
        renderAll();
        showToast("Deleted");

        try {
          if (entityType === "course") await deleteCourse(delId);
          else await deleteAssignment(delId);
        } catch (err) {
          courses = snapshot;
          saveCachedCourses(window.localStorage, courses);
          persistState(reconcileSelection(courses, state));
          renderAll();
          showToast(err instanceof Error ? err.message : "Delete failed", "error");
        }
        return;
      }

      closeModal();
      await refreshCourses();
    } catch (err) {
      if (modalErrorEl) {
        modalErrorEl.textContent = err instanceof Error ? err.message : "Operation failed";
        modalErrorEl.classList.remove("hidden");
      }
    } finally {
      setButtonBusy(modalSubmitEl, false);
    }
  });

  document.addEventListener("change", (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target instanceof HTMLSelectElement && target.dataset.action === "studio-reassign-task") {
      const idx = Number(target.dataset.index);
      if (studioDraft && studioDraft.parsed.tasks[idx]) {
        studioDraft.parsed.tasks[idx].assignee = target.value;
        const loads: Record<string, number> = {};
        for (const m of studioDraft.teamMembers) loads[m] = 0;
        for (const t of studioDraft.parsed.tasks) {
          loads[t.assignee] = Math.round(((loads[t.assignee] ?? 0) + t.estimatedHours) * 10) / 10;
        }
        studioDraft.parsed.memberLoads = loads;
        renderStudioView();
      }
    } else if (target instanceof HTMLSelectElement && target.dataset.action === "reassign-task") {
      const taskId = target.dataset.taskId;
      const selected = findSelectedContext();
      const task = selected?.assignment.sprintTasks?.find((t) => t.id === taskId);
      if (selected && task) {
        const prev = task.assignee;
        task.assignee = target.value;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateSprintTask(taskId!, { assignee: target.value })
          .then(() => {
            realtime.notifyTasksUpdated();
          })
          .catch((err) => {
            task.assignee = prev;
            saveCachedCourses(window.localStorage, courses);
            renderProjectWorkspace();
            showToast(err instanceof Error ? err.message : "Failed to reassign task", "error");
          });
      }
    }
  });

  document.addEventListener("click", (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    if (action === "nav-home") {
      activeView = "home";
      persistState({ ...state, activeMobilePane: "workspace" });
      renderAll();
    } else if (action === "nav-schedule") {
      activeView = "schedule";
      persistState({ ...state, activeMobilePane: "workspace" });
      renderAll();
    } else if (action === "switch-schedule-tab" && target.dataset.tab) {
      const nextTab = target.dataset.tab as "plan" | "timetable" | "deadlines";
      activeScheduleTab = nextTab;
      renderScheduleView();
    } else if (action === "schedule-prev-week") {
      scheduleWeekStart = addDaysStr(scheduleWeekStart, -7);
      renderScheduleView();
    } else if (action === "schedule-next-week") {
      scheduleWeekStart = addDaysStr(scheduleWeekStart, 7);
      renderScheduleView();
    } else if (action === "schedule-today-week") {
      const today = toLocalDateStr(new Date());
      scheduleWeekStart = getMondayOfWeek(today);
      mobileSelectedDate = today;
      renderScheduleView();
    } else if (action === "schedule-select-mobile-day" && target.dataset.date) {
      mobileSelectedDate = target.dataset.date;
      renderScheduleView();
    } else if (action === "schedule-reschedule") {
      renderScheduleView();
      showToast("Weekly study plan refreshed around your free slots");
    } else if (action === "schedule-export-plan-ics") {
      const plan = autoScheduleUserTasks({
        courses,
        userName: currentUser?.name ?? "",
        timetable: userTimetable,
      });
      if (plan.sessions.length === 0) {
        showToast("No scheduled study sessions to export yet.", "error");
      } else {
        const ics = buildScheduledPlanIcs(plan.sessions);
        const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "synqronize-weekly-plan.ics";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast(`Exported ${plan.sessions.length} study session(s) to .ics`);
      }
    } else if (action === "schedule-load-sample-timetable") {
      void persistUserTimetable(
        { ...userTimetable, classes: [...SAMPLE_UNI_CLASSES] },
        "Loaded sample university timetable"
      );
    } else if (action === "schedule-delete-class" && target.dataset.classId) {
      const cid = target.dataset.classId;
      void persistUserTimetable(
        { ...userTimetable, classes: userTimetable.classes.filter((c) => c.id !== cid) },
        "Removed class from timetable"
      );
    } else if (action === "schedule-set-cap" && target.dataset.hours) {
      const hrs = Number(target.dataset.hours);
      if (Number.isFinite(hrs)) {
        void persistUserTimetable({ ...userTimetable, maxHoursPerDay: hrs });
      }
    } else if (action === "schedule-set-break" && target.dataset.minutes) {
      const mins = Number(target.dataset.minutes);
      if (Number.isFinite(mins)) {
        void persistUserTimetable({ ...userTimetable, breakMinutes: mins });
      }
    } else if (action === "open-settings") {
      activeView = activeView === "settings" ? "home" : "settings";
      persistState({ ...state, activeMobilePane: "workspace" });
      renderAll();
      if (activeView === "settings") {
        void syncServerByokKeys();
      }
    } else if (action === "new-course") {
      openModal({ kind: "create-course" });
    } else if (action === "edit-course") {
      const course = courses.find((c) => c.id === target.dataset.id);
      if (course) openModal({ kind: "edit-course", course });
    } else if (action === "delete-course" && target.dataset.id) {
      openModal({
        kind: "confirm-delete",
        entityType: "course",
        id: target.dataset.id,
        label: target.dataset.label ?? "Course",
      });
    } else if (action === "new-blank-project") {
      const sel = document.getElementById("home-course-select") as HTMLSelectElement | null;
      const cId = sel?.value && sel.value !== "__new__" ? sel.value : courses[0]?.id;
      if (cId) {
        openModal({ kind: "create-assignment", courseId: cId });
      } else {
        openModal({ kind: "create-course" });
      }
    } else if (action === "new-assignment" && target.dataset.courseId) {
      openModal({ kind: "create-assignment", courseId: target.dataset.courseId });
    } else if (action === "edit-assignment") {
      const assignment = courses
        .flatMap((c) => c.topics)
        .flatMap((t) => t.assignments)
        .find((a) => a.id === target.dataset.id);
      if (assignment) openModal({ kind: "edit-assignment", assignment });
    } else if (action === "delete-assignment" && target.dataset.id) {
      openModal({
        kind: "confirm-delete",
        entityType: "assignment",
        id: target.dataset.id,
        label: target.dataset.label ?? "Project",
      });
    } else if (action === "toggle-course" && target.dataset.id) {
      persistState({
        ...state,
        expandedCourseIds: toggleIdInList(state.expandedCourseIds, target.dataset.id),
      });
      renderHierarchyTree();
    } else if (action === "select-assignment" && target.dataset.id) {
      activeView = "workspace";
      activeTaskFilter = "all";
      persistState({
        ...state,
        selectedAssignmentId: target.dataset.id,
        activeMobilePane: "workspace",
      });
      renderAll();
    } else if (action === "studio-remove-member" && studioDraft) {
      const idx = Number(target.dataset.index);
      studioDraft.teamMembers = studioDraft.teamMembers.filter((_, i) => i !== idx);
      void rebalanceStudioDraft();
    } else if (action === "studio-rebalance") {
      void rebalanceStudioDraft();
    } else if (action === "studio-remove-rubric" && studioDraft) {
      const idx = Number(target.dataset.index);
      studioDraft.rubricItems = studioDraft.rubricItems.filter((_, i) => i !== idx);
      renderStudioView();
    } else if (action === "launch-studio-project" && studioDraft) {
      const btn = target as HTMLButtonElement;
      setButtonBusy(btn, true, "Launching…");
      const draft = studioDraft;
      const safeTitle = (draft.title.trim() || "New Group Project").slice(0, 160);
      const safeWeight = Math.min(100, Math.max(0, Math.round(Number(draft.weightPct) || 0)));
      const safeRubric = draft.rubricItems
        .map((r) => ({
          ...r,
          text: r.text.trim().slice(0, 480),
        }))
        .filter((r) => r.text.length > 0);
      void createCourseAssignment(draft.courseId, {
        title: safeTitle,
        weightPct: safeWeight,
        dueAt: draft.dueAt,
        description: draft.parsed.summary || draft.briefText || null,
        rubricItems: safeRubric,
      })
        .then(async (created) => {
          if (draft.parsed.tasks.length > 0) {
            await createSprintTasks(
              created.id,
              draft.parsed.tasks.map((t) => ({
                title: (t.title.trim() || "Sprint Task").slice(0, 160),
                assignee: t.assignee,
                estimatedHours: t.estimatedHours,
                priority: t.priority,
              }))
            );
          }
          try {
            const inv = await createCourseInviteLink(draft.courseId);
            const fullUrl = `${window.location.origin}${inv.invitePath}`;
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(fullUrl).catch(() => {});
            }
          } catch {
            // invite link copy is best-effort
          }
          studioDraft = null;
          activeView = "workspace";
          persistState({
            ...state,
            selectedAssignmentId: created.id,
            expandedCourseIds: state.expandedCourseIds.includes(draft.courseId)
              ? state.expandedCourseIds
              : [...state.expandedCourseIds, draft.courseId],
            activeMobilePane: "workspace",
          });
          await refreshCourses();
          showToast("Project launched & invite link copied");
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : "Failed to launch project", "error");
        })
        .finally(() => setButtonBusy(btn, false));
    } else if (action === "mobile-back-projects") {
      persistState({ ...state, activeMobilePane: "hierarchy" });
      renderAll();
    } else if (action === "switch-workspace-mobile-tab" && target.dataset.tab) {
      activeMobileWorkspaceTab = target.dataset.tab as "tasks" | "report" | "rubric" | "team";
      renderProjectWorkspace();
    } else if (action === "filter-tasks" && target.dataset.filter) {
      activeTaskFilter = target.dataset.filter as TaskFilter;
      renderProjectWorkspace();
    } else if (action === "cycle-assignment-status") {
      const selected = findSelectedContext();
      if (selected) {
        const order: AssignmentStatus[] = ["TODO", "IN_PROGRESS", "DONE"];
        const nextStatus = order[(order.indexOf(selected.assignment.status) + 1) % order.length];
        selected.assignment.status = nextStatus;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateAssignment(selected.assignment.id, { status: nextStatus }).catch(() => {});
      }
    } else if (action === "find-team-overlap" && target.dataset.courseId) {
      const courseId = target.dataset.courseId;
      const btn = target as HTMLButtonElement;
      setButtonBusy(btn, true, "Checking…");
      void fetchTeamAvailability(courseId)
        .then((res) => {
          const parsedMembers = res.members.map((m) => ({
            userId: m.userId,
            name: m.name,
            hasTimetable: m.hasTimetable,
            timetable: sanitizeTimetable(m.timetable),
          }));
          const result = findTeamFreeOverlaps({
            members: parsedMembers,
            minDurationMin: 60,
          });
          teamOverlapByCourse.set(courseId, {
            result,
            memberNames: parsedMembers.map((m) => m.name.split(" ")[0]),
          });
          if (activeView === "workspace") renderProjectWorkspace();
          showToast(
            result.slots.length > 0
              ? `Found ${result.slots.length} mutual 1h+ free slot(s)`
              : "No mutual 1h+ free slot found"
          );
        })
        .catch((err) => {
          showToast(
            err instanceof Error ? err.message : "Could not check team availability",
            "error"
          );
        })
        .finally(() => setButtonBusy(btn, false));
    } else if (action === "rebalance-workspace-tasks") {
      const selected = findSelectedContext();
      const tasks = selected?.assignment.sprintTasks ?? [];
      if (selected && tasks.length > 0) {
        const members = Array.from(
          new Set([
            ...(selected.course.members?.map((m) => m.name) ?? []),
            ...tasks.map((t) => t.assignee).filter(Boolean),
          ])
        );
        void rebalanceWorkload({
          tasks: tasks.map((t) => ({
            id: t.id,
            title: t.title,
            estimatedHours: t.estimatedHours,
            priority: t.priority,
            assignee: t.assignee,
          })),
          teamMembers: members,
        })
          .then(async (res) => {
            await Promise.all(
              res.tasks.map((rt) =>
                updateSprintTask(rt.id, { assignee: rt.assignee })
              )
            );
            realtime.notifyTasksUpdated();
            await refreshCourses();
            showToast("Workload re-balanced fairly");
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : "Re-balance failed", "error");
          });
      }
    } else if (action === "toggle-sprint-task" && target.dataset.taskId) {
      const selected = findSelectedContext();
      const taskId = target.dataset.taskId;
      const task = selected?.assignment.sprintTasks?.find((t) => t.id === taskId);
      if (selected && task) {
        const nextCompleted = !task.completed;
        task.completed = nextCompleted;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateSprintTask(taskId, { completed: nextCompleted })
          .then(() => {
            realtime.notifyTasksUpdated();
          })
          .catch((err) => {
            task.completed = !nextCompleted;
            saveCachedCourses(window.localStorage, courses);
            renderProjectWorkspace();
            showToast(err instanceof Error ? err.message : "Failed to update task", "error");
          });
      }
    } else if (action === "delete-sprint-task" && target.dataset.taskId) {
      const selected = findSelectedContext();
      const taskId = target.dataset.taskId;
      if (selected?.assignment.sprintTasks) {
        const prev = [...selected.assignment.sprintTasks];
        selected.assignment.sprintTasks = prev.filter((t) => t.id !== taskId);
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void deleteSprintTask(taskId)
          .then(() => {
            realtime.notifyTasksUpdated();
          })
          .catch((err) => {
            selected.assignment.sprintTasks = prev;
            saveCachedCourses(window.localStorage, courses);
            renderProjectWorkspace();
            showToast(err instanceof Error ? err.message : "Failed to delete task", "error");
          });
      }
    } else if (action === "toggle-rubric-item" && target.dataset.rubricId) {
      const selected = findSelectedContext();
      if (selected?.assignment.rubricItems) {
        const next = selected.assignment.rubricItems.map((r) =>
          r.id === target.dataset.rubricId ? { ...r, checked: !r.checked } : r
        );
        selected.assignment.rubricItems = next;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateAssignment(selected.assignment.id, { rubricItems: next }).catch(() => {});
      }
    } else if (action === "delete-rubric-item" && target.dataset.rubricId) {
      const selected = findSelectedContext();
      if (selected?.assignment.rubricItems) {
        const next = selected.assignment.rubricItems.filter(
          (r) => r.id !== target.dataset.rubricId
        );
        selected.assignment.rubricItems = next;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateAssignment(selected.assignment.id, { rubricItems: next }).catch(() => {});
      }
    } else if (action === "delete-quick-link" && target.dataset.linkId) {
      const selected = findSelectedContext();
      if (selected?.assignment.quickLinks) {
        const removed = selected.assignment.quickLinks.find(
          (l) => l.id === target.dataset.linkId
        );
        if (
          removed?.label.trim().toLowerCase() === "live report" &&
          reportAutoSyncAssignmentId === selected.assignment.id
        ) {
          stopReportAutoSync();
        }
        const next = selected.assignment.quickLinks.filter(
          (l) => l.id !== target.dataset.linkId
        );
        selected.assignment.quickLinks = next;
        saveCachedCourses(window.localStorage, courses);
        renderProjectWorkspace();
        void updateAssignment(selected.assignment.id, { quickLinks: next }).catch(() => {});
      }
    } else if (action === "toggle-report-autosync") {
      const selected = findSelectedContext();
      if (!selected) return;
      if (reportAutoSyncAssignmentId === selected.assignment.id) {
        stopReportAutoSync();
        showToast("Live report auto-sync paused");
        renderProjectWorkspace();
      } else {
        const inputEl = document.querySelector<HTMLInputElement>("#report-audit-form input[name='reportUrl']");
        const url = inputEl?.value.trim() || findLinkedReportUrl(selected.assignment);
        if (!url) {
          showToast("Paste a public report URL first to enable auto-sync.", "error");
          return;
        }
        persistLinkedReportUrl(selected.assignment, url);
        stopReportAutoSync();
        reportAutoSyncAssignmentId = selected.assignment.id;
        reportAutoSyncTimer = window.setInterval(() => {
          const cur = findSelectedContext();
          if (!cur || cur.assignment.id !== reportAutoSyncAssignmentId || activeView !== "workspace") {
            stopReportAutoSync();
            return;
          }
          const liveUrl =
            document.querySelector<HTMLInputElement>("#report-audit-form input[name='reportUrl']")?.value.trim() ||
            findLinkedReportUrl(cur.assignment);
          if (liveUrl) {
            void runReportScan(cur.assignment, { reportUrl: liveUrl }, { silent: true });
          }
        }, 20_000);
        showToast("Live report auto-sync enabled (every 20s)");
        renderProjectWorkspace();
        void runReportScan(selected.assignment, { reportUrl: url });
      }
    } else if (action === "toggle-report-autocheck") {
      autoCheckOnReportScan = !autoCheckOnReportScan;
      renderProjectWorkspace();
    } else if (action === "apply-report-audit") {
      const selected = findSelectedContext();
      const entry = selected ? reportAuditByAssignment.get(selected.assignment.id) : undefined;
      if (selected && entry) {
        void applyReportAuditToWorkspace(selected.assignment, entry.audit).then(() => {
          renderProjectWorkspace();
        });
      }
    } else if (action === "resolve-conflict" && target.dataset.id) {
      const targetId = target.dataset.id;
      let matchedAssignment: AssignmentNode | null = null;
      for (const c of courses) {
        for (const t of c.topics) {
          const found = t.assignments.find((a) => a.id === targetId);
          if (found) matchedAssignment = found;
        }
      }
      if (matchedAssignment?.dueAt) {
        const shiftedIso = new Date(
          new Date(matchedAssignment.dueAt).getTime() - 24 * 60 * 60 * 1000
        ).toISOString();
        matchedAssignment.dueAt = shiftedIso;
        saveCachedCourses(window.localStorage, courses);
        renderNavHighlights();
        renderScheduleView();
        void updateAssignment(matchedAssignment.id, { dueAt: shiftedIso })
          .then(() => {
            showToast("Shifted deadline -24h to resolve overlap");
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : "Failed to shift deadline", "error");
          });
      }
    } else if (action === "select-byok-provider" && target.dataset.provider) {
      const nextProvider = target.dataset.provider as ByokProvider;
      const nextMeta = serverByokKeys.find((k) => k.provider === nextProvider);
      const nextOpt = BYOK_PROVIDER_OPTIONS.find((p) => p.id === nextProvider);
      byokConfig = {
        ...byokConfig,
        provider: nextProvider,
        model: nextMeta?.model ?? nextOpt?.defaultModel,
        serverHasKey: Boolean(nextMeta),
      };
      saveByokConfig(window.localStorage, byokConfig);
      renderSettingsPage();
    } else if (action === "settings-byok-ping") {
      const settingsForm = document.getElementById("settings-byok-form") as HTMLFormElement | null;
      if (settingsForm) {
        const fd = new FormData(settingsForm);
        const provider = String(fd.get("provider") ?? "google") as ByokProvider;
        const rawModelSel = String(fd.get("model") ?? "");
        const customModel = String(fd.get("customModel") ?? "").trim();
        const resolvedOpt = BYOK_PROVIDER_OPTIONS.find((p) => p.id === provider);
        const model =
          rawModelSel === "__custom__"
            ? customModel || resolvedOpt?.defaultModel
            : rawModelSel || resolvedOpt?.defaultModel;
        const apiKey = String(fd.get("apiKey") ?? "").trim() || undefined;
        const statusEl = document.getElementById("byok-ping-status");
        if (statusEl) {
          statusEl.textContent = "Testing provider connection…";
          statusEl.className = "text-[13px] text-[#5c5b57]";
        }
        void testByokKey(byokConfig.userId, { provider, apiKey, model })
          .then((res) => {
            if (statusEl) {
              statusEl.textContent = `✓ Connected to ${res.provider} (${res.latencyMs ?? 0}ms)`;
              statusEl.className = "text-[13px] font-medium text-[#245b35]";
            }
          })
          .catch((err) => {
            if (statusEl) {
              statusEl.textContent = `✕ ${err instanceof Error ? err.message : "Ping failed"}`;
              statusEl.className = "text-[13px] font-medium text-[#9e2a2b]";
            }
          });
      }
    } else if (action === "settings-byok-revoke") {
      const settingsForm = document.getElementById("settings-byok-form") as HTMLFormElement | null;
      const provider = settingsForm
        ? (String(new FormData(settingsForm).get("provider") ?? "google") as ByokProvider)
        : byokConfig.provider;
      byokConfig = clearBrowserByokKey(window.localStorage, {
        ...byokConfig,
        storageMode: "server",
        serverHasKey: false,
      });
      serverByokKeys = serverByokKeys.filter((k) => k.provider !== provider);
      void revokeServerByokKey(byokConfig.userId, provider)
        .catch(() => {})
        .finally(() => {
          void syncServerByokKeys();
        });
      showToast(`Revoked ${provider} key`);
      renderSettingsPage();
    } else if (action === "clear-local-cache") {
      window.localStorage.removeItem("synqronize:courses:cache:v1");
      showToast("Local workspace cache cleared");
    } else if (action === "manage-members") {
      const courseId = target.dataset.courseId;
      const targetCourse =
        (courseId ? courses.find((c) => c.id === courseId) : undefined) ??
        findSelectedContext()?.course ??
        courses[0];
      if (targetCourse) {
        void openManageMembersForCourse(targetCourse);
      }
    } else if (action === "add-member-email" && target.dataset.courseId) {
      const courseId = target.dataset.courseId;
      const emailInput = document.getElementById("invite-email-input") as HTMLInputElement | null;
      const email = emailInput?.value.trim() ?? "";
      if (!email || !email.includes("@")) {
        if (modalErrorEl) {
          modalErrorEl.textContent = "Please enter a valid email address.";
          modalErrorEl.classList.remove("hidden");
        }
        return;
      }
      modalErrorEl?.classList.add("hidden");
      const btn = target as HTMLButtonElement;
      setButtonBusy(btn, true, "Adding…");
      void addCourseMemberByEmail(courseId, email)
        .then(async (res) => {
          showToast(
            res.status === "added"
              ? `Added ${res.member.name} to course`
              : `Invite queued for ${email}`
          );
          await refreshCourses();
          const updatedCourse = courses.find((c) => c.id === courseId);
          if (updatedCourse) {
            await openManageMembersForCourse(updatedCourse);
          }
        })
        .catch((err) => {
          if (modalErrorEl) {
            modalErrorEl.textContent = err instanceof Error ? err.message : "Failed to add member";
            modalErrorEl.classList.remove("hidden");
          }
        })
        .finally(() => setButtonBusy(btn, false));
    } else if (action === "copy-invite-link" && target.dataset.courseId) {
      const courseId = target.dataset.courseId;
      const btn = target as HTMLButtonElement;
      setButtonBusy(btn, true, "Creating…");
      void createCourseInviteLink(courseId)
        .then(async (res) => {
          const fullUrl = `${window.location.origin}${res.invitePath}`;
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(fullUrl).catch(() => {});
          }
          btn.dataset.inviteUrl = fullUrl;
          showToast("Invite link copied to clipboard");
          btn.textContent = "Copied ✓";
          window.setTimeout(() => {
            if (btn.isConnected) btn.textContent = "Copy Invite Link";
          }, 2000);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : "Failed to create invite link", "error");
        })
        .finally(() => setButtonBusy(btn, false));
    } else if (
      action === "remove-course-member" &&
      target.dataset.courseId &&
      target.dataset.userId
    ) {
      const courseId = target.dataset.courseId;
      const userId = target.dataset.userId;
      void removeCourseMember(courseId, userId)
        .then(async () => {
          showToast("Member removed");
          await refreshCourses();
          const updatedCourse = courses.find((c) => c.id === courseId);
          if (updatedCourse && userId !== currentUser?.id) {
            await openManageMembersForCourse(updatedCourse);
          } else {
            closeModal();
          }
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : "Failed to remove member", "error");
        });
    } else if (
      action === "revoke-course-invite" &&
      target.dataset.courseId &&
      target.dataset.inviteId
    ) {
      const courseId = target.dataset.courseId;
      const inviteId = target.dataset.inviteId;
      void revokeCourseInvite(courseId, inviteId)
        .then(async () => {
          showToast("Invite revoked");
          const updatedCourse = courses.find((c) => c.id === courseId);
          if (updatedCourse) {
            await openManageMembersForCourse(updatedCourse);
          }
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : "Failed to revoke invite", "error");
        });
    } else if (action === "sign-out") {
      stopReportAutoSync();
      void signOutApi().finally(() => {
        currentUser = null;
        activeView = "home";
        activeScheduleTab = "plan";
        studioDraft = null;
        courses = [];
        serverByokKeys = [];
        reportAuditByAssignment.clear();
        teamOverlapByCourse.clear();
        userTimetable = sanitizeTimetable({});
        byokConfig = loadByokConfig(null);
        const avatarImgEl = document.getElementById("user-avatar-img") as HTMLImageElement | null;
        const avatarInitEl = document.getElementById("user-avatar-initials");
        if (avatarImgEl) {
          avatarImgEl.src = "";
          avatarImgEl.classList.add("hidden");
        }
        avatarInitEl?.classList.remove("hidden");
        window.localStorage.removeItem("synqronize:courses:cache:v1");
        window.localStorage.removeItem("synqronize:user-timetable:v1");
        window.localStorage.removeItem("synqronize:byok:v1");
        window.localStorage.removeItem("synqronize:workspace:v1");
        realtime.disconnect();
        document.getElementById("app-shell-container")?.classList.add("hidden");
        document.getElementById("app-shell-container")?.classList.remove("flex");
        document.getElementById("auth-gate")?.classList.remove("hidden");
        document.getElementById("auth-loading")?.classList.add("hidden");
        document.getElementById("auth-split-shell")?.classList.remove("hidden");
        document.getElementById("auth-split-shell")?.classList.add("grid");
        document.getElementById("auth-card")?.classList.remove("hidden");
        showToast("Signed out");
      });
    } else if (action === "fill-sample-brief" && target.dataset.sampleId) {
      const sampleBriefs: Record<string, string> = {
        raft:
          "Raft Consensus Lab (Weight: 30%)\n" +
          "- Implement RequestVote RPC and randomized leader election timers\n" +
          "- Implement AppendEntries log replication across 5 cluster nodes\n" +
          "- Run chaos network-partition & failover latency benchmarks\n" +
          "- Write 4-page architecture report with sequence diagrams",
        ml:
          "ML Fraud Detection Report (Weight: 25%)\n" +
          "- Clean imbalanced transaction dataset and engineer temporal features\n" +
          "- Train XGBoost & Logistic Regression baseline models with k-fold CV\n" +
          "- Evaluate precision-recall curves and SHAP feature importance\n" +
          "- Compile executive findings and deployment risk summary",
        hci:
          "HCI Heuristic Evaluation (Weight: 20%)\n" +
          "- Audit mobile checkout flow against Nielsen's 10 usability heuristics\n" +
          "- Conduct 5 moderated think-aloud usability sessions and log errors\n" +
          "- Design high-fidelity Figma redesigns for top 3 severity issues\n" +
          "- Present findings deck and severity matrix",
      };
      const text = sampleBriefs[target.dataset.sampleId];
      const textarea = document.getElementById("home-brief-text") as HTMLTextAreaElement | null;
      if (text && textarea) {
        textarea.value = text;
        textarea.focus();
        showToast("Sample brief loaded — click Build Gameplan →");
      }
    } else if (action === "seed-sample") {
      void seedSampleWorkspace(target as HTMLButtonElement);
    }
  });

  document.getElementById("toggle-left-pane")?.addEventListener("click", () => {
    persistState({ ...state, leftPaneCollapsed: !state.leftPaneCollapsed });
    applyResponsiveLayout();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-mobile-pane]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pane = btn.dataset.mobilePane ?? "workspace";
      if (pane === "schedule") {
        activeView = "schedule";
        persistState({ ...state, activeMobilePane: "workspace" });
      } else if (pane === "settings") {
        activeView = "settings";
        persistState({ ...state, activeMobilePane: "workspace" });
        void syncServerByokKeys();
      } else if (pane === "workspace") {
        activeView = "home";
        persistState({ ...state, activeMobilePane: "workspace" });
      } else {
        persistState({ ...state, activeMobilePane: "hierarchy" });
      }
      renderAll();
    });
  });

  searchInputEl?.addEventListener("input", () => {
    searchQuery = searchInputEl.value;
    renderHierarchyTree();
  });

  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      searchInputEl?.focus();
      searchInputEl?.select();
    } else if (e.key === "Escape" && activeModal) {
      closeModal();
    }
  });

  window.addEventListener("resize", applyResponsiveLayout);
  window.addEventListener("online", () => {
    void refreshHealth();
    void refreshCourses();
  });
  window.addEventListener("offline", () => {
    void refreshHealth();
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    if (activeView === "settings") renderSettingsPage();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  async function enterWorkspace(user: AuthUser): Promise<void> {
    currentUser = user;
    byokConfig = { ...byokConfig, userId: user.id };
    saveByokConfig(window.localStorage, byokConfig);

    const avatarEl = document.getElementById("user-avatar-initials");
    const avatarImgEl = document.getElementById("user-avatar-img") as HTMLImageElement | null;
    const nameEl = document.getElementById("user-display-name");
    if (avatarEl) avatarEl.textContent = user.avatarInitials;
    if (avatarImgEl && avatarEl) {
      if (user.avatarUrl && user.avatarUrl.startsWith("https://")) {
        avatarImgEl.src = user.avatarUrl;
        avatarImgEl.alt = user.name;
        avatarImgEl.onerror = () => {
          avatarImgEl.classList.add("hidden");
          avatarEl.classList.remove("hidden");
        };
        avatarImgEl.classList.remove("hidden");
        avatarEl.classList.add("hidden");
      } else {
        avatarImgEl.src = "";
        avatarImgEl.classList.add("hidden");
        avatarEl.classList.remove("hidden");
      }
    }
    if (nameEl) nameEl.textContent = user.name;

    document.getElementById("auth-gate")?.classList.add("hidden");
    document.getElementById("auth-split-shell")?.classList.add("hidden");
    document.getElementById("auth-split-shell")?.classList.remove("grid");
    const appShell = document.getElementById("app-shell-container");
    appShell?.classList.remove("hidden");
    appShell?.classList.add("flex");

    realtime.setIdentity({ userName: user.name, initials: user.avatarInitials });

    const pendingInvite = window.sessionStorage.getItem("synq_pending_invite");
    if (pendingInvite) {
      window.sessionStorage.removeItem("synq_pending_invite");
      try {
        const joined = await acceptInviteApi(pendingInvite);
        showToast(`Joined ${joined.courseCode} · ${joined.courseTitle}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not accept invite", "error");
      }
    }

    renderAll();
    void refreshHealth();
    void syncServerByokKeys();
    void syncUserTimetable();
    await refreshCourses();
  }

  function showAuthWall(): void {
    document.getElementById("app-shell-container")?.classList.add("hidden");
    document.getElementById("app-shell-container")?.classList.remove("flex");
    document.getElementById("auth-gate")?.classList.remove("hidden");
    document.getElementById("auth-loading")?.classList.add("hidden");
    document.getElementById("auth-split-shell")?.classList.remove("hidden");
    document.getElementById("auth-split-shell")?.classList.add("grid");
    document.getElementById("auth-card")?.classList.remove("hidden");
  }

  function setAuthMode(nextMode: "signin" | "signup"): void {
    authMode = nextMode;
    const nameField = document.getElementById("auth-name-field");
    const submitBtn = document.getElementById("auth-submit-btn");
    const errEl = document.getElementById("auth-error");
    errEl?.classList.add("hidden");
    nameField?.classList.toggle("hidden", nextMode === "signin");
    const nameInput = nameField?.querySelector<HTMLInputElement>("input[name='name']");
    if (nameInput) nameInput.required = nextMode === "signup";
    if (submitBtn) {
      submitBtn.textContent = nextMode === "signin" ? "Sign In" : "Create Account";
    }
    document.querySelectorAll<HTMLButtonElement>("[data-auth-mode]").forEach((btn) => {
      const active = btn.dataset.authMode === nextMode;
      btn.className = active
        ? "rounded-md bg-white py-1.5 font-semibold text-[#141413] shadow-2xs"
        : "rounded-md py-1.5 font-medium text-[#5c5b57] hover:text-[#141413]";
    });
  }

  document.querySelectorAll<HTMLButtonElement>("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setAuthMode((btn.dataset.authMode as "signin" | "signup") ?? "signin");
    });
  });

  document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const fd = new FormData(form);
    const name = String(fd.get("name") ?? "").trim();
    const email = String(fd.get("email") ?? "").trim();
    const password = String(fd.get("password") ?? "");
    const errEl = document.getElementById("auth-error");
    const submitBtn = document.getElementById("auth-submit-btn") as HTMLButtonElement | null;
    errEl?.classList.add("hidden");
    setButtonBusy(submitBtn, true, authMode === "signin" ? "Signing in…" : "Creating account…");

    try {
      const res =
        authMode === "signin"
          ? await signInWithEmailApi({ email, password })
          : await signUpWithEmailApi({ name, email, password });
      await enterWorkspace(res.user);
    } catch (err) {
      if (errEl) {
        errEl.textContent = err instanceof Error ? err.message : "Authentication failed";
        errEl.classList.remove("hidden");
      }
    } finally {
      setButtonBusy(submitBtn, false);
    }
  });

  document.getElementById("auth-google-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const errEl = document.getElementById("auth-error");
    errEl?.classList.add("hidden");
    setButtonBusy(btn, true, "Redirecting to Google…");
    try {
      if (!neonAuthBaseUrl) {
        const cfg = await fetchAuthConfig();
        neonAuthBaseUrl = cfg.neonAuthBaseUrl;
      }
      const res = await fetch(`${neonAuthBaseUrl}/sign-in/social`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: `${window.location.origin}/?auth=neon`,
        }),
      });
      const data = (await res.json()) as { url?: string; message?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.message ?? "Could not start Google sign-in");
      }
      window.location.assign(data.url);
    } catch (err) {
      if (errEl) {
        errEl.textContent = err instanceof Error ? err.message : "Google sign-in failed";
        errEl.classList.remove("hidden");
      }
      setButtonBusy(btn, false);
    }
  });

  async function bootAuthAndWorkspace(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get("invite");
    if (inviteToken) {
      window.sessionStorage.setItem("synq_pending_invite", inviteToken);
      try {
        const preview = await fetchInvitePreview(inviteToken);
        const banner = document.getElementById("auth-invite-banner");
        if (banner) {
          banner.innerHTML = `You've been invited to join <strong>${escapeHtml(preview.courseCode)} · ${escapeHtml(preview.courseTitle)}</strong>. Sign in or create an account to join.`;
          banner.classList.remove("hidden");
        }
      } catch {
        // ignore invalid preview
      }
    }

    const verifier = params.get("neon_auth_session_verifier");
    const isNeonCallback = params.get("auth") === "neon" || Boolean(verifier);

    if (params.has("auth") || params.has("neon_auth_session_verifier") || params.has("invite")) {
      window.history.replaceState({}, "", window.location.pathname);
    }

    // Fast path: when not returning from OAuth, fetch auth config & current user in parallel
    if (!isNeonCallback) {
      const [cfgRes, meRes] = await Promise.allSettled([
        fetchAuthConfig(),
        fetchCurrentUser(),
      ]);
      if (cfgRes.status === "fulfilled") {
        neonAuthBaseUrl = cfgRes.value.neonAuthBaseUrl;
      }
      if (meRes.status === "fulfilled" && meRes.value.user) {
        await enterWorkspace(meRes.value.user);
        return;
      }
      showAuthWall();
      return;
    }

    try {
      const cfg = await fetchAuthConfig();
      neonAuthBaseUrl = cfg.neonAuthBaseUrl;
    } catch {
      // fallback handled on click
    }

    if (isNeonCallback && neonAuthBaseUrl) {
      let authErrorMsg: string | null = null;
      try {
        const sessionUrl = verifier
          ? `${neonAuthBaseUrl}/get-session?neon_auth_session_verifier=${encodeURIComponent(verifier)}`
          : `${neonAuthBaseUrl}/get-session`;
        const sessionRes = await fetch(sessionUrl, {
          credentials: "include",
        });

        let jwt = sessionRes.headers.get("set-auth-jwt") ?? undefined;
        let sessionToken: string | undefined;

        if (sessionRes.ok) {
          const sessionData = (await sessionRes.json().catch(() => null)) as {
            session?: { token?: string };
          } | null;
          if (sessionData?.session?.token) {
            sessionToken = sessionData.session.token;
          }
        }

        if (!jwt && !sessionToken) {
          const tokenRes = await fetch(`${neonAuthBaseUrl}/token`, {
            credentials: "include",
          });
          if (tokenRes.ok) {
            const tokenData = (await tokenRes.json().catch(() => null)) as {
              token?: string;
            } | null;
            if (tokenData?.token) {
              jwt = tokenData.token;
            }
          }
        }

        if (jwt || sessionToken || verifier) {
          await exchangeNeonTokenApi({
            jwt,
            sessionToken,
            verifier: verifier ?? undefined,
          });
        } else {
          authErrorMsg = "Could not complete Google sign-in. Please try again.";
        }
      } catch (err) {
        authErrorMsg =
          err instanceof Error
            ? err.message
            : "Could not complete Google sign-in. Please try again.";
      }

      if (authErrorMsg) {
        const errEl = document.getElementById("auth-error");
        if (errEl) {
          errEl.textContent = authErrorMsg;
          errEl.classList.remove("hidden");
        }
      }
    }

    try {
      const me = await fetchCurrentUser();
      if (me.user) {
        await enterWorkspace(me.user);
        return;
      }
    } catch {
      // show auth wall
    }

    showAuthWall();
  }

  void bootAuthAndWorkspace();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWorkspace);
  } else {
    initWorkspace();
  }
}
