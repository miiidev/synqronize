import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  computeInitials,
  parseCookies,
  signSessionToken,
  verifySessionToken,
  type AuthUser,
  type NeonAuthService,
} from "../src/lib/auth.js";
import type {
  CourseInviteDto,
  CourseMemberDto,
  HierarchyRepository,
} from "../src/lib/hierarchyRepo.js";

function createMockAuthService(): NeonAuthService {
  const accounts = new Map<string, { id: string; name: string; password: string }>();
  return {
    async signUpWithEmail({ name, email, password }) {
      const id = `neon-${email}`;
      accounts.set(email, { id, name, password });
      return { id, email, name };
    },
    async signInWithEmail({ email, password }) {
      const acc = accounts.get(email);
      if (!acc || acc.password !== password) {
        throw new Error("Invalid");
      }
      return { id: acc.id, email, name: acc.name };
    },
    async verifyNeonJwt() {
      return { id: "neon-google", email: "google@uni.edu", name: "Google User" };
    },
  };
}

function createAuthTestRepo() {
  const users = new Map<string, AuthUser>();
  const courses: Array<{
    id: string;
    code: string;
    title: string;
    ownerId?: string;
    topics: unknown[];
  }> = [];
  const members: Array<{ courseId: string; userId: string; role: "OWNER" | "MEMBER"; joinedAt: string }> = [];
  const invites: Array<CourseInviteDto & { acceptedAt?: string }> = [];
  let seq = 1;

  const repo: HierarchyRepository = {
    async listCourses(userId?: string) {
      if (!userId) return courses;
      return courses
        .filter(
          (c) =>
            c.ownerId === userId ||
            members.some((m) => m.courseId === c.id && m.userId === userId)
        )
        .map((c) => ({
          ...c,
          role: members.find((m) => m.courseId === c.id && m.userId === userId)?.role ?? "MEMBER",
          members: members
            .filter((m) => m.courseId === c.id)
            .map((m) => {
              const u = users.get(m.userId)!;
              return {
                userId: u.id,
                email: u.email,
                name: u.name,
                avatarInitials: u.avatarInitials,
                role: m.role,
                joinedAt: m.joinedAt,
              };
            }),
        }));
    },
    async createCourse(input) {
      const course = {
        id: `course-${seq++}`,
        code: input.code,
        title: input.title,
        ownerId: input.ownerId,
        topics: [],
      };
      courses.push(course);
      if (input.ownerId) {
        members.push({
          courseId: course.id,
          userId: input.ownerId,
          role: "OWNER",
          joinedAt: new Date().toISOString(),
        });
      }
      return course;
    },
    async updateCourse() {
      return null;
    },
    async deleteCourse(courseId) {
      const idx = courses.findIndex((c) => c.id === courseId);
      if (idx === -1) return false;
      courses.splice(idx, 1);
      return true;
    },
    async createTopic() {
      return null;
    },
    async updateTopic() {
      return null;
    },
    async deleteTopic() {
      return false;
    },
    async createAssignment() {
      return null;
    },
    async getAssignment() {
      return null;
    },
    async updateAssignment() {
      return null;
    },
    async deleteAssignment() {
      return false;
    },
    async createSprintTasks() {
      return null;
    },
    async updateSprintTask() {
      return null;
    },
    async deleteSprintTask() {
      return false;
    },
    async getCourseMembership(courseId, userId) {
      const m = members.find((item) => item.courseId === courseId && item.userId === userId);
      return m ? { role: m.role } : null;
    },
    async listCourseMembersAndInvites(courseId) {
      return {
        members: members
          .filter((m) => m.courseId === courseId)
          .map((m): CourseMemberDto => {
            const u = users.get(m.userId)!;
            return {
              userId: u.id,
              email: u.email,
              name: u.name,
              avatarInitials: u.avatarInitials,
              role: m.role,
              joinedAt: m.joinedAt,
            };
          }),
        invites: invites.filter((i) => i.courseId === courseId && !i.acceptedAt),
      };
    },
    async addCourseMemberByEmail(courseId, email) {
      const normalized = email.trim().toLowerCase();
      const user = Array.from(users.values()).find((u) => u.email === normalized);
      if (user) {
        if (!members.some((m) => m.courseId === courseId && m.userId === user.id)) {
          members.push({
            courseId,
            userId: user.id,
            role: "MEMBER",
            joinedAt: new Date().toISOString(),
          });
        }
        return {
          status: "added",
          member: {
            userId: user.id,
            email: user.email,
            name: user.name,
            avatarInitials: user.avatarInitials,
            role: "MEMBER",
            joinedAt: new Date().toISOString(),
          },
        };
      }
      const invite: CourseInviteDto = {
        id: `inv-${seq++}`,
        courseId,
        email: normalized,
        token: `tok-${seq++}`,
        createdAt: new Date().toISOString(),
      };
      invites.push(invite);
      return { status: "invited", invite };
    },
    async createCourseInviteLink(courseId) {
      const invite: CourseInviteDto = {
        id: `inv-${seq++}`,
        courseId,
        email: null,
        token: `link-${seq++}`,
        createdAt: new Date().toISOString(),
      };
      invites.push(invite);
      return invite;
    },
    async getInvitePreview(token) {
      const inv = invites.find((i) => i.token === token);
      if (!inv) return null;
      const course = courses.find((c) => c.id === inv.courseId);
      if (!course) return null;
      return {
        token: inv.token,
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        invitedEmail: inv.email,
      };
    },
    async acceptInvite(token, userId) {
      const inv = invites.find((i) => i.token === token);
      if (!inv) return null;
      const course = courses.find((c) => c.id === inv.courseId);
      if (!course) return null;
      if (!members.some((m) => m.courseId === course.id && m.userId === userId)) {
        members.push({
          courseId: course.id,
          userId,
          role: "MEMBER",
          joinedAt: new Date().toISOString(),
        });
      }
      return { courseId: course.id, courseCode: course.code, courseTitle: course.title };
    },
    async removeCourseMember(courseId, targetUserId) {
      const idx = members.findIndex(
        (m) => m.courseId === courseId && m.userId === targetUserId
      );
      if (idx === -1) return "not_found";
      if (members[idx].role === "OWNER") return "last_owner";
      members.splice(idx, 1);
      return "removed";
    },
  };

  async function syncUser(input: { email: string; name: string }): Promise<AuthUser> {
    const email = input.email.trim().toLowerCase();
    const existing = Array.from(users.values()).find((u) => u.email === email);
    if (existing) return existing;
    const user: AuthUser = {
      id: `user-${seq++}`,
      email,
      name: input.name,
      avatarInitials: computeInitials(input.name, email),
    };
    users.set(user.id, user);
    return user;
  }

  return { repo, syncUser };
}

