export type AssignmentStatus = "TODO" | "IN_PROGRESS" | "DONE";

export interface SprintTaskNode {
  id: string;
  assignmentId: string;
  title: string;
  assignee: string;
  estimatedHours: number;
  priority: "HIGH" | "MEDIUM" | "LOW";
  completed: boolean;
}

export interface RubricItemNode {
  id: string;
  text: string;
  checked: boolean;
}

export interface QuickLinkNode {
  id: string;
  label: string;
  url: string;
}

export interface AssignmentNode {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  weightPct: number;
  status: AssignmentStatus;
  topicId: string;
  sprintTasks?: SprintTaskNode[];
  rubricItems?: RubricItemNode[];
  quickLinks?: QuickLinkNode[];
}

export interface TopicNode {
  id: string;
  title: string;
  order: number;
  courseId: string;
  assignments: AssignmentNode[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarInitials: string;
  avatarUrl?: string | null;
}

export interface CourseMemberNode {
  userId: string;
  email: string;
  name: string;
  avatarInitials: string;
  avatarUrl?: string | null;
  role: "OWNER" | "MEMBER";
  joinedAt: string;
}

export interface CourseInviteNode {
  id: string;
  courseId: string;
  email: string | null;
  token: string;
  createdAt: string;
}

export interface CourseNode {
  id: string;
  code: string;
  title: string;
  role?: "OWNER" | "MEMBER";
  members?: CourseMemberNode[];
  topics: TopicNode[];
}

export type WorkspaceTab = "rubric" | "brief";
export type MobilePane = "hierarchy" | "workspace" | "schedule";

export interface WorkspacePersistedState {
  selectedAssignmentId: string | null;
  expandedCourseIds: string[];
  expandedTopicIds: string[];
  activeTab: WorkspaceTab;
  activeMobilePane: MobilePane;
  leftPaneCollapsed: boolean;
  rightPaneCollapsed: boolean;
}

const STORAGE_KEY = "synqronize:workspace:v1";
const COURSES_CACHE_KEY = "synqronize:courses:cache:v1";
const VALID_TABS: readonly WorkspaceTab[] = ["rubric", "brief"];
const VALID_MOBILE_PANES: readonly MobilePane[] = ["hierarchy", "workspace", "schedule"];

export function loadCachedCourses(storage: Storage | null | undefined): CourseNode[] | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(COURSES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CourseNode[]) : null;
  } catch {
    return null;
  }
}

export function saveCachedCourses(
  storage: Storage | null | undefined,
  courses: CourseNode[]
): void {
  if (!storage) return;
  try {
    storage.setItem(COURSES_CACHE_KEY, JSON.stringify(courses));
  } catch {
    // Ignore storage quota errors
  }
}

export function createDefaultWorkspaceState(): WorkspacePersistedState {
  return {
    selectedAssignmentId: null,
    expandedCourseIds: [],
    expandedTopicIds: [],
    activeTab: "rubric",
    activeMobilePane: "workspace",
    leftPaneCollapsed: false,
    rightPaneCollapsed: false,
  };
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.length > 0) {
      unique.add(item);
    }
  }
  return Array.from(unique);
}

export function loadWorkspaceState(storage: Storage | null | undefined): WorkspacePersistedState {
  const defaults = createDefaultWorkspaceState();
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return defaults;

    const activeTab = VALID_TABS.includes(parsed.activeTab as WorkspaceTab)
      ? (parsed.activeTab as WorkspaceTab)
      : defaults.activeTab;

    const activeMobilePane = VALID_MOBILE_PANES.includes(parsed.activeMobilePane as MobilePane)
      ? (parsed.activeMobilePane as MobilePane)
      : defaults.activeMobilePane;

    return {
      selectedAssignmentId:
        typeof parsed.selectedAssignmentId === "string" ? parsed.selectedAssignmentId : null,
      expandedCourseIds: normalizeStringArray(parsed.expandedCourseIds),
      expandedTopicIds: normalizeStringArray(parsed.expandedTopicIds),
      activeTab,
      activeMobilePane,
      leftPaneCollapsed:
        typeof parsed.leftPaneCollapsed === "boolean"
          ? parsed.leftPaneCollapsed
          : defaults.leftPaneCollapsed,
      rightPaneCollapsed:
        typeof parsed.rightPaneCollapsed === "boolean"
          ? parsed.rightPaneCollapsed
          : defaults.rightPaneCollapsed,
    };
  } catch {
    return defaults;
  }
}

