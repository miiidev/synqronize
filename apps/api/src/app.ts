import cors from "cors";
import express, { type Express } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditReportProgress,
  createVercelAiGenerator,
  parseAndSplitBrief,
  parseTimetable,
  splitWorkloadFairly,
  type AiGenerator,
  type RawSprintTask,
} from "./lib/aiPipeline.js";
import {
  extractUploadedReport,
  fetchPublicReport,
  ReportFetchError,
  type FetchedReport,
} from "./lib/reportFetcher.js";
import {
  createInMemoryByokStore,
  createPrismaByokStore,
  defaultByokPing,
  parseByokProvider,
  resolveByokCredentials,
  sanitizeErrorMessage,
  type ByokPingFn,
  type ByokProvider,
  type ByokStore,
} from "./lib/byokVault.js";
import {
  assignmentToCalendarEvent,
  coursesToCalendarEvents,
  detectConflicts,
  generateIcsCalendar,
  parseIcsCalendar,
  type AssignmentLike,
  type CalendarEvent,
  type CourseTreeLike,
} from "./lib/calendarSync.js";
import {
  ASSIGNMENT_STATUSES,
  createPrismaHierarchyRepo,
  type AssignmentStatus,
  type CreateSprintTaskInput,
  type HierarchyRepository,
  type QuickLinkDto,
  type RubricItemDto,
  type UpdateAssignmentInput,
  type UpdateCourseInput,
  type UpdateSprintTaskInput,
  type UpdateTopicInput,
} from "./lib/hierarchyRepo.js";
import {
  AuthServiceError,
  buildClearSessionCookie,
  buildSessionCookie,
  computeInitials,
  createNeonAuthService,
  DEFAULT_NEON_AUTH_BASE_URL,
  parseCookies,
  SESSION_COOKIE_NAME,
  signSessionToken,
  syncAuthenticatedUser,
  verifyNeonSessionToken,
  verifySessionToken,
  type AuthUser,
  type NeonAuthIdentity,
  type NeonAuthService,
} from "./lib/auth.js";
import { checkDbConnection, prisma } from "./lib/prisma.js";

export interface AppDeps {
  checkDb?: () => Promise<boolean>;
  repo?: HierarchyRepository;
  aiGenerator?: AiGenerator;
  aiGeneratorFactory?: (options: {
    provider?: ByokProvider;
    apiKey?: string;
    model?: string;
  }) => AiGenerator | null;
  byokStore?: ByokStore;
  byokPing?: ByokPingFn;
  reportFetcher?: (url: string) => Promise<FetchedReport>;
  authService?: NeonAuthService;
  syncUser?: (input: {
    email: string;
    name: string;
    avatarUrl?: string | null;
  }) => Promise<AuthUser>;
  verifySessionToken?: (sessionToken: string) => Promise<NeonAuthIdentity | null>;
  requireAuth?: boolean;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseTrimmedString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return null;
  return trimmed;
}

function parseOrder(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return null;
  return value;
}

function parseWeightPct(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    return null;
  }
  return value;
}

function parseStatus(value: unknown): AssignmentStatus | null {
  if (typeof value !== "string") return null;
  return ASSIGNMENT_STATUSES.includes(value as AssignmentStatus)
    ? (value as AssignmentStatus)
    : null;
}

function parseDueAt(value: unknown): string | null | "invalid" {
  if (value === null) return null;
  if (typeof value !== "string") return "invalid";
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return "invalid";
  return parsed.toISOString();
}

