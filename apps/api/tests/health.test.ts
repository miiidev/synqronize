import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("GET /api/health", () => {
  it("returns 200 with connected db status when database check succeeds", async () => {
    const app = createApp({ checkDb: async () => true });
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "ok",
      service: "synqronize-api",
      db: "connected",
    });
  });

  it("returns 503 with degraded status when database check fails", async () => {
    const app = createApp({ checkDb: async () => false });
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: "degraded",
      service: "synqronize-api",
      db: "disconnected",
    });
  });
});