export function saveWorkspaceState(
  storage: Storage | null | undefined,
  state: WorkspacePersistedState
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted/private environments
  }
}

function findAssignmentLocation(
  courses: CourseNode[],
  assignmentId: string | null
): { courseId: string; topicId: string; assignmentId: string } | null {
  if (!assignmentId) return null;
  for (const course of courses) {
    for (const topic of course.topics) {
      for (const assignment of topic.assignments) {
        if (assignment.id === assignmentId) {
          return {
            courseId: course.id,
            topicId: topic.id,
            assignmentId: assignment.id,
          };
        }
      }
    }
  }
  return null;
}

function findFirstAssignmentLocation(
  courses: CourseNode[]
): { courseId: string; topicId: string; assignmentId: string } | null {
  for (const course of courses) {
    for (const topic of course.topics) {
      if (topic.assignments.length > 0) {
        return {
          courseId: course.id,
          topicId: topic.id,
          assignmentId: topic.assignments[0].id,
        };
      }
    }
  }
  return null;
}

export function reconcileSelection(
  courses: CourseNode[],
  state: WorkspacePersistedState
): WorkspacePersistedState {
  const match =
    findAssignmentLocation(courses, state.selectedAssignmentId) ??
    findFirstAssignmentLocation(courses);

  if (!match) {
    return {
      ...state,
      selectedAssignmentId: null,
    };
  }

  const expandedCourseIds = state.expandedCourseIds.includes(match.courseId)
    ? state.expandedCourseIds
    : [...state.expandedCourseIds, match.courseId];

  const expandedTopicIds = state.expandedTopicIds.includes(match.topicId)
    ? state.expandedTopicIds
    : [...state.expandedTopicIds, match.topicId];

  return {
    ...state,
    selectedAssignmentId: match.assignmentId,
    expandedCourseIds,
    expandedTopicIds,
  };
}

export function filterHierarchy(courses: CourseNode[], query: string): CourseNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return courses;

  const filteredCourses: CourseNode[] = [];

  for (const course of courses) {
    const courseMatches =
      course.code.toLowerCase().includes(needle) ||
      course.title.toLowerCase().includes(needle);

    if (courseMatches) {
      filteredCourses.push(course);
      continue;
    }

    const filteredTopics: TopicNode[] = [];
    for (const topic of course.topics) {
      const topicMatches = topic.title.toLowerCase().includes(needle);
      if (topicMatches) {
        filteredTopics.push(topic);
        continue;
      }

      const matchingAssignments = topic.assignments.filter(
        (a) =>
          a.title.toLowerCase().includes(needle) ||
          (a.description ?? "").toLowerCase().includes(needle)
      );

      if (matchingAssignments.length > 0) {
        filteredTopics.push({
          ...topic,
          assignments: matchingAssignments,
        });
      }
    }

    if (filteredTopics.length > 0) {
      filteredCourses.push({
        ...course,
        topics: filteredTopics,
      });
    }
  }

  return filteredCourses;
}

export function computeGridTemplate(
  leftCollapsed: boolean,
  rightCollapsed: boolean
): string {
  const left = leftCollapsed ? "0px" : "260px";
  const right = rightCollapsed ? "0px" : "380px";
  return `${left} 1fr ${right}`;
}

export function toggleIdInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}
