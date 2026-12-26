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
  getIcsExportUrl,
  listByokKeys,
  parseAssignmentBrief,
  rebalanceWorkload,
  removeCourseMember,
  type ReportAuditResponseDto,
  revokeCourseInvite,
  revokeServerByokKey,
  saveServerByokKey,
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

const ICON_CHEVRON_DOWN = `<svg class="h-3.5 w-3.5 shrink-0 text-[#64748b]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 8l4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHEVRON_RIGHT = `<svg class="h-3.5 w-3.5 shrink-0 text-[#64748b]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M8 6l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_PLUS = `<svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke-linecap="round"/></svg>`;
const ICON_EDIT = `<svg class="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M13.5 3.5l3 3L6.5 16.5H3.5v-3L13.5 3.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_TRASH = `<svg class="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2M7 6v10h6V6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHECK = `<svg class="h-3.5 w-3.5 shrink-0 text-[#0f766e]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 10.5l3.5 3.5L15 7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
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
        badgeClass: "bg-[#ecfdf5] text-[#0f766e] border-[#a7f3d0]",
      };
    }
    if (scorePct >= 60) {
      return {
        scorePct,
        gapHours,
        label: `${scorePct}% Skewed · ${gapHours}h gap`,
        badgeClass: "bg-[#fef3c7] text-[#b45309] border-[#fde68a]",
      };
    }
    return {
      scorePct,
      gapHours,
      label: `${scorePct}% Unbalanced · ${gapHours}h gap`,
      badgeClass: "bg-[#fff1f2] text-[#be123c] border-[#fecdd3]",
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
      btn.classList.add("opacity-70", "cursor-wait");
      if (busyLabel) btn.textContent = busyLabel;
    } else {
      btn.disabled = false;
      btn.classList.remove("opacity-70", "cursor-wait");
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
        ? "fixed bottom-16 right-4 z-50 rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3.5 py-2 text-xs font-medium text-[#be123c] shadow-sm lg:bottom-4"
        : "fixed bottom-16 right-4 z-50 rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3.5 py-2 text-xs font-medium text-[#3b49df] shadow-sm lg:bottom-4";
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
          ? "tabular-nums rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]"
          : "tabular-nums rounded-full bg-[#f1f3f7] px-2 py-0.5 text-[10px] font-semibold text-[#4b5563]"
        : "hidden";
    }
    if (avatars) {
      if (!showPresence) {
        avatars.innerHTML = "";
      } else {
        avatars.innerHTML = presenceMembers
          .slice(0, 4)
          .map(
            (m) =>
              `<span title="${escapeHtml(m.userName)}" class="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[9px] font-bold text-white" style="background:${escapeHtml(m.color)}">${escapeHtml(m.initials)}</span>`
          )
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
        ? "flex w-full items-center justify-between rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1.5 text-xs font-semibold text-[#3b49df]"
        : "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#4b5563] hover:bg-[#f1f3f7] hover:text-[#111827]";
    }
    if (schedBtn) {
      const active = activeView === "schedule";
      schedBtn.className = active
        ? "flex w-full items-center justify-between rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1.5 text-xs font-semibold text-[#3b49df]"
        : "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#4b5563] hover:bg-[#f1f3f7] hover:text-[#111827]";
    }
    if (gearBtn) {
      gearBtn.className =
        activeView === "settings"
          ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]"
          : "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#eef0ff] hover:text-[#3b49df]";
    }

    const conflictSummary = detectAssignmentConflicts(courses);
    const navBadge = document.getElementById("nav-conflict-badge");
    if (navBadge) {
      if (conflictSummary.conflicts.length > 0) {
        navBadge.textContent = `${conflictSummary.conflicts.length} Conflict${conflictSummary.conflicts.length === 1 ? "" : "s"}`;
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
      const target = btn.dataset.mobilePane as MobilePane;
      const active =
        target === "schedule"
          ? state.activeMobilePane !== "hierarchy" && activeView === "schedule"
          : target === "workspace"
            ? state.activeMobilePane !== "hierarchy" && activeView !== "schedule"
            : state.activeMobilePane === "hierarchy";
      btn.className = active
        ? "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-[#3b49df]"
        : "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-[#4b5563]";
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
        <div class="rounded-xl border border-dashed border-[#c7cefa] bg-white p-3.5 text-center">
          <p class="text-xs font-semibold text-[#111827]">No courses yet</p>
          <p class="mt-1 text-[11px] text-[#4b5563]">Drop a brief on Home or load a sample course.</p>
          <div class="mt-3 flex flex-col gap-1.5">
            <button type="button" data-action="seed-sample" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#3b49df] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2e3bc4]">
              ${ICON_SPARKLES}
              <span>Load Sample Course</span>
            </button>
            <button type="button" data-action="new-course" class="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] hover:bg-[#f7f8fa]">
              + Add Course
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (visibleCourses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-center text-xs text-[#4b5563]">
          No matches for "<span class="font-semibold text-[#111827]">${escapeHtml(searchQuery)}</span>"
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
            ? `<div class="py-1 pl-5">
                <button type="button" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="text-[11px] font-medium text-[#3b49df] hover:underline">+ Add project</button>
               </div>`
            : `<div class="mt-0.5 space-y-0.5 pl-4">${courseAssignments
                .map((assignment) => {
                  const isSelected =
                    activeView === "workspace" && assignment.id === state.selectedAssignmentId;
                  const dueLabel = formatShortDue(assignment.dueAt);
                  const statusBadge =
                    assignment.status === "DONE"
                      ? ICON_CHECK
                      : dueLabel
                        ? `<span class="tabular-nums rounded-full border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#4b5563]">${escapeHtml(dueLabel)}</span>`
                        : `<span class="font-mono-code text-[10px] text-[#64748b]">${assignment.weightPct}%</span>`;

                  return `
                    <div class="group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 ${
                      isSelected
                        ? "border border-[#c7cefa] bg-[#eef0ff] font-semibold text-[#3b49df]"
                        : "text-[#4b5563] hover:bg-[#f1f3f7]"
                    }">
                      <button
                        type="button"
                        data-action="select-assignment"
                        data-id="${escapeHtml(assignment.id)}"
                        class="flex-1 truncate text-left text-xs"
                      >
                        ${escapeHtml(assignment.title)}
                      </button>
                      <div class="flex items-center gap-1">
                        ${statusBadge}
                        <button
                          type="button"
                          title="Delete project"
                          aria-label="Delete project"
                          data-action="delete-assignment"
                          data-id="${escapeHtml(assignment.id)}"
                          data-label="${escapeHtml(assignment.title)}"
                          class="hidden rounded p-0.5 text-[#64748b] hover:bg-[#fff1f2] hover:text-[#be123c] group-hover:inline-flex"
                        >${ICON_TRASH}</button>
                      </div>
                    </div>
                  `;
                })
                .join("")}</div>`
          : "";

        return `
          <div class="space-y-1">
            <div class="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1.5 hover:bg-[#f1f3f7]">
              <button
                type="button"
                data-action="toggle-course"
                data-id="${escapeHtml(course.id)}"
                class="flex flex-1 items-center gap-1.5 truncate text-left font-semibold text-[#111827]"
              >
                ${courseExpanded ? ICON_CHEVRON_DOWN : ICON_CHEVRON_RIGHT}
                <span class="font-mono-code rounded bg-[#f1f3f7] px-1.5 py-0.5 text-[10px] font-medium text-[#4b5563]">${escapeHtml(course.code)}</span>
                <span class="truncate">${escapeHtml(course.title)}</span>
              </button>
              <div class="flex items-center gap-0.5">
                <button type="button" title="Team members" data-action="manage-members" data-course-id="${escapeHtml(course.id)}" class="hidden rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#3b49df] hover:bg-[#eef0ff] group-hover:inline-block">Team</button>
                <button type="button" title="Add project" aria-label="Add project" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="inline-flex h-5 w-5 items-center justify-center rounded text-[#3b49df] opacity-70 hover:bg-[#eef0ff] hover:opacity-100">${ICON_PLUS}</button>
                <button type="button" title="Edit course" aria-label="Edit course" data-action="edit-course" data-id="${escapeHtml(course.id)}" class="hidden h-5 w-5 items-center justify-center rounded text-[#4b5563] hover:bg-white group-hover:inline-flex">${ICON_EDIT}</button>
                <button type="button" title="Delete course" aria-label="Delete course" data-action="delete-course" data-id="${escapeHtml(course.id)}" data-label="${escapeHtml(`${course.code} ${course.title}`)}" class="hidden h-5 w-5 items-center justify-center rounded text-[#64748b] hover:bg-[#fff1f2] hover:text-[#be123c] group-hover:inline-flex">${ICON_TRASH}</button>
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
      <span class="text-sm font-semibold text-[#111827]">${getGreeting()}${currentUser ? `, ${escapeHtml(currentUser.name.split(" ")[0])}` : ""}</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        <button type="button" data-action="open-settings" id="byok-status-badge" class="rounded-full border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-white">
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
          <div class="rounded-xl border border-dashed border-[#e5e7eb] bg-[#f7f8fa] p-6 text-center text-xs text-[#4b5563]">
            <p class="font-semibold text-[#111827]">No group projects yet</p>
            <p class="mt-1">Drop a brief above to launch your first project, or load a sample Distributed Systems workspace.</p>
            <button type="button" data-action="seed-sample" class="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white">
              ${ICON_SPARKLES}
              <span>Load Sample Course</span>
            </button>
          </div>
        `
        : `
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            ${allProjects
              .map(({ course, assignment }) => {
                const tasks = assignment.sprintTasks ?? [];
                const done = tasks.filter((t) => t.completed).length;
                const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;
                const hasConflict = conflictSummary.conflictingIds.has(assignment.id);
                const relDue = formatRelativeDue(assignment.dueAt);
                const duePill =
                  assignment.status === "DONE"
                    ? `<span class="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">Done ✓</span>`
                    : hasConflict
                      ? `<span class="rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-semibold text-[#be123c]">Conflict · ${escapeHtml(relDue)}</span>`
                      : relDue
                        ? `<span class="rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10px] font-semibold text-[#b45309]">${escapeHtml(relDue)}</span>`
                        : `<span class="rounded-full bg-[#f1f3f7] px-2 py-0.5 text-[10px] font-medium text-[#4b5563]">No due date</span>`;

                return `
                  <button
                    type="button"
                    data-action="select-assignment"
                    data-id="${escapeHtml(assignment.id)}"
                    class="flex flex-col justify-between rounded-xl border border-[#e5e7eb] bg-white p-4 text-left hover:border-[#c7cefa] hover:bg-[#f7f8fa]"
                  >
                    <div class="w-full space-y-2">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-mono-code rounded bg-[#f1f3f7] px-1.5 py-0.5 text-[10px] font-medium text-[#4b5563]">${escapeHtml(course.code)}</span>
                        ${duePill}
                      </div>
                      <h3 class="truncate text-sm font-semibold text-[#111827]">${escapeHtml(assignment.title)}</h3>
                    </div>
                    <div class="mt-3 w-full space-y-1.5">
                      <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#f1f3f7]">
                        <div class="h-full bg-[#3b49df]" style="width:${pct}%"></div>
                      </div>
                      <div class="flex items-center justify-between text-[11px] text-[#64748b]">
                        <span class="tabular-nums">${done} / ${tasks.length} tasks (${pct}%)</span>
                        <span>${course.members?.length ?? 1} member${(course.members?.length ?? 1) === 1 ? "" : "s"}</span>
                      </div>
                    </div>
                  </button>
                `;
              })
              .join("")}
          </div>
        `;

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-4xl space-y-7 p-6 sm:p-8">
        <!-- Hero Brief Launcher Card -->
        <form id="home-brief-form" class="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-6 sm:p-7">
          <div>
            <h1 class="text-xl font-bold text-[#111827] sm:text-2xl">Start a group project from your assignment brief</h1>
            <p class="mt-1 text-xs text-[#4b5563]">Drop a PDF or rubric screenshot. Synqronize extracts deliverables, deadlines, and splits tasks fairly across your team.</p>
          </div>

          <label class="brief-dropzone block cursor-pointer rounded-xl p-5 text-center sm:p-6">
            <span class="inline-block rounded-full bg-[#eef0ff] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#3b49df]">PDF · SCREENSHOT · RUBRIC TEXT</span>
            <span class="mt-2 block text-sm font-semibold text-[#111827]">Drop your assignment brief here, or click to browse</span>
            <span class="mt-0.5 block text-xs text-[#64748b]">AI extracts title, due date, grading weight, rubric checklist &amp; balanced tasks</span>
            <input id="home-brief-file" type="file" accept=".pdf,.docx,.txt,.md,image/*" class="mx-auto mt-3 block w-full max-w-xs text-xs text-[#4b5563] file:mr-2.5 file:rounded-md file:border-0 file:bg-[#eef0ff] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#3b49df] hover:file:bg-white" />
          </label>

          <textarea
            id="home-brief-text"
            name="briefText"
            rows="3"
            placeholder="Or paste assignment brief, rubric criteria, weight %, or milestones directly…"
            class="w-full rounded-lg border border-[#e5e7eb] bg-white px-3.5 py-2.5 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none"
          ></textarea>

          <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span class="font-medium text-[#64748b]">Try a sample:</span>
            <button type="button" data-action="fill-sample-brief" data-sample-id="raft" class="rounded-full border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-0.5 font-medium text-[#4b5563] hover:border-[#c7cefa] hover:bg-[#eef0ff] hover:text-[#3b49df]">
              Raft Consensus Lab
            </button>
            <button type="button" data-action="fill-sample-brief" data-sample-id="ml" class="rounded-full border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-0.5 font-medium text-[#4b5563] hover:border-[#c7cefa] hover:bg-[#eef0ff] hover:text-[#3b49df]">
              ML Fraud Detection
            </button>
            <button type="button" data-action="fill-sample-brief" data-sample-id="hci" class="rounded-full border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-0.5 font-medium text-[#4b5563] hover:border-[#c7cefa] hover:bg-[#eef0ff] hover:text-[#3b49df]">
              HCI Heuristic Eval
            </button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <label class="flex min-w-0 max-w-full items-center gap-2 text-xs">
                <span class="shrink-0 font-medium text-[#4b5563]">Course:</span>
                <select id="home-course-select" name="courseId" class="min-w-0 max-w-full flex-1 truncate rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-1.5 text-xs font-medium text-[#111827] focus:border-[#3b49df] focus:outline-none sm:max-w-[260px]">
                  ${courseOptionsHtml}
                </select>
              </label>
              <button
                type="button"
                data-action="new-blank-project"
                class="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa]"
              >
                + Blank Project
              </button>
            </div>
            <button
              type="submit"
              class="inline-flex items-center gap-1.5 rounded-lg bg-[#3b49df] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2e3bc4]"
            >
              ${ICON_SPARKLES}
              <span>Analyze Brief &amp; Build Gameplan →</span>
            </button>
          </div>
        </form>

        <!-- Active Group Projects -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-[#111827]">Active Group Projects (${allProjects.length})</h2>
            ${
              conflictSummary.conflicts.length > 0
                ? `<button type="button" data-action="nav-schedule" class="rounded-full bg-[#fff1f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#be123c] hover:underline">${conflictSummary.conflicts.length} deadline overlap${conflictSummary.conflicts.length === 1 ? "" : "s"} →</button>`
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
      setButtonBusy(submitBtn, true, file ? "Reading file…" : "Analyzing brief…");

      try {
        let selectedCourseId = String(fd.get("courseId") ?? "");
        if (!selectedCourseId || selectedCourseId === "__new__") {
          const createdCourse = await createCourse({
            code: "PROJ 101",
            title: "Group Projects",
          });
          selectedCourseId = createdCourse.id;
          await refreshCourses();
        }

        const targetCourse = courses.find((c) => c.id === selectedCourseId) ?? courses[0];
        const defaultMembers =
          targetCourse?.members && targetCourse.members.length > 0
            ? targetCourse.members.map((m) => m.name)
            : currentUser
              ? [currentUser.name]
              : ["You"];

        let extractedText = "";
        let fileBase64: string | undefined;
        let mimeType: string | undefined;
        let fileName = "Pasted Brief";
        if (file) {
          const extracted = await extractBriefFileClient(file);
          extractedText = extracted.extractedText ?? "";
          fileBase64 = extracted.fileBase64;
          mimeType = extracted.mimeType;
          fileName = extracted.fileName;
          setButtonBusy(submitBtn, true, "Analyzing brief…");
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
      <span class="font-mono-code text-[#64748b]">New Project</span>
      <span class="text-[#cbd5e1]">/</span>
      <span class="truncate font-semibold text-[#111827]">Review AI Gameplan (${escapeHtml(studioDraft.fileName)})</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        <button type="button" data-action="nav-home" class="rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#4b5563] hover:bg-[#f7f8fa]">
          ← Re-upload
        </button>
        <button type="button" data-action="launch-studio-project" class="rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
          Launch Project &amp; Copy Invite Link →
        </button>
      `;
    }

    const bars = computeWorkloadPercentages(studioDraft.parsed.memberLoads);
    const courseOptionsHtml = courses
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === studioDraft!.courseId ? "selected" : ""}>${escapeHtml(c.code)} · ${escapeHtml(c.title)}</option>`
      )
      .join("");

    const memberChipsHtml = studioDraft.teamMembers
      .map((m, idx) => {
        const isYou = currentUser && isSamePerson(m, currentUser.name);
        return `
          <span class="inline-flex items-center gap-1.5 rounded-full border ${
            isYou ? "border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]" : "border-[#e5e7eb] bg-[#f7f8fa] text-[#111827]"
          } px-2.5 py-1 text-[11px] font-semibold">
            <span>${escapeHtml(getInitials(m))} · ${escapeHtml(m)}${isYou ? " (You)" : ""}</span>
            ${
              studioDraft!.teamMembers.length > 1
                ? `<button type="button" data-action="studio-remove-member" data-index="${idx}" class="text-[#64748b] hover:text-[#be123c]" aria-label="Remove member">✕</button>`
                : ""
            }
          </span>
        `;
      })
      .join("");

    const barsHtml = bars
      .map(
        (b) => `
        <div class="rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] p-3 text-xs">
          <div class="flex items-center justify-between font-semibold text-[#111827]">
            <span>${escapeHtml(b.name)}</span>
            <span class="font-mono-code text-[11px] text-[#3b49df]">${b.hours}h (${b.pct}%)</span>
          </div>
          <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e5e7eb]">
            <div class="h-full bg-[#3b49df]" style="width:${b.pct}%"></div>
          </div>
        </div>
      `
      )
      .join("");

    const tasksHtml = studioDraft.parsed.tasks
      .map((t, idx) => {
        const ownerOpts = studioDraft!.teamMembers
          .map(
            (m) =>
              `<option value="${escapeHtml(m)}" ${m === t.assignee ? "selected" : ""}>${escapeHtml(m)}</option>`
          )
          .join("");
        return `
          <div class="flex items-center justify-between gap-2 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-3 py-2.5 text-xs">
            <span class="min-w-0 flex-1 truncate font-medium text-[#111827]">${escapeHtml(t.title)}</span>
            <div class="flex shrink-0 items-center gap-1.5">
              <select data-action="studio-reassign-task" data-index="${idx}" class="rounded-md border border-[#c7cefa] bg-[#eef0ff] px-2 py-0.5 text-[11px] font-semibold text-[#3b49df] focus:outline-none">
                ${ownerOpts}
              </select>
              <span class="font-mono-code rounded border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[10px] text-[#4b5563]">${t.estimatedHours}h</span>
            </div>
          </div>
        `;
      })
      .join("");

    const rubricHtml = studioDraft.rubricItems
      .map(
        (r, idx) => `
        <div class="flex min-w-0 items-start justify-between gap-2 rounded-lg bg-[#f7f8fa] px-3 py-2 text-xs">
          <span class="min-w-0 flex-1 break-words text-[#111827]">${escapeHtml(r.text)}</span>
          <button type="button" data-action="studio-remove-rubric" data-index="${idx}" class="shrink-0 text-[#64748b] hover:text-[#be123c]">✕</button>
        </div>
      `
      )
      .join("");

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-5xl space-y-5 p-6">
        <!-- Metadata Strip -->
        <section class="space-y-3 rounded-xl border border-[#e5e7eb] bg-[#f7f8fa] p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <input
              id="studio-title-input"
              type="text"
              value="${escapeHtml(studioDraft.title)}"
              class="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-lg font-bold text-[#111827] hover:border-[#e5e7eb] hover:bg-white focus:border-[#3b49df] focus:bg-white focus:outline-none"
            />
            <span class="rounded-full bg-[#eef0ff] px-2.5 py-0.5 text-[10px] font-semibold text-[#3b49df]">
              ${studioDraft.parsed.mode === "ai" ? "Extracted by AI" : "Smart Split"}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2.5 text-xs">
            <label class="flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1">
              <span class="text-[#64748b]">Course</span>
              <select id="studio-course-select" class="bg-transparent font-semibold text-[#111827] focus:outline-none">${courseOptionsHtml}</select>
            </label>
            <label class="flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1">
              <span class="text-[#64748b]">Due</span>
              <input id="studio-due-input" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(studioDraft.dueAt))}" class="bg-transparent font-medium text-[#111827] focus:outline-none" />
            </label>
            <label class="flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1">
              <span class="text-[#64748b]">Weight</span>
              <input id="studio-weight-input" type="number" min="0" max="100" value="${studioDraft.weightPct}" class="font-mono-code w-12 bg-transparent font-semibold text-[#111827] focus:outline-none" />
              <span class="text-[#64748b]">%</span>
            </label>
          </div>
        </section>

        <!-- Group Members & Live Split -->
        <section class="space-y-3.5 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-semibold text-[#111827]">Group Members:</span>
              ${memberChipsHtml}
              <form id="studio-add-member-form" class="inline-flex items-center gap-1">
                <input name="memberName" placeholder="Add teammate…" class="w-28 rounded-lg border border-[#e5e7eb] px-2 py-1 text-xs focus:border-[#3b49df] focus:outline-none" />
                <button type="submit" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-white">+ Add</button>
              </form>
            </div>
            <button type="button" data-action="studio-rebalance" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-white">
              ↻ Auto-Rebalance
            </button>
          </div>
          <div class="grid gap-2.5 sm:grid-cols-3">${barsHtml}</div>
        </section>

        <!-- 2-Column Tasks & Persisted Rubric -->
        <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section class="min-w-0 space-y-3 rounded-xl border border-[#e5e7eb] bg-white p-5">
            <h2 class="text-sm font-semibold text-[#111827]">Proposed Sprint Tasks (${studioDraft.parsed.tasks.length})</h2>
            <div class="space-y-2">${tasksHtml}</div>
          </section>

          <section class="min-w-0 space-y-3 rounded-xl border border-[#e5e7eb] bg-white p-5">
            <div>
              <h2 class="text-sm font-semibold text-[#111827]">Persisted Rubric Deliverables (${studioDraft.rubricItems.length})</h2>
              <p class="mt-0.5 text-[11px] text-[#64748b]">Saved directly to your project workspace.</p>
            </div>
            <div class="space-y-2">${rubricHtml}</div>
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
      <span class="font-mono-code font-medium text-[#64748b]">${escapeHtml(course.code)}</span>
      <span class="text-[#cbd5e1]">/</span>
      <span class="truncate font-semibold text-[#111827]">${escapeHtml(assignment.title)}</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        ${
          gcalUrl
            ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="hidden rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa] sm:inline-flex">GCal ↗</a>`
            : ""
        }
        <a href="${escapeHtml(exportUrl)}" download="assignment-${escapeHtml(assignment.id)}.ics" class="hidden rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa] sm:inline-flex">Export .ics</a>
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

    const fairnessCardsHtml = Array.from(memberStats.entries())
      .map(([name, st]) => {
        const donePct = st.total > 0 ? Math.round((st.done / st.total) * 100) : 0;
        const allDone = st.total > 0 && st.done === st.total;
        return `
          <div class="min-w-0 rounded-lg border border-[#e5e7eb] bg-white p-2.5 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate font-semibold text-[#111827]">${escapeHtml(getInitials(name))} · ${escapeHtml(name)}</span>
              <span class="font-mono-code shrink-0 text-[10px] ${allDone ? "font-semibold text-[#0f766e]" : "text-[#3b49df]"}">${st.hours}h · ${st.done}/${st.total}${allDone ? " ✓" : ""}</span>
            </div>
            <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#f1f3f7]">
              <div class="h-full ${allDone ? "bg-[#0f766e]" : "bg-[#3b49df]"}" style="width:${st.total === 0 ? 0 : Math.max(8, donePct)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const assigneeChoices = Array.from(
      new Set([
        ...(course.members?.map((m) => m.name) ?? []),
        ...sprintTasks.map((t) => t.assignee).filter(Boolean),
        ...(currentUser ? [currentUser.name] : []),
      ])
    );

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
        ? `<div class="rounded-lg border border-dashed border-[#e5e7eb] bg-[#f7f8fa] px-4 py-6 text-center text-xs text-[#64748b]">No tasks in this view. Add a task below or re-parse your brief PDF.</div>`
        : filteredTasks
            .map((t) => {
              const ownerOpts = Array.from(new Set([...assigneeChoices, t.assignee]))
                .map(
                  (name) =>
                    `<option value="${escapeHtml(name)}" ${name === t.assignee ? "selected" : ""}>${escapeHtml(name)}</option>`
                )
                .join("");
              return `
                <div class="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa]/70 px-3 py-2.5 text-xs hover:border-[#d1d5db]">
                  <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      data-action="toggle-sprint-task"
                      data-task-id="${escapeHtml(t.id)}"
                      ${t.completed ? "checked" : ""}
                      class="h-4 w-4 rounded border-[#d1d5db] text-[#3b49df] accent-[#3b49df]"
                    />
                    <span class="truncate font-medium ${t.completed ? "text-[#64748b] line-through" : "text-[#111827]"}">${escapeHtml(t.title)}</span>
                  </label>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <select
                      data-action="reassign-task"
                      data-task-id="${escapeHtml(t.id)}"
                      aria-label="Task assignee"
                      class="rounded-md border border-[#c7cefa] bg-[#eef0ff] px-2 py-0.5 text-[11px] font-semibold text-[#3b49df] focus:outline-none"
                    >
                      ${ownerOpts}
                    </select>
                    <span class="font-mono-code rounded border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[10px] text-[#4b5563]">${t.estimatedHours}h</span>
                    <button type="button" data-action="delete-sprint-task" data-task-id="${escapeHtml(t.id)}" title="Delete task" aria-label="Delete task" class="inline-flex h-5 w-5 items-center justify-center rounded text-[#64748b] hover:bg-[#fff1f2] hover:text-[#be123c]">${ICON_TRASH}</button>
                  </div>
                </div>
              `;
            })
            .join("");

    const rubricItems: RubricItemNode[] = Array.isArray(assignment.rubricItems)
      ? assignment.rubricItems
      : [];
    const rubricCheckedCount = rubricItems.filter((r) => r.checked).length;
    const rubricHtml =
      rubricItems.length === 0
        ? `<p class="text-xs text-[#64748b]">No rubric deliverables yet. Add one below or re-parse a brief PDF.</p>`
        : rubricItems
            .map(
              (r) => `
              <div class="flex min-w-0 items-start justify-between gap-2 rounded-lg bg-[#f7f8fa] px-2.5 py-2 text-xs">
                <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                  <input type="checkbox" data-action="toggle-rubric-item" data-rubric-id="${escapeHtml(r.id)}" ${r.checked ? "checked" : ""} class="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[#d1d5db] accent-[#0f766e]" />
                  <span class="min-w-0 flex-1 break-words ${r.checked ? "text-[#64748b] line-through" : "text-[#111827]"}">${escapeHtml(r.text)}</span>
                </label>
                <button type="button" data-action="delete-rubric-item" data-rubric-id="${escapeHtml(r.id)}" class="shrink-0 text-[#64748b] hover:text-[#be123c]" aria-label="Delete deliverable">✕</button>
              </div>
            `
            )
            .join("");

    const quickLinks: QuickLinkNode[] = Array.isArray(assignment.quickLinks)
      ? assignment.quickLinks
      : [];
    const quickLinksHtml =
      quickLinks.length === 0
        ? `<p class="text-xs text-[#64748b]">Pin your GitHub repo, Google Doc, or Slides here.</p>`
        : quickLinks
            .map((lnk) => {
              let host = lnk.url;
              try {
                host = new URL(lnk.url).hostname.replace(/^www\./, "");
              } catch {
                // keep raw url
              }
              return `
                <div class="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-[#f7f8fa] px-2.5 py-2 text-xs">
                  <a href="${escapeHtml(lnk.url)}" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 truncate font-medium text-[#111827] hover:text-[#3b49df]">
                    ${escapeHtml(lnk.label)}
                  </a>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <span class="font-mono-code text-[10px] text-[#3b49df]">${escapeHtml(host)} ↗</span>
                    <button type="button" data-action="delete-quick-link" data-link-id="${escapeHtml(lnk.id)}" class="text-[#64748b] hover:text-[#be123c]" aria-label="Remove link">✕</button>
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
    const statusChipClass =
      assignment.status === "DONE"
        ? "bg-[#ecfdf5] text-[#0f766e] border-[#a7f3d0]"
        : assignment.status === "IN_PROGRESS"
          ? "bg-[#eef0ff] text-[#3b49df] border-[#c7cefa]"
          : "bg-[#f1f3f7] text-[#4b5563] border-[#e5e7eb]";

    const addAssigneeOptions = assigneeChoices
      .map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`)
      .join("");

    const fairnessMetrics = computeFairnessMetrics(memberStats);
    const linkedReportUrl = findLinkedReportUrl(assignment);
    const reportAuditEntry = reportAuditByAssignment.get(assignment.id);
    const isAutoSyncing = reportAutoSyncAssignmentId === assignment.id;

    let reportAuditResultHtml = "";
    if (reportAuditEntry) {
      if (reportAuditEntry.error && reportAuditEntry.audit.wordCount === 0) {
        reportAuditResultHtml = `
          <div class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-2 text-xs text-[#be123c]">
            ${escapeHtml(reportAuditEntry.error)}
          </div>
        `;
      } else {
        const { audit, prevWordCount, error } = reportAuditEntry;
        const wordDelta =
          prevWordCount !== null ? audit.wordCount - prevWordCount : null;
        const deltaStr =
          wordDelta !== null && wordDelta !== 0
            ? ` (${wordDelta > 0 ? `+${wordDelta}` : wordDelta} since last scan)`
            : "";
        const checkedTime = new Date(audit.checkedAt).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });

        const rubricEvidenceHtml = audit.rubricResults
          .map((r) => {
            const pill =
              r.status === "DONE"
                ? `<span class="shrink-0 rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">Met ✓</span>`
                : r.status === "PARTIAL"
                  ? `<span class="shrink-0 rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10px] font-semibold text-[#b45309]">Partial</span>`
                  : `<span class="shrink-0 rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-semibold text-[#be123c]">Missing</span>`;
            return `
              <div class="min-w-0 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa]/70 px-2.5 py-2 text-[11px]">
                <div class="flex items-start justify-between gap-2">
                  <span class="min-w-0 flex-1 break-words font-semibold text-[#111827]">${escapeHtml(r.text)}</span>
                  ${pill}
                </div>
                ${
                  r.evidence
                    ? `<p class="mt-0.5 break-words text-[11px] text-[#4b5563]">${escapeHtml(r.evidence)}</p>`
                    : ""
                }
              </div>
            `;
          })
          .join("");

        reportAuditResultHtml = `
          <div class="space-y-2.5 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] p-3">
            ${
              error
                ? `<div class="rounded border border-[#fecdd3] bg-[#fff1f2] px-2.5 py-1.5 text-[11px] text-[#be123c]">${escapeHtml(error)}</div>`
                : ""
            }
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="tabular-nums text-sm font-bold text-[#111827]">${audit.overallProgressPct}% Rubric Ready</span>
                <span class="rounded-full bg-[#eef0ff] px-2 py-0.5 text-[10px] font-semibold text-[#3b49df]">${escapeHtml(formatReportSourceLabel(audit.sourceType))} · ${audit.mode === "ai" ? "AI" : "Heuristic"}</span>
              </div>
              <span class="font-mono-code text-[10px] text-[#64748b]">${audit.wordCount} words${escapeHtml(deltaStr)} · ${escapeHtml(checkedTime)}</span>
            </div>
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-white">
              <div class="h-full bg-[#0f766e] transition-all" style="width:${audit.overallProgressPct}%"></div>
            </div>
            <p class="break-words text-xs text-[#4b5563]">${escapeHtml(audit.summary)}</p>
            ${
              rubricEvidenceHtml
                ? `<div class="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">${rubricEvidenceHtml}</div>`
                : ""
            }
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label class="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#4b5563]">
                <input type="checkbox" data-action="toggle-report-autocheck" ${autoCheckOnReportScan ? "checked" : ""} class="h-3.5 w-3.5 rounded border-[#d1d5db] accent-[#3b49df]" />
                <span>Auto-check matching rubric &amp; tasks</span>
              </label>
              <button type="button" data-action="apply-report-audit" class="rounded-lg border border-[#c7cefa] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-[#eef0ff]">
                Apply Progress Now
              </button>
            </div>
          </div>
        `;
      }
    }

    centerBodyEl!.innerHTML = `
      <!-- Project Header + Always-On Team Fairness Bar -->
      <section class="border-b border-[#e5e7eb] px-6 py-5">
        <div class="mx-auto max-w-6xl space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h1 class="min-w-0 break-words text-xl font-bold text-[#111827] sm:text-2xl">${escapeHtml(assignment.title)}</h1>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" class="rounded-full bg-[#fef3c7] px-2.5 py-1 text-[11px] font-semibold text-[#b45309] hover:opacity-90">
                ${assignment.dueAt ? `Due ${escapeHtml(formatShortDue(assignment.dueAt))}${relDue ? ` (${escapeHtml(relDue)})` : ""}` : "Set due date"} ▾
              </button>
              <button type="button" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" class="font-mono-code rounded-full bg-[#f1f3f7] px-2.5 py-1 text-[11px] font-medium text-[#4b5563] hover:bg-[#e5e7eb]">
                Weight: ${assignment.weightPct}% ▾
              </button>
              <button type="button" data-action="cycle-assignment-status" class="rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusChipClass}">
                Status: ${statusLabel} ▾
              </button>
            </div>
          </div>

          <!-- Always-On Live Team Fairness Bar -->
          <div class="flex flex-col gap-3 rounded-xl border border-[#e5e7eb] bg-[#f7f8fa] p-3.5 lg:flex-row lg:items-center">
            <div class="shrink-0 lg:w-52">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-bold tracking-wider text-[#64748b]">TEAM FAIRNESS</span>
                ${
                  fairnessMetrics
                    ? `<span class="rounded-full border px-2 py-0.5 text-[10px] font-semibold ${fairnessMetrics.badgeClass}">${escapeHtml(fairnessMetrics.label)}</span>`
                    : `<span class="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">Live</span>`
                }
              </div>
              <div class="tabular-nums mt-0.5 text-xs font-semibold text-[#111827]">
                ${completedCount} / ${sprintTasks.length} tasks done · ${Math.round(totalHours * 10) / 10}h total
              </div>
            </div>
            <div class="grid min-w-0 flex-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              ${fairnessCardsHtml}
            </div>
          </div>
        </div>
      </section>

      <!-- 2-Column Project Execution Body -->
      <section class="mx-auto grid max-w-6xl gap-5 p-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <!-- Left: Live Report Progress Auditor + Tasks Checklist -->
        <div class="min-w-0 space-y-4">
          <section class="space-y-3 rounded-xl border border-[#e5e7eb] bg-white p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <h2 class="text-sm font-semibold text-[#111827]">Live Report Progress</h2>
                  <span class="rounded-full bg-[#eef0ff] px-2 py-0.5 text-[10px] font-semibold text-[#3b49df]">Google Docs · Word Online · GitHub</span>
                </div>
                <p class="mt-0.5 text-[11px] text-[#64748b]">Link a public report ("Anyone with the link can view") so AI can verify rubric progress in real time.</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-action="toggle-report-autosync"
                  class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${isAutoSyncing ? "border-[#a7f3d0] bg-[#ecfdf5] text-[#0f766e]" : "border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563] hover:bg-white"}"
                >
                  <span class="h-1.5 w-1.5 rounded-full ${isAutoSyncing ? "animate-pulse bg-[#0f766e]" : "bg-[#94a3b8]"}"></span>
                  <span>${isAutoSyncing ? "Auto-Sync ON (20s)" : "Auto-Sync (20s)"}</span>
                </button>
                <label class="cursor-pointer rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4b5563] hover:border-[#d1d5db] hover:text-[#111827]">
                  <span>Upload .docx/.txt</span>
                  <input id="report-audit-file" type="file" accept=".docx,.txt,.md" class="hidden" />
                </label>
              </div>
            </div>

            <form id="report-audit-form" class="flex flex-wrap gap-2">
              <input
                name="reportUrl"
                type="url"
                value="${escapeHtml(linkedReportUrl)}"
                placeholder="Paste public Google Docs, OneDrive/SharePoint Word, or GitHub URL…"
                class="min-w-0 flex-1 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none"
              />
              <button
                type="submit"
                class="inline-flex items-center gap-1.5 rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]"
              >
                ${ICON_SPARKLES}
                <span>${linkedReportUrl ? "Scan Now" : "Link & Scan"}</span>
              </button>
            </form>

            ${reportAuditResultHtml}
          </section>

          <div class="space-y-3.5 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" data-action="filter-tasks" data-filter="all" class="rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${activeTaskFilter === "all" ? "border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]" : "border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563]"}">
                All Tasks (${sprintTasks.length})
              </button>
              <button type="button" data-action="filter-tasks" data-filter="mine" class="rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${activeTaskFilter === "mine" ? "border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]" : "border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563]"}">
                My Tasks (${myTasks.length})
              </button>
              <button type="button" data-action="filter-tasks" data-filter="remaining" class="rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${activeTaskFilter === "remaining" ? "border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]" : "border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563]"}">
                Remaining (${remainingTasks.length})
              </button>
            </div>
            <button type="button" data-action="rebalance-workspace-tasks" class="rounded-lg border border-[#c7cefa] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-[#eef0ff]">
              ↻ Re-balance Workload
            </button>
          </div>

          <div class="space-y-2">${tasksListHtml}</div>

          <form id="inline-task-form" class="flex flex-wrap gap-2 pt-2">
            <input name="title" required maxlength="160" placeholder="Add a sprint task…" class="min-w-0 flex-1 rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none" />
            <select name="assignee" class="rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-2 text-xs font-medium text-[#111827] focus:border-[#3b49df] focus:outline-none">
              ${addAssigneeOptions}
            </select>
            <input name="estimatedHours" type="number" min="0.5" step="0.5" value="2" class="font-mono-code w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            <button type="submit" class="rounded-lg bg-[#3b49df] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
              + Add
            </button>
          </form>
          </div>
        </div>

        <!-- Right: Persisted Rubric Deliverables + Team Quick Links -->
        <div class="min-w-0 space-y-4">
          <section class="space-y-3 rounded-xl border border-[#e5e7eb] bg-white p-4">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold text-[#111827]">Rubric &amp; Deliverables</h2>
              <span class="tabular-nums rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">${rubricCheckedCount} / ${rubricItems.length}</span>
            </div>
            <div class="space-y-1.5">${rubricHtml}</div>
            <form id="inline-rubric-form" class="flex gap-1.5">
              <input name="text" required maxlength="240" placeholder="Add deliverable criterion…" class="min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2.5 py-1.5 text-xs focus:border-[#3b49df] focus:outline-none" />
              <button type="submit" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1.5 text-[11px] font-semibold text-[#3b49df] hover:bg-white">+ Add</button>
            </form>
            <label class="block cursor-pointer rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-3 py-1.5 text-center text-[11px] font-medium text-[#4b5563] hover:border-[#d1d5db] hover:text-[#111827]">
              <span>Re-upload / Parse Brief PDF</span>
              <input id="workspace-reparse-file" type="file" accept=".pdf,.docx,.txt,.md,image/*" class="hidden" />
            </label>
          </section>

          <section class="space-y-3 rounded-xl border border-[#e5e7eb] bg-white p-4">
            <h2 class="text-sm font-semibold text-[#111827]">Team Quick Links</h2>
            <div class="space-y-1.5">${quickLinksHtml}</div>
            <form id="inline-link-form" class="space-y-1.5 pt-1">
              <input name="label" required maxlength="80" placeholder="Label (e.g. GitHub Repo)" class="w-full rounded-lg border border-[#e5e7eb] px-2.5 py-1.5 text-xs focus:border-[#3b49df] focus:outline-none" />
              <div class="flex gap-1.5">
                <input name="url" type="url" required placeholder="https://..." class="min-w-0 flex-1 rounded-lg border border-[#e5e7eb] px-2.5 py-1.5 text-xs focus:border-[#3b49df] focus:outline-none" />
                <button type="submit" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1.5 text-[11px] font-semibold text-[#3b49df] hover:bg-white">Pin</button>
              </div>
            </form>
          </section>
        </div>
      </section>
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

  function renderScheduleView(): void {
    const manageMembersBtn = document.getElementById("manage-members-btn");
    manageMembersBtn?.classList.add("hidden");
    manageMembersBtn?.classList.remove("inline-flex");

    centerHeaderEl!.innerHTML = `
      <span class="text-sm font-semibold text-[#111827]">Schedule &amp; Conflict Radar</span>
    `;
    if (centerHeaderExtraEl) {
      centerHeaderExtraEl.innerHTML = `
        <a href="/api/calendar/export.ics" download="synqronize-schedule.ics" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white">
          Export Full Semester (.ics)
        </a>
      `;
    }

    const conflictSummary = detectAssignmentConflicts(courses);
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
      conflictSummary.conflicts.length > 0
        ? `
          <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#be123c] bg-[#fff1f2] p-4">
            <div>
              <h2 class="text-sm font-semibold text-[#be123c]">${conflictSummary.conflicts.length} Deadline Collision${conflictSummary.conflicts.length === 1 ? "" : "s"} Detected</h2>
              <p class="mt-0.5 text-xs text-[#4b5563]">Multiple assignments fall within 2 hours of each other. Consider shifting one due date.</p>
            </div>
            <span class="rounded-full border border-[#be123c] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#be123c]">Action Recommended</span>
          </div>
        `
        : `
          <div class="rounded-xl border border-[#a7f3d0] bg-[#ecfdf5] p-4 text-xs font-semibold text-[#0f766e]">
            All scheduled deadlines are conflict-free.
          </div>
        `;

    const cardsHtml =
      upcoming.length === 0
        ? `<div class="rounded-xl border border-dashed border-[#e5e7eb] bg-[#f7f8fa] p-8 text-center text-xs text-[#64748b]">No scheduled deadlines yet. Add a due date to any project to track collisions here.</div>`
        : upcoming
            .map(({ course, assignment }) => {
              const hasConflict = conflictSummary.conflictingIds.has(assignment.id);
              const gcalUrl = buildGoogleCalendarUrl(assignment, course.code);
              const tasks = assignment.sprintTasks ?? [];
              const done = tasks.filter((t) => t.completed).length;
              const rel = formatRelativeDue(assignment.dueAt);

              return `
                <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border ${hasConflict ? "border-[#be123c]" : "border-[#e5e7eb]"} bg-white p-4">
                  <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-mono-code rounded bg-[#f1f3f7] px-2 py-0.5 text-[10px] font-semibold text-[#4b5563]">${escapeHtml(course.code)}</span>
                      <span class="text-sm font-semibold text-[#111827]">${escapeHtml(assignment.title)}</span>
                      ${hasConflict ? `<span class="rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-semibold text-[#be123c]">Overlap Conflict</span>` : ""}
                    </div>
                    <p class="text-xs text-[#4b5563]">
                      ${escapeHtml(formatFullDue(assignment.dueAt))}${rel ? ` (${escapeHtml(rel)})` : ""} · ${done} / ${tasks.length} tasks · Weight ${assignment.weightPct}%
                    </p>
                  </div>
                  <div class="flex items-center gap-2">
                    ${
                      hasConflict
                        ? `<button type="button" data-action="resolve-conflict" data-id="${escapeHtml(assignment.id)}" class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-1.5 text-[11px] font-semibold text-[#be123c] hover:bg-white">Shift Target -24h</button>`
                        : ""
                    }
                    <button type="button" data-action="select-assignment" data-id="${escapeHtml(assignment.id)}" class="rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-3 py-1.5 text-[11px] font-semibold text-[#111827] hover:bg-white">
                      Open Project
                    </button>
                    ${
                      gcalUrl
                        ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-[11px] font-semibold text-[#3b49df] hover:bg-white">GCal ↗</a>`
                        : ""
                    }
                  </div>
                </div>
              `;
            })
            .join("");

    centerBodyEl!.innerHTML = `
      <div class="mx-auto max-w-4xl space-y-5 p-6 sm:p-8">
        ${conflictBanner}
        <div class="space-y-2.5">
          <div class="text-[11px] font-bold tracking-wider text-[#64748b]">UPCOMING DEADLINES (${upcoming.length})</div>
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
      <span class="font-mono-code font-medium text-[#64748b]">SYNQRONIZE</span>
      <span class="text-[#cbd5e1]">/</span>
      <span class="font-semibold text-[#111827]">Settings</span>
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
          class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
            active
              ? "border-[#c7cefa] bg-[#eef0ff] font-semibold text-[#3b49df]"
              : "border-[#e5e7eb] bg-[#f7f8fa] font-medium text-[#4b5563] hover:border-[#d1d5db] hover:text-[#111827]"
          }"
        >
          ${hasSaved ? `<span class="h-1.5 w-1.5 rounded-full bg-[#0f766e]" title="Encrypted key saved"></span>` : ""}
          <span>${escapeHtml(p.label)}</span>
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
      <div class="mx-auto max-w-3xl space-y-5 p-6 sm:p-8">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-xl font-bold text-[#111827]">Settings</h1>
            <p class="mt-0.5 text-xs text-[#4b5563]">Manage your profile, AI provider keys, and workspace preferences.</p>
          </div>
          <button
            type="button"
            data-action="nav-home"
            class="rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa] hover:text-[#111827]"
          >
            ← Back to Home
          </button>
        </div>

        <section class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex min-w-0 items-center gap-3.5">
            <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#c7cefa] bg-[#eef0ff] text-sm font-bold text-[#3b49df]">
              ${escapeHtml(currentUser?.avatarInitials ?? "SY")}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="truncate text-sm font-semibold text-[#111827]">${escapeHtml(currentUser?.name ?? "Signed In")}</h2>
                <span class="rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">Neon Auth</span>
              </div>
              <p class="mt-0.5 truncate text-xs text-[#4b5563]">${escapeHtml(currentUser?.email ?? "")}</p>
            </div>
          </div>
          <button
            type="button"
            data-action="sign-out"
            class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3.5 py-2 text-xs font-semibold text-[#be123c] hover:bg-white"
          >
            Sign Out
          </button>
        </section>

        <form id="settings-byok-form" class="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-[#111827]">Bring Your Own Key (BYOK) AI</h2>
            <span id="byok-status-badge" class="rounded-full bg-[#eef0ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#3b49df]">${escapeHtml(formatByokBadge(byokConfig))}</span>
          </div>

          <div class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] p-3 text-xs text-[#4b5563]">
            Encrypted at rest with <strong>AES-256-GCM</strong>. Keys are never stored in your browser or returned in plaintext.
          </div>

          <div class="flex flex-wrap gap-2">${providerPillsHtml}</div>

          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Provider</span>
              <select id="settings-byok-provider" name="provider" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none">
                ${providerOptionsHtml}
              </select>
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Model</span>
              <select id="settings-byok-model" name="model" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none">
                ${modelOptionsHtml}
              </select>
            </label>
          </div>

          <label id="settings-byok-custom-model-wrap" class="${isPresetModel ? "hidden " : ""}block text-xs">
            <span class="font-medium text-[#4b5563]">Custom Model ID</span>
            <input id="settings-byok-custom-model" name="customModel" type="text" value="${escapeHtml(isPresetModel ? "" : activeModel)}" placeholder="e.g. ${escapeHtml(selectedOpt.defaultModel)}" class="font-mono-code mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>

          <label class="block text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-[#4b5563]">API Key (${escapeHtml(selectedOpt.label)})</span>
              ${
                savedKeyMeta
                  ? `<span class="font-mono-code rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]">Saved · ${escapeHtml(savedKeyMeta.maskedKey)}</span>`
                  : `<span class="text-[11px] text-[#64748b]">No key saved yet</span>`
              }
            </div>
            <input id="byok-key-input" name="apiKey" type="password" value="" placeholder="${savedKeyMeta ? `Leave blank to keep ${savedKeyMeta.maskedKey}, or paste new key…` : escapeHtml(selectedOpt.placeholder)}" class="font-mono-code mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div class="flex items-center gap-2.5">
              <button type="button" data-action="settings-byok-ping" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white">
                Test Connection
              </button>
              <span id="byok-ping-status" class="hidden text-xs"></span>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" data-action="settings-byok-revoke" class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-1.5 text-xs font-medium text-[#be123c] hover:bg-white">
                Revoke Key
              </button>
              <button type="submit" class="rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
                Save Key Config
              </button>
            </div>
          </div>
        </form>

        <section class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div>
            <h2 class="text-sm font-semibold text-[#111827]">Installable Desktop App &amp; Offline Cache</h2>
            <p class="mt-0.5 text-xs text-[#4b5563]">Access cached courses and deadlines even without an internet connection.</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              id="settings-pwa-install-btn"
              type="button"
              class="${deferredInstallPrompt ? "" : "hidden "}rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white"
            >
              Install App
            </button>
            <button
              type="button"
              data-action="clear-local-cache"
              class="rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa]"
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
      "rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]";

    if (mode.kind === "create-course") {
      modalTitleEl.textContent = "New Course";
      modalSubmitEl.textContent = "Create Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Course Code</span>
          <input name="code" required maxlength="32" placeholder="CSCI 3302" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Course Title</span>
          <input name="title" required maxlength="120" placeholder="Distributed Systems" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "edit-course") {
      modalTitleEl.textContent = "Edit Course";
      modalSubmitEl.textContent = "Save Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Course Code</span>
          <input name="code" required maxlength="32" value="${escapeHtml(mode.course.code)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Course Title</span>
          <input name="title" required maxlength="120" value="${escapeHtml(mode.course.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "create-assignment") {
      modalTitleEl.textContent = "New Blank Project";
      modalSubmitEl.textContent = "Create Project";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Project / Assignment Title</span>
          <input name="title" required autofocus maxlength="160" placeholder="Raft Consensus Lab" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="20" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Due Date</span>
            <input name="dueAt" type="datetime-local" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>
        </div>
      `;
    } else if (mode.kind === "edit-assignment") {
      modalTitleEl.textContent = "Edit Project Details";
      modalSubmitEl.textContent = "Save Changes";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Title</span>
          <input name="title" required maxlength="160" value="${escapeHtml(mode.assignment.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="${mode.assignment.weightPct}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Status</span>
            <select name="status" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none">
              <option value="TODO" ${mode.assignment.status === "TODO" ? "selected" : ""}>TODO</option>
              <option value="IN_PROGRESS" ${mode.assignment.status === "IN_PROGRESS" ? "selected" : ""}>IN_PROGRESS</option>
              <option value="DONE" ${mode.assignment.status === "DONE" ? "selected" : ""}>DONE</option>
            </select>
          </label>
        </div>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Due Date</span>
          <input name="dueAt" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(mode.assignment.dueAt))}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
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
        "rounded-lg bg-[#be123c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#9f1239]";
      modalFieldsEl.innerHTML = `
        <p class="text-xs text-[#4b5563]">
          Are you sure you want to delete <strong class="text-[#111827]">${escapeHtml(mode.label)}</strong>?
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
        ? `<p class="text-xs text-[#64748b]">Loading members…</p>`
        : currentMembers
            .map((m) => {
              const isSelf = currentUser?.id === m.userId;
              const canRemove = (isOwner && m.role !== "OWNER") || (isSelf && m.role !== "OWNER");
              return `
                <div class="flex items-center justify-between gap-2 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-3 py-2 text-xs">
                  <div class="flex min-w-0 items-center gap-2.5">
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#eef0ff] text-[10px] font-bold text-[#3b49df]">${escapeHtml(m.avatarInitials)}</span>
                    <div class="min-w-0">
                      <div class="truncate font-semibold text-[#111827]">${escapeHtml(m.name)}${isSelf ? " (You)" : ""}</div>
                      <div class="truncate text-[11px] text-[#64748b]">${escapeHtml(m.email)}</div>
                    </div>
                  </div>
                  <div class="flex shrink-0 items-center gap-1.5">
                    <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      m.role === "OWNER" ? "bg-[#eef0ff] text-[#3b49df]" : "border border-[#e5e7eb] bg-white text-[#4b5563]"
                    }">${m.role}</span>
                    ${
                      canRemove
                        ? `<button type="button" data-action="remove-course-member" data-course-id="${escapeHtml(course.id)}" data-user-id="${escapeHtml(m.userId)}" class="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#be123c] hover:bg-[#fff1f2]">${isSelf ? "Leave" : "Remove"}</button>`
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
            <div class="text-[10px] font-semibold tracking-wider text-[#64748b]">PENDING EMAIL INVITES</div>
            ${emailInvites
              .map(
                (inv) => `
                <div class="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[#d1d5db] px-3 py-1.5 text-xs">
                  <span class="truncate text-[#4b5563]">${escapeHtml(inv.email ?? "")}</span>
                  <div class="flex items-center gap-2">
                    <span class="rounded bg-[#fef3c7] px-1.5 py-0.5 text-[10px] font-medium text-[#b45309]">Pending</span>
                    ${
                      isOwner
                        ? `<button type="button" data-action="revoke-course-invite" data-course-id="${escapeHtml(course.id)}" data-invite-id="${escapeHtml(inv.id)}" class="text-[11px] text-[#64748b] hover:text-[#be123c]">Revoke</button>`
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
        <div class="space-y-2 rounded-xl border border-[#e5e7eb] bg-[#f7f8fa] p-3">
          <div class="flex items-center gap-2">
            <input id="invite-email-input" type="email" placeholder="teammate@university.edu" class="flex-1 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            <button type="button" data-action="add-member-email" data-course-id="${escapeHtml(course.id)}" class="rounded-lg bg-[#3b49df] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
              Add
            </button>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1">
            <span class="text-[11px] text-[#64748b]">Or share an invite link with teammates:</span>
            <button type="button" id="copy-invite-link-btn" data-action="copy-invite-link" data-course-id="${escapeHtml(course.id)}" class="rounded-lg border border-[#c7cefa] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3b49df] hover:bg-[#eef0ff]">
              Copy Invite Link
            </button>
          </div>
        </div>
      `
          : `<p class="text-[11px] text-[#64748b]">Only the course owner can invite or remove other teammates.</p>`
      }
      <div class="space-y-1.5">
        <div class="text-[10px] font-semibold tracking-wider text-[#64748b]">MEMBERS (${currentMembers.length})</div>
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
          statusEl.className = "text-xs text-[#4b5563]";
        }
        void testByokKey(byokConfig.userId, { provider, apiKey, model })
          .then((res) => {
            if (statusEl) {
              statusEl.textContent = `✓ Connected to ${res.provider} (${res.latencyMs ?? 0}ms)`;
              statusEl.className = "text-xs font-medium text-[#0f766e]";
            }
          })
          .catch((err) => {
            if (statusEl) {
              statusEl.textContent = `✕ ${err instanceof Error ? err.message : "Ping failed"}`;
              statusEl.className = "text-xs font-medium text-[#be123c]";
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
        studioDraft = null;
        courses = [];
        window.localStorage.removeItem("synqronize:courses:cache:v1");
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
        showToast("Sample brief loaded — click Analyze Brief →");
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
      const pane = btn.dataset.mobilePane as MobilePane;
      if (pane === "schedule") {
        activeView = "schedule";
        persistState({ ...state, activeMobilePane: "workspace" });
      } else if (pane === "workspace") {
        if (activeView === "schedule") activeView = "home";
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
    const nameEl = document.getElementById("user-display-name");
    if (avatarEl) avatarEl.textContent = user.avatarInitials;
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
        ? "rounded-md bg-white py-1.5 font-semibold text-[#111827] shadow-2xs"
        : "rounded-md py-1.5 font-medium text-[#4b5563] hover:text-[#111827]";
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

    try {
      const cfg = await fetchAuthConfig();
      neonAuthBaseUrl = cfg.neonAuthBaseUrl;
    } catch {
      // fallback handled on click
    }

    const verifier = params.get("neon_auth_session_verifier");
    const isNeonCallback = params.get("auth") === "neon" || Boolean(verifier);

    if (params.has("auth") || params.has("neon_auth_session_verifier") || params.has("invite")) {
      window.history.replaceState({}, "", window.location.pathname);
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
