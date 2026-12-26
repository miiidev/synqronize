import { describe, expect, it } from "vitest";
import {
  computeGridTemplate,
  createDefaultWorkspaceState,
  filterHierarchy,
  loadCachedCourses,
  loadWorkspaceState,
  reconcileSelection,
  saveCachedCourses,
  saveWorkspaceState,
  toggleIdInList,
  type CourseNode,
} from "../src/lib/workspaceState.js";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const sampleCourses: CourseNode[] = [
  {
    id: "c1",
    code: "CSCI 3302",
    title: "Distributed Systems",
    topics: [
      {
        id: "t1",
        title: "Consensus & Fault Tolerance",
        order: 1,
        courseId: "c1",
        assignments: [
          {
            id: "a1",
            title: "Raft Consensus Lab",
            description: "Leader election and log replication",
            dueAt: "2026-10-24T23:59:00.000Z",
            weightPct: 25,
            status: "IN_PROGRESS",
            topicId: "t1",
          },
          {
            id: "a2",
            title: "Byzantine Fault Essay",
            description: null,
            dueAt: null,
            weightPct: 15,
            status: "DONE",
            topicId: "t1",
          },
        ],
      },
    ],
  },
  {
    id: "c2",
    code: "MATH 2410",
    title: "Linear Algebra",
    topics: [
      {
        id: "t2",
        title: "Eigenvalues",
        order: 1,
        courseId: "c2",
        assignments: [
          {
            id: "a3",
            title: "Spectral Theorem Set",
            description: "Diagonalization proofs",
            dueAt: null,
            weightPct: 10,
            status: "TODO",
            topicId: "t2",
          },
        ],
      },
    ],
  },
];

describe("workspaceState", () => {
  it("creates clean default state", () => {
    const state = createDefaultWorkspaceState();
    expect(state.selectedAssignmentId).toBeNull();
    expect(state.expandedCourseIds).toEqual([]);
    expect(state.expandedTopicIds).toEqual([]);
    expect(state.activeTab).toBe("rubric");
    expect(state.activeMobilePane).toBe("workspace");
    expect(state.leftPaneCollapsed).toBe(false);
    expect(state.rightPaneCollapsed).toBe(false);
  });

  it("saves and loads state via Storage and recovers from corrupt JSON or invalid enums", () => {
    const storage = createMemoryStorage();
    const state = {
      ...createDefaultWorkspaceState(),
      selectedAssignmentId: "a2",
      expandedCourseIds: ["c1"],
      expandedTopicIds: ["t1"],
      activeTab: "brief" as const,
      activeMobilePane: "schedule" as const,
      leftPaneCollapsed: true,
    };

    saveWorkspaceState(storage, state);
    expect(loadWorkspaceState(storage)).toEqual(state);

    storage.setItem("synqronize:workspace:v1", "{not-valid-json");
    expect(loadWorkspaceState(storage)).toEqual(createDefaultWorkspaceState());

    storage.setItem(
      "synqronize:workspace:v1",
      JSON.stringify({
        selectedAssignmentId: "a1",
        activeTab: "unknown-tab",
        activeMobilePane: "invalid-pane",
        leftPaneCollapsed: "yes",
      })
    );
    const recovered = loadWorkspaceState(storage);
    expect(recovered.selectedAssignmentId).toBe("a1");
    expect(recovered.activeTab).toBe("rubric");
    expect(recovered.activeMobilePane).toBe("workspace");
    expect(recovered.leftPaneCollapsed).toBe(false);
  });

  it("reconciles selection and auto-expands ancestor course and topic", () => {
    const base = createDefaultWorkspaceState();

    const withValid = reconcileSelection(sampleCourses, {
      ...base,
      selectedAssignmentId: "a3",
    });
    expect(withValid.selectedAssignmentId).toBe("a3");
    expect(withValid.expandedCourseIds).toContain("c2");
    expect(withValid.expandedTopicIds).toContain("t2");

    const withDeleted = reconcileSelection(sampleCourses, {
      ...base,
      selectedAssignmentId: "deleted-id",
    });
    expect(withDeleted.selectedAssignmentId).toBe("a1");
    expect(withDeleted.expandedCourseIds).toContain("c1");
    expect(withDeleted.expandedTopicIds).toContain("t1");

    const withEmptyTree = reconcileSelection([], {
      ...base,
      selectedAssignmentId: "a1",
    });
    expect(withEmptyTree.selectedAssignmentId).toBeNull();
  });

  it("filters hierarchy case-insensitively while preserving parent nodes", () => {
    expect(filterHierarchy(sampleCourses, "   ")).toEqual(sampleCourses);

    const byAssignment = filterHierarchy(sampleCourses, "raft");
    expect(byAssignment).toHaveLength(1);
    expect(byAssignment[0].id).toBe("c1");
    expect(byAssignment[0].topics).toHaveLength(1);
    expect(byAssignment[0].topics[0].assignments.map((a) => a.id)).toEqual(["a1"]);

    const byCourse = filterHierarchy(sampleCourses, "math 2410");
    expect(byCourse).toHaveLength(1);
    expect(byCourse[0].id).toBe("c2");
    expect(byCourse[0].topics[0].assignments).toHaveLength(1);
  });

  it("computes desktop 3-pane grid template and toggles IDs immutably", () => {
    expect(computeGridTemplate(false, false)).toBe("260px 1fr 380px");
    expect(computeGridTemplate(true, false)).toBe("0px 1fr 380px");
    expect(computeGridTemplate(false, true)).toBe("260px 1fr 0px");
    expect(computeGridTemplate(true, true)).toBe("0px 1fr 0px");

    const list = ["c1"];
    const added = toggleIdInList(list, "c2");
    expect(added).toEqual(["c1", "c2"]);
    expect(list).toEqual(["c1"]);
    expect(toggleIdInList(added, "c1")).toEqual(["c2"]);
  });

  it("saves and loads cached courses for instant boot and recovers from corrupt cache", () => {
    const storage = createMemoryStorage();
    expect(loadCachedCourses(storage)).toBeNull();

    saveCachedCourses(storage, sampleCourses);
    expect(loadCachedCourses(storage)).toEqual(sampleCourses);

    storage.setItem("synqronize:courses:cache:v1", "{bad-json");
    expect(loadCachedCourses(storage)).toBeNull();
  });
});
