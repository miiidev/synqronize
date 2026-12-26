import {
  BYOK_PROVIDER_OPTIONS,
  buildByokRequestHeaders,
  clearBrowserByokKey,
  formatByokBadge,
  loadByokConfig,
  saveByokConfig,
  type ByokLocalConfig,
  type ByokProvider,
  type ByokStorageMode,
} from "../lib/byokClient.js";
import {
  buildGoogleCalendarUrl,
  detectAssignmentConflicts,
} from "../lib/calendarLinks.js";
import {
  formatPresenceLabel,
  type PresenceMember,
} from "../lib/collabState.js";
import { RealtimeClient } from "../lib/realtimeClient.js";
import {
  computeWorkloadPercentages,
  parseTeamMembersInput,
} from "../lib/sprintView.js";
import {
  acceptInviteApi,
  addCourseMemberByEmail,
  createAssignment,
  createCourse,
  createCourseAssignment,
  createCourseInviteLink,
  createSprintTasks,
  createTopic,
  deleteAssignment,
  deleteCourse,
  deleteSprintTask,
  deleteTopic,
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
  updateTopic,
  type ByokKeyMetadataDto,
  type ParsedBriefDto,
} from "../lib/workspaceApi.js";
import {
  computeGridTemplate,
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
  type TopicNode,
  type WorkspacePersistedState,
  type WorkspaceTab,
} from "../lib/workspaceState.js";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type ModalMode =
  | { kind: "create-course" }
  | { kind: "edit-course"; course: CourseNode }
  | { kind: "create-topic"; courseId: string }
  | { kind: "edit-topic"; topic: TopicNode }
  | { kind: "create-assignment"; courseId: string }
  | { kind: "edit-assignment"; assignment: AssignmentNode }
  | { kind: "byok-settings" }
  | { kind: "manage-members"; course: CourseNode }
  | { kind: "confirm-delete"; entityType: "course" | "topic" | "assignment"; id: string; label: string };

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

const ICON_CHEVRON_DOWN = `<svg class="h-3.5 w-3.5 shrink-0 text-[#64748b]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 8l4 4 4-4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHEVRON_RIGHT = `<svg class="h-3.5 w-3.5 shrink-0 text-[#64748b]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M8 6l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_PLUS = `<svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke-linecap="round"/></svg>`;
const ICON_EDIT = `<svg class="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M13.5 3.5l3 3L6.5 16.5H3.5v-3L13.5 3.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_TRASH = `<svg class="h-3 w-3" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M5 6h10M8 6V4h4v2M7 6v10h6V6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHECK = `<svg class="h-3.5 w-3.5 shrink-0 text-[#0f766e]" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 10.5l3.5 3.5L15 7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_SPARKLES = `<svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3l1.5 4.5L16 9l-4.5 1.5L10 15l-1.5-4.5L4 9l4.5-1.5L10 3z" stroke-linejoin="round"/></svg>`;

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

