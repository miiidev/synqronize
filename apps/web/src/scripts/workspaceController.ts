import {
  createAssignment,
  createCourse,
  createTopic,
  deleteAssignment,
  deleteCourse,
  deleteTopic,
  fetchCourses,
  fetchHealth,
  updateAssignment,
  updateCourse,
  updateTopic,
} from "../lib/workspaceApi.js";
import {
  computeGridTemplate,
  filterHierarchy,
  loadWorkspaceState,
  reconcileSelection,
  saveWorkspaceState,
  toggleIdInList,
  type AssignmentNode,
  type AssignmentStatus,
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
  | { kind: "create-assignment"; topicId: string }
  | { kind: "edit-assignment"; assignment: AssignmentNode }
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

  let courses: CourseNode[] = [];
  let searchQuery = "";
  let state: WorkspacePersistedState = loadWorkspaceState(window.localStorage);
  let activeModal: ModalMode | null = null;
  let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  let isOffline = !navigator.onLine;
  let toastTimer: number | undefined;

  function persistState(next: WorkspacePersistedState): void {
    state = next;
    saveWorkspaceState(window.localStorage, state);
  }

  function showToast(message: string, tone: "info" | "error" = "info"): void {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.className =
      tone === "error"
        ? "fixed bottom-16 right-4 z-50 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2 text-xs font-medium text-[#b91c1c] shadow-sm lg:bottom-4"
        : "fixed bottom-16 right-4 z-50 rounded-lg border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2 text-xs font-medium text-[#4338ca] shadow-sm lg:bottom-4";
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
      leftPaneEl!.classList.toggle("hidden", state.leftPaneCollapsed);
      leftPaneEl!.classList.toggle("flex", !state.leftPaneCollapsed);
      centerPaneEl!.classList.remove("hidden");
      centerPaneEl!.classList.add("flex");
      rightPaneEl!.classList.toggle("hidden", state.rightPaneCollapsed);
      rightPaneEl!.classList.toggle("flex", !state.rightPaneCollapsed);
    } else {
      shellEl!.style.gridTemplateColumns = "1fr";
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
        ? "flex flex-1 flex-col items-center py-2 text-[11px] font-semibold text-[#4338ca]"
        : "flex flex-1 flex-col items-center py-2 text-[11px] font-medium text-[#475569]";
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
    const visibleCourses = filterHierarchy(courses, searchQuery);

    if (courses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="rounded-xl border border-dashed border-[#c7d2fe] bg-white p-3.5 text-center">
          <p class="text-xs font-semibold text-[#0f172a]">No courses yet</p>
          <p class="mt-1 text-[11px] text-[#475569]">Create a course or load the sample distributed systems workspace.</p>
          <div class="mt-3 flex flex-col gap-1.5">
            <button type="button" data-action="seed-sample" class="rounded-lg bg-[#4338ca] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3730a3]">
              ✦ Seed Sample Workspace
            </button>
            <button type="button" data-action="new-course" class="rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0f172a] hover:bg-[#f8f9fb]">
              + Add Course
            </button>
          </div>
        </div>
      `;
      return;
    }

    if (visibleCourses.length === 0) {
      treeContainerEl!.innerHTML = `
        <div class="rounded-lg border border-[#e5e7eb] bg-white p-3 text-center text-xs text-[#475569]">
          No matches for "<span class="font-semibold text-[#0f172a]">${escapeHtml(searchQuery)}</span>"
        </div>
      `;
      return;
    }

    const html = visibleCourses
      .map((course) => {
        const courseExpanded =
          searchQuery.trim().length > 0 || state.expandedCourseIds.includes(course.id);

        const topicsHtml = courseExpanded
          ? course.topics
              .map((topic) => {
                const topicExpanded =
                  searchQuery.trim().length > 0 || state.expandedTopicIds.includes(topic.id);

                const assignmentsHtml = topicExpanded
                  ? topic.assignments
                      .map((assignment) => {
                        const isSelected = assignment.id === state.selectedAssignmentId;
                        const dueLabel = formatShortDue(assignment.dueAt);
                        const statusBadge =
                          assignment.status === "DONE"
                            ? `<span class="font-semibold text-[#047857]">✓</span>`
                            : dueLabel
                              ? `<span class="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#475569] border border-[#e5e7eb]">${escapeHtml(dueLabel)}</span>`
                              : `<span class="text-[10px] text-[#94a3b8]">${assignment.weightPct}%</span>`;

                        return `
                          <div class="group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 ${
                            isSelected
                              ? "border border-[#c7d2fe] bg-[#eef2ff] font-semibold text-[#4338ca]"
                              : "text-[#475569] hover:bg-[#f1f3f7]"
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
                                data-action="delete-assignment"
                                data-id="${escapeHtml(assignment.id)}"
                                data-label="${escapeHtml(assignment.title)}"
                                class="hidden rounded px-1 text-[10px] text-[#94a3b8] hover:bg-[#fef2f2] hover:text-[#b91c1c] group-hover:inline-block"
                              >✕</button>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
                  : "";

                return `
                  <div class="pl-3">
                    <div class="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-[#f1f3f7]">
                      <button
                        type="button"
                        data-action="toggle-topic"
                        data-id="${escapeHtml(topic.id)}"
                        class="flex flex-1 items-center gap-1.5 truncate text-left font-medium text-[#475569]"
                      >
                        <span class="text-[#94a3b8]">${topicExpanded ? "▾" : "▸"}</span>
                        <span class="truncate">${escapeHtml(topic.title)}</span>
                      </button>
                      <div class="hidden items-center gap-0.5 group-hover:flex">
                        <button type="button" title="Add assignment" data-action="new-assignment" data-topic-id="${escapeHtml(topic.id)}" class="rounded px-1 text-[11px] font-semibold text-[#4338ca] hover:bg-[#eef2ff]">+</button>
                        <button type="button" title="Edit topic" data-action="edit-topic" data-id="${escapeHtml(topic.id)}" class="rounded px-1 text-[10px] text-[#475569] hover:bg-white">✎</button>
                        <button type="button" title="Delete topic" data-action="delete-topic" data-id="${escapeHtml(topic.id)}" data-label="${escapeHtml(topic.title)}" class="rounded px-1 text-[10px] text-[#94a3b8] hover:text-[#b91c1c]">✕</button>
                      </div>
                    </div>
                    <div class="mt-0.5 space-y-0.5 pl-3">${assignmentsHtml}</div>
                  </div>
                `;
              })
              .join("")
          : "";

        return `
          <div class="space-y-1">
            <div class="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1.5 hover:bg-[#f1f3f7]">
              <button
                type="button"
                data-action="toggle-course"
                data-id="${escapeHtml(course.id)}"
                class="flex flex-1 items-center gap-1.5 truncate text-left font-semibold text-[#0f172a]"
              >
                <span class="text-[#94a3b8]">${courseExpanded ? "▾" : "▸"}</span>
                <span class="font-mono-code rounded bg-[#f1f3f7] px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">${escapeHtml(course.code)}</span>
                <span class="truncate">${escapeHtml(course.title)}</span>
              </button>
              <div class="hidden items-center gap-0.5 group-hover:flex">
                <button type="button" title="Add topic" data-action="new-topic" data-course-id="${escapeHtml(course.id)}" class="rounded px-1 text-[11px] font-semibold text-[#4338ca] hover:bg-[#eef2ff]">+</button>
                <button type="button" title="Edit course" data-action="edit-course" data-id="${escapeHtml(course.id)}" class="rounded px-1 text-[10px] text-[#475569] hover:bg-white">✎</button>
                <button type="button" title="Delete course" data-action="delete-course" data-id="${escapeHtml(course.id)}" data-label="${escapeHtml(`${course.code} ${course.title}`)}" class="rounded px-1 text-[10px] text-[#94a3b8] hover:text-[#b91c1c]">✕</button>
              </div>
            </div>
            ${topicsHtml}
          </div>
        `;
      })
      .join("");

    treeContainerEl!.innerHTML = `<div class="space-y-2">${html}</div>`;
  }

  function renderCenterWorkspace(): void {
    const selected = findSelectedContext();

    if (!selected) {
      centerHeaderEl!.innerHTML = `
        <span class="font-mono-code font-medium text-[#94a3b8]">SYNQRONIZE</span>
        <span class="text-[#94a3b8]">/</span>
        <span class="font-semibold text-[#0f172a]">Workspace Overview</span>
      `;
      centerBodyEl!.innerHTML = `
        <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#e5e7eb] bg-[#f8f9fb] p-10 text-center">
          <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eef2ff] text-base font-bold text-[#4338ca]">✦</div>
          <h1 class="mt-4 text-lg font-bold text-[#0f172a]">Select or create an Assignment</h1>
          <p class="mt-1.5 max-w-md text-xs text-[#475569]">
            Organize your coursework under <strong>Courses → Topics → Assignments</strong> in the left sidebar to manage rubrics, briefs, live docs, and schedules.
          </p>
          <div class="mt-5 flex flex-wrap justify-center gap-2.5">
            <button type="button" data-action="new-course" class="rounded-lg bg-[#4338ca] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3730a3]">
              + New Course
            </button>
            <button type="button" data-action="seed-sample" class="rounded-lg border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2 text-xs font-semibold text-[#4338ca] hover:bg-white">
              ✦ Seed Sample Workspace
            </button>
          </div>
        </div>
      `;
      return;
    }

    const { course, topic, assignment } = selected;
    centerHeaderEl!.innerHTML = `
      <span class="font-mono-code font-medium text-[#94a3b8]">${escapeHtml(course.code)}</span>
      <span class="text-[#94a3b8]">/</span>
      <span class="truncate text-[#475569]">${escapeHtml(topic.title)}</span>
      <span class="text-[#94a3b8]">/</span>
      <span class="truncate font-semibold text-[#0f172a]">${escapeHtml(assignment.title)}</span>
    `;

    const statusBadgeClass =
      assignment.status === "DONE"
        ? "bg-[#ecfdf5] text-[#047857]"
        : assignment.status === "IN_PROGRESS"
          ? "bg-[#eef2ff] text-[#4338ca]"
          : "bg-[#f1f3f7] text-[#475569]";

    const tabs: Array<{ id: WorkspaceTab; label: string }> = [
      { id: "rubric", label: "Rubric & Tasks" },
      { id: "brief", label: "Brief & Specs" },
      { id: "doc", label: "Live Doc" },
      { id: "canvas", label: "Canvas" },
      { id: "resources", label: "Resources" },
    ];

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
                ? "border-b-2 border-[#4338ca] pb-2.5 font-semibold text-[#4338ca]"
                : "pb-2.5 font-medium text-[#475569] hover:text-[#0f172a]"
            }"
          >${tab.label}</button>
        `;
      })
      .join("");

    let tabPanelHtml = "";
    if (state.activeTab === "rubric") {
      tabPanelHtml = `
        <form id="inline-assignment-form" class="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-5">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-[#0f172a]">Assignment Details &amp; Status</h2>
            <div class="flex items-center gap-2">
              <button type="button" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" class="rounded-md border border-[#e5e7eb] px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:bg-[#f8f9fb]">Modal Edit</button>
              <button type="button" data-action="delete-assignment" data-id="${escapeHtml(assignment.id)}" data-label="${escapeHtml(assignment.title)}" class="rounded-md border border-[#fecaca] bg-[#fef2f2] px-2.5 py-1 text-[11px] font-medium text-[#b91c1c]">Delete</button>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block text-xs">
              <span class="font-medium text-[#475569]">Title</span>
              <input name="title" type="text" required maxlength="160" value="${escapeHtml(assignment.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#0f172a] focus:border-[#4338ca] focus:outline-none" />
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#475569]">Status</span>
              <select name="status" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#4338ca] focus:outline-none">
                <option value="TODO" ${assignment.status === "TODO" ? "selected" : ""}>TODO</option>
                <option value="IN_PROGRESS" ${assignment.status === "IN_PROGRESS" ? "selected" : ""}>IN_PROGRESS</option>
                <option value="DONE" ${assignment.status === "DONE" ? "selected" : ""}>DONE</option>
              </select>
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#475569]">Weight (%)</span>
              <input name="weightPct" type="number" min="0" max="100" value="${assignment.weightPct}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#0f172a] focus:border-[#4338ca] focus:outline-none" />
            </label>
            <label class="block text-xs">
              <span class="font-medium text-[#475569]">Due Date</span>
              <input name="dueAt" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(assignment.dueAt))}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#0f172a] focus:border-[#4338ca] focus:outline-none" />
            </label>
          </div>

          <label class="block text-xs">
            <span class="font-medium text-[#475569]">Description / Rubric Notes</span>
            <textarea name="description" rows="4" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs text-[#0f172a] focus:border-[#4338ca] focus:outline-none" placeholder="Add grading rubric criteria, team deliverables, or sprint notes…">${escapeHtml(assignment.description ?? "")}</textarea>
          </label>

          <div class="flex items-center justify-end gap-2">
            <button type="submit" class="rounded-lg bg-[#4338ca] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3730a3]">
              Save Changes
            </button>
          </div>
        </form>
      `;
    } else {
      const descriptions: Record<Exclude<WorkspaceTab, "rubric">, string> = {
        brief: "Multimodal AI Brief Parsing (PDFs & screenshots) arrives in Phase 4.2.",
        doc: "Real-time Socket.io collaborative document editing arrives in Phase 4.1.",
        canvas: "Live shared team sketching canvas arrives in Phase 4.1.",
        resources: "Centralized code snippets, diagrams & links hub arrives in Phase 4.4.",
      };
      tabPanelHtml = `
        <div class="rounded-xl border border-[#e5e7eb] bg-[#f8f9fb] p-6 text-xs text-[#475569]">
          <p class="font-semibold text-[#0f172a]">${escapeHtml(assignment.title)}</p>
          <p class="mt-1">${descriptions[state.activeTab]}</p>
        </div>
      `;
    }

    centerBodyEl!.innerHTML = `
      <section class="border-b border-[#e5e7eb] px-6 pt-5">
        <h1 class="text-xl font-bold text-[#0f172a]">${escapeHtml(assignment.title)}</h1>
        <div class="mt-2.5 flex flex-wrap items-center gap-2.5 text-xs">
          <span class="font-medium text-[#475569]">Due ${escapeHtml(formatFullDue(assignment.dueAt))}</span>
          <span class="font-mono-code rounded bg-[#f1f3f7] px-2 py-0.5 text-[11px] font-medium text-[#475569]">Weight: ${assignment.weightPct}%</span>
          <span class="rounded px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass}">${assignment.status}</span>
          <span class="rounded bg-[#f5f3ff] px-2 py-0.5 text-[11px] font-medium text-[#6d28d9]">✦ Autopilot Ready</span>
        </div>
        <div class="mt-4 flex gap-6 overflow-x-auto text-xs">${tabsHtml}</div>
      </section>
      <section class="space-y-4 p-6">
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

      try {
        await updateAssignment(assignment.id, {
          title,
          status,
          weightPct,
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
          description: description.trim() ? description : null,
        });
        showToast("Assignment saved");
        await refreshCourses();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to update assignment", "error");
      }
    });
  }

  function renderSchedulePane(): void {
    const selected = findSelectedContext();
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
        <div class="rounded-xl border border-[#c7d2fe] bg-[#eef2ff] p-3.5 text-xs">
          <div class="font-mono-code text-[10px] font-semibold text-[#4338ca]">${escapeHtml(selected.course.code)} · ACTIVE</div>
          <div class="mt-1 font-semibold text-[#0f172a]">${escapeHtml(selected.assignment.title)}</div>
          <div class="mt-1 text-[11px] text-[#475569]">${escapeHtml(formatFullDue(selected.assignment.dueAt))}</div>
        </div>
      `
      : "";

    const listHtml =
      upcoming.length === 0
        ? `<p class="text-xs text-[#475569]">No scheduled deadlines yet. Add a due date to any assignment to see it here.</p>`
        : upcoming
            .map(
              ({ course, assignment }) => `
              <button
                type="button"
                data-action="select-assignment"
                data-id="${escapeHtml(assignment.id)}"
                class="flex w-full items-center justify-between rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-left text-xs hover:bg-[#f8f9fb]"
              >
                <div class="min-w-0 pr-2">
                  <div class="truncate font-medium text-[#0f172a]">${escapeHtml(assignment.title)}</div>
                  <div class="font-mono-code text-[10px] text-[#94a3b8]">${escapeHtml(course.code)}</div>
                </div>
                <span class="shrink-0 rounded bg-[#f1f3f7] px-2 py-0.5 text-[10px] font-medium text-[#475569]">${escapeHtml(formatShortDue(assignment.dueAt))}</span>
              </button>
            `
            )
            .join("");

    scheduleBodyEl!.innerHTML = `
      <div class="space-y-3">
        ${activeCard}
        <div class="text-[10px] font-semibold tracking-wider text-[#94a3b8]">UPCOMING DEADLINES</div>
        <div class="space-y-2">${listHtml}</div>
      </div>
    `;
  }

  function renderAll(): void {
    applyResponsiveLayout();
    renderHierarchyTree();
    renderCenterWorkspace();
    renderSchedulePane();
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
      "rounded-lg bg-[#4338ca] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3730a3]";

    if (mode.kind === "create-course") {
      modalTitleEl.textContent = "New Course";
      modalSubmitEl.textContent = "Create Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Course Code</span>
          <input name="code" required maxlength="32" placeholder="CSCI 3302" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Course Title</span>
          <input name="title" required maxlength="120" placeholder="Distributed Systems" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
      `;
    } else if (mode.kind === "edit-course") {
      modalTitleEl.textContent = "Edit Course";
      modalSubmitEl.textContent = "Save Course";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Course Code</span>
          <input name="code" required maxlength="32" value="${escapeHtml(mode.course.code)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Course Title</span>
          <input name="title" required maxlength="120" value="${escapeHtml(mode.course.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
      `;
    } else if (mode.kind === "create-topic") {
      modalTitleEl.textContent = "New Topic";
      modalSubmitEl.textContent = "Create Topic";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Topic Title</span>
          <input name="title" required maxlength="120" placeholder="Consensus & Fault Tolerance" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Order</span>
          <input name="order" type="number" min="0" value="0" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
      `;
    } else if (mode.kind === "edit-topic") {
      modalTitleEl.textContent = "Edit Topic";
      modalSubmitEl.textContent = "Save Topic";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Topic Title</span>
          <input name="title" required maxlength="120" value="${escapeHtml(mode.topic.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Order</span>
          <input name="order" type="number" min="0" value="${mode.topic.order}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
      `;
    } else if (mode.kind === "create-assignment") {
      modalTitleEl.textContent = "New Assignment";
      modalSubmitEl.textContent = "Create Assignment";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Assignment Title</span>
          <input name="title" required maxlength="160" placeholder="Raft Consensus Lab" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-xs">
            <span class="font-medium text-[#475569]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="20" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#475569]">Due Date</span>
            <input name="dueAt" type="datetime-local" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
          </label>
        </div>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Description</span>
          <textarea name="description" rows="3" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs"></textarea>
        </label>
      `;
    } else if (mode.kind === "edit-assignment") {
      modalTitleEl.textContent = "Edit Assignment";
      modalSubmitEl.textContent = "Save Assignment";
      modalFieldsEl.innerHTML = `
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Title</span>
          <input name="title" required maxlength="160" value="${escapeHtml(mode.assignment.title)}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
        <div class="grid grid-cols-2 gap-2.5">
          <label class="block text-xs">
            <span class="font-medium text-[#475569]">Weight (%)</span>
            <input name="weightPct" type="number" min="0" max="100" value="${mode.assignment.weightPct}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
          </label>
          <label class="block text-xs">
            <span class="font-medium text-[#475569]">Status</span>
            <select name="status" class="mt-1 w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-xs">
              <option value="TODO" ${mode.assignment.status === "TODO" ? "selected" : ""}>TODO</option>
              <option value="IN_PROGRESS" ${mode.assignment.status === "IN_PROGRESS" ? "selected" : ""}>IN_PROGRESS</option>
              <option value="DONE" ${mode.assignment.status === "DONE" ? "selected" : ""}>DONE</option>
            </select>
          </label>
        </div>
        <label class="block text-xs">
          <span class="font-medium text-[#475569]">Due Date</span>
          <input name="dueAt" type="datetime-local" value="${escapeHtml(toDatetimeLocalValue(mode.assignment.dueAt))}" class="mt-1 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs" />
        </label>
      `;
    } else if (mode.kind === "confirm-delete") {
      modalTitleEl.textContent = `Delete ${mode.entityType}`;
      modalSubmitEl.textContent = "Delete";
      modalSubmitEl.className =
        "rounded-lg bg-[#b91c1c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#991b1b]";
      modalFieldsEl.innerHTML = `
        <p class="text-xs text-[#475569]">
          Are you sure you want to delete <strong class="text-[#0f172a]">${escapeHtml(mode.label)}</strong>?
          ${mode.entityType !== "assignment" ? "This will also remove all nested items." : ""}
        </p>
      `;
    }

    modalBackdropEl.classList.remove("hidden");
    modalBackdropEl.classList.add("flex");
  }

  async function seedSampleWorkspace(): Promise<void> {
    try {
      const course = await createCourse({
        code: "CSCI 3302",
        title: "Distributed Systems",
      });
      const topic = await createTopic(course.id, {
        title: "Consensus & Fault Tolerance",
        order: 1,
      });
      const due = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
      const raft = await createAssignment(topic.id, {
        title: "Raft Consensus Lab",
        description: "Implement leader election, heartbeats, and log replication.",
        weightPct: 25,
        dueAt: due,
        status: "IN_PROGRESS",
      });
      await createAssignment(topic.id, {
        title: "Byzantine Fault Essay",
        description: "Compare PBFT and Tendermint finality guarantees.",
        weightPct: 15,
        status: "DONE",
      });

      persistState({
        ...state,
        selectedAssignmentId: raft.id,
        expandedCourseIds: [course.id],
        expandedTopicIds: [topic.id],
      });
      showToast("Sample workspace seeded");
      await refreshCourses();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to seed workspace", "error");
    }
  }

  async function refreshCourses(): Promise<void> {
    try {
      const result = await fetchCourses();
      courses = result.courses;
      persistState(reconcileSelection(courses, state));
      offlineBannerEl?.classList.toggle("hidden", !result.fromCache && !isOffline);
      renderAll();
    } catch (err) {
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
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        const descRaw = String(fd.get("description") ?? "").trim();
        const created = await createAssignment(activeModal.topicId, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct: Number(fd.get("weightPct") ?? 0),
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
          description: descRaw || null,
        });
        persistState({
          ...state,
          selectedAssignmentId: created.id,
          activeMobilePane: "workspace",
        });
        showToast("Assignment created");
      } else if (activeModal.kind === "edit-assignment") {
        const dueRaw = String(fd.get("dueAt") ?? "").trim();
        await updateAssignment(activeModal.assignment.id, {
          title: String(fd.get("title") ?? "").trim(),
          weightPct: Number(fd.get("weightPct") ?? 0),
          status: String(fd.get("status") ?? "TODO") as AssignmentStatus,
          dueAt: dueRaw ? new Date(dueRaw).toISOString() : null,
        });
        showToast("Assignment updated");
      } else if (activeModal.kind === "confirm-delete") {
        if (activeModal.entityType === "course") await deleteCourse(activeModal.id);
        if (activeModal.entityType === "topic") await deleteTopic(activeModal.id);
        if (activeModal.entityType === "assignment") await deleteAssignment(activeModal.id);
        showToast("Deleted");
      }

      closeModal();
      await refreshCourses();
    } catch (err) {
      if (modalErrorEl) {
        modalErrorEl.textContent = err instanceof Error ? err.message : "Operation failed";
        modalErrorEl.classList.remove("hidden");
      }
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
    } else if (action === "new-assignment" && target.dataset.topicId) {
      openModal({ kind: "create-assignment", topicId: target.dataset.topicId });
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
      persistState({
        ...state,
        selectedAssignmentId: target.dataset.id,
        activeMobilePane: "workspace",
      });
      renderAll();
    } else if (action === "switch-tab" && target.dataset.tab) {
      persistState({
        ...state,
        activeTab: target.dataset.tab as WorkspaceTab,
      });
      renderCenterWorkspace();
    } else if (action === "seed-sample") {
      void seedSampleWorkspace();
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

  renderAll();
  void refreshHealth();
  void refreshCourses();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWorkspace);
  } else {
    initWorkspace();
  }
}
