import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

interface AssignmentRecord {
  id: string;
  title: string;
  description: string | null;
  weightPct: number;
  status: string;
  topicId: string;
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
    async createAssignment(
      topicId: string,
      input: { title: string; description?: string; weightPct?: number }
    ) {
      for (const course of courses) {
        const topic = course.topics.find((t) => t.id === topicId);
        if (topic) {
          const assignment: AssignmentRecord = {
            id: `assign_${seq++}`,
            title: input.title,
            description: input.description ?? null,
            weightPct: input.weightPct ?? 0,
            status: "TODO",
            topicId,
          };
          topic.assignments.push(assignment);
          return assignment;
        }
      }
      return null;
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
});
