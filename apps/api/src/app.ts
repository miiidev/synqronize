import cors from "cors";
import express, { type Express } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPrismaHierarchyRepo,
  type HierarchyRepository,
} from "./lib/hierarchyRepo.js";
import { checkDbConnection, prisma } from "./lib/prisma.js";

export interface AppDeps {
  checkDb?: () => Promise<boolean>;
  repo?: HierarchyRepository;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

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
      const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";

      if (!code || !title) {
        res.status(400).json({ error: "Both code and title are required." });
        return;
      }

      const course = await repo.createCourse({ code, title });
      res.status(201).json(course);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/courses/:courseId/topics", async (req, res, next) => {
    try {
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      if (!title) {
        res.status(400).json({ error: "Topic title is required." });
        return;
      }

      const order = typeof req.body?.order === "number" ? req.body.order : 0;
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

  app.post("/api/topics/:topicId/assignments", async (req, res, next) => {
    try {
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      if (!title) {
        res.status(400).json({ error: "Assignment title is required." });
        return;
      }

      const assignment = await repo.createAssignment(req.params.topicId, {
        title,
        description:
          typeof req.body?.description === "string" ? req.body.description : undefined,
        weightPct:
          typeof req.body?.weightPct === "number" ? req.body.weightPct : undefined,
        dueAt: typeof req.body?.dueAt === "string" ? req.body.dueAt : undefined,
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

  const webDistDir = path.resolve(__dirname, "../../web/dist");
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  }

  return app;
}
