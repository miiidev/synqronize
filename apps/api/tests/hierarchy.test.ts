import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

interface SprintTaskRecord {
  id: string;
  assignmentId: string;
  title: string;
  assignee: string;
  estimatedHours: number;
  priority: string;
  completed: boolean;
}

interface AssignmentRecord {
  id: string;
  title: string;
  description: string | null;
  dueAt: string | null;
  weightPct: number;
  status: string;
  topicId: string;
  sprintTasks: SprintTaskRecord[];
}

interface TopicRecord {
  id: string;
  title: string;
  order: number;
  courseId: string;
  assignments: AssignmentRecord[];
}

interface CourseRecord {
  id: string;
  code: string;
  title: string;
  topics: TopicRecord[];
}

function createInMemoryRepo() {
  const courses: CourseRecord[] = [];
  let seq = 1;

  return {
    async listCourses() {
      return courses;
    },
    async createCourse(input: { code: string; title: string }) {
      const course: CourseRecord = {
        id: `course_${seq++}`,
        code: input.code,
        title: input.title,
        topics: [],
      };
      courses.push(course);
      return course;
    },
    async updateCourse(courseId: string, input: { code?: string; title?: string }) {
      const course = courses.find((c) => c.id === courseId);
      if (!course) return null;
      if (input.code !== undefined) course.code = input.code;
      if (input.title !== undefined) course.title = input.title;
      return course;
    },
    async deleteCourse(courseId: string) {
      const idx = courses.findIndex((c) => c.id === courseId);
      if (idx === -1) return false;
      courses.splice(idx, 1);
      return true;
    },
    async createTopic(courseId: string, input: { title: string; order?: number }) {
      const course = courses.find((c) => c.id === courseId);
      if (!course) return null;
      const topic: TopicRecord = {
        id: `topic_${seq++}`,
        title: input.title,
        order: input.order ?? 0,
        courseId,
        assignments: [],
      };
      course.topics.push(topic);
      return topic;
    },
    async updateTopic(topicId: string, input: { title?: string; order?: number }) {
      for (const course of courses) {
        const topic = course.topics.find((t) => t.id === topicId);
        if (topic) {
          if (input.title !== undefined) topic.title = input.title;
          if (input.order !== undefined) topic.order = input.order;
          return topic;
        }
      }
      return null;
    },
    async deleteTopic(topicId: string) {
      for (const course of courses) {
        const idx = course.topics.findIndex((t) => t.id === topicId);
        if (idx !== -1) {
          course.topics.splice(idx, 1);
          return true;
        }
      }
      return false;
    },
    async createAssignment(
      topicId: string,
      input: {
        title: string;
        description?: string | null;
        weightPct?: number;
        dueAt?: string | null;
        status?: string;
        rubricItems?: Array<{ id: string; text: string; checked: boolean }>;
        quickLinks?: Array<{ id: string; label: string; url: string }>;
      }
    ) {
      for (const course of courses) {
        const topic = course.topics.find((t) => t.id === topicId);
        if (topic) {
          const assignment: AssignmentRecord = {
            id: `assign_${seq++}`,
            title: input.title,
            description: input.description ?? null,
            dueAt: input.dueAt ?? null,
            weightPct: input.weightPct ?? 0,
            status: input.status ?? "TODO",
            topicId,
            sprintTasks: [],
            ...(input.rubricItems ? { rubricItems: input.rubricItems } : {}),
            ...(input.quickLinks ? { quickLinks: input.quickLinks } : {}),
          } as AssignmentRecord;
          topic.assignments.push(assignment);
          return assignment;
        }
      }
      return null;
    },
    async getAssignment(assignmentId: string) {
      for (const course of courses) {
        for (const topic of course.topics) {
          const assignment = topic.assignments.find((a) => a.id === assignmentId);
          if (assignment) return assignment;
        }
      }
      return null;
    },
    async updateAssignment(
      assignmentId: string,
      input: {
        title?: string;
        description?: string | null;
        dueAt?: string | null;
        weightPct?: number;
        status?: string;
        rubricItems?: Array<{ id: string; text: string; checked: boolean }>;
        quickLinks?: Array<{ id: string; label: string; url: string }>;
      }
    ) {
      for (const course of courses) {
        for (const topic of course.topics) {
          const assignment = topic.assignments.find((a) => a.id === assignmentId);
          if (assignment) {
            if (input.title !== undefined) assignment.title = input.title;
            if (input.description !== undefined) assignment.description = input.description;
            if (input.dueAt !== undefined) assignment.dueAt = input.dueAt;
            if (input.weightPct !== undefined) assignment.weightPct = input.weightPct;
            if (input.status !== undefined) assignment.status = input.status;
            if (input.rubricItems !== undefined) {
              (assignment as unknown as Record<string, unknown>).rubricItems = input.rubricItems;
            }
            if (input.quickLinks !== undefined) {
              (assignment as unknown as Record<string, unknown>).quickLinks = input.quickLinks;
            }
            return assignment;
          }
        }
      }
      return null;
    },
    async deleteAssignment(assignmentId: string) {
      for (const course of courses) {
        for (const topic of course.topics) {
          const idx = topic.assignments.findIndex((a) => a.id === assignmentId);
          if (idx !== -1) {
            topic.assignments.splice(idx, 1);
            return true;
          }
        }
      }
      return false;
    },
    async createSprintTasks(
      assignmentId: string,
      tasks: Array<{
        title: string;
        assignee?: string;
        estimatedHours?: number;
        priority?: string;
        completed?: boolean;
      }>
    ) {
      for (const course of courses) {
        for (const topic of course.topics) {
          const assignment = topic.assignments.find((a) => a.id === assignmentId);
          if (assignment) {
            const created = tasks.map((t) => {
              const row: SprintTaskRecord = {
                id: `task_${seq++}`,
                assignmentId,
                title: t.title,
                assignee: t.assignee ?? "Unassigned",
                estimatedHours: t.estimatedHours ?? 2,
                priority: t.priority ?? "MEDIUM",
                completed: t.completed ?? false,
              };
              assignment.sprintTasks.push(row);
              return row;
            });
            return created;
          }
        }
      }
      return null;
    },
    async updateSprintTask(
      taskId: string,
      input: Partial<Omit<SprintTaskRecord, "id" | "assignmentId">>
    ) {
      for (const course of courses) {
        for (const topic of course.topics) {
          for (const assignment of topic.assignments) {
            const task = assignment.sprintTasks.find((t) => t.id === taskId);
            if (task) {
              Object.assign(task, input);
              return task;
            }
          }
        }
      }
      return null;
    },
    async deleteSprintTask(taskId: string) {
      for (const course of courses) {
        for (const topic of course.topics) {
          for (const assignment of topic.assignments) {
            const idx = assignment.sprintTasks.findIndex((t) => t.id === taskId);
            if (idx !== -1) {
              assignment.sprintTasks.splice(idx, 1);
              return true;
            }
          }
        }
      }
      return false;
    },
  };
}