describe("auth helpers & session enforcement", () => {
  it("computes initials, parses cookies, and signs/verifies session tokens", () => {
    expect(computeInitials("Syahmi J.", "s@uni.edu")).toBe("SJ");
    expect(computeInitials("", "aina@uni.edu")).toBe("AI");

    const cookies = parseCookies("foo=1; synq_session=abc%2Edef; bar=2");
    expect(cookies.synq_session).toBe("abc.def");

    const user: AuthUser = {
      id: "u1",
      email: "syahmi@uni.edu",
      name: "Syahmi J.",
      avatarInitials: "SJ",
    };
    const token = signSessionToken(user, "secret-1", 1000);
    expect(verifySessionToken(token, "secret-1", 2000)).toEqual(user);
    expect(verifySessionToken(`${token}x`, "secret-1", 2000)).toBeNull();
    expect(verifySessionToken(token, "secret-1", 1000 + 8 * 86_400_000)).toBeNull();
  });

  it("blocks unauthenticated workspace access, scopes courses, and supports invite links", async () => {
    const { repo, syncUser } = createAuthTestRepo();
    const app = createApp({
      repo,
      authService: createMockAuthService(),
      syncUser,
      requireAuth: true,
    });

    // Unauthenticated blocked
    const unauth = await request(app).get("/api/courses");
    expect(unauth.status).toBe(401);

    // User A signs up & creates a course
    const agentA = request.agent(app);
    const signUpA = await agentA.post("/api/auth/sign-up").send({
      name: "Syahmi J.",
      email: "syahmi@uni.edu",
      password: "password123",
    });
    expect(signUpA.status).toBe(201);
    expect(signUpA.body.user.avatarInitials).toBe("SJ");

    const courseRes = await agentA.post("/api/courses").send({
      code: "CS401",
      title: "Distributed Systems",
    });
    expect(courseRes.status).toBe(201);
    const courseId = courseRes.body.id as string;

    // User B signs up & cannot see User A's course yet
    const agentB = request.agent(app);
    await agentB.post("/api/auth/sign-up").send({
      name: "Aina R.",
      email: "aina@uni.edu",
      password: "password123",
    });
    const listB1 = await agentB.get("/api/courses");
    expect(listB1.body).toHaveLength(0);

    // User B cannot modify User A's course or export User A's calendar
    const patchByNonMember = await agentB
      .patch(`/api/courses/${courseId}`)
      .send({ title: "Hijacked" });
    expect(patchByNonMember.status).toBe(404);

    const icsByB = await agentB.get("/api/calendar/export.ics");
    expect(icsByB.status).toBe(200);
    expect(icsByB.text).not.toContain("CS401");

    // User A generates invite link, User B previews & accepts it
    const invRes = await agentA.post(`/api/courses/${courseId}/invites`).send({});
    expect(invRes.status).toBe(201);
    const token = invRes.body.invite.token as string;

    const preview = await request(app).get(`/api/invites/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.courseCode).toBe("CS401");

    const accept = await agentB.post(`/api/invites/${token}/accept`).send({});
    expect(accept.status).toBe(200);

    const listB2 = await agentB.get("/api/courses");
    expect(listB2.body).toHaveLength(1);
    expect(listB2.body[0].code).toBe("CS401");

    // Member cannot delete course owned by User A
    const delByMember = await agentB.delete(`/api/courses/${courseId}`);
    expect(delByMember.status).toBe(403);

    // Security headers are present and X-Powered-By is disabled
    expect(listB2.headers["x-content-type-options"]).toBe("nosniff");
    expect(listB2.headers["x-frame-options"]).toBe("DENY");
    expect(listB2.headers["x-powered-by"]).toBeUndefined();

    // Rejects javascript: protocol in quickLinks (stored XSS guard)
    const xssLinkRes = await agentA
      .post(`/api/courses/${courseId}/assignments`)
      .send({
        title: "Security Check",
        quickLinks: [{ id: "bad", label: "Evil", url: "javascript:alert(1)" }],
      });
    expect(xssLinkRes.status).toBe(400);
  });

  it("exchanges both Neon JWT and Neon sessionToken via /api/auth/exchange", async () => {
    const { repo, syncUser } = createAuthTestRepo();
    const app = createApp({
      repo,
      authService: createMockAuthService(),
      syncUser,
      verifySessionToken: async (tok) =>
        tok === "valid-neon-session"
          ? { id: "neon-s1", email: "session@uni.edu", name: "Session User" }
          : null,
      requireAuth: true,
    });

    const jwtRes = await request(app)
      .post("/api/auth/exchange")
      .send({ jwt: "mock-jwt" });
    expect(jwtRes.status).toBe(200);
    expect(jwtRes.body.user.email).toBe("google@uni.edu");

    const sessRes = await request(app)
      .post("/api/auth/exchange")
      .send({ sessionToken: "valid-neon-session" });
    expect(sessRes.status).toBe(200);
    expect(sessRes.body.user.email).toBe("session@uni.edu");

    const badRes = await request(app)
      .post("/api/auth/exchange")
      .send({ sessionToken: "invalid-token" });
    expect(badRes.status).toBe(401);
  });
});