export function initWorkspace(): void {
  const shellEl = document.getElementById("workspace-shell");
  const leftPaneEl = document.getElementById("pane-left");
  const centerPaneEl = document.getElementById("pane-center");
  const rightPaneEl = document.getElementById("pane-right");
  const treeContainerEl = document.getElementById("hierarchy-tree");
  const searchInputEl = document.getElementById("hierarchy-search") as HTMLInputElement | null;
  const healthPillEl = document.getElementById("api-health-pill");
  const installBtnEl = document.getElementById("pwa-install-btn");
  const offlineBannerEl = document.getElementById("offline-banner");
  const toastEl = document.getElementById("workspace-toast");
  const centerHeaderEl = document.getElementById("center-breadcrumb");
  const centerBodyEl = document.getElementById("center-workspace-body");
  const scheduleBodyEl = document.getElementById("schedule-pane-body");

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
    !rightPaneEl ||
    !treeContainerEl ||
    !centerHeaderEl ||
    !centerBodyEl ||
    !scheduleBodyEl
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
  let activeView: "workspace" | "settings" = "workspace";
  let serverByokKeys: ByokKeyMetadataDto[] = [];
  let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  let isOffline = !navigator.onLine;
  let toastTimer: number | undefined;

  function setButtonBusy(
    btn: HTMLButtonElement | null | undefined,
    busy: boolean,
    busyLabel?: string
  ): void {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origLabel) {
        btn.dataset.origLabel = btn.textContent ?? "";
      }
      btn.disabled = true;
      btn.classList.add("opacity-70", "cursor-wait");
      if (busyLabel) btn.textContent = busyLabel;
    } else {
      btn.disabled = false;
      btn.classList.remove("opacity-70", "cursor-wait");
      if (btn.dataset.origLabel !== undefined) {
        btn.textContent = btn.dataset.origLabel;
        delete btn.dataset.origLabel;
      }
    }
  }

  let socketConnected = false;
  let presenceMembers: PresenceMember[] = [];
  let parsedBrief: ParsedBriefDto | null = null;
  let teamMembersRaw = "Syahmi, Aina, Faris";
  let byokConfig: ByokLocalConfig = loadByokConfig(window.localStorage);

  function renderByokBadge(): void {
    const badge = document.getElementById("byok-status-badge");
    if (badge) {
      badge.textContent = formatByokBadge(byokConfig);
    }
  }

  function renderSettingsGearState(): void {
    const gearBtn = document.getElementById("sidebar-settings-btn");
    if (!gearBtn) return;
    gearBtn.className =
      activeView === "settings"
        ? "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#c7cefa] bg-[#eef0ff] text-[#3b49df]"
        : "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#eef0ff] hover:text-[#3b49df]";
  }

  async function syncServerByokKeys(): Promise<void> {
    try {
      const res = await listByokKeys(byokConfig.userId);
      serverByokKeys = res.keys;
      const hasActive = serverByokKeys.some((k) => k.provider === byokConfig.provider);
      byokConfig = {
        ...byokConfig,
        storageMode: "server",
        browserApiKey: "",
        serverHasKey: hasActive,
      };
      saveByokConfig(window.localStorage, byokConfig);
      if (activeView === "settings") {
        renderSettingsPage();
      }
    } catch {
      // ignore if offline or unauthenticated
    }
  }

  function renderPresence(): void {
    const pill = document.getElementById("presence-pill");
    const avatars = document.getElementById("presence-avatars");
    if (pill) {
      pill.textContent = formatPresenceLabel(presenceMembers.length, socketConnected);
      pill.className = socketConnected
        ? "tabular-nums rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]"
        : "tabular-nums rounded-full bg-[#f1f3f7] px-2 py-0.5 text-[10px] font-semibold text-[#4b5563]";
    }
    if (avatars) {
      avatars.innerHTML = presenceMembers
        .slice(0, 4)
        .map(
          (m) =>
            `<span title="${escapeHtml(m.userName)}" class="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[9px] font-bold text-white" style="background:${escapeHtml(m.color)}">${escapeHtml(m.initials)}</span>`
        )
        .join("");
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
    topic: TopicNode;
    assignment: AssignmentNode;
  } | null {
    if (!state.selectedAssignmentId) return null;
    for (const course of courses) {
      for (const topic of course.topics) {
        for (const assignment of topic.assignments) {
          if (assignment.id === state.selectedAssignmentId) {
            return { course, topic, assignment };
          }
        }
      }
    }
    return null;
  }

  function applyResponsiveLayout(): void {
    const isDesktop = window.innerWidth >= 1024;
    if (isDesktop) {
      shellEl!.style.gridTemplateColumns = computeGridTemplate(
        state.leftPaneCollapsed,
        state.rightPaneCollapsed
      );
      leftPaneEl!.classList.remove("hidden");
      leftPaneEl!.classList.add("flex");
      leftPaneEl!.classList.toggle("invisible", state.leftPaneCollapsed);
      leftPaneEl!.classList.toggle("border-r-0", state.leftPaneCollapsed);
      centerPaneEl!.classList.remove("hidden");
      centerPaneEl!.classList.add("flex");
      rightPaneEl!.classList.remove("hidden");
      rightPaneEl!.classList.add("flex");
      rightPaneEl!.classList.toggle("invisible", state.rightPaneCollapsed);
      rightPaneEl!.classList.toggle("border-l-0", state.rightPaneCollapsed);
    } else {
      shellEl!.style.gridTemplateColumns = "1fr";
      leftPaneEl!.classList.remove("invisible", "border-r-0");
      rightPaneEl!.classList.remove("invisible", "border-l-0");
      leftPaneEl!.classList.toggle("hidden", state.activeMobilePane !== "hierarchy");
      leftPaneEl!.classList.toggle("flex", state.activeMobilePane === "hierarchy");
      centerPaneEl!.classList.toggle("hidden", state.activeMobilePane !== "workspace");
      centerPaneEl!.classList.toggle("flex", state.activeMobilePane === "workspace");
      rightPaneEl!.classList.toggle("hidden", state.activeMobilePane !== "schedule");
      rightPaneEl!.classList.toggle("flex", state.activeMobilePane === "schedule");
    }

    document.querySelectorAll<HTMLButtonElement>("[data-mobile-pane]").forEach((btn) => {
      const target = btn.dataset.mobilePane as MobilePane;
      const active = target === state.activeMobilePane;
      btn.className = active
        ? "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-[#3b49df]"
        : "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-[#4b5563]";
    });

    const toggleLeftBtn = document.getElementById("toggle-left-pane");
    const toggleRightBtn = document.getElementById("toggle-right-pane");
    if (toggleLeftBtn) {
      toggleLeftBtn.textContent = state.leftPaneCollapsed ? "Show Sidebar" : "Hide Sidebar";
    }
    if (toggleRightBtn) {
      toggleRightBtn.textContent = state.rightPaneCollapsed ? "Show Schedule" : "Hide Schedule";
    }
  }

  function renderHierarchyTree(): void {
    if (isInitialLoading && courses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="space-y-2.5 p-1" aria-busy="true" aria-label="Loading workspace">
          <div class="skeleton-bar h-7 w-full"></div>
          <div class="ml-3 space-y-1.5">
            <div class="skeleton-bar h-6 w-5/6"></div>
            <div class="ml-3 space-y-1.5">
              <div class="skeleton-bar h-7 w-full"></div>
              <div class="skeleton-bar h-7 w-4/5"></div>
            </div>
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
          <p class="mt-1 text-[11px] text-[#4b5563]">Create a course or load the sample distributed systems workspace.</p>
          <div class="mt-3 flex flex-col gap-1.5">
            <button type="button" data-action="seed-sample" class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#3b49df] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2e3bc4]">
              ${ICON_SPARKLES}
              <span>Seed Sample Workspace</span>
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
                <button type="button" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="text-[11px] font-medium text-[#3b49df] hover:underline">+ Add assignment</button>
               </div>`
            : `<div class="mt-0.5 space-y-0.5 pl-4">${courseAssignments
                .map((assignment) => {
                  const isSelected = assignment.id === state.selectedAssignmentId;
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
                          title="Delete assignment"
                          aria-label="Delete assignment"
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
                <button type="button" title="Add assignment" aria-label="Add assignment" data-action="new-assignment" data-course-id="${escapeHtml(course.id)}" class="inline-flex h-5 w-5 items-center justify-center rounded text-[#3b49df] opacity-70 hover:bg-[#eef0ff] hover:opacity-100">${ICON_PLUS}</button>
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

  function renderSettingsPage(): void {
    renderSettingsGearState();
    const manageMembersBtn = document.getElementById("manage-members-btn");
    if (manageMembersBtn) {
      manageMembersBtn.classList.add("hidden");
      manageMembersBtn.classList.remove("inline-flex");
    }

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
            data-action="close-settings"
            class="rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#4b5563] hover:border-[#d1d5db] hover:bg-[#f7f8fa] hover:text-[#111827]"
          >
            ← Back to Workspace
          </button>
        </div>

        <!-- Profile & Account -->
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

        <!-- Bring Your Own Key (BYOK) AI -->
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

        <!-- Installable Desktop App & Offline Cache -->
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
        await saveServerByokKey(byokConfig.userId, {
          provider,
          apiKey,
          model,
        });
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

  function renderCenterWorkspace(): void {
    renderSettingsGearState();
    if (activeView === "settings") {
      renderSettingsPage();
      return;
    }
    if (isInitialLoading && courses.length === 0) {
      centerHeaderEl!.innerHTML = `
        <div class="skeleton-bar h-4 w-48"></div>
      `;
      centerBodyEl!.innerHTML = `
        <div class="mx-auto max-w-4xl space-y-5 p-6" aria-busy="true">
          <div class="space-y-3 border-b border-[#e2e8f0] pb-5">
            <div class="skeleton-bar h-7 w-2/3"></div>
            <div class="flex gap-2">
              <div class="skeleton-bar h-5 w-36"></div>
              <div class="skeleton-bar h-5 w-20"></div>
              <div class="skeleton-bar h-5 w-24"></div>
            </div>
          </div>
          <div class="skeleton-bar h-64 w-full"></div>
        </div>
      `;
      return;
    }

    const selected = findSelectedContext();
    const manageMembersBtn = document.getElementById("manage-members-btn");
    const activeCourse = selected?.course ?? courses[0] ?? null;
    if (manageMembersBtn) {
      if (activeCourse) {
        const count = activeCourse.members?.length ?? 1;
        manageMembersBtn.textContent = `Team · ${count}`;
        manageMembersBtn.classList.remove("hidden");
        manageMembersBtn.classList.add("inline-flex");
      } else {
        manageMembersBtn.classList.add("hidden");
        manageMembersBtn.classList.remove("inline-flex");
      }
    }

    if (!selected) {
      centerHeaderEl!.innerHTML = `
        <span class="font-mono-code font-medium text-[#64748b]">SYNQRONIZE</span>
        <span class="text-[#cbd5e1]">/</span>
        <span class="font-semibold text-[#111827]">Workspace Overview</span>
      `;
      centerBodyEl!.innerHTML = `
        <div class="mx-auto mt-10 max-w-xl rounded-xl border border-[#e5e7eb] bg-[#f7f8fa] p-8 sm:p-10">
          <div class="inline-flex items-center gap-1.5 rounded-full bg-[#eef0ff] px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-[#3b49df]">
            ${ICON_SPARKLES}
            <span>GETTING STARTED</span>
          </div>
          <h1 class="mt-3 text-xl font-bold text-[#111827]">Welcome${currentUser ? `, ${escapeHtml(currentUser.name)}` : ""}</h1>
          <p class="mt-1.5 text-xs leading-relaxed text-[#4b5563]">
            Create your first course or load a sample Distributed Systems workspace to start collaborating with your team.
          </p>
          <div class="mt-5 grid gap-2.5 sm:grid-cols-3">
            <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-xs">
              <div class="font-mono-code text-[10px] font-semibold text-[#3b49df]">01</div>
              <div class="mt-1 font-semibold text-[#111827]">Add Course</div>
              <div class="mt-0.5 text-[11px] text-[#64748b]">Organize assignments &amp; rubrics.</div>
            </div>
            <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-xs">
              <div class="font-mono-code text-[10px] font-semibold text-[#3b49df]">02</div>
              <div class="mt-1 font-semibold text-[#111827]">Parse Brief</div>
              <div class="mt-0.5 text-[11px] text-[#64748b]">Split tasks fairly with AI.</div>
            </div>
            <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-xs">
              <div class="font-mono-code text-[10px] font-semibold text-[#3b49df]">03</div>
              <div class="mt-1 font-semibold text-[#111827]">Sync Schedule</div>
              <div class="mt-0.5 text-[11px] text-[#64748b]">Avoid deadline clashes.</div>
            </div>
          </div>
          <div class="mt-6 flex flex-wrap gap-2.5">
            <button type="button" data-action="seed-sample" class="inline-flex items-center gap-1.5 rounded-lg bg-[#3b49df] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
              ${ICON_SPARKLES}
              <span>Load Sample Course</span>
            </button>
            <button type="button" data-action="new-course" class="rounded-lg border border-[#e5e7eb] bg-white px-4 py-2 text-xs font-semibold text-[#111827] hover:border-[#d1d5db] hover:bg-[#f7f8fa]">
              + Add Course
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (selected.course.members && selected.course.members.length > 0) {
      teamMembersRaw = selected.course.members.map((m) => m.name).join(", ");
    } else if (currentUser) {
      teamMembersRaw = currentUser.name;
    }

    const { course, assignment } = selected;
    centerHeaderEl!.innerHTML = `
      <span class="font-mono-code font-medium text-[#64748b]">${escapeHtml(course.code)}</span>
      <span class="text-[#cbd5e1]">/</span>
      <span class="truncate font-semibold text-[#111827]">${escapeHtml(assignment.title)}</span>
    `;

    const statusBadgeClass =
      assignment.status === "DONE"
        ? "bg-[#ecfdf5] text-[#0f766e]"
        : assignment.status === "IN_PROGRESS"
          ? "bg-[#eef0ff] text-[#3b49df]"
          : "bg-[#f1f3f7] text-[#4b5563]";

    const tabs: Array<{ id: WorkspaceTab; label: string }> = [
      { id: "rubric", label: "Tasks & Rubric" },
      { id: "brief", label: "Brief & Specs" },
    ];

    const sprintTasks = assignment.sprintTasks ?? [];
    const completedCount = sprintTasks.filter((t) => t.completed).length;
    const progressPct =
      sprintTasks.length > 0 ? Math.round((completedCount / sprintTasks.length) * 100) : 0;

    const tabsHtml = tabs
      .map((tab) => {
        const active = tab.id === state.activeTab;
        return `
          <button
            type="button"
            data-action="switch-tab"
            data-tab="${tab.id}"
            class="${
              active
                ? "border-b-2 border-[#3b49df] pb-2.5 font-semibold text-[#3b49df]"
                : "pb-2.5 font-medium text-[#4b5563] hover:text-[#111827]"
            }"
          >${tab.label}</button>
        `;
      })
      .join("");

    let tabPanelHtml = "";
    if (state.activeTab === "rubric") {
      const tasksListHtml =
        sprintTasks.length === 0
          ? `<div class="rounded-lg border border-dashed border-[#e5e7eb] bg-[#f7f8fa] px-4 py-4 text-center text-xs text-[#64748b]">No sprint tasks yet. Add a task below or parse a brief in <strong>Brief &amp; Specs</strong>.</div>`
          : sprintTasks
              .map(
                (t) => `
              <div class="flex items-center justify-between gap-2 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa]/70 px-3 py-2.5 text-xs hover:border-[#d1d5db]">
                <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    data-action="toggle-sprint-task"
                    data-task-id="${escapeHtml(t.id)}"
                    ${t.completed ? "checked" : ""}
                    class="h-4 w-4 rounded border-[#d1d5db] text-[#3b49df] accent-[#3b49df]"
                  />
                  <span class="truncate font-medium ${
                    t.completed ? "text-[#64748b] line-through" : "text-[#111827]"
                  }">${escapeHtml(t.title)}</span>
                </label>
                <div class="flex shrink-0 items-center gap-1.5">
                  <span class="rounded bg-[#eef0ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#3b49df]">${escapeHtml(t.assignee)}</span>
                  <span class="font-mono-code rounded border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[10px] text-[#4b5563]">${t.estimatedHours}h</span>
                  <button type="button" data-action="delete-sprint-task" data-task-id="${escapeHtml(t.id)}" title="Delete task" aria-label="Delete task" class="inline-flex h-5 w-5 items-center justify-center rounded text-[#64748b] hover:bg-[#fff1f2] hover:text-[#be123c]">${ICON_TRASH}</button>
                </div>
              </div>
            `
              )
              .join("");

      tabPanelHtml = `
        <div class="space-y-3.5 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h2 class="text-sm font-semibold text-[#111827]">Synced Group To-Do List</h2>
              <span class="rounded-full bg-[#eef0ff] px-2 py-0.5 text-[10px] font-semibold text-[#3b49df]">Live Synced</span>
            </div>
            <span class="tabular-nums rounded-full bg-[#ecfdf5] px-2.5 py-0.5 text-[11px] font-semibold text-[#0f766e]">${completedCount} / ${sprintTasks.length} complete (${progressPct}%)</span>
          </div>
          <div class="h-1.5 w-full overflow-hidden rounded-full bg-[#f1f3f7]">
            <div class="h-full bg-[#3b49df] transition-all duration-300" style="width:${progressPct}%"></div>
          </div>
          <div class="space-y-1.5">${tasksListHtml}</div>
          <form id="inline-task-form" class="flex flex-wrap gap-2 pt-1">
            <input name="title" required maxlength="160" placeholder="Add sprint task…" class="min-w-[180px] flex-1 rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none" />
            <input name="assignee" maxlength="64" placeholder="Assignee (e.g. Syahmi)" class="w-36 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none" />
            <input name="estimatedHours" type="number" min="0.5" step="0.5" value="2" class="font-mono-code w-16 rounded-lg border border-[#e5e7eb] bg-white px-2 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            <button type="submit" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3.5 py-2 text-xs font-semibold text-[#3b49df] hover:bg-white">
              + Add task
            </button>
          </form>
        </div>

        <form id="inline-assignment-form" class="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-[#111827]">Assignment Details &amp; Rubric Notes</h2>
            <div class="flex items-center gap-2">
              <button type="button" data-action="delete-assignment" data-id="${escapeHtml(assignment.id)}" data-label="${escapeHtml(assignment.title)}" class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-2.5 py-1 text-[11px] font-medium text-[#be123c] hover:bg-white">Delete</button>
              <button type="submit" class="rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
                Save Changes
              </button>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label class="block text-xs sm:col-span-2 lg:col-span-1">
              <span class="font-medium text-[#4b5563]">Title</span>
              <input name="title" type="text" required maxlength="160" value="${escapeHtml(assignment.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Status</span>
              <select name="status" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none">
                <option value="TODO" ${assignment.status === "TODO" ? "selected" : ""}>TODO</option>
                <option value="IN_PROGRESS" ${assignment.status === "IN_PROGRESS" ? "selected" : ""}>IN_PROGRESS</option>
                <option value="DONE" ${assignment.status === "DONE" ? "selected" : ""}>DONE</option>
              </select>
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Weight (%)</span>
              <input name="weightPct" type="number" min="0" max="100" value="${assignment.weightPct}" class="font-mono-code mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Due Date</span>
              <input name="dueAt" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(assignment.dueAt))}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            </label>
          </div>

          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Description / Rubric Notes</span>
            <textarea name="description" rows="3" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none" placeholder="Add grading rubric criteria, team deliverables, or sprint notes…">${escapeHtml(assignment.description ?? "")}</textarea>
          </label>
        </form>
      `;
    } else {
      const bars = parsedBrief
        ? computeWorkloadPercentages(parsedBrief.memberLoads)
        : [];
      const resultHtml = parsedBrief
        ? `
          <div class="space-y-4 rounded-xl border border-[#c7cefa] bg-[#eef0ff]/60 p-5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="inline-flex items-center gap-1 rounded-full bg-[#3b49df] px-2.5 py-0.5 text-[10px] font-semibold text-white">${escapeHtml(parsedBrief.mode.toUpperCase())}</span>
                <p class="mt-1.5 text-xs font-semibold text-[#111827]">${escapeHtml(parsedBrief.summary)}</p>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" data-action="rebalance-sprint" class="rounded-lg border border-[#c7cefa] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#3b49df] hover:bg-[#eef0ff]">
                  Re-balance
                </button>
                <button type="button" data-action="save-sprint-tasks" class="rounded-lg bg-[#3b49df] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#2e3bc4]">
                  Save Sprint Tasks to Rubric
                </button>
              </div>
            </div>

            ${
              bars.length > 0
                ? `<div class="space-y-2">
                    <div class="text-[10px] font-semibold tracking-wider text-[#4b5563]">WORKLOAD SPLIT</div>
                    <div class="grid gap-2.5 sm:grid-cols-3">
                      ${bars
                        .map(
                          (b) => `
                        <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-xs">
                          <div class="flex items-center justify-between font-semibold text-[#111827]">
                            <span>${escapeHtml(b.name)}</span>
                            <span class="font-mono-code text-[11px] text-[#3b49df]">${b.hours}h (${b.pct}%)</span>
                          </div>
                          <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#f1f3f7]">
                            <div class="h-full bg-[#3b49df]" style="width:${b.pct}%"></div>
                          </div>
                        </div>
                      `
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }

            <div class="grid gap-4 lg:grid-cols-2">
              <div class="rounded-lg border border-[#e5e7eb] bg-white p-4">
                <div class="text-[10px] font-semibold tracking-wider text-[#64748b]">EXTRACTED REQUIREMENTS</div>
                <ul class="mt-2 list-disc space-y-1.5 pl-4 text-xs text-[#4b5563]">
                  ${parsedBrief.requirements.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
                </ul>
              </div>
              <div class="rounded-lg border border-[#e5e7eb] bg-white p-4">
                <div class="text-[10px] font-semibold tracking-wider text-[#64748b]">SPRINT TASKS</div>
                <div class="mt-2 space-y-1.5">
                  ${parsedBrief.tasks
                    .map(
                      (t) => `
                    <div class="flex items-center justify-between gap-2 rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-2.5 py-1.5 text-xs">
                      <span class="truncate font-medium text-[#111827]">${escapeHtml(t.title)}</span>
                      <span class="shrink-0 rounded bg-[#eef0ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#3b49df]">${escapeHtml(t.assignee)} · ${t.estimatedHours}h</span>
                    </div>
                  `
                    )
                    .join("")}
                </div>
              </div>
            </div>
          </div>
        `
        : "";

      tabPanelHtml = `
        <form id="brief-parser-form" class="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-[#111827]">Multimodal Brief Parser &amp; Sprint Splitter</h2>
            <span class="rounded-full bg-[#eef0ff] px-2.5 py-0.5 text-[10px] font-semibold text-[#3b49df]">PDF · Screenshot · Text</span>
          </div>
          <label class="brief-dropzone block cursor-pointer rounded-lg p-4 text-center">
            <span class="block text-xs font-semibold text-[#3b49df]">Drop assignment PDF or rubric screenshot, or browse</span>
            <span class="mt-0.5 block text-[11px] text-[#64748b]">Supports PDF, PNG, JPG · Parsed using your active AI key</span>
            <input id="brief-file-input" type="file" accept=".pdf,image/*" class="mt-2.5 block w-full text-xs text-[#4b5563] file:mr-3 file:rounded-md file:border-0 file:bg-[#eef0ff] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#3b49df] hover:file:bg-white" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Team Members (comma-separated)</span>
            <input name="teamMembers" type="text" value="${escapeHtml(teamMembersRaw)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Or Paste Assignment Brief / Rubric</span>
            <textarea name="briefText" rows="4" placeholder="Paste assignment requirements, weight %, or milestones…" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none"></textarea>
          </label>
          <div class="flex justify-end">
            <button type="submit" class="inline-flex items-center gap-1.5 rounded-lg bg-[#3b49df] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2e3bc4]">
              ${ICON_SPARKLES}
              <span>Parse Brief &amp; Split Workload</span>
            </button>
          </div>
        </form>
        ${resultHtml}
      `;
    }

    const gcalUrl = buildGoogleCalendarUrl(assignment, course.code);
    const exportUrl = getIcsExportUrl(assignment.id);

    centerBodyEl!.innerHTML = `
      <section class="border-b border-[#e5e7eb] px-6 pt-5">
        <div class="mx-auto max-w-4xl">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <h1 class="text-xl font-bold text-[#111827]">${escapeHtml(assignment.title)}</h1>
          <div class="flex items-center gap-2">
            <a
              href="${escapeHtml(exportUrl)}"
              download="assignment-${escapeHtml(assignment.id)}.ics"
              class="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:border-[#d1d5db] hover:bg-[#f7f8fa]"
            >Export .ics</a>
            ${
              gcalUrl
                ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-2.5 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white">GCal ↗</a>`
                : ""
            }
          </div>
        </div>
        <div class="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
          <span class="rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[11px] font-medium text-[#b45309]">Due ${escapeHtml(formatFullDue(assignment.dueAt))}</span>
          <span class="font-mono-code rounded-full bg-[#f1f3f7] px-2.5 py-0.5 text-[11px] font-medium text-[#4b5563]">Weight: ${assignment.weightPct}%</span>
          <span class="tabular-nums rounded-full bg-[#ecfdf5] px-2.5 py-0.5 text-[11px] font-semibold text-[#0f766e]">${completedCount} / ${sprintTasks.length} tasks complete</span>
          <span class="rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass}">${assignment.status}</span>
        </div>
        <div class="mt-4 flex gap-6 overflow-x-auto text-xs">${tabsHtml}</div>
        </div>
      </section>
      <section class="mx-auto max-w-4xl space-y-4 p-6">
        ${tabPanelHtml}
      </section>
    `;

    const inlineForm = document.getElementById("inline-assignment-form") as HTMLFormElement | null;
    inlineForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(inlineForm);
      const title = String(fd.get("title") ?? "").trim();
      const status = String(fd.get("status") ?? "TODO") as AssignmentStatus;
      const weightPct = Number(fd.get("weightPct") ?? 0);
      const dueRaw = String(fd.get("dueAt") ?? "").trim();
      const description = String(fd.get("description") ?? "");
      const dueAt = dueRaw ? new Date(dueRaw).toISOString() : null;
      const cleanDesc = description.trim() ? description : null;
      const submitBtn = inlineForm.querySelector<HTMLButtonElement>("button[type='submit']");

      const snapshot = structuredClone(courses);
      // Optimistic instant UI update
      assignment.title = title;
      assignment.status = status;
      assignment.weightPct = weightPct;
      assignment.dueAt = dueAt;
      assignment.description = cleanDesc;
      saveCachedCourses(window.localStorage, courses);
      renderHierarchyTree();
      renderSchedulePane();
      setButtonBusy(submitBtn, true, "Saving…");

      try {
        await updateAssignment(assignment.id, {
          title,
          status,
          weightPct,
          dueAt,
          description: cleanDesc,
        });
        showToast("Assignment saved");
        renderCenterWorkspace();
      } catch (err) {
        courses = snapshot;
        saveCachedCourses(window.localStorage, courses);
        renderAll();
        showToast(err instanceof Error ? err.message : "Failed to update assignment", "error");
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });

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
        renderCenterWorkspace();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to add task", "error");
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });

    const briefForm = document.getElementById("brief-parser-form") as HTMLFormElement | null;
    briefForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(briefForm);
      const briefText = String(fd.get("briefText") ?? "").trim();
      teamMembersRaw = String(fd.get("teamMembers") ?? "");
      const teamMembers = parseTeamMembersInput(teamMembersRaw);
      const fileInput = document.getElementById("brief-file-input") as HTMLInputElement | null;
      const file = fileInput?.files?.[0];
      const submitBtn = briefForm.querySelector<HTMLButtonElement>("button[type='submit']");

      let fileBase64: string | undefined;
      let mimeType: string | undefined;
      let fileName: string | undefined;
      if (file) {
        ({ fileBase64, mimeType, fileName } = await readFileAsBase64(file));
      }

      setButtonBusy(submitBtn, true, "Parsing…");
      try {
        parsedBrief = await parseAssignmentBrief(
          {
            text: briefText || undefined,
            fileBase64,
            mimeType,
            fileName,
            teamMembers,
          },
          buildByokRequestHeaders(byokConfig)
        );
        showToast("Brief parsed & workload split");
        renderCenterWorkspace();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to parse brief", "error");
      } finally {
        setButtonBusy(submitBtn, false);
      }
    });
  }

  function renderSchedulePane(): void {
    const selected = findSelectedContext();
    const conflictSummary = detectAssignmentConflicts(courses);
    const conflictBadgeEl = document.getElementById("schedule-conflict-badge");

    if (conflictBadgeEl) {
      if (conflictSummary.conflicts.length === 0) {
        conflictBadgeEl.textContent = "Conflict-Free";
        conflictBadgeEl.className =
          "tabular-nums rounded-full bg-[#ecfdf5] px-2 py-0.5 text-[10px] font-semibold text-[#0f766e]";
      } else {
        conflictBadgeEl.textContent = `${conflictSummary.conflicts.length} Conflict${
          conflictSummary.conflicts.length === 1 ? "" : "s"
        }`;
        conflictBadgeEl.className =
          "tabular-nums rounded-full bg-[#fff1f2] px-2 py-0.5 text-[10px] font-semibold text-[#be123c]";
      }
    }

    const upcoming = courses
      .flatMap((course) =>
        course.topics.flatMap((topic) =>
          topic.assignments
            .filter((a) => a.dueAt)
            .map((a) => ({ course, topic, assignment: a }))
        )
      )
      .sort((a, b) => new Date(a.assignment.dueAt!).getTime() - new Date(b.assignment.dueAt!).getTime());

    const activeCard = selected
      ? `
        <div class="rounded-xl border border-[#c7cefa] bg-[#eef0ff] p-3.5 text-xs">
          <div class="font-mono-code text-[10px] font-semibold text-[#3b49df]">${escapeHtml(selected.course.code)} · ACTIVE</div>
          <div class="mt-1 font-semibold text-[#111827]">${escapeHtml(selected.assignment.title)}</div>
          <div class="mt-1 text-[11px] text-[#4b5563]">${escapeHtml(formatFullDue(selected.assignment.dueAt))}</div>
        </div>
      `
      : "";

    const conflictAlert =
      conflictSummary.conflicts.length > 0
        ? `
          <div class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] p-3 text-xs">
            <div class="font-semibold text-[#be123c]">Schedule Conflict Detected</div>
            <p class="mt-0.5 text-[11px] text-[#4b5563]">${conflictSummary.conflicts.length} overlapping deadline window${conflictSummary.conflicts.length === 1 ? "" : "s"} found. Consider shifting one due date.</p>
          </div>
        `
        : "";

    const listHtml =
      upcoming.length === 0
        ? `<div class="rounded-lg border border-dashed border-[#e5e7eb] bg-white p-4 text-center text-xs text-[#64748b]">No scheduled deadlines yet. Add a due date to any assignment or export an .ics calendar.</div>`
        : upcoming
            .map(({ course, assignment }) => {
              const hasConflict = conflictSummary.conflictingIds.has(assignment.id);
              const gcalUrl = buildGoogleCalendarUrl(assignment, course.code);
              const relDue = formatRelativeDue(assignment.dueAt);
              return `
              <div class="flex items-center justify-between gap-2 rounded-lg border ${
                hasConflict ? "border-[#fecdd3] bg-[#fff1f2]" : "border-[#e5e7eb] bg-white"
              } px-3 py-2.5 text-xs hover:border-[#d1d5db]">
                <button
                  type="button"
                  data-action="select-assignment"
                  data-id="${escapeHtml(assignment.id)}"
                  class="min-w-0 flex-1 text-left"
                >
                  <div class="flex items-center gap-1.5">
                    <span class="truncate font-semibold text-[#111827]">${escapeHtml(assignment.title)}</span>
                    ${
                      hasConflict
                        ? `<span class="shrink-0 rounded bg-[#fff1f2] px-1.5 py-0.5 text-[9px] font-semibold text-[#be123c]">Conflict</span>`
                        : ""
                    }
                  </div>
                  <div class="font-mono-code mt-0.5 text-[10px] text-[#64748b]">${escapeHtml(course.code)} · ${escapeHtml(relDue || formatShortDue(assignment.dueAt))}</div>
                </button>
                ${
                  gcalUrl
                    ? `<a href="${escapeHtml(gcalUrl)}" target="_blank" rel="noopener noreferrer" class="shrink-0 rounded-md border border-[#e5e7eb] bg-white px-2 py-1 text-[10px] font-semibold text-[#3b49df] hover:border-[#c7cefa] hover:bg-[#eef0ff]">GCal ↗</a>`
                    : ""
                }
              </div>
            `;
            })
            .join("");

    scheduleBodyEl!.innerHTML = `
      <div class="space-y-3">
        ${activeCard}
        ${conflictAlert}
        <div class="text-[10px] font-semibold tracking-wider text-[#64748b]">UPCOMING DEADLINES</div>
        <div class="space-y-2">${listHtml}</div>
      </div>
    `;
  }

  function renderAll(): void {
    applyResponsiveLayout();
    renderHierarchyTree();
    renderCenterWorkspace();
    renderSchedulePane();
    renderPresence();
    renderByokBadge();
    realtime.joinRoom(state.selectedAssignmentId);
  }

  function closeModal(): void {
    activeModal = null;
    modalBackdropEl?.classList.add("hidden");
    modalBackdropEl?.classList.remove("flex");
    modalErrorEl?.classList.add("hidden");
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
    } else if (mode.kind === "create-topic") {
      modalTitleEl.textContent = "New Topic";
      modalSubmitEl.textContent = "Create Topic";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Topic Title</span>
          <input name="title" required maxlength="120" placeholder="Consensus & Fault Tolerance" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Order</span>
          <input name="order" type="number" min="0" value="0" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "edit-topic") {
      modalTitleEl.textContent = "Edit Topic";
      modalSubmitEl.textContent = "Save Topic";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Topic Title</span>
          <input name="title" required maxlength="120" value="${escapeHtml(mode.topic.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Order</span>
          <input name="order" type="number" min="0" value="${mode.topic.order}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
      `;
    } else if (mode.kind === "create-assignment") {
      modalTitleEl.textContent = "New Assignment";
      modalSubmitEl.textContent = "Create Assignment";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">Assignment Title</span>
          <input name="title" required autofocus maxlength="160" placeholder="Raft Consensus Lab" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
        </label>
        <div class="space-y-2">
          <span class="block text-xs font-medium text-[#4b5563]">Drop Assignment Brief <span class="font-normal text-[#64748b]">(Optional · AI auto-splits tasks)</span></span>
          <label class="brief-dropzone block cursor-pointer rounded-lg p-3.5 text-center">
            <span class="block text-xs font-semibold text-[#3b49df]">Drop PDF or rubric screenshot, or browse</span>
            <span class="mt-0.5 block text-[11px] text-[#64748b]">Supports PDF, PNG, JPG</span>
            <input id="modal-brief-file-input" type="file" accept=".pdf,image/*" class="mt-2 block w-full text-xs text-[#4b5563] file:mr-2.5 file:rounded-md file:border-0 file:bg-[#eef0ff] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#3b49df] hover:file:bg-white" />
          </label>
          <textarea name="briefText" rows="3" placeholder="Or paste assignment brief / rubric text…" class="w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827] placeholder-[#64748b] focus:border-[#3b49df] focus:outline-none"></textarea>
        </div>
        <details class="rounded-lg border border-[#e5e7eb] bg-[#f7f8fa] px-3 py-2">
          <summary class="cursor-pointer select-none text-[11px] font-medium text-[#4b5563]">Optional: due date &amp; weight %</summary>
          <div class="mt-2.5 grid grid-cols-2 gap-2.5">
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Weight (%)</span>
              <input name="weightPct" type="number" min="0" max="100" value="20" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#4b5563]">Due Date</span>
              <input name="dueAt" type="datetime-local" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#3b49df] focus:outline-none" />
            </label>
          </div>
        </details>
      `;

      const modalFileEl = document.getElementById("modal-brief-file-input") as HTMLInputElement | null;
      const modalBriefTextEl = modalFieldsEl.querySelector<HTMLTextAreaElement>("textarea[name='briefText']");
      const syncCreateBtnLabel = () => {
        const hasBrief = Boolean(modalFileEl?.files?.length) || Boolean(modalBriefTextEl?.value.trim());
        modalSubmitEl.textContent = hasBrief ? "Create & Parse Brief" : "Create Assignment";
      };
      modalFileEl?.addEventListener("change", syncCreateBtnLabel);
      modalBriefTextEl?.addEventListener("input", syncCreateBtnLabel);
    } else if (mode.kind === "edit-assignment") {
      modalTitleEl.textContent = "Edit Assignment";
      modalSubmitEl.textContent = "Save Assignment";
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
    } else if (mode.kind === "byok-settings") {
      modalTitleEl.textContent = "Bring Your Own Key (BYOK) AI Settings";
      modalSubmitEl.textContent = "Save Key Config";
      const providerOptionsHtml = BYOK_PROVIDER_OPTIONS.map(
        (p) =>
          `<option value="${p.id}" ${byokConfig.provider === p.id ? "selected" : ""}>${escapeHtml(p.label)}</option>`
      ).join("");
      modalFieldsEl.innerHTML = `
        <div class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] p-3 text-[11px] text-[#4b5563]">
          Keys are never logged or returned in plaintext. Choose Browser <code>localStorage</code> or Server AES-256-GCM encryption.
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Provider</span>
            <select name="provider" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827]">
              ${providerOptionsHtml}
            </select>
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#4b5563]">Storage Mode</span>
            <select name="storageMode" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#111827]">
              <option value="browser" ${byokConfig.storageMode === "browser" ? "selected" : ""}>Browser localStorage</option>
              <option value="server" ${byokConfig.storageMode === "server" ? "selected" : ""}>Server Encrypted (AES-256-GCM)</option>
            </select>
          </label>
        </div>
        <label class="block text-xs">
          <span class="font-medium text-[#4b5563]">API Key</span>
          <input id="byok-key-input" name="apiKey" type="password" value="${escapeHtml(byokConfig.browserApiKey)}" placeholder="AIza... or sk-..." class="font-mono-code mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#111827]" />
        </label>
        <div class="flex items-center justify-between gap-2 pt-1">
          <button type="button" data-action="byok-test-ping" class="rounded-lg border border-[#c7cefa] bg-[#eef0ff] px-3 py-1.5 text-xs font-semibold text-[#3b49df] hover:bg-white">
            Test Ping
          </button>
          <button type="button" data-action="byok-revoke" class="rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-1.5 text-xs font-medium text-[#be123c] hover:bg-white">
            Revoke Key
          </button>
        </div>
        <p id="byok-ping-status" class="hidden text-xs"></p>
      `;
    } else if (mode.kind === "manage-members") {
      modalTitleEl.textContent = `Team · ${mode.course.code} ${mode.course.title}`;
      modalSubmitEl.classList.add("hidden");
      renderManageMembersModalBody(mode.course);
    } else if (mode.kind === "confirm-delete") {
      modalTitleEl.textContent = `Delete ${mode.entityType}`;
      modalSubmitEl.textContent = "Delete";
      modalSubmitEl.className =
        "rounded-lg bg-[#be123c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#9f1239]";
      modalFieldsEl.innerHTML = `
        <p class="text-xs text-[#4b5563]">
          Are you sure you want to delete <strong class="text-[#111827]">${escapeHtml(mode.label)}</strong>?
          ${mode.entityType !== "assignment" ? "This will also remove all nested items." : ""}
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
                      m.role === "OWNER" ? "bg-[#eef0ff] text-[#3b49df]" : "bg-white text-[#4b5563] border border-[#e5e7eb]"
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
    setButtonBusy(triggerBtn, true, "Seeding…");
    try {
      const seeded = await seedSampleWorkspaceApi();
      courses = seeded.courses;
      isInitialLoading = false;
      saveCachedCourses(window.localStorage, courses);
      const firstTopic = seeded.topic ?? seeded.course.topics?.[0];
      const firstAssignment = seeded.primaryAssignment ?? firstTopic?.assignments?.[0];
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
      healthPillEl.textContent = "PWA Offline";
      offlineBannerEl?.classList.remove("hidden");
      return;
    }

    try {
      const data = await fetchHealth();
      isOffline = false;
      healthPillEl.textContent = data.status === "ok" ? "API · Live" : "API · Degraded";
      offlineBannerEl?.classList.add("hidden");
    } catch {
      isOffline = true;
      healthPillEl.textContent = "PWA Offline";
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
      } else if (activeModal.kind === "create-topic") {
        const created = await createTopic(activeModal.courseId, {
          title: String(fd.get("title") ?? "").trim(),
          order: Number(fd.get("order") ?? 0),
        });
        persistState({
          ...state,
          expandedCourseIds: state.expandedCourseIds.includes(activeModal.courseId)
            ? state.expandedCourseIds
            : [...state.expandedCourseIds, activeModal.courseId],
          expandedTopicIds: state.expandedTopicIds.includes(created.id)
            ? state.expandedTopicIds
            : [...state.expandedTopicIds, created.id],
        });
        showToast("Topic created");
      } else if (activeModal.kind === "edit-topic") {
        await updateTopic(activeModal.topic.id, {
          title: String(fd.get("title") ?? "").trim(),
          order: Number(fd.get("order") ?? 0),
        });
        showToast("Topic updated");
      } else if (activeModal.kind === "create-assignment") {
        const targetCourseId = activeModal.courseId;
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        const briefText = String(fd.get("briefText") ?? "").trim();
        const weightPct = Number(fd.get("weightPct") ?? 20);
        const modalFileEl = document.getElementById("modal-brief-file-input") as HTMLInputElement | null;
        const file = modalFileEl?.files?.[0];

        const created = await createCourseAssignment(targetCourseId, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct,
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
          description: briefText || null,
        });

        let toastMsg = "Assignment created";
        if (file || briefText) {
          setButtonBusy(modalSubmitEl, true, "Parsing brief…");
          try {
            let fileBase64: string | undefined;
            let mimeType: string | undefined;
            let fileName: string | undefined;
            if (file) {
              ({ fileBase64, mimeType, fileName } = await readFileAsBase64(file));
            }
            const targetCourse = courses.find((c) => c.id === targetCourseId);
            const courseMembers =
              targetCourse?.members && targetCourse.members.length > 0
                ? targetCourse.members.map((m) => m.name)
                : currentUser
                  ? [currentUser.name]
                  : parseTeamMembersInput(teamMembersRaw);

            const parsed = await parseAssignmentBrief(
              {
                text: briefText || undefined,
                fileBase64,
                mimeType,
                fileName,
                teamMembers: courseMembers,
              },
              buildByokRequestHeaders(byokConfig)
            );
            parsedBrief = parsed;

            const patch: { weightPct?: number; dueAt?: string | null; description?: string | null } = {};
            if (parsed.weightPct !== null && weightPct === 20) {
              patch.weightPct = parsed.weightPct;
            }
            if (parsed.dueAt && !dueRaw) {
              patch.dueAt = parsed.dueAt;
            }
            if (parsed.summary && !briefText) {
              patch.description = parsed.summary;
            }
            if (Object.keys(patch).length > 0) {
              await updateAssignment(created.id, patch);
            }

            if (parsed.tasks.length > 0) {
              await createSprintTasks(
                created.id,
                parsed.tasks.map((t) => ({
                  title: t.title,
                  assignee: t.assignee,
                  estimatedHours: t.estimatedHours,
                  priority: t.priority,
                }))
              );
              toastMsg = `Assignment created & split into ${parsed.tasks.length} task(s)`;
            } else {
              toastMsg = "Assignment created & brief parsed";
            }
          } catch {
            toastMsg = "Assignment created (brief parsing skipped)";
          }
        }

        activeView = "workspace";
        persistState({
          ...state,
          selectedAssignmentId: created.id,
          activeTab: "rubric",
          expandedCourseIds: state.expandedCourseIds.includes(activeModal.courseId)
            ? state.expandedCourseIds
            : [...state.expandedCourseIds, activeModal.courseId],
          activeMobilePane: "workspace",
        });
        showToast(toastMsg);
      } else if (activeModal.kind === "edit-assignment") {
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        await updateAssignment(activeModal.assignment.id, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct: Number(fd.get("weightPct") ?? 0),
          status: String(fd.get("status") ?? "TODO") as AssignmentStatus,
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
        });
        showToast("Assignment updated");
      } else if (activeModal.kind === "byok-settings") {
        const provider = String(fd.get("provider") ?? "google") as ByokProvider;
        const storageMode = String(fd.get("storageMode") ?? "browser") as ByokStorageMode;
        const apiKey = String(fd.get("apiKey") ?? "").trim();

        if (storageMode === "server") {
          if (apiKey) {
            await saveServerByokKey(byokConfig.userId, { provider, apiKey });
          }
          const serverKeys = await listByokKeys(byokConfig.userId);
          byokConfig = {
            ...byokConfig,
            provider,
            storageMode,
            browserApiKey: "",
            serverHasKey: serverKeys.keys.some((k) => k.provider === provider),
          };
          saveByokConfig(window.localStorage, byokConfig);
          showToast(`Saved encrypted ${provider} key`);
        } else {
          byokConfig = {
            ...byokConfig,
            provider,
            storageMode: "browser",
            browserApiKey: apiKey,
          };
          saveByokConfig(window.localStorage, byokConfig);
          showToast(apiKey ? `Saved ${provider} key in browser` : "BYOK cleared");
        }
        renderByokBadge();
      } else if (activeModal.kind === "confirm-delete") {
        const snapshot = structuredClone(courses);
        const delId = activeModal.id;
        const entityType = activeModal.entityType;
        if (entityType === "course") {
          courses = courses.filter((c) => c.id !== delId);
        } else if (entityType === "topic") {
          courses = courses.map((c) => ({
            ...c,
            topics: c.topics.filter((t) => t.id !== delId),
          }));
        } else if (entityType === "assignment") {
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
          if (entityType === "topic") await deleteTopic(delId);
          if (entityType === "assignment") await deleteAssignment(delId);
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

  document.addEventListener("click", (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!target) return;
    const action = target.dataset.action;

    if (action === "new-course") {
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
    } else if (action === "new-topic" && target.dataset.courseId) {
      openModal({ kind: "create-topic", courseId: target.dataset.courseId });
    } else if (action === "edit-topic") {
      const topic = courses.flatMap((c) => c.topics).find((t) => t.id === target.dataset.id);
      if (topic) openModal({ kind: "edit-topic", topic });
    } else if (action === "delete-topic" && target.dataset.id) {
      openModal({
        kind: "confirm-delete",
        entityType: "topic",
        id: target.dataset.id,
        label: target.dataset.label ?? "Topic",
      });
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
        label: target.dataset.label ?? "Assignment",
      });
    } else if (action === "toggle-course" && target.dataset.id) {
      persistState({
        ...state,
        expandedCourseIds: toggleIdInList(state.expandedCourseIds, target.dataset.id),
      });
      renderHierarchyTree();
    } else if (action === "toggle-topic" && target.dataset.id) {
      persistState({
        ...state,
        expandedTopicIds: toggleIdInList(state.expandedTopicIds, target.dataset.id),
      });
      renderHierarchyTree();
    } else if (action === "select-assignment" && target.dataset.id) {
      activeView = "workspace";
      persistState({
        ...state,
        selectedAssignmentId: target.dataset.id,
        activeMobilePane: "workspace",
      });
      renderAll();
    } else if (action === "open-settings") {
      activeView = activeView === "settings" ? "workspace" : "settings";
      persistState({ ...state, activeMobilePane: "workspace" });
      applyResponsiveLayout();
      renderCenterWorkspace();
      if (activeView === "settings") {
        void syncServerByokKeys();
      }
    } else if (action === "close-settings") {
      activeView = "workspace";
      renderCenterWorkspace();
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
    } else if (action === "switch-tab" && target.dataset.tab) {
      persistState({
        ...state,
        activeTab: target.dataset.tab as WorkspaceTab,
      });
      renderCenterWorkspace();
    } else if (action === "toggle-sprint-task" && target.dataset.taskId) {
      const selected = findSelectedContext();
      const taskId = target.dataset.taskId;
      const task = selected?.assignment.sprintTasks?.find((t) => t.id === taskId);
      if (selected && task) {
        const nextCompleted = !task.completed;
        task.completed = nextCompleted;
        saveCachedCourses(window.localStorage, courses);
        renderCenterWorkspace();
        void updateSprintTask(taskId, { completed: nextCompleted })
          .then(() => {
            realtime.notifyTasksUpdated();
          })
          .catch((err) => {
            task.completed = !nextCompleted;
            saveCachedCourses(window.localStorage, courses);
            renderCenterWorkspace();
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
        renderCenterWorkspace();
        void deleteSprintTask(taskId)
          .then(() => {
            realtime.notifyTasksUpdated();
          })
          .catch((err) => {
            selected.assignment.sprintTasks = prev;
            saveCachedCourses(window.localStorage, courses);
            renderCenterWorkspace();
            showToast(err instanceof Error ? err.message : "Failed to delete task", "error");
          });
      }
    } else if (action === "save-sprint-tasks" && parsedBrief) {
      const selected = findSelectedContext();
      if (selected) {
        const btn = target as HTMLButtonElement;
        setButtonBusy(btn, true, "Saving…");
        void createSprintTasks(
          selected.assignment.id,
          parsedBrief.tasks.map((t) => ({
            title: t.title,
            assignee: t.assignee,
            estimatedHours: t.estimatedHours,
            priority: t.priority,
          }))
        )
          .then((created) => {
            selected.assignment.sprintTasks = [
              ...(selected.assignment.sprintTasks ?? []),
              ...created,
            ];
            saveCachedCourses(window.localStorage, courses);
            persistState({ ...state, activeTab: "rubric" });
            realtime.notifyTasksUpdated();
            showToast(`Saved ${created.length} sprint task(s) to To-Do List`);
            renderCenterWorkspace();
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : "Failed to save tasks", "error");
          })
          .finally(() => setButtonBusy(btn, false));
      }
    } else if (action === "rebalance-sprint" && parsedBrief) {
      const members = parseTeamMembersInput(teamMembersRaw);
      void rebalanceWorkload({ tasks: parsedBrief.tasks, teamMembers: members })
        .then((res) => {
          if (parsedBrief) {
            parsedBrief = { ...parsedBrief, tasks: res.tasks, memberLoads: res.memberLoads };
            renderCenterWorkspace();
            showToast("Workload re-balanced");
          }
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : "Re-balance failed", "error");
        });
    } else if (action === "byok-settings") {
      openModal({ kind: "byok-settings" });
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
      void signOutApi().finally(() => {
        currentUser = null;
        activeView = "workspace";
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
    } else if (action === "byok-test-ping" && modalFormEl) {
      const fd = new FormData(modalFormEl);
      const provider = String(fd.get("provider") ?? "google") as ByokProvider;
      const apiKey = String(fd.get("apiKey") ?? "").trim() || undefined;
      const statusEl = document.getElementById("byok-ping-status");
      if (statusEl) {
        statusEl.textContent = "Testing provider connection…";
        statusEl.className = "text-xs text-[#475569]";
      }
      void testByokKey(byokConfig.userId, { provider, apiKey })
        .then((res) => {
          if (statusEl) {
            statusEl.textContent = `✓ Connected to ${res.provider} (${res.latencyMs ?? 0}ms)`;
            statusEl.className = "text-xs font-medium text-[#047857]";
          }
        })
        .catch((err) => {
          if (statusEl) {
            statusEl.textContent = `✕ ${err instanceof Error ? err.message : "Ping failed"}`;
            statusEl.className = "text-xs font-medium text-[#b91c1c]";
          }
        });
    } else if (action === "byok-revoke" && modalFormEl) {
      const fd = new FormData(modalFormEl);
      const provider = String(fd.get("provider") ?? "google") as ByokProvider;
      byokConfig = clearBrowserByokKey(window.localStorage, {
        ...byokConfig,
        serverHasKey: false,
      });
      void revokeServerByokKey(byokConfig.userId, provider).catch(() => {});
      const keyInput = document.getElementById("byok-key-input") as HTMLInputElement | null;
      if (keyInput) keyInput.value = "";
      renderByokBadge();
      showToast(`Revoked ${provider} key`);
    } else if (action === "seed-sample") {
      void seedSampleWorkspace(target as HTMLButtonElement);
    }
  });

  document.getElementById("toggle-left-pane")?.addEventListener("click", () => {
    persistState({ ...state, leftPaneCollapsed: !state.leftPaneCollapsed });
    applyResponsiveLayout();
  });

  document.getElementById("toggle-right-pane")?.addEventListener("click", () => {
    persistState({ ...state, rightPaneCollapsed: !state.rightPaneCollapsed });
    applyResponsiveLayout();
  });

  document.querySelectorAll<HTMLButtonElement>("[data-mobile-pane]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pane = btn.dataset.mobilePane as MobilePane;
      persistState({ ...state, activeMobilePane: pane });
      applyResponsiveLayout();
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
    installBtnEl?.classList.remove("hidden");
  });

  installBtnEl?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtnEl.classList.add("hidden");
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service worker registration optional in unsupported contexts
    });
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
