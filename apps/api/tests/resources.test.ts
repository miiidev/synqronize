import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createInMemoryResourceRepo } from "../src/lib/resourceRepo.js";

describe("Assignment Resource Hub API", () => {
  it("creates, filters, and deletes CODE, DIAGRAM, and LINK resources with validation", async () => {
    const app = createApp({ resourceRepo: createInMemoryResourceRepo() });

    const badKind = await request(app)
      .post("/api/assignments/a1/resources")
      .send({ kind: "VIDEO", title: "Demo" });
    expect(badKind.status).toBe(400);

    const badUrl = await request(app)
      .post("/api/assignments/a1/resources")
      .send({ kind: "LINK", title: "XSS", url: "javascript:alert(1)" });
    expect(badUrl.status).toBe(400);

    const missingContent = await request(app)
      .post("/api/assignments/a1/resources")
      .send({ kind: "CODE", title: "Empty Snippet" });
    expect(missingContent.status).toBe(400);

    const codeRes = await request(app)
      .post("/api/assignments/a1/resources")
      .send({
        kind: "CODE",
        title: "Raft Vote Handler",
        language: "typescript",
        content: "export function handleVote(term: number) { return term > 0; }",
      });
    expect(codeRes.status).toBe(201);
    expect(codeRes.body.kind).toBe("CODE");

    const diagramRes = await request(app)
      .post("/api/assignments/a1/resources")
      .send({
        kind: "DIAGRAM",
        title: "Leader Election Sequence",
        content: "Candidate -> Follower: RequestVote",
      });
    expect(diagramRes.status).toBe(201);

    const linkRes = await request(app)
      .post("/api/assignments/a1/resources")
      .send({
        kind: "LINK",
        title: "Raft Visualization",
        url: "https://raft.github.io",
      });
    expect(linkRes.status).toBe(201);

    const allRes = await request(app).get("/api/assignments/a1/resources");
    expect(allRes.status).toBe(200);
    expect(allRes.body).toHaveLength(3);

    const codeOnly = await request(app).get("/api/assignments/a1/resources?kind=CODE");
    expect(codeOnly.status).toBe(200);
    expect(codeOnly.body).toHaveLength(1);
    expect(codeOnly.body[0].title).toBe("Raft Vote Handler");

    const delRes = await request(app).delete(`/api/resources/${codeRes.body.id}`);
    expect(delRes.status).toBe(204);

    const delAgain = await request(app).delete(`/api/resources/${codeRes.body.id}`);
    expect(delAgain.status).toBe(404);
  });
});
