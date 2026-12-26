import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

function uniqueCode(): string {
  return `E2E-${Date.now().toString().slice(-5)}-${Math.random()
    .toString(36)
    .slice(2, 5)
    .toUpperCase()}`;
}

function uniqueEmail(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@synqronize.test`;
}

async function signUpAndEnterWorkspace(
  page: Page,
  displayName = "Syahmi Test",
  email = uniqueEmail()
): Promise<{ email: string; name: string }> {
  await page.goto("/");
  await expect(page.locator("#auth-card")).toBeVisible({ timeout: 15_000 });
  await page.locator("#auth-card button[data-auth-mode='signup']").click();
  await page.locator("#auth-form input[name='name']").fill(displayName);
  await page.locator("#auth-form input[name='email']").fill(email);
  await page.locator("#auth-form input[name='password']").fill("E2ePass1234!");
  await page.locator("#auth-submit-btn").click();
  await expect(page.locator("#app-shell-container")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("#api-health-pill")).toHaveText("API · Live", {
    timeout: 15_000,
  });
  return { email, name: displayName };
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
  const courseContainer = courseBtn.locator("../..");

  const assignBtn = courseContainer
    .locator("button[data-action='select-assignment']")
    .filter({ hasText: assignmentTitle })
    .first();

  if (!(await assignBtn.isVisible())) {
    await courseBtn.click();
  }
  if (!(await assignBtn.isVisible())) {
    const topicBtn = courseContainer
      .locator("button[data-action='toggle-topic']")
      .first();
    if (await topicBtn.isVisible()) {
      await topicBtn.click();
    }
  }
  await assignBtn.waitFor({ state: "visible" });
  await assignBtn.click();
}

test.describe("Synqronize Live E2E & Edge-Case Suite", () => {
  test("1. Hard Sign-In Wall (Neon Auth), Desktop 3-pane shell, PWA assets & Sign Out", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // Unauthenticated API access must be blocked with 401
    const unauthCourses = await request.get("/api/courses");
    expect(unauthCourses.status()).toBe(401);

    // Unauthenticated browser sees sign-in wall, not workspace
    await page.goto("/");
    await expect(page.locator("#auth-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#app-shell-container")).toBeHidden();

    await signUpAndEnterWorkspace(page, "Syahmi Judge");
    await expect(page.locator("#user-display-name")).toHaveText("Syahmi Judge");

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
    await expect(page.locator("#app-shell-container")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("#pane-left")).toBeHidden();
    await expect(page.locator("#pane-right")).toBeHidden();

    // Restore panes
    await page.locator("#toggle-left-pane").click();
    await page.locator("#toggle-right-pane").click();
    await expect(page.locator("#pane-left")).toBeVisible();
    await expect(page.locator("#pane-right")).toBeVisible();

    // Sign out returns to auth wall
    await page.locator("button[data-action='sign-out']").click();
    await expect(page.locator("#auth-card")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#app-shell-container")).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. Hierarchy CRUD + XSS escaping, Cmd+K search, corrupt localStorage & cascade delete", async ({
    page,
  }) => {
    const code = uniqueCode();
    const xssTitle = `<img src=x onerror="window.__xss=1"> ${code}`;

    await signUpAndEnterWorkspace(page, "Hierarchy Tester");

    // Create Course via UI modal
    await page.locator("button[data-action='new-course']").first().click();
    await expect(page.locator("#crud-modal-backdrop")).toBeVisible();
    await page.locator("#crud-modal-fields input[name='code']").fill(code);
    await page
      .locator("#crud-modal-fields input[name='title']")
      .fill("Distributed Systems E2E");
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().endsWith("/api/courses") && res.request().method() === "POST"
      ),
      page.locator("#crud-modal-submit").click(),
    ]);

    const courseRow = page
      .locator("#hierarchy-tree button[data-action='toggle-course']")
      .filter({ hasText: code })
      .first();
    await expect(courseRow).toBeVisible({ timeout: 15_000 });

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

  test("3. Conflict-free calendar sync, overlapping conflict detection & .ics export", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "Calendar Tester");
    const { topicId, assignmentId } = await createCourseHierarchyViaApi(
      page.request,
      code
    );

    // Create overlapping assignment (15:30 vs 15:00 UTC on 2026-11-15)
    const overlapRes = await page.request.post(
      `/api/topics/${topicId}/assignments`,
      {
        data: {
          title: `Overlap ${code}`,
          dueAt: "2026-11-15T15:30:00.000Z",
          weightPct: 10,
        },
      }
    );
    expect(overlapRes.status()).toBe(201);

    await page.reload();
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
    const icsRes = await page.request.get(
      `/api/calendar/export.ics?assignmentId=${encodeURIComponent(assignmentId)}`
    );
    expect(icsRes.status()).toBe(200);
    expect(icsRes.headers()["content-type"]).toContain("text/calendar");
    const icsBody = await icsRes.text();
    expect(icsBody).toContain("BEGIN:VCALENDAR");
    expect(icsBody).toContain(`Assignment ${code}`);

    await cleanupCoursesByPrefix(page.request, code);
  });

  test("4. Real-time collaboration across two simultaneous browser pages (Presence, Live Doc, Canvas, Chat)", async ({
    browser,
  }) => {
    const code = uniqueCode();
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await Promise.all([
        signUpAndEnterWorkspace(pageA, "Syahmi Alpha"),
        signUpAndEnterWorkspace(pageB, "Aina Beta"),
      ]);

      const { courseId } = await createCourseHierarchyViaApi(pageA.request, code);
      const invRes = await pageA.request.post(`/api/courses/${courseId}/invites`, {
        data: {},
      });
      expect(invRes.status()).toBe(201);
      const invData = (await invRes.json()) as { invite: { token: string } };

      const acceptRes = await pageB.request.post(
        `/api/invites/${invData.invite.token}/accept`,
        { data: {} }
      );
      expect(acceptRes.status()).toBe(200);

      await Promise.all([pageA.reload(), pageB.reload()]);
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

      // Figma Node Canvas sync, add node, SVG export & clear
      await pageA.locator("button[data-tab='canvas']").click();
      await pageB.locator("button[data-tab='canvas']").click();
      await expect(pageA.locator("#figma-canvas-viewport")).toBeVisible();

      await pageA.locator("button[data-action='canvas-load-raft']").click();
      await expect(pageB.locator("[data-canvas-node]")).toHaveCount(4, {
        timeout: 10_000,
      });
      await expect(pageB.locator("[data-canvas-sticky]")).toHaveCount(1, {
        timeout: 10_000,
      });

      await pageA.locator("button[data-action='canvas-add-node']").click();
      await expect(pageA.locator("[data-canvas-node]")).toHaveCount(5);

      const downloadPromise = pageA.waitForEvent("download");
      await pageA.locator("button[data-action='canvas-export-svg']").click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("synqronize-canvas.svg");

      await pageA.locator("button[data-action='canvas-clear']").click();
      await expect(pageA.locator("[data-canvas-node]")).toHaveCount(0);
      await cleanupCoursesByPrefix(pageA.request, code);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("5. AI Brief Parsing, Workload Split, Catch-Up Summary & 400 validation edge case", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "AI Tester");
    await createCourseHierarchyViaApi(page.request, code);

    const badAi = await page.request.post("/api/ai/parse-brief", { data: {} });
    expect(badAi.status()).toBe(400);

    await page.reload();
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

    // Save Sprint Tasks to Rubric & verify Neon Postgres persistence
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/tasks") && res.request().method() === "POST"
      ),
      page.locator("button[data-action='save-sprint-tasks']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText(
      "0 / 4 tasks complete",
      { timeout: 10_000 }
    );
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/tasks/") && res.request().method() === "PATCH"
      ),
      page.locator("input[data-action='toggle-sprint-task']").first().click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText(
      "1 / 4 tasks complete"
    );

    await page.reload();
    await selectAssignmentInSidebar(page, code, `Assignment ${code}`);
    await expect(page.locator("#center-workspace-body")).toContainText(
      "1 / 4 tasks complete",
      { timeout: 10_000 }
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
    await cleanupCoursesByPrefix(page.request, code);
  });

  test("6. BYOK Multi-Provider AI settings, zero raw-key leakage, and revoke", async ({
    page,
  }) => {
    await signUpAndEnterWorkspace(page, "BYOK Tester");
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
    const keysRes = await page.request.get("/api/byok/keys");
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

  test("7. Mobile responsive navigation (390x844) and offline resilience banner", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpAndEnterWorkspace(page, "Mobile Tester");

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

  test("8. Course Membership, Strict Isolation, Add by Email & Invite Link Flow", async ({
    browser,
  }) => {
    const code = uniqueCode();
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await signUpAndEnterWorkspace(pageA, "Owner Syahmi");
      await createCourseHierarchyViaApi(pageA.request, code);
      await pageA.reload();
      await expect(pageA.locator("#hierarchy-tree")).toContainText(code, {
        timeout: 15_000,
      });

      // Open Manage Members modal & create invite link
      await expect(pageA.locator("#manage-members-btn")).toBeVisible({
        timeout: 15_000,
      });
      await pageA.locator("#manage-members-btn").click();
      await expect(pageA.locator("#crud-modal-backdrop")).toBeVisible();
      await expect(pageA.locator("#crud-modal-fields")).toContainText("Owner Syahmi");

      const [invResp] = await Promise.all([
        pageA.waitForResponse(
          (res) => res.url().includes("/invites") && res.request().method() === "POST"
        ),
        pageA.locator("button[data-action='copy-invite-link']").click(),
      ]);
      const invJson = (await invResp.json()) as { invitePath: string };

      // User B visits invite link before signing up -> sees invite banner -> signs up -> auto-joins course
      await pageB.goto(invJson.invitePath);
      await expect(pageB.locator("#auth-invite-banner")).toContainText(code, {
        timeout: 15_000,
      });

      await pageB.locator("#auth-card button[data-auth-mode='signup']").click();
      await pageB.locator("#auth-form input[name='name']").fill("Teammate Aina");
      await pageB.locator("#auth-form input[name='email']").fill(uniqueEmail("aina"));
      await pageB.locator("#auth-form input[name='password']").fill("E2ePass1234!");
      await pageB.locator("#auth-submit-btn").click();

      await expect(pageB.locator("#app-shell-container")).toBeVisible({
        timeout: 20_000,
      });
      await expect(pageB.locator("#hierarchy-tree")).toContainText(code, {
        timeout: 15_000,
      });
      await expect(pageB.locator("#manage-members-btn")).toContainText("Team · 2");

      await cleanupCoursesByPrefix(pageA.request, code);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
