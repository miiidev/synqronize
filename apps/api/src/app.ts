import cors from "cors";
import express, { type Express } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSIGNMENT_STATUSES,
  createPrismaHierarchyRepo,
  type AssignmentStatus,
  type HierarchyRepository,
  type UpdateAssignmentInput,
  type UpdateCourseInput,
  type UpdateTopicInput,
} from "./lib/hierarchyRepo.js";
import { checkDbConnection, prisma } from "./lib/prisma.js";

export interface AppDeps {
  checkDb?: () => Promise<boolean>;
  repo?: HierarchyRepository;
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

  app.use(cors());
  app.use(express.json());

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

  app.get("/api/courses", async (_req, res, next) => {
    try {
      const courses = await repo.listCourses();
      res.json(courses);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses", async (req, res, next) => {
    try {
      const code = parseTrimmedString(req.body?.code, 32);
      const title = parseTrimmedString(req.body?.title, 120);

      if (!code || !title) {
        res.status(400).json({ error: "Both code (1-32) and title (1-120) are required." });
        return;
      }

      const course = await repo.createCourse({ code, title });
      res.status(201).json(course);
    } catch (err) {
      next(err);
    }
  });

  app.patch("/api/courses/:courseId", async (req, res, next) => {
    try {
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

  app.post("/api/courses/:courseId/topics", async (req, res, next) => {
    try {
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

  app.post("/api/topics/:topicId/assignments", async (req, res, next) => {
    try {
      const title = parseTrimmedString(req.body?.title, 160);
      if (!title) {
        res.status(400).json({ error: "Assignment title (1-160) is required." });
        return;
      }

      let weightPct: number | undefined;
      if (req.body?.weightPct !== undefined) {
        const parsedWeight = parseWeightPct(req.body.weightPct);
        if (parsedWeight === null) {
          res.status(400).json({ error: "weightPct must be an integer between 0 and 100." });
          return;
        }
        weightPct = parsedWeight;
      }

      let dueAt: string | null | undefined;
      if (req.body?.dueAt !== undefined) {
        const parsedDue = parseDueAt(req.body.dueAt);
        if (parsedDue === "invalid") {
          res.status(400).json({ error: "dueAt must be a valid ISO-8601 date string or null." });
          return;
        }
        dueAt = parsedDue;
      }

      let status: AssignmentStatus | undefined;
      if (req.body?.status !== undefined) {
        const parsedStatus = parseStatus(req.body.status);
        if (!parsedStatus) {
          res.status(400).json({ error: "status must be TODO, IN_PROGRESS, or DONE." });
          return;
        }
        status = parsedStatus;
      }

      let description: string | null | undefined;
      if (req.body?.description !== undefined) {
        if (req.body.description !== null && typeof req.body.description !== "string") {
          res.status(400).json({ error: "description must be a string or null." });
          return;
        }
        description = req.body.description;
      }

      const assignment = await repo.createAssignment(req.params.topicId, {
        title,
        description,
        weightPct,
        dueAt,
        status,
      });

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

  const webDistDir = path.resolve(__dirname, "../../web/dist");
  if (fs.existsSync(webDistDir)) {
    app.use(
      express.static(webDistDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith("sw.js")) {
            res.setHeader("Cache-Control", "no-cache");
          } else if (filePath.endsWith(".webmanifest")) {
            res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
          }
        },
      })
    );
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  }

  return app;
}
