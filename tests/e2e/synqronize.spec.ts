import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

function uniqueCode(): string {
  return `E2E-${Date.now().toString().slice(-5)}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;
}

async function cleanupCoursesByPrefix(
  request: APIRequestContext,
  prefix: string
): Promise<void> {
  const res = await request.get("/api/courses");
  if (!res.ok()) return;
  const courses = (await res.json()) as Array<{ id: string; code: string }>;
  for (const c of courses) {
    if (c.code.startsWith(prefix)) {
      await request.delete(`/api/courses/${encodeURIComponent(c.id)}`);
    }
  }
}

async function createCourseHierarchyViaApi(
  request: APIRequestContext,
  code: string
): Promise<{ courseId: string; topicId: string; assignmentId: string }> {
  const cRes = await request.post("/api/courses", {
    data: { code, title: `Course ${code}` },
  });
  expect(cRes.status()).toBe(201);
  const course = (await cRes.json()) as { id: string };

  const tRes = await request.post(`/api/courses/${course.id}/topics`, {
    data: { title: "Topic One", order: 1 },
  });
  expect(tRes.status()).toBe(201);
  const topic = (await tRes.json()) as { id: string };

  const aRes = await request.post(`/api/topics/${topic.id}/assignments`, {
    data: {
      title: `Assignment ${code}`,
      description: "Initial rubric notes",
      weightPct: 25,
      dueAt: "2026-11-15T15:00:00.000Z",
      status: "IN_PROGRESS",
    },
  });
  expect(aRes.status()).toBe(201);
  const assignment = (await aRes.json()) as { id: string };

  return { courseId: course.id, topicId: topic.id, assignmentId: assignment.id };
}

async function selectAssignmentInSidebar(
  page: Page,
  code: string,
  assignmentTitle: string
): Promise<void> {
  const courseBtn = page
    .locator("#hierarchy-tree button[data-action='toggle-course']")
    .filter({ hasText: code })
    .first();
  await courseBtn.waitFor({ state: "visible" });

  // Ensure course is expanded if assignment isn't visible yet
  const assignBtn = page
    .locator("#hierarchy-tree button[data-action='select-assignment']")
    .filter({ hasText: assignmentTitle })
    .first();

  if (!(await assignBtn.isVisible())) {
    await courseBtn.click();
  }
  if (!(await assignBtn.isVisible())) {
    const topicBtn = page
      .locator("#hierarchy-tree button[data-action='toggle-topic']")
      .first();
    if (await topicBtn.isVisible()) {
      await topicBtn.click();
    }
  }
  await assignBtn.waitFor({ state: "visible" });
  await assignBtn.click();
}

test.describe("Synqronize Live E2E & Edge-Case Suite", () => {
  const createdPrefixes: string[] = [];

  test.afterEach(async ({ request }) => {
    for (const prefix of createdPrefixes.splice(0)) {
      await cleanupCoursesByPrefix(request, prefix);
    }
  });

  test("1. Desktop 3-pane shell, API health, PWA assets, and pane collapse persistence", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await expect(page.locator("#api-health-pill")).toHaveText("API · Live", {
      timeout: 15_000,
    });

    // Verify PWA manifest & service worker headers
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { short_name: string };
    expect(manifest.short_name).toBe("Synqronize");

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"]).toContain("no-cache");

    // Collapse left & right panes and verify persistence across reload
    await page.locator("#toggle-left-pane").click();
    await expect(page.locator("#pane-left")).toBeHidden();
    await page.locator("#toggle-right-pane").click();
    await expect(page.locator("#pane-right")).toBeHidden();

    await page.reload();
    await expect(page.locator("#pane-left")).toBeHidden();
    await expect(page.locator("#pane-right")).toBeHidden();

    // Restore panes
    await page.locator("#toggle-left-pane").click();
    await page.locator("#toggle-right-pane").click();
    await expect(page.locator("#pane-left")).toBeVisible();
    await expect(page.locator("#pane-right")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. Hierarchy CRUD + XSS escaping, Cmd+K search, corrupt localStorage & cascade delete", async ({
    page,
  }) => {
    const code = uniqueCode();
    createdPrefixes.push(code);
    const xssTitle = `<img src=x onerror="window.__xss=1"> ${code}`;

    await page.goto("/");
    await expect(page.locator("#api-health-pill")).toHaveText("API · Live");

    // Create Course via UI modal
    await page.locator("button[data-action='new-course']").first().click();
    await expect(page.locator("#crud-modal-backdrop")).toBeVisible();
    await page.locator("#crud-modal-fields input[name='code']").fill(code);
    await page
      .locator("#crud-modal-fields input[name='title']")
      .fill("Distributed Systems E2E");
    await page.locator("#crud-modal-submit").click();

    const courseRow = page
      .locator("#hierarchy-tree button[data-action='toggle-course']")
      .filter({ hasText: code })
      .first();
    await expect(courseRow).toBeVisible();

    // Create Topic via hover + button
    const courseWrapper = courseRow.locator("..");
    await courseWrapper.hover();
    await courseWrapper.locator("button[data-action='new-topic']").click();
    await page.locator("#crud-modal-fields input[name='title']").fill("Raft Consensus");
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/topics") && res.request().method() === "POST"
      ),
      page.locator("#crud-modal-submit").click(),
    ]);

    const topicRow = page
      .locator("#hierarchy-tree button[data-action='toggle-topic']")
      .filter({ hasText: "Raft Consensus" })
      .first();
    await expect(topicRow).toBeVisible({ timeout: 15_000 });

    // Create Assignment with XSS payload in title
    const topicWrapper = topicRow.locator("..");
    await topicWrapper.hover();
    await topicWrapper.locator("button[data-action='new-assignment']").click();
    await page.locator("#crud-modal-fields input[name='title']").fill(xssTitle);
    await page.locator("#crud-modal-fields input[name='weightPct']").fill("30");
    await page.locator("#crud-modal-submit").click();

    // Verify XSS did NOT execute and title is escaped
    const xssFlag = await page.evaluate(() => (window as { __xss?: number }).__xss);
    expect(xssFlag).toBeUndefined();
    await expect(page.locator("#center-workspace-body h1")).toContainText("<img src=x");

    // Update Assignment inline and verify persistence after reload
    await page
      .locator("#inline-assignment-form select[name='status']")
      .selectOption("DONE");
    await page
      .locator("#inline-assignment-form input[name='weightPct']")
      .fill("35");
    await page
      .locator("#inline-assignment-form button[type='submit']")
      .click();
    await expect(page.locator("#workspace-toast")).toContainText("Assignment saved");

    await page.reload();
    await selectAssignmentInSidebar(page, code, xssTitle);
    await expect(
      page.locator("#inline-assignment-form select[name='status']")
    ).toHaveValue("DONE");
    await expect(
      page.locator("#inline-assignment-form input[name='weightPct']")
    ).toHaveValue("35");

    // Search edge case: Ctrl+K + non-matching query
    await page.keyboard.press("Control+k");
    await expect(page.locator("#hierarchy-search")).toBeFocused();
    await page.locator("#hierarchy-search").fill("no-such-item-xyz-999");
    await expect(page.locator("#hierarchy-tree")).toContainText("No matches");
    await page.locator("#hierarchy-search").fill("");

    // Corrupt localStorage edge case
    await page.evaluate(() => {
      localStorage.setItem("synqronize:workspace:v1", "{corrupt-json-payload");
    });
    await page.reload();
    await expect(page.locator("#api-health-pill")).toHaveText("API · Live");

    // Cascade delete course via modal
    const reloadedCourse = page
      .locator("#hierarchy-tree button[data-action='toggle-course']")
      .filter({ hasText: code })
      .first();
    await reloadedCourse.locator("..").hover();
    await reloadedCourse
      .locator("..")
      .locator("button[data-action='delete-course']")
      .click();
    await page.locator("#crud-modal-submit").click();
    await expect(
      page
        .locator("#hierarchy-tree button[data-action='toggle-course']")
        .filter({ hasText: code })
    ).toHaveCount(0);
  });

  test("3. Conflict-free calendar sync, overlapping conflict detection, .ics export & invalid .ics edge case", async ({
    page,
    request,
  }) => {
    const code = uniqueCode();
    createdPrefixes.push(code);
    const { topicId, assignmentId } = await createCourseHierarchyViaApi(
      request,
      code
    );

    // Create overlapping assignment (15:30 vs 15:00 UTC on 2026-11-15)
    const overlapRes = await request.post(`/api/topics/${topicId}/assignments`, {
      data: {
        title: `Overlap ${code}`,
        dueAt: "2026-11-15T15:30:00.000Z",
        weightPct: 10,
      },
    });
    expect(overlapRes.status()).toBe(201);

    await page.goto("/");
    await selectAssignmentInSidebar(page, code, `Assignment ${code}`);

    // Conflict badge & GCal link should appear
    await expect(page.locator("#schedule-conflict-badge")).toContainText(
      "Conflict"
    );
    const gcalLink = page
      .locator("#center-workspace-body a", { hasText: "GCal" })
      .first();
    await expect(gcalLink).toHaveAttribute(
      "href",
      /https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/
    );

    // Export .ics endpoint check
    const icsRes = await request.get(
      `/api/calendar/export.ics?assignmentId=${encodeURIComponent(assignmentId)}`
    );
    expect(icsRes.status()).toBe(200);
    expect(icsRes.headers()["content-type"]).toContain("text/calendar");
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("BEGIN:VCALENDAR");
    expect(icsBody).toContain(`Assignment ${code}`);

    // Invalid .ics import edge case
    await page.locator("button[data-action='import-ics']").click();
    await page.locator("#ics-text-input").fill("NOT A VALID ICS");
    await page.locator("#crud-modal-submit").click();
    await expect(page.locator("#crud-modal-error")).toBeVisible();

    // Valid .ics preview import
    const validIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:e2e-ics-1",
      "DTSTART:20261201T100000Z",
      "DTEND:20261201T110000Z",
      "SUMMARY:E2E Review Session",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    await page.locator("#ics-text-input").fill(validIcs);
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/calendar/import") &&
          res.request().method() === "POST"
      ),
      page.locator("#crud-modal-submit").click(),
    ]);
    await expect(page.locator("#workspace-toast")).toContainText(
      "Parsed 1 event(s)",
      { timeout: 15_000 }
    );
  });

  test("4. Real-time collaboration across two simultaneous browser pages (Presence, Live Doc, Canvas, Chat)", async ({
    browser,
    request,
  }) => {
    const code = uniqueCode();
    createdPrefixes.push(code);
    await createCourseHierarchyViaApi(request, code);

    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await Promise.all([pageA.goto("/"), pageB.goto("/")]);
      await Promise.all([
        selectAssignmentInSidebar(pageA, code, `Assignment ${code}`),
        selectAssignmentInSidebar(pageB, code, `Assignment ${code}`),
      ]);

      await expect(pageA.locator("#presence-pill")).toHaveText("2 live", {
        timeout: 15_000,
      });

      // Live Doc sync
      await pageA.locator("button[data-tab='doc']").click();
      await pageB.locator("button[data-tab='doc']").click();
      await pageA
        .locator("#collab-doc-editor")
        .fill(`Synced spec ${code}`);
      await expect(pageB.locator("#collab-doc-editor")).toHaveValue(
        `Synced spec ${code}`,
        { timeout: 10_000 }
      );

      // Team Chat sync + blank message edge case
      const chatText = `Hello from Page A ${code}`;
      await pageA.locator("#chat-input").fill("   ");
      await pageA.locator("#chat-form button[type='submit']").click();
      await pageA.locator("#chat-input").fill(chatText);
      await pageA.locator("#chat-form button[type='submit']").click();
      await expect(pageB.locator("#chat-messages")).toContainText(chatText, {
        timeout: 10_000,
      });

      // Canvas draw & clear
      await pageA.locator("button[data-tab='canvas']").click();
      const canvas = pageA.locator("#collab-canvas");
      await expect(canvas).toBeVisible();
      const box = await canvas.boundingBox();
      if (box) {
        await pageA.mouse.move(box.x + 40, box.y + 40);
        await pageA.mouse.down();
        await pageA.mouse.move(box.x + 120, box.y + 90);
        await pageA.mouse.up();
      }
      await pageA.locator("button[data-action='canvas-clear']").click();
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("5. AI Brief Parsing, Workload Split, Catch-Up Summary & 400 validation edge case", async ({
    page,
    request,
  }) => {
    const code = uniqueCode();
    createdPrefixes.push(code);
    await createCourseHierarchyViaApi(request, code);

    const badAi = await request.post("/api/ai/parse-brief", { data: {} });
    expect(badAi.status()).toBe(400);

    await page.goto("/");
    await selectAssignmentInSidebar(page, code, `Assignment ${code}`);

    // Brief & Specs tab
    await page.locator("button[data-tab='brief']").click();
    await page
      .locator("#brief-parser-form textarea[name='briefText']")
      .fill("Weight: 25%\n- Implement RequestVote\n- Implement AppendEntries\n- Write tests");
    await page
      .locator("#brief-parser-form button[type='submit']")
      .click();

    await expect(page.locator("#center-workspace-body")).toContainText(
      "WORKLOAD SPLIT"
    );
    await page.locator("button[data-action='rebalance-sprint']").click();
    await expect(page.locator("#workspace-toast")).toContainText(
      "Workload re-balanced"
    );

    // Catch-Up summary
    await page.locator("#chat-input").fill("Decided to use 300ms timeout");
    await page.locator("#chat-form button[type='submit']").click();
    await expect(page.locator("#chat-messages")).toContainText(
      "Decided to use 300ms timeout",
      { timeout: 10_000 }
    );
    await page.locator("button[data-action='catch-up']").click();
    await expect(page.locator("#catch-up-card")).toBeVisible();
    await expect(page.locator("#catch-up-card")).toContainText("Decisions:");
    await page.locator("button[data-action='close-catch-up']").click();
    await expect(page.locator("#catch-up-card")).toBeHidden();
  });

  test("6. BYOK Multi-Provider AI settings, zero raw-key leakage, and revoke", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const rawSecret = "sk-e2e-secret-key-99998888";

    await page.locator("button[data-action='byok-settings']").click();
    await expect(page.locator("#crud-modal-backdrop")).toBeVisible();
    await page
      .locator("#crud-modal-fields select[name='provider']")
      .selectOption("openai");
    await page
      .locator("#crud-modal-fields select[name='storageMode']")
      .selectOption("server");
    await page.locator("#byok-key-input").fill(rawSecret);
    await page.locator("#crud-modal-submit").click();

    await expect(page.locator("#byok-status-badge")).toHaveText(
      "BYOK · OpenAI (Encrypted)"
    );

    // Verify server never leaks raw key
    const keysRes = await request.get("/api/byok/keys", {
      headers: { "X-User-Id": "user-syahmi" },
    });
    expect(keysRes.status()).toBe(200);
    const keysText = await keysRes.text();
    expect(keysText).not.toContain(rawSecret);
    expect(keysText).toContain("••••8888");

    // Revoke key
    await page.locator("button[data-action='byok-settings']").click();
    await page.locator("button[data-action='byok-revoke']").click();
    await expect(page.locator("#byok-status-badge")).toHaveText(
      "Autopilot · Default"
    );
  });

  test("7. Resource Hub CRUD, filtering, and unsafe javascript: URL rejection", async ({
    page,
    request,
  }) => {
    const code = uniqueCode();
    createdPrefixes.push(code);
    const { assignmentId } = await createCourseHierarchyViaApi(request, code);

    const unsafeRes = await request.post(
      `/api/assignments/${assignmentId}/resources`,
      {
        data: { kind: "LINK", title: "Bad", url: "javascript:alert(1)" },
      }
    );
    expect(unsafeRes.status()).toBe(400);

    await page.goto("/");
    await selectAssignmentInSidebar(page, code, `Assignment ${code}`);
    await page.locator("button[data-tab='resources']").click();

    // Add CODE resource
    await page
      .locator("#resource-create-form select[name='kind']")
      .selectOption("CODE");
    await page
      .locator("#resource-create-form input[name='title']")
      .fill("Vote Helper");
    await page
      .locator("#resource-create-form input[name='language']")
      .fill("typescript");
    await page
      .locator("#resource-create-form textarea[name='content']")
      .fill("export const vote = () => true;");
    await page
      .locator("#resource-create-form button[type='submit']")
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText(
      "Vote Helper"
    );

    // Add LINK resource
    await page
      .locator("#resource-create-form select[name='kind']")
      .selectOption("LINK");
    await page
      .locator("#resource-create-form input[name='title']")
      .fill("Raft Paper");
    await page
      .locator("#resource-create-form input[name='url']")
      .fill("https://raft.github.io");
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/resources") && res.request().method() === "POST"
      ),
      page.locator("#resource-create-form button[type='submit']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText(
      "Raft Paper"
    );

    // Filter by CODE
    await page
      .locator("button[data-action='resource-filter'][data-kind='CODE']")
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText(
      "Vote Helper"
    );
    await expect(page.locator("#center-workspace-body")).not.toContainText(
      "Raft Paper"
    );

    // Delete CODE resource
    await page.locator("button[data-action='delete-resource']").first().click();
    await expect(page.locator("#workspace-toast")).toContainText(
      "Resource deleted"
    );
  });

  test("8. Mobile responsive navigation (390x844) and offline resilience banner", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("#api-health-pill")).toHaveText("API · Live");

    // Switch mobile panes via bottom bar
    await page.locator("button[data-mobile-pane='hierarchy']").click();
    await expect(page.locator("#pane-left")).toBeVisible();
    await expect(page.locator("#pane-center")).toBeHidden();

    await page.locator("button[data-mobile-pane='schedule']").click();
    await expect(page.locator("#pane-right")).toBeVisible();

    // Simulate offline state
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator("#offline-banner")).toBeVisible();
    await expect(page.locator("#api-health-pill")).toHaveText("PWA Offline");

    await context.setOffline(false);
  });
});