describe("Courses -> Topics -> Assignments hierarchy API", () => {
  it("rejects course creation when code or title is missing", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const res = await request(app).post("/api/courses").send({ code: "CSCI 3302" });
    expect(res.status).toBe(400);
  });

  it("creates nested Course -> Topic -> Assignment and returns the full tree", async () => {
    const app = createApp({ repo: createInMemoryRepo() });

    const courseRes = await request(app)
      .post("/api/courses")
      .send({ code: "CSCI 3302", title: "Distributed Systems" });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.id as string;

    const topicRes = await request(app)
      .post(`/api/courses/${courseId}/topics`)
      .send({ title: "Consensus & Fault Tolerance", order: 1 });
    expect(topicRes.status).toBe(201);
    const topicId = topicRes.body.id as string;

    const assignRes = await request(app)
      .post(`/api/topics/${topicId}/assignments`)
      .send({ title: "Raft Consensus Lab", weightPct: 25 });
    expect(assignRes.status).toBe(201);
    expect(assignRes.body.status).toBe("TODO");

    const treeRes = await request(app).get("/api/courses");
    expect(treeRes.status).toBe(200);
    expect(treeRes.body).toHaveLength(1);
    expect(treeRes.body[0].topics).toHaveLength(1);
    expect(treeRes.body[0].topics[0].assignments[0].title).toBe("Raft Consensus Lab");
  });

  it("returns 404 when creating a topic for an unknown course or assignment for an unknown topic", async () => {
    const app = createApp({ repo: createInMemoryRepo() });

    const topicRes = await request(app)
      .post("/api/courses/missing-course/topics")
      .send({ title: "Ghost Topic" });
    expect(topicRes.status).toBe(404);

    const assignRes = await request(app)
      .post("/api/topics/missing-topic/assignments")
      .send({ title: "Ghost Assignment" });
    expect(assignRes.status).toBe(404);
  });

  it("updates and deletes a Course with validation and 404 handling", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const created = await request(app)
      .post("/api/courses")
      .send({ code: "CSCI 3302", title: "Distributed Systems" });
    const courseId = created.body.id as string;

    const emptyPatch = await request(app).patch(`/api/courses/${courseId}`).send({});
    expect(emptyPatch.status).toBe(400);

    const blankPatch = await request(app)
      .patch(`/api/courses/${courseId}`)
      .send({ title: "   " });
    expect(blankPatch.status).toBe(400);

    const updated = await request(app)
      .patch(`/api/courses/${courseId}`)
      .send({ code: "CSCI 4302", title: "Advanced Distributed Systems" });
    expect(updated.status).toBe(200);
    expect(updated.body.code).toBe("CSCI 4302");
    expect(updated.body.title).toBe("Advanced Distributed Systems");

    const missingPatch = await request(app)
      .patch("/api/courses/missing")
      .send({ title: "Nope" });
    expect(missingPatch.status).toBe(404);

    const deleted = await request(app).delete(`/api/courses/${courseId}`);
    expect(deleted.status).toBe(204);

    const deletedAgain = await request(app).delete(`/api/courses/${courseId}`);
    expect(deletedAgain.status).toBe(404);
  });

  it("updates and deletes a Topic with validation and 404 handling", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const course = await request(app)
      .post("/api/courses")
      .send({ code: "CSCI 3302", title: "Distributed Systems" });
    const topic = await request(app)
      .post(`/api/courses/${course.body.id}/topics`)
      .send({ title: "Week 1", order: 0 });
    const topicId = topic.body.id as string;

    const badOrder = await request(app)
      .patch(`/api/topics/${topicId}`)
      .send({ order: -1 });
    expect(badOrder.status).toBe(400);

    const badTitle = await request(app)
      .patch(`/api/topics/${topicId}`)
      .send({ title: "" });
    expect(badTitle.status).toBe(400);

    const updated = await request(app)
      .patch(`/api/topics/${topicId}`)
      .send({ title: "Consensus", order: 2 });
    expect(updated.status).toBe(200);
    expect(updated.body.title).toBe("Consensus");
    expect(updated.body.order).toBe(2);

    const missingPatch = await request(app)
      .patch("/api/topics/missing")
      .send({ title: "Nope" });
    expect(missingPatch.status).toBe(404);

    const deleted = await request(app).delete(`/api/topics/${topicId}`);
    expect(deleted.status).toBe(204);

    const deletedAgain = await request(app).delete(`/api/topics/${topicId}`);
    expect(deletedAgain.status).toBe(404);
  });

  it("reads, updates, and deletes an Assignment with full validation", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const course = await request(app)
      .post("/api/courses")
      .send({ code: "CSCI 3302", title: "Distributed Systems" });
    const topic = await request(app)
      .post(`/api/courses/${course.body.id}/topics`)
      .send({ title: "Consensus" });
    const topicId = topic.body.id as string;

    const invalidCreateWeight = await request(app)
      .post(`/api/topics/${topicId}/assignments`)
      .send({ title: "Bad Weight", weightPct: 120 });
    expect(invalidCreateWeight.status).toBe(400);

    const invalidCreateDue = await request(app)
      .post(`/api/topics/${topicId}/assignments`)
      .send({ title: "Bad Due", dueAt: "not-a-date" });
    expect(invalidCreateDue.status).toBe(400);

    const created = await request(app)
      .post(`/api/topics/${topicId}/assignments`)
      .send({ title: "Raft Lab", weightPct: 25 });
    const assignmentId = created.body.id as string;

    const fetched = await request(app).get(`/api/assignments/${assignmentId}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.title).toBe("Raft Lab");

    const missingGet = await request(app).get("/api/assignments/missing");
    expect(missingGet.status).toBe(404);

    const badStatus = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({ status: "ARCHIVED" });
    expect(badStatus.status).toBe(400);

    const badWeight = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({ weightPct: -5 });
    expect(badWeight.status).toBe(400);

    const badDue = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({ dueAt: "invalid-iso" });
    expect(badDue.status).toBe(400);

    const emptyPatch = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({});
    expect(emptyPatch.status).toBe(400);

    const updated = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({
        title: "Raft Consensus Lab v2",
        description: "Leader election + log replication",
        dueAt: "2026-10-24T23:59:00.000Z",
        weightPct: 30,
        status: "IN_PROGRESS",
      });
    expect(updated.status).toBe(200);
    expect(updated.body.status).toBe("IN_PROGRESS");
    expect(updated.body.weightPct).toBe(30);
    expect(updated.body.description).toBe("Leader election + log replication");

    const clearDue = await request(app)
      .patch(`/api/assignments/${assignmentId}`)
      .send({ dueAt: null, status: "DONE" });
    expect(clearDue.status).toBe(200);
    expect(clearDue.body.dueAt).toBeNull();
    expect(clearDue.body.status).toBe("DONE");

    const missingPatch = await request(app)
      .patch("/api/assignments/missing")
      .send({ status: "DONE" });
    expect(missingPatch.status).toBe(404);

    const deleted = await request(app).delete(`/api/assignments/${assignmentId}`);
    expect(deleted.status).toBe(204);

    const missingAfterDelete = await request(app).get(`/api/assignments/${assignmentId}`);
    expect(missingAfterDelete.status).toBe(404);
  });

  it("seeds a full sample Course -> Topic -> Assignment workspace in one request", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const res = await request(app).post("/api/courses/seed");
    expect(res.status).toBe(201);
    expect(res.body.course.code).toBe("CSCI 3302");
    expect(res.body.topic.title).toBe("Consensus & Fault Tolerance");
    expect(res.body.primaryAssignment.title).toBe("Raft Consensus Lab");
    expect(res.body.courses).toHaveLength(1);
    expect(res.body.courses[0].topics[0].assignments).toHaveLength(2);
  });

  it("creates, updates, and deletes Sprint Tasks under an Assignment", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const seeded = await request(app).post("/api/courses/seed");
    const assignmentId = seeded.body.primaryAssignment.id as string;

    const badCreate = await request(app)
      .post(`/api/assignments/${assignmentId}/tasks`)
      .send({ tasks: [] });
    expect(badCreate.status).toBe(400);

    const created = await request(app)
      .post(`/api/assignments/${assignmentId}/tasks`)
      .send({
        tasks: [
          { title: "RequestVote RPC", assignee: "Syahmi", estimatedHours: 4, priority: "HIGH" },
          { title: "AppendEntries RPC", assignee: "Aina", estimatedHours: 3, priority: "MEDIUM" },
        ],
      });
    expect(created.status).toBe(201);
    expect(created.body).toHaveLength(2);
    const taskId = created.body[0].id as string;

    const patched = await request(app)
      .patch(`/api/tasks/${taskId}`)
      .send({ completed: true });
    expect(patched.status).toBe(200);
    expect(patched.body.completed).toBe(true);

    const del = await request(app).delete(`/api/tasks/${taskId}`);
    expect(del.status).toBe(204);

    const delMissing = await request(app).delete(`/api/tasks/${taskId}`);
    expect(delMissing.status).toBe(404);
  });

  it("creates an assignment directly under a course via POST /api/courses/:courseId/assignments", async () => {
    const app = createApp({ repo: createInMemoryRepo() });
    const courseRes = await request(app)
      .post("/api/courses")
      .send({ code: "CSCI 4010", title: "Compilers" });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.id as string;

    const assignRes = await request(app)
      .post(`/api/courses/${courseId}/assignments`)
      .send({ title: "Lexer & Parser Lab", weightPct: 30 });
    expect(assignRes.status).toBe(201);
    expect(assignRes.body.title).toBe("Lexer & Parser Lab");
    expect(assignRes.body.weightPct).toBe(30);

    const listRes = await request(app).get("/api/courses");
    expect(listRes.status).toBe(200);
    expect(listRes.body[0].topics[0].assignments).toHaveLength(1);
    expect(listRes.body[0].topics[0].assignments[0].title).toBe("Lexer & Parser Lab");

    const assignId = assignRes.body.id as string;
    const patchRes = await request(app)
      .patch(`/api/assignments/${assignId}`)
      .send({
        rubricItems: [{ id: "r1", text: "Support nested expressions", checked: true }],
        quickLinks: [{ id: "l1", label: "GitHub Repo", url: "https://github.com/test/repo" }],
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.rubricItems).toHaveLength(1);
    expect(patchRes.body.quickLinks[0].label).toBe("GitHub Repo");

    const longRubricText = "A".repeat(320);
    const longAssignRes = await request(app)
      .post(`/api/courses/${courseId}/assignments`)
      .send({
        title: "Long Rubric Lab",
        weightPct: 20,
        rubricItems: [
          { id: "r-long", text: longRubricText, checked: false },
          { id: "r-empty", text: "   ", checked: false },
        ],
      });
    expect(longAssignRes.status).toBe(201);
    expect(longAssignRes.body.rubricItems).toHaveLength(1);
    expect(longAssignRes.body.rubricItems[0].text).toBe(longRubricText);
  });
});