export function createApp(deps: AppDeps = {}): Express {
  const app = express();
  const checkDb = deps.checkDb ?? checkDbConnection;
  const repo = deps.repo ?? createPrismaHierarchyRepo(prisma);
  const byokStore =
    deps.byokStore ??
    (process.env.DATABASE_URL
      ? createPrismaByokStore(prisma)
      : createInMemoryByokStore());
  const byokPing = deps.byokPing ?? defaultByokPing;
  const aiGeneratorFactory = deps.aiGeneratorFactory ?? createVercelAiGenerator;
  const reportFetcher = deps.reportFetcher ?? fetchPublicReport;
  const authService = deps.authService ?? createNeonAuthService();
  const requireAuth = deps.requireAuth ?? process.env.VITEST !== "true";
  const verifyNeonSession =
    deps.verifySessionToken ??
    (process.env.DATABASE_URL
      ? (tok: string) => verifyNeonSessionToken(prisma, tok)
      : async () => null);
  const syncUser =
    deps.syncUser ??
    (process.env.DATABASE_URL
      ? (input: { email: string; name: string; avatarUrl?: string | null }) =>
          syncAuthenticatedUser(prisma, input)
      : async (input: { email: string; name: string; avatarUrl?: string | null }) => {
          const email = input.email.trim().toLowerCase();
          const name = input.name.trim() || email.split("@")[0] || "Student";
          return {
            id: `user-${Buffer.from(email).toString("base64url").slice(0, 12)}`,
            email,
            name,
            avatarInitials: computeInitials(name, email),
            avatarUrl: input.avatarUrl ?? null,
          };
        });

  const FALLBACK_TEST_USER: AuthUser = {
    id: "test-user",
    email: "test@synqronize.local",
    name: "Test User",
    avatarInitials: "TU",
  };

  function getRequestUser(req: express.Request): AuthUser | null {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    return verifySessionToken(token);
  }

  function isSecureRequest(req: express.Request): boolean {
    return (
      req.secure ||
      req.headers["x-forwarded-proto"] === "https" ||
      process.env.NODE_ENV === "production"
    );
  }

  function getRequestOrigin(req: express.Request): string {
    const originHeader = req.headers.origin;
    if (typeof originHeader === "string" && originHeader.startsWith("http")) {
      return originHeader;
    }
    const host = req.headers.host ?? "localhost:3001";
    const proto = isSecureRequest(req) ? "https" : "http";
    return `${proto}://${host}`;
  }

  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use(cors());
  app.use(express.json({ limit: "10mb" }));

  app.get("/api/health", async (_req, res) => {
    const dbOk = await checkDb();
    if (!dbOk) {
      res.status(503).json({
        status: "degraded",
        service: "synqronize-api",
        db: "disconnected",
      });
      return;
    }

    res.status(200).json({
      status: "ok",
      service: "synqronize-api",
      db: "connected",
    });
  });

  app.get("/api/auth/config", (_req, res) => {
    res.json({ neonAuthBaseUrl: DEFAULT_NEON_AUTH_BASE_URL });
  });

  app.get("/api/auth/me", (req, res) => {
    const user = getRequestUser(req);
    res.json({ user });
  });

  app.post("/api/auth/sign-up", async (req, res, next) => {
    try {
      const name = parseTrimmedString(req.body?.name, 80);
      const email = parseTrimmedString(req.body?.email, 160)?.toLowerCase() ?? null;
      const password = typeof req.body?.password === "string" ? req.body.password : "";

      if (!name || !email || !email.includes("@")) {
        res.status(400).json({ error: "Please enter your full name and a valid email." });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: "Password must be at least 8 characters." });
        return;
      }

      const identity = await authService.signUpWithEmail({
        name,
        email,
        password,
        origin: getRequestOrigin(req),
      });
      const user = await syncUser({
        email: identity.email,
        name: identity.name,
        avatarUrl: identity.avatarUrl ?? null,
      });
      const token = signSessionToken(user);
      res.setHeader("Set-Cookie", buildSessionCookie(token, isSecureRequest(req)));
      res.status(201).json({ user });
    } catch (err) {
      if (err instanceof AuthServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  app.post("/api/auth/sign-in", async (req, res, next) => {
    try {
      const email = parseTrimmedString(req.body?.email, 160)?.toLowerCase() ?? null;
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || !password) {
        res.status(400).json({ error: "Email and password are required." });
        return;
      }

      const identity = await authService.signInWithEmail({
        email,
        password,
        origin: getRequestOrigin(req),
      });
      const user = await syncUser({
        email: identity.email,
        name: identity.name,
        avatarUrl: identity.avatarUrl ?? null,
      });
      const token = signSessionToken(user);
      res.setHeader("Set-Cookie", buildSessionCookie(token, isSecureRequest(req)));
      res.status(200).json({ user });
    } catch (err) {
      if (err instanceof AuthServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  app.post("/api/auth/exchange", async (req, res, next) => {
    try {
      const jwt =
        typeof req.body?.jwt === "string" && req.body.jwt.trim()
          ? req.body.jwt.trim()
          : typeof req.body?.token === "string"
            ? req.body.token.trim()
            : "";
      const sessionToken =
        typeof req.body?.sessionToken === "string" ? req.body.sessionToken.trim() : "";
      const verifier =
        typeof req.body?.verifier === "string" ? req.body.verifier.trim() : "";

      if (!jwt && !sessionToken && !verifier) {
        res.status(400).json({ error: "Auth token or session verifier is required." });
        return;
      }

      let identity: NeonAuthIdentity | null = null;
      if (jwt) {
        try {
          identity = await authService.verifyNeonJwt(jwt);
        } catch {
          identity = null;
        }
      }
      if (!identity && sessionToken) {
        identity = await verifyNeonSession(sessionToken);
      }
      if (!identity && verifier && authService.verifySessionVerifier) {
        try {
          identity = await authService.verifySessionVerifier(
            verifier,
            getRequestOrigin(req)
          );
        } catch {
          identity = null;
        }
      }

      if (!identity) {
        res.status(401).json({
          error: "Could not verify Google sign-in session. Please try again.",
        });
        return;
      }

      const user = await syncUser({
        email: identity.email,
        name: identity.name,
        avatarUrl: identity.avatarUrl ?? null,
      });
      const token = signSessionToken(user);
      res.setHeader("Set-Cookie", buildSessionCookie(token, isSecureRequest(req)));
      res.status(200).json({ user });
    } catch (err) {
      if (err instanceof AuthServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  app.post("/api/auth/sign-out", (req, res) => {
    res.setHeader("Set-Cookie", buildClearSessionCookie(isSecureRequest(req)));
    res.status(200).json({ ok: true });
  });

  app.get("/api/invites/:token", async (req, res, next) => {
    try {
      if (!repo.getInvitePreview) {
        res.status(404).json({ error: "Invite not found." });
        return;
      }
      const preview = await repo.getInvitePreview(req.params.token);
      if (!preview) {
        res.status(404).json({ error: "Invite link is invalid or expired." });
        return;
      }
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  // Enforce authentication for all workspace API routes
  app.use("/api", (req, res, next) => {
    const user = getRequestUser(req);
    if (user) {
      (req as express.Request & { authUser?: AuthUser }).authUser = user;
      next();
      return;
    }
    if (!requireAuth) {
      (req as express.Request & { authUser?: AuthUser }).authUser = FALLBACK_TEST_USER;
      next();
      return;
    }
    res.status(401).json({ error: "Sign in required." });
  });

  function resolveAuthUser(req: express.Request): AuthUser {
    return (
      (req as express.Request & { authUser?: AuthUser }).authUser ??
      FALLBACK_TEST_USER
    );
  }

  async function requireCourseMember(
    req: express.Request,
    res: express.Response,
    courseId: string
  ): Promise<boolean> {
    if (!requireAuth || !repo.getCourseMembership) return true;
    const authUser = resolveAuthUser(req);
    const membership = await repo.getCourseMembership(courseId, authUser.id);
    if (!membership) {
      res.status(404).json({ error: "Course not found." });
      return false;
    }
    return true;
  }

  async function requireTopicMember(
    req: express.Request,
    res: express.Response,
    topicId: string
  ): Promise<boolean> {
    if (!requireAuth || !repo.getCourseMembership || !repo.getCourseIdForTopic) return true;
    const courseId = await repo.getCourseIdForTopic(topicId);
    if (!courseId) {
      res.status(404).json({ error: "Topic not found." });
      return false;
    }
    const authUser = resolveAuthUser(req);
    const membership = await repo.getCourseMembership(courseId, authUser.id);
    if (!membership) {
      res.status(404).json({ error: "Topic not found." });
      return false;
    }
    return true;
  }

  async function requireAssignmentMember(
    req: express.Request,
    res: express.Response,
    assignmentId: string
  ): Promise<boolean> {
    if (!requireAuth || !repo.getCourseMembership || !repo.getCourseIdForAssignment) return true;
    const courseId = await repo.getCourseIdForAssignment(assignmentId);
    if (!courseId) {
      res.status(404).json({ error: "Assignment not found." });
      return false;
    }
    const authUser = resolveAuthUser(req);
    const membership = await repo.getCourseMembership(courseId, authUser.id);
    if (!membership) {
      res.status(404).json({ error: "Assignment not found." });
      return false;
    }
    return true;
  }

  async function requireTaskMember(
    req: express.Request,
    res: express.Response,
    taskId: string
  ): Promise<boolean> {
    if (!requireAuth || !repo.getCourseMembership || !repo.getCourseIdForTask) return true;
    const courseId = await repo.getCourseIdForTask(taskId);
    if (!courseId) {
      res.status(404).json({ error: "Task not found." });
      return false;
    }
    const authUser = resolveAuthUser(req);
    const membership = await repo.getCourseMembership(courseId, authUser.id);
    if (!membership) {
      res.status(404).json({ error: "Task not found." });
      return false;
    }
    return true;
  }

  app.get("/api/courses", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      const courses = await repo.listCourses(requireAuth ? authUser.id : undefined);
      res.json(courses);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      const code = parseTrimmedString(req.body?.code, 32);
      const title = parseTrimmedString(req.body?.title, 120);

      if (!code || !title) {
        res.status(400).json({ error: "Both code (1-32) and title (1-120) are required." });
        return;
      }

      const course = await repo.createCourse({
        code,
        title,
        ownerId: requireAuth ? authUser.id : undefined,
      });
      res.status(201).json(course);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses/seed", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (repo.seedSampleCourse && requireAuth) {
        const course = await repo.seedSampleCourse(authUser.id);
        const courses = await repo.listCourses(authUser.id);
        res.status(201).json({ course, courses });
        return;
      }
      const course = (await repo.createCourse({
        code: "CSCI 3302",
        title: "Distributed Systems",
        ownerId: requireAuth ? authUser.id : undefined,
      })) as { id: string };
      const topic = (await repo.createTopic(course.id, {
        title: "Consensus & Fault Tolerance",
        order: 1,
      })) as { id: string };
      const due = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
      const primaryAssignment = await repo.createAssignment(topic.id, {
        title: "Raft Consensus Lab",
        description: "Implement leader election, heartbeats, and log replication.",
        weightPct: 25,
        dueAt: due,
        status: "IN_PROGRESS",
      });
      await repo.createAssignment(topic.id, {
        title: "Byzantine Fault Essay",
        description: "Compare PBFT and Tendermint finality guarantees.",
        weightPct: 15,
        status: "DONE",
      });
      const courses = await repo.listCourses(requireAuth ? authUser.id : undefined);
      res.status(201).json({ course, topic, primaryAssignment, courses });
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/courses/:courseId", async (req, res, next) => {
    try {
      if (!(await requireCourseMember(req, res, req.params.courseId))) return;
      const update: UpdateCourseInput = {};
      if (req.body?.code !== undefined) {
        const code = parseTrimmedString(req.body.code, 32);
        if (!code) {
          res.status(400).json({ error: "Course code must be 1-32 non-empty characters." });
          return;
        }
        update.code = code;
      }
      if (req.body?.title !== undefined) {
        const title = parseTrimmedString(req.body.title, 120);
        if (!title) {
          res.status(400).json({ error: "Course title must be 1-120 non-empty characters." });
          return;
        }
        update.title = title;
      }

      if (Object.keys(update).length === 0) {
        res.status(400).json({ error: "At least one course field is required." });
        return;
      }

      const updated = await repo.updateCourse(req.params.courseId, update);
      if (!updated) {
        res.status(404).json({ error: "Course not found." });
        return;
      }

      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/courses/:courseId", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (requireAuth && repo.getCourseMembership) {
        const membership = await repo.getCourseMembership(
          req.params.courseId,
          authUser.id
        );
        if (!membership) {
          res.status(404).json({ error: "Course not found." });
          return;
        }
        if (membership.role !== "OWNER") {
          res.status(403).json({ error: "Only the course owner can delete this course." });
          return;
        }
      }

      const deleted = await repo.deleteCourse(req.params.courseId);
      if (!deleted) {
        res.status(404).json({ error: "Course not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/courses/:courseId/members", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.getCourseMembership || !repo.listCourseMembersAndInvites) {
        res.json({ members: [], invites: [] });
        return;
      }
      const membership = await repo.getCourseMembership(
        req.params.courseId,
        authUser.id
      );
      if (!membership) {
        res.status(403).json({ error: "You do not have access to this course." });
        return;
      }
      const data = await repo.listCourseMembersAndInvites(req.params.courseId);
      if (!data) {
        res.status(404).json({ error: "Course not found." });
        return;
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses/:courseId/members", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.getCourseMembership || !repo.addCourseMemberByEmail) {
        res.status(501).json({ error: "Membership is not configured." });
        return;
      }
      const membership = await repo.getCourseMembership(
        req.params.courseId,
        authUser.id
      );
      if (!membership || membership.role !== "OWNER") {
        res.status(403).json({ error: "Only the course owner can add members." });
        return;
      }
      const email = parseTrimmedString(req.body?.email, 160)?.toLowerCase() ?? null;
      if (!email || !email.includes("@")) {
        res.status(400).json({ error: "Please enter a valid email address." });
        return;
      }

      const result = await repo.addCourseMemberByEmail(
        req.params.courseId,
        email,
        authUser.id
      );
      if (!result) {
        res.status(404).json({ error: "Course not found." });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/courses/:courseId/members/:userId", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.getCourseMembership || !repo.removeCourseMember) {
        res.status(501).json({ error: "Membership is not configured." });
        return;
      }
      const membership = await repo.getCourseMembership(
        req.params.courseId,
        authUser.id
      );
      if (!membership) {
        res.status(403).json({ error: "You do not have access to this course." });
        return;
      }
      const isSelf = req.params.userId === authUser.id;
      if (membership.role !== "OWNER" && !isSelf) {
        res.status(403).json({ error: "Only the course owner can remove other members." });
        return;
      }

      const outcome = await repo.removeCourseMember(
        req.params.courseId,
        req.params.userId
      );
      if (outcome === "last_owner") {
        res.status(400).json({ error: "Cannot remove the sole course owner." });
        return;
      }
      if (outcome === "not_found") {
        res.status(404).json({ error: "Member not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses/:courseId/invites", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.getCourseMembership || !repo.createCourseInviteLink) {
        res.status(501).json({ error: "Invites are not configured." });
        return;
      }
      const membership = await repo.getCourseMembership(
        req.params.courseId,
        authUser.id
      );
      if (!membership || membership.role !== "OWNER") {
        res.status(403).json({ error: "Only the course owner can create invite links." });
        return;
      }
      const invite = await repo.createCourseInviteLink(
        req.params.courseId,
        authUser.id
      );
      if (!invite) {
        res.status(404).json({ error: "Course not found." });
        return;
      }
      res.status(201).json({
        invite,
        invitePath: `/?invite=${invite.token}`,
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/courses/:courseId/invites/:inviteId", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.getCourseMembership || !repo.revokeCourseInvite) {
        res.status(501).json({ error: "Invites are not configured." });
        return;
      }
      const membership = await repo.getCourseMembership(
        req.params.courseId,
        authUser.id
      );
      if (!membership || membership.role !== "OWNER") {
        res.status(403).json({ error: "Only the course owner can revoke invites." });
        return;
      }
      const revoked = await repo.revokeCourseInvite(
        req.params.courseId,
        req.params.inviteId
      );
      if (!revoked) {
        res.status(404).json({ error: "Invite not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/invites/:token/accept", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (!repo.acceptInvite) {
        res.status(501).json({ error: "Invites are not configured." });
        return;
      }
      const accepted = await repo.acceptInvite(req.params.token, authUser.id);
      if (!accepted) {
        res.status(404).json({ error: "Invite link is invalid or expired." });
        return;
      }
      res.status(200).json(accepted);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses/:courseId/topics", async (req, res, next) => {
    try {
      if (!(await requireCourseMember(req, res, req.params.courseId))) return;
      const title = parseTrimmedString(req.body?.title, 120);
      if (!title) {
        res.status(400).json({ error: "Topic title (1-120) is required." });
        return;
      }

      let order = 0;
      if (req.body?.order !== undefined) {
        const parsedOrder = parseOrder(req.body.order);
        if (parsedOrder === null) {
          res.status(400).json({ error: "Topic order must be a non-negative integer." });
          return;
        }
        order = parsedOrder;
      }

      const topic = await repo.createTopic(req.params.courseId, { title, order });
      if (!topic) {
        res.status(404).json({ error: "Course not found." });
        return;
      }

      res.status(201).json(topic);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/topics/:topicId", async (req, res, next) => {
    try {
      if (!(await requireTopicMember(req, res, req.params.topicId))) return;
      const update: UpdateTopicInput = {};
      if (req.body?.title !== undefined) {
        const title = parseTrimmedString(req.body.title, 120);
        if (!title) {
          res.status(400).json({ error: "Topic title must be 1-120 non-empty characters." });
          return;
        }
        update.title = title;
      }
      if (req.body?.order !== undefined) {
        const order = parseOrder(req.body.order);
        if (order === null) {
          res.status(400).json({ error: "Topic order must be a non-negative integer." });
          return;
        }
        update.order = order;
      }

      if (Object.keys(update).length === 0) {
        res.status(400).json({ error: "At least one topic field is required." });
        return;
      }

      const updated = await repo.updateTopic(req.params.topicId, update);
      if (!updated) {
        res.status(404).json({ error: "Topic not found." });
        return;
      }

      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/topics/:topicId", async (req, res, next) => {
    try {
      if (!(await requireTopicMember(req, res, req.params.topicId))) return;
      const deleted = await repo.deleteTopic(req.params.topicId);
      if (!deleted) {
        res.status(404).json({ error: "Topic not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  function parseRubricItems(raw: unknown): RubricItemDto[] | null {
    if (!Array.isArray(raw)) return null;
    const items: RubricItemDto[] = [];
    for (const item of raw.slice(0, 50)) {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, unknown>;
      if (typeof obj.text !== "string") return null;
      const trimmed = obj.text.trim();
      if (!trimmed) continue;
      const text = trimmed.slice(0, 500);
      const id =
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : crypto.randomUUID().slice(0, 8);
      items.push({ id, text, checked: Boolean(obj.checked) });
    }
    return items;
  }

  function parseQuickLinks(raw: unknown): QuickLinkDto[] | null {
    if (!Array.isArray(raw)) return null;
    const links: QuickLinkDto[] = [];
    for (const item of raw.slice(0, 30)) {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, unknown>;
      const label = parseTrimmedString(obj.label, 80);
      const url = parseTrimmedString(obj.url, 500);
      if (!label || !url) return null;
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
      } catch {
        return null;
      }
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        return null;
      }
      const id =
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim().slice(0, 64)
          : crypto.randomUUID().slice(0, 8);
      links.push({ id, label, url: parsedUrl.toString() });
    }
    return links;
  }

  function parseAssignmentPayload(body: Record<string, unknown> | undefined):
    | {
        ok: true;
        data: {
          title: string;
          weightPct?: number;
          dueAt?: string | null;
          status?: AssignmentStatus;
          description?: string | null;
          rubricItems?: RubricItemDto[];
          quickLinks?: QuickLinkDto[];
        };
      }
    | { ok: false; error: string } {
    const title = parseTrimmedString(body?.title, 160);
    if (!title) {
      return { ok: false, error: "Assignment title (1-160) is required." };
    }

    let weightPct: number | undefined;
    if (body?.weightPct !== undefined) {
      const parsedWeight = parseWeightPct(body.weightPct);
      if (parsedWeight === null) {
        return { ok: false, error: "weightPct must be an integer between 0 and 100." };
      }
      weightPct = parsedWeight;
    }

    let dueAt: string | null | undefined;
    if (body?.dueAt !== undefined) {
      const parsedDue = parseDueAt(body.dueAt);
      if (parsedDue === "invalid") {
        return { ok: false, error: "dueAt must be a valid ISO-8601 date string or null." };
      }
      dueAt = parsedDue;
    }

    let status: AssignmentStatus | undefined;
    if (body?.status !== undefined) {
      const parsedStatus = parseStatus(body.status);
      if (!parsedStatus) {
        return { ok: false, error: "status must be TODO, IN_PROGRESS, or DONE." };
      }
      status = parsedStatus;
    }

    let description: string | null | undefined;
    if (body?.description !== undefined) {
      if (body.description !== null && typeof body.description !== "string") {
        return { ok: false, error: "description must be a string or null." };
      }
      description = body.description;
    }

    let rubricItems: RubricItemDto[] | undefined;
    if (body?.rubricItems !== undefined) {
      const parsedRubric = parseRubricItems(body.rubricItems);
      if (!parsedRubric) {
        return { ok: false, error: "rubricItems must be an array of { id, text, checked }." };
      }
      rubricItems = parsedRubric;
    }

    let quickLinks: QuickLinkDto[] | undefined;
    if (body?.quickLinks !== undefined) {
      const parsedLinks = parseQuickLinks(body.quickLinks);
      if (!parsedLinks) {
        return { ok: false, error: "quickLinks must be an array of { id, label, url }." };
      }
      quickLinks = parsedLinks;
    }

    return {
      ok: true,
      data: { title, weightPct, dueAt, status, description, rubricItems, quickLinks },
    };
  }

  app.post("/api/courses/:courseId/assignments", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      if (requireAuth && repo.getCourseMembership) {
        const membership = await repo.getCourseMembership(
          req.params.courseId,
          authUser.id
        );
        if (!membership) {
          res.status(404).json({ error: "Course not found." });
          return;
        }
      }

      const parsed = parseAssignmentPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const visibleCourses = (await repo.listCourses(
        requireAuth ? authUser.id : undefined
      )) as Array<{ id: string; topics?: Array<{ id: string }> }>;
      const course = visibleCourses.find((c) => c.id === req.params.courseId);
      if (!course) {
        res.status(404).json({ error: "Course not found." });
        return;
      }

      let targetTopicId = course.topics?.[0]?.id;
      if (!targetTopicId) {
        const defaultTopic = (await repo.createTopic(course.id, {
          title: "General",
          order: 0,
        })) as { id: string } | null;
        if (!defaultTopic) {
          res.status(404).json({ error: "Course not found." });
          return;
        }
        targetTopicId = defaultTopic.id;
      }

      const assignment = await repo.createAssignment(targetTopicId, parsed.data);
      if (!assignment) {
        res.status(404).json({ error: "Course not found." });
        return;
      }

      res.status(201).json(assignment);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/topics/:topicId/assignments", async (req, res, next) => {
    try {
      if (!(await requireTopicMember(req, res, req.params.topicId))) return;
      const parsed = parseAssignmentPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      const assignment = await repo.createAssignment(req.params.topicId, parsed.data);

      if (!assignment) {
        res.status(404).json({ error: "Topic not found." });
        return;
      }

      res.status(201).json(assignment);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/assignments/:assignmentId", async (req, res, next) => {
    try {
      if (!(await requireAssignmentMember(req, res, req.params.assignmentId))) return;
      const assignment = await repo.getAssignment(req.params.assignmentId);
      if (!assignment) {
        res.status(404).json({ error: "Assignment not found." });
        return;
      }
      res.json(assignment);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/assignments/:assignmentId", async (req, res, next) => {
    try {
      if (!(await requireAssignmentMember(req, res, req.params.assignmentId))) return;
      const update: UpdateAssignmentInput = {};
      if (req.body?.title !== undefined) {
        const title = parseTrimmedString(req.body.title, 160);
        if (!title) {
          res.status(400).json({ error: "Assignment title must be 1-160 non-empty characters." });
          return;
        }
        update.title = title;
      }
      if (req.body?.description !== undefined) {
        if (req.body.description !== null && typeof req.body.description !== "string") {
          res.status(400).json({ error: "description must be a string or null." });
          return;
        }
        update.description = req.body.description;
      }
      if (req.body?.weightPct !== undefined) {
        const weightPct = parseWeightPct(req.body.weightPct);
        if (weightPct === null) {
          res.status(400).json({ error: "weightPct must be an integer between 0 and 100." });
          return;
        }
        update.weightPct = weightPct;
      }
      if (req.body?.dueAt !== undefined) {
        const dueAt = parseDueAt(req.body.dueAt);
        if (dueAt === "invalid") {
          res.status(400).json({ error: "dueAt must be a valid ISO-8601 date string or null." });
          return;
        }
        update.dueAt = dueAt;
      }
      if (req.body?.status !== undefined) {
        const status = parseStatus(req.body.status);
        if (!status) {
          res.status(400).json({ error: "status must be TODO, IN_PROGRESS, or DONE." });
          return;
        }
        update.status = status;
      }
      if (req.body?.rubricItems !== undefined) {
        const rubricItems = parseRubricItems(req.body.rubricItems);
        if (!rubricItems) {
          res.status(400).json({ error: "rubricItems must be an array of { id, text, checked }." });
          return;
        }
        update.rubricItems = rubricItems;
      }
      if (req.body?.quickLinks !== undefined) {
        const quickLinks = parseQuickLinks(req.body.quickLinks);
        if (!quickLinks) {
          res.status(400).json({ error: "quickLinks must be an array of { id, label, url }." });
          return;
        }
        update.quickLinks = quickLinks;
      }

      if (Object.keys(update).length === 0) {
        res.status(400).json({ error: "At least one assignment field is required." });
        return;
      }

      const updated = await repo.updateAssignment(req.params.assignmentId, update);
      if (!updated) {
        res.status(404).json({ error: "Assignment not found." });
        return;
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/assignments/:assignmentId", async (req, res, next) => {
    try {
      if (!(await requireAssignmentMember(req, res, req.params.assignmentId))) return;
      const deleted = await repo.deleteAssignment(req.params.assignmentId);
      if (!deleted) {
        res.status(404).json({ error: "Assignment not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/assignments/:assignmentId/tasks", async (req, res, next) => {
    try {
      if (!(await requireAssignmentMember(req, res, req.params.assignmentId))) return;
      const rawList = Array.isArray(req.body?.tasks)
        ? req.body.tasks
        : req.body?.title
          ? [req.body]
          : [];

      const tasks: CreateSprintTaskInput[] = [];
      for (const item of rawList) {
        const title = parseTrimmedString(item?.title, 160);
        if (!title) {
          res.status(400).json({ error: "Each task requires a non-empty title (1-160)." });
          return;
        }
        tasks.push({
          title,
          assignee:
            typeof item?.assignee === "string" && item.assignee.trim()
              ? item.assignee.trim().slice(0, 64)
              : "Unassigned",
          estimatedHours:
            typeof item?.estimatedHours === "number" &&
            Number.isFinite(item.estimatedHours) &&
            item.estimatedHours >= 0.5
              ? item.estimatedHours
              : 2,
          priority:
            typeof item?.priority === "string" &&
            ["HIGH", "MEDIUM", "LOW"].includes(item.priority)
              ? item.priority
              : "MEDIUM",
          completed: typeof item?.completed === "boolean" ? item.completed : false,
        });
      }

      if (tasks.length === 0) {
        res.status(400).json({ error: "At least one task is required." });
        return;
      }

      const created = await repo.createSprintTasks(req.params.assignmentId, tasks);
      if (!created) {
        res.status(404).json({ error: "Assignment not found." });
        return;
      }
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/tasks/:taskId", async (req, res, next) => {
    try {
      if (!(await requireTaskMember(req, res, req.params.taskId))) return;
      const update: UpdateSprintTaskInput = {};
      if (req.body?.title !== undefined) {
        const title = parseTrimmedString(req.body.title, 160);
        if (!title) {
          res.status(400).json({ error: "Task title must be 1-160 characters." });
          return;
        }
        update.title = title;
      }
      if (req.body?.assignee !== undefined) {
        if (typeof req.body.assignee !== "string" || !req.body.assignee.trim()) {
          res.status(400).json({ error: "Task assignee must be a non-empty string." });
          return;
        }
        update.assignee = req.body.assignee.trim().slice(0, 64);
      }
      if (req.body?.estimatedHours !== undefined) {
        if (
          typeof req.body.estimatedHours !== "number" ||
          !Number.isFinite(req.body.estimatedHours) ||
          req.body.estimatedHours < 0.5
        ) {
          res.status(400).json({ error: "estimatedHours must be >= 0.5." });
          return;
        }
        update.estimatedHours = req.body.estimatedHours;
      }
      if (req.body?.priority !== undefined) {
        if (
          typeof req.body.priority !== "string" ||
          !["HIGH", "MEDIUM", "LOW"].includes(req.body.priority)
        ) {
          res.status(400).json({ error: "priority must be HIGH, MEDIUM, or LOW." });
          return;
        }
        update.priority = req.body.priority;
      }
      if (req.body?.completed !== undefined) {
        if (typeof req.body.completed !== "boolean") {
          res.status(400).json({ error: "completed must be a boolean." });
          return;
        }
        update.completed = req.body.completed;
      }

      if (Object.keys(update).length === 0) {
        res.status(400).json({ error: "At least one task field is required." });
        return;
      }

      const updated = await repo.updateSprintTask(req.params.taskId, update);
      if (!updated) {
        res.status(404).json({ error: "Task not found." });
        return;
      }
      res.status(200).json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/tasks/:taskId", async (req, res, next) => {
    try {
      if (!(await requireTaskMember(req, res, req.params.taskId))) return;
      const deleted = await repo.deleteSprintTask(req.params.taskId);
      if (!deleted) {
        res.status(404).json({ error: "Task not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/calendar/export.ics", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      const assignmentId =
        typeof req.query.assignmentId === "string" ? req.query.assignmentId.trim() : "";

      let events: CalendarEvent[];
      if (assignmentId) {
        if (!(await requireAssignmentMember(req, res, assignmentId))) return;
        const assignment = (await repo.getAssignment(assignmentId)) as AssignmentLike | null;
        if (!assignment) {
          res.status(404).json({ error: "Assignment not found." });
          return;
        }
        const evt = assignmentToCalendarEvent(assignment);
        events = evt ? [evt] : [];
      } else {
        const courses = (await repo.listCourses(
          requireAuth ? authUser.id : undefined
        )) as CourseTreeLike[];
        events = coursesToCalendarEvents(courses);
      }

      const ics = generateIcsCalendar(events);
      res.setHeader("Content-Type", "text/calendar; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="synqronize-schedule.ics"'
      );
      res.status(200).send(ics);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/calendar/conflicts", async (req, res, next) => {
    try {
      const authUser = resolveAuthUser(req);
      const courses = (await repo.listCourses(
        requireAuth ? authUser.id : undefined
      )) as CourseTreeLike[];
      const existingEvents = coursesToCalendarEvents(courses);

      let importedEvents: CalendarEvent[] = [];
      if (req.body?.icsContent !== undefined) {
        if (typeof req.body.icsContent !== "string") {
          res.status(400).json({ error: "icsContent must be a string." });
          return;
        }
        importedEvents = parseIcsCalendar(req.body.icsContent);
      }

      const allEvents = [...existingEvents, ...importedEvents];
      const conflicts = detectConflicts(allEvents);
      res.status(200).json({
        conflictFree: conflicts.length === 0,
        conflicts,
        events: allEvents,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/byok/keys", async (req, res, next) => {
    try {
      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";
      const keys = await byokStore.listKeys(userId);
      res.status(200).json({ keys });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/byok/keys", async (req, res, next) => {
    try {
      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";
      const provider = parseByokProvider(req.body?.provider);
      let apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
      const model =
        typeof req.body?.model === "string" && req.body.model.trim()
          ? req.body.model.trim()
          : null;

      if (!provider) {
        res.status(400).json({
          error:
            "Valid provider (google | openai | openrouter | groq | deepseek | xai) is required.",
        });
        return;
      }

      if (!apiKey) {
        const existing = await byokStore.getDecryptedKey(userId, provider);
        if (!existing) {
          res.status(400).json({
            error: "apiKey (min 8 chars) is required for a new provider key.",
          });
          return;
        }
        apiKey = existing.apiKey;
      } else if (apiKey.length < 8) {
        res.status(400).json({
          error: "apiKey must be at least 8 characters.",
        });
        return;
      }

      const key = await byokStore.saveKey(userId, provider, apiKey, model);
      res.status(201).json({ key });
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/byok/keys/:provider", async (req, res, next) => {
    try {
      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";
      const provider = parseByokProvider(req.params.provider);
      if (!provider) {
        res.status(400).json({ error: "Invalid provider." });
        return;
      }

      const deleted = await byokStore.deleteKey(userId, provider);
      if (!deleted) {
        res.status(404).json({ error: "Key not found." });
        return;
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/byok/test", async (req, res) => {
    const userId = requireAuth
      ? resolveAuthUser(req).id
      : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
        ? req.headers["x-user-id"].trim()
        : "default-user";
    const provider = parseByokProvider(req.body?.provider);
    if (!provider) {
      res.status(400).json({
        error:
          "Valid provider (google | openai | openrouter | groq | deepseek | xai) is required.",
      });
      return;
    }

    let apiKey = typeof req.body?.apiKey === "string" ? req.body.apiKey.trim() : "";
    let model =
      typeof req.body?.model === "string" && req.body.model.trim()
        ? req.body.model.trim()
        : null;

    if (!apiKey) {
      const stored = await byokStore.getDecryptedKey(userId, provider);
      if (!stored) {
        res.status(404).json({ error: "No stored key found for this provider." });
        return;
      }
      apiKey = stored.apiKey;
      model = model ?? stored.model;
    }

    try {
      const result = await byokPing(provider, apiKey, model);
      res.status(200).json(result);
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : "Provider ping failed";
      res.status(502).json({
        ok: false,
        provider,
        error: sanitizeErrorMessage(rawMessage, apiKey),
      });
    }
  });

  async function sendWithKeepAliveJson(
    req: express.Request,
    res: express.Response,
    work: () => Promise<unknown>
  ): Promise<void> {
    res.status(200);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.flushHeaders();

    let closed = false;
    const onClose = () => {
      closed = true;
    };
    req.on("close", onClose);

    const keepAliveTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(" ");
      }
    }, 8_000);

    try {
      const payload = await work();
      if (!closed && !res.writableEnded) {
        res.end(JSON.stringify(payload));
      }
    } catch (err) {
      if (!closed && !res.writableEnded) {
        const message = err instanceof Error ? err.message : "AI request failed";
        res.end(JSON.stringify({ error: message }));
      }
    } finally {
      clearInterval(keepAliveTimer);
      req.off("close", onClose);
    }
  }

  app.post("/api/ai/parse-brief", async (req, res, next) => {
    try {
      const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
      const fileBase64 =
        typeof req.body?.fileBase64 === "string" ? req.body.fileBase64.trim() : "";
      if (!text && !fileBase64) {
        res.status(400).json({ error: "Provide brief text or a file upload." });
        return;
      }

      const teamMembers = Array.isArray(req.body?.teamMembers)
        ? req.body.teamMembers.filter((m: unknown): m is string => typeof m === "string")
        : [];

      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";

      const resolved = await resolveByokCredentials(req.headers, userId, byokStore);
      const generator =
        deps.aiGenerator ??
        (resolved.apiKey
          ? aiGeneratorFactory({
              provider: resolved.provider,
              apiKey: resolved.apiKey,
              model: resolved.model,
            })
          : null);

      await sendWithKeepAliveJson(req, res, async () => {
        const result = await parseAndSplitBrief(
          {
            text: text || undefined,
            fileBase64: fileBase64 || undefined,
            mimeType:
              typeof req.body?.mimeType === "string" ? req.body.mimeType : undefined,
            fileName:
              typeof req.body?.fileName === "string" ? req.body.fileName : undefined,
            teamMembers,
          },
          generator
        );
        return {
          ...result,
          keySource: result.mode === "ai" ? resolved.keySource : "heuristic",
        };
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/ai/split-workload", (req, res) => {
    const tasks = Array.isArray(req.body?.tasks)
      ? (req.body.tasks as RawSprintTask[]).filter(
          (t) => t && typeof t.title === "string" && typeof t.estimatedHours === "number"
        )
      : [];
    const teamMembers = Array.isArray(req.body?.teamMembers)
      ? req.body.teamMembers.filter((m: unknown): m is string => typeof m === "string")
      : [];

    if (tasks.length === 0 || teamMembers.length === 0) {
      res
        .status(400)
        .json({ error: "Both non-empty tasks and teamMembers arrays are required." });
      return;
    }

    res.status(200).json(splitWorkloadFairly(tasks, teamMembers));
  });

  app.post("/api/ai/check-report", async (req, res, next) => {
    try {
      const reportUrl =
        typeof req.body?.reportUrl === "string" ? req.body.reportUrl.trim() : "";
      const reportText =
        typeof req.body?.reportText === "string" ? req.body.reportText.trim() : "";
      const fileBase64 =
        typeof req.body?.fileBase64 === "string" ? req.body.fileBase64.trim() : "";
      const fileName =
        typeof req.body?.fileName === "string" ? req.body.fileName.trim() : undefined;

      if (!reportUrl && !reportText && !fileBase64) {
        res
          .status(400)
          .json({ error: "Provide a public reportUrl, reportText, or fileBase64 upload." });
        return;
      }

      const assignmentTitle =
        typeof req.body?.assignmentTitle === "string" && req.body.assignmentTitle.trim()
          ? req.body.assignmentTitle.trim()
          : "Project Report";

      const rubricItems = Array.isArray(req.body?.rubricItems)
        ? req.body.rubricItems
            .filter(
              (r: unknown): r is { id: string; text: string; checked?: boolean } =>
                Boolean(r) &&
                typeof r === "object" &&
                typeof (r as { id?: unknown }).id === "string" &&
                typeof (r as { text?: unknown }).text === "string"
            )
            .map((r: { id: string; text: string; checked?: boolean }) => ({
              id: r.id,
              text: r.text,
              checked: Boolean(r.checked),
            }))
        : [];

      const tasks = Array.isArray(req.body?.tasks)
        ? req.body.tasks
            .filter(
              (t: unknown): t is { id: string; title: string; completed?: boolean } =>
                Boolean(t) &&
                typeof t === "object" &&
                typeof (t as { id?: unknown }).id === "string" &&
                typeof (t as { title?: unknown }).title === "string"
            )
            .map((t: { id: string; title: string; completed?: boolean }) => ({
              id: t.id,
              title: t.title,
              completed: Boolean(t.completed),
            }))
        : [];

      let fetched: FetchedReport;
      try {
        fetched = reportUrl
          ? await reportFetcher(reportUrl)
          : extractUploadedReport({ fileBase64, fileName, reportText });
      } catch (err) {
        if (err instanceof ReportFetchError) {
          res.status(err.statusCode).json({ error: err.message });
          return;
        }
        throw err;
      }

      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";

      const resolved = await resolveByokCredentials(req.headers, userId, byokStore);
      const generator =
        deps.aiGenerator ??
        (resolved.apiKey
          ? aiGeneratorFactory({
              provider: resolved.provider,
              apiKey: resolved.apiKey,
              model: resolved.model,
            })
          : null);

      await sendWithKeepAliveJson(req, res, async () => {
        const audit = await auditReportProgress(
          {
            assignmentTitle,
            reportText: fetched.text,
            rubricItems,
            tasks,
          },
          generator
        );

        return {
          ...audit,
          sourceType: fetched.sourceType,
          sourceUrl: fetched.sourceUrl ?? null,
          keySource: audit.mode === "ai" ? resolved.keySource : "heuristic",
        };
      });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/ai/parse-timetable", async (req, res, next) => {
    try {
      const text = typeof req.body?.text === "string" ? req.body.text.trim() : undefined;
      const fileBase64 =
        typeof req.body?.fileBase64 === "string" && req.body.fileBase64.trim()
          ? req.body.fileBase64.trim()
          : undefined;
      const mimeType =
        typeof req.body?.mimeType === "string" ? req.body.mimeType.trim() : undefined;
      const fileName =
        typeof req.body?.fileName === "string" ? req.body.fileName.trim() : undefined;

      if (!text && !fileBase64) {
        res.status(400).json({
          error: "Provide timetable text or an uploaded screenshot/PDF/DOCX file.",
        });
        return;
      }

      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";

      const resolved = await resolveByokCredentials(req.headers, userId, byokStore);
      const generator =
        deps.aiGenerator ??
        (resolved.apiKey
          ? aiGeneratorFactory({
              provider: resolved.provider,
              apiKey: resolved.apiKey,
              model: resolved.model,
            })
          : null);

      await sendWithKeepAliveJson(req, res, async () => {
        const result = await parseTimetable(
          { text, fileBase64, mimeType, fileName },
          generator
        );
        return {
          ...result,
          keySource: result.mode === "ai" ? resolved.keySource : "heuristic",
        };
      });
    } catch (err) {
      next(err);
    }
  });

  const fallbackTimetables = new Map<string, Record<string, unknown>>();

  app.get("/api/schedule/timetable", async (req, res, next) => {
    try {
      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";

      const timetable = repo.getUserTimetable
        ? await repo.getUserTimetable(userId)
        : fallbackTimetables.get(userId) ?? null;

      res.status(200).json({ timetable: timetable ?? {} });
    } catch (err) {
      next(err);
    }
  });

  app.put("/api/schedule/timetable", async (req, res, next) => {
    try {
      const userId = requireAuth
        ? resolveAuthUser(req).id
        : typeof req.headers["x-user-id"] === "string" && req.headers["x-user-id"].trim()
          ? req.headers["x-user-id"].trim()
          : "default-user";

      const raw = req.body?.timetable ?? req.body;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        res.status(400).json({ error: "timetable must be a JSON object." });
        return;
      }

      const payload = raw as Record<string, unknown>;
      const saved = repo.saveUserTimetable
        ? await repo.saveUserTimetable(userId, payload)
        : (fallbackTimetables.set(userId, payload), payload);

      res.status(200).json({ timetable: saved });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/courses/:courseId/team-availability", async (req, res, next) => {
    try {
      if (!(await requireCourseMember(req, res, req.params.courseId))) return;
      if (!repo.listCourseMemberTimetables) {
        res.status(200).json({ courseId: req.params.courseId, members: [] });
        return;
      }
      const rows = await repo.listCourseMemberTimetables(req.params.courseId);
      if (!rows) {
        res.status(404).json({ error: "Course not found." });
        return;
      }
      res.status(200).json({
        courseId: req.params.courseId,
        members: rows.map((m) => {
          const classes = Array.isArray((m.timetable as { classes?: unknown }).classes)
            ? ((m.timetable as { classes: unknown[] }).classes)
            : [];
          return {
            userId: m.userId,
            name: m.name,
            avatarInitials: m.avatarInitials,
            hasTimetable: classes.length > 0,
            timetable: m.timetable,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  const webDistDir = path.resolve(__dirname, "../../web/dist");
  if (fs.existsSync(webDistDir)) {
    app.use(
      express.static(webDistDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith("sw.js") || filePath.endsWith("index.html")) {
            res.setHeader("Cache-Control", "no-cache");
          } else if (filePath.endsWith(".webmanifest")) {
            res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
          }
        },
      })
    );
    app.get(/^(?!\/api|\/_astro\/|\/socket\.io).*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  }

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      const rawMsg = err instanceof Error ? err.message : "Internal server error.";
      const status =
        typeof (err as { status?: unknown })?.status === "number"
          ? ((err as { status: number }).status)
          : 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: status >= 500 ? "Internal server error." : sanitizeErrorMessage(rawMsg),
      });
    }
  );

  return app;
}
