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
  await expect(page.locator("#api-health-pill")).toHaveText("Live", {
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

async function createCourseAndAssignmentViaApi(
  request: APIRequestContext,
  code: string,
  options?: { title?: string; dueAt?: string | null; weightPct?: number }
): Promise<{ courseId: string; assignmentId: string }> {
  const cRes = await request.post("/api/courses", {
    data: { code, title: `Course ${code}` },
  });
  expect(cRes.status()).toBe(201);
  const course = (await cRes.json()) as { id: string };

  const aRes = await request.post(`/api/courses/${course.id}/assignments`, {
    data: {
      title: options?.title ?? `Assignment ${code}`,
      description: "Initial rubric notes",
      weightPct: options?.weightPct ?? 25,
      dueAt: options?.dueAt === undefined ? "2026-11-15T15:00:00.000Z" : options.dueAt,
      status: "IN_PROGRESS",
      rubricItems: [
        { id: "r1", text: "System architecture and gRPC transport design", checked: false },
        { id: "r2", text: "Latency benchmark evaluation under failover", checked: false },
      ],
    },
  });
  expect(aRes.status()).toBe(201);
  const assignment = (await aRes.json()) as { id: string };

  return { courseId: course.id, assignmentId: assignment.id };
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
  await courseBtn.waitFor({ state: "visible", timeout: 15_000 });
  const courseContainer = courseBtn.locator("../..");

  const assignBtn = courseContainer
    .locator("button[data-action='select-assignment']")
    .filter({ hasText: assignmentTitle })
    .first();

  if (!(await assignBtn.isVisible())) {
    await courseBtn.click();
  }
  await assignBtn.waitFor({ state: "visible", timeout: 15_000 });
  await assignBtn.click();
}

test.describe("Synqronize v3 Live E2E & Alignment Suite", () => {
  test("1. Auth wall, 2-pane v3 shell, no Mac ⌘K hint, zero overflow, PWA & sign out", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const unauthCourses = await request.get("/api/courses");
    expect(unauthCourses.status()).toBe(401);

    await page.goto("/");
    await expect(page.locator("#auth-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#app-shell-container")).toBeHidden();

    await signUpAndEnterWorkspace(page, "Syahmi Judge");
    await expect(page.locator("#user-display-name")).toHaveText("Syahmi Judge");

    // Verify search bar does NOT contain Mac ⌘K hint
    const searchWrapperText = await page.locator("#hierarchy-search").locator("..").innerText();
    expect(searchWrapperText).not.toContain("⌘K");

    // Verify zero horizontal overflow on desktop
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Verify PWA manifest & service worker headers
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { short_name: string };
    expect(manifest.short_name).toBe("Synqronize");

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"]).toContain("no-cache");

    // Collapse left sidebar and verify persistence across reload
    await page.locator("#toggle-left-pane").click();
    await expect(page.locator("#pane-left")).toHaveClass(/invisible/);

    await page.reload();
    await expect(page.locator("#app-shell-container")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("#pane-left")).toHaveClass(/invisible/);

    await page.locator("#toggle-left-pane").click();
    await expect(page.locator("#pane-left")).not.toHaveClass(/invisible/);

    // Sign out via Settings page
    await page.locator("#sidebar-settings-btn").click();
    await expect(page.locator("#center-workspace-body h1")).toHaveText("Settings");
    await page.locator("button[data-action='sign-out']").click();
    await expect(page.locator("#auth-card")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#app-shell-container")).toBeHidden();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("2. Brief-First Home Launcher -> Split & Launch Studio -> Workspace Fairness, Rubric & Quick Links", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "Syahmi Studio");

    // Create course via modal
    await page.locator("button[data-action='new-course']").first().click();
    await page.locator("#crud-modal-fields input[name='code']").fill(code);
    await page.locator("#crud-modal-fields input[name='title']").fill("Distributed Systems v3");
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith("/api/courses") && res.request().method() === "POST"
      ),
      page.locator("#crud-modal-submit").click(),
    ]);

    // Ensure Home view & select newly created course
    await page.locator("#nav-home-btn").click();
    const courseOption = page
      .locator("#home-course-select option")
      .filter({ hasText: code })
      .first();
    const courseVal = await courseOption.getAttribute("value");
    expect(courseVal).toBeTruthy();
    await page.locator("#home-course-select").selectOption(courseVal!);

    // Verify 1-click sample brief chips are visible on Home
    await expect(
      page.locator("button[data-action='fill-sample-brief']").first()
    ).toBeVisible();

    // Paste brief & launch into Split & Launch Studio
    await page
      .locator("#home-brief-text")
      .fill(
        "Raft Consensus Lab (Weight: 30%)\n" +
          "- Implement RequestVote leader election\n" +
          "- Implement AppendEntries log replication\n" +
          "- Run 5-node failover latency benchmarks\n" +
          "- Write final architecture report"
      );

    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/ai/parse-brief") && res.request().method() === "POST"
      ),
      page.locator("#home-brief-form button[type='submit']").click(),
    ]);

    await expect(page.locator("#center-breadcrumb")).toContainText("Review AI Gameplan", {
      timeout: 15_000,
    });

    // Add teammate "Aina" in Studio & verify split bars update
    await page.locator("#studio-add-member-form input[name='memberName']").fill("Aina");
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/ai/split-workload") && res.request().method() === "POST"
      ),
      page.locator("#studio-add-member-form button[type='submit']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText("Aina");

    // Launch project to Workspace
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/assignments") && res.request().method() === "POST"
      ),
      page.locator("button[data-action='launch-studio-project']").click(),
    ]);

    await expect(page.locator("#center-workspace-body")).toContainText("TEAM FAIRNESS", {
      timeout: 15_000,
    });
    await expect(page.locator("#center-workspace-body")).toContainText("All Tasks (4)");
    await expect(
      page.locator("input[data-action='toggle-sprint-task']")
    ).toHaveCount(4);

    // Filter tasks, toggle completion, reassign owner, rebalance
    await page.locator("button[data-action='filter-tasks'][data-filter='mine']").click();
    await page.locator("button[data-action='filter-tasks'][data-filter='all']").click();

    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/tasks/") && res.request().method() === "PATCH"
      ),
      page.locator("input[data-action='toggle-sprint-task']").first().click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText("1 / 4 tasks done");

    await page
      .locator("select[data-action='reassign-task']")
      .first()
      .selectOption({ index: 0 });
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/ai/split-workload") && res.request().method() === "POST"
      ),
      page.locator("button[data-action='rebalance-workspace-tasks']").click(),
    ]);
    await expect(page.locator("#workspace-toast")).toContainText("Workload re-balanced", {
      timeout: 15_000,
    });

    // Add rubric deliverable & toggle it
    await page
      .locator("#inline-rubric-form input[name='text']")
      .fill("Include sequence diagram");
    await page.locator("#inline-rubric-form button[type='submit']").click();
    await expect(page.locator("#center-workspace-body")).toContainText("Include sequence diagram");
    await page.locator("input[data-action='toggle-rubric-item']").last().click();

    // Pin a Quick Link & verify persistence across reload
    await page.locator("#inline-link-form input[name='label']").fill("GitHub Repo");
    await page
      .locator("#inline-link-form input[name='url']")
      .fill("https://github.com/miiidev/synqronize");
    await page.locator("#inline-link-form button[type='submit']").click();
    await expect(page.locator("#center-workspace-body")).toContainText("GitHub Repo");

    await page.reload();
    await selectAssignmentInSidebar(page, code, "Raft Consensus Lab");
    await expect(page.locator("#center-workspace-body")).toContainText("GitHub Repo");
    await expect(page.locator("#center-workspace-body")).toContainText("Include sequence diagram");

    await cleanupCoursesByPrefix(page.request, code);
  });

  test("3. Live Report Progress Auditor (validation, public GitHub URL scan & .txt draft auto-check)", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "Auditor Tester");
    await createCourseAndAssignmentViaApi(page.request, code, {
      title: `Audit Project ${code}`,
    });

    // API validation edge cases
    const emptyAudit = await page.request.post("/api/ai/check-report", { data: {} });
    expect(emptyAudit.status()).toBe(400);

    const unsupportedAudit = await page.request.post("/api/ai/check-report", {
      data: { reportUrl: "https://evil.example.com/secret.docx" },
    });
    expect(unsupportedAudit.status()).toBe(422);

    await page.reload();
    await selectAssignmentInSidebar(page, code, `Audit Project ${code}`);

    // Scan via uploaded .txt draft fallback -> auto-checks matching rubric items
    const draftBuffer = Buffer.from(
      "System architecture and gRPC transport design: We built a modular gRPC transport layer.\n" +
        "Latency benchmark evaluation under failover: Measured 18ms p99 latency during 5-node failover.",
      "utf8"
    );
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/ai/check-report") && res.request().method() === "POST"
      ),
      page.locator("#report-audit-file").setInputFiles({
        name: "raft-draft.txt",
        mimeType: "text/plain",
        buffer: draftBuffer,
      }),
    ]);

    await expect(page.locator("#center-workspace-body")).toContainText("% Rubric Ready", {
      timeout: 15_000,
    });
    await expect(page.locator("#center-workspace-body")).toContainText("Met");
    // Auto-check should have ticked both matching rubric items
    await expect(page.locator("#center-workspace-body")).toContainText("2 / 2");

    // Also test scanning a live public GitHub URL
    await page
      .locator("#report-audit-form input[name='reportUrl']")
      .fill("https://github.com/miiidev/synqronize/blob/main/README.md");
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/ai/check-report") && res.request().method() === "POST"
      ),
      page.locator("#report-audit-form button[type='submit']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText("GitHub");

    await cleanupCoursesByPrefix(page.request, code);
  });

  test("4. Schedule & Conflict Radar, 1-Click Conflict Resolution & .ics Export", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "Calendar Tester");
    const { courseId, assignmentId } = await createCourseAndAssignmentViaApi(
      page.request,
      code
    );

    // Create overlapping assignment (15:30 vs 15:00 UTC on 2026-11-15)
    const overlapRes = await page.request.post(
      `/api/courses/${courseId}/assignments`,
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
    await expect(page.locator("#nav-conflict-badge")).toHaveText("1", {
      timeout: 15_000,
    });

    await page.locator("#nav-schedule-btn").click();
    await page
      .locator("button[data-action='switch-schedule-tab'][data-tab='deadlines']:visible")
      .first()
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText(
      "Deadline Collision Detected"
    );
    await expect(
      page.locator("button[data-action='resolve-conflict']").first()
    ).toBeVisible();

    // Resolve overlap in 1 click
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/assignments/") && res.request().method() === "PATCH"
      ),
      page.locator("button[data-action='resolve-conflict']").first().click(),
    ]);

    await expect(page.locator("#center-workspace-body")).toContainText(
      "All scheduled deadlines are conflict-free."
    );
    await expect(page.locator("#nav-conflict-badge")).toBeHidden();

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

  test("5. Real-time team invite flow & live task sync across two browser contexts", async ({
    browser,
  }) => {
    const code = uniqueCode();
    const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await signUpAndEnterWorkspace(pageA, "Owner Syahmi");
      await createCourseAndAssignmentViaApi(pageA.request, code);
      await pageA.reload();
      await selectAssignmentInSidebar(pageA, code, `Assignment ${code}`);

      await expect(pageA.locator("#manage-members-btn")).toBeVisible({
        timeout: 15_000,
      });
      await pageA.locator("#manage-members-btn").click();
      await expect(pageA.locator("#crud-modal-backdrop")).toBeVisible();

      const [invResp] = await Promise.all([
        pageA.waitForResponse(
          (res) => res.url().includes("/invites") && res.request().method() === "POST"
        ),
        pageA.locator("button[data-action='copy-invite-link']").click(),
      ]);
      const invJson = (await invResp.json()) as { invitePath: string };
      await pageA.locator("#crud-modal-close").click();

      // Teammate visits invite URL -> signs up -> auto-joins course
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
      await selectAssignmentInSidebar(pageB, code, `Assignment ${code}`);

      await expect(pageA.locator("#presence-pill")).toHaveText("2 live", {
        timeout: 15_000,
      });

      // User A adds task -> User B receives it live without reloading
      const taskTitle = `Synced Task ${code}`;
      await pageA.locator("#inline-task-form input[name='title']").fill(taskTitle);
      await Promise.all([
        pageA.waitForResponse(
          (res) => res.url().includes("/tasks") && res.request().method() === "POST"
        ),
        pageA.locator("#inline-task-form button[type='submit']").click(),
      ]);

      await expect(pageB.locator("#center-workspace-body")).toContainText(taskTitle, {
        timeout: 15_000,
      });
      await expect(pageB.locator("#center-workspace-body")).toContainText("0 / 1 tasks done");

      // User B checks off task -> User A updates live
      await Promise.all([
        pageB.waitForResponse(
          (res) => res.url().includes("/api/tasks/") && res.request().method() === "PATCH"
        ),
        pageB.locator("input[data-action='toggle-sprint-task']").first().click(),
      ]);

      await expect(pageA.locator("#center-workspace-body")).toContainText("1 / 1 tasks done", {
        timeout: 15_000,
      });

      await cleanupCoursesByPrefix(pageA.request, code);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("6. Settings (6 BYOK providers + models), XSS escaping, Ctrl+K search, Mobile 390px & Offline", async ({
    page,
    context,
  }) => {
    const code = uniqueCode();
    const xssTitle = `<img src=x onerror="window.__xss=1"> ${code}`;
    await signUpAndEnterWorkspace(page, "Security & Mobile Tester");

    // Settings: 6 BYOK providers + model select + zero raw-key leakage + revoke
    await page.locator("#sidebar-settings-btn").click();
    await expect(
      page.locator("button[data-action='select-byok-provider']")
    ).toHaveCount(6);

    const rawSecret = "sk-e2e-secret-key-99998888";
    await page.locator("button[data-action='select-byok-provider'][data-provider='openai']").click();
    await page.locator("#settings-byok-model").selectOption("gpt-4o-mini");
    await page.locator("#byok-key-input").fill(rawSecret);
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().endsWith("/api/byok/keys") && res.request().method() === "POST"
      ),
      page.locator("#settings-byok-form button[type='submit']").click(),
    ]);

    const keysRes = await page.request.get("/api/byok/keys");
    expect(keysRes.status()).toBe(200);
    const keysText = await keysRes.text();
    expect(keysText).not.toContain(rawSecret);
    expect(keysText).toContain("••••8888");

    await page.locator("button[data-action='settings-byok-revoke']").click();
    await expect(page.locator("#workspace-toast")).toContainText("Revoked openai key");

    // XSS escaping in project title
    await createCourseAndAssignmentViaApi(page.request, code, { title: xssTitle });
    await page.reload();
    await selectAssignmentInSidebar(page, code, xssTitle);
    const xssFlag = await page.evaluate(() => (window as { __xss?: number }).__xss);
    expect(xssFlag).toBeUndefined();
    await expect(page.locator("#center-workspace-body h1")).toContainText("<img src=x");

    // Ctrl+K search + non-matching query
    await page.keyboard.press("Control+k");
    await expect(page.locator("#hierarchy-search")).toBeFocused();
    await page.locator("#hierarchy-search").fill("no-such-item-xyz-999");
    await expect(page.locator("#hierarchy-tree")).toContainText("No matches");
    await page.locator("#hierarchy-search").fill("");

    // Corrupt localStorage recovery
    await page.evaluate(() => {
      localStorage.setItem("synqronize:workspace:v1", "{corrupt-json-payload");
    });
    await page.reload();
    await expect(page.locator("#api-health-pill")).toHaveText("Live");

    // Mobile 390x844 responsive check + zero horizontal overflow + offline banner
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileHomeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileHomeOverflow).toBe(false);

    await page.locator("button[data-mobile-pane='hierarchy']").click();
    await expect(page.locator("#pane-left")).toBeVisible();
    await expect(page.locator("#pane-center")).toBeHidden();

    await selectAssignmentInSidebar(page, code, xssTitle);
    await expect(page.locator("#pane-center")).toBeVisible();
    const mobileWorkspaceOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileWorkspaceOverflow).toBe(false);

    await page.locator("button[data-mobile-pane='schedule']").click();
    await expect(page.locator("#pane-center")).toBeVisible();
    await expect(page.locator("#center-breadcrumb")).toContainText("Schedule");
    await expect(page.locator("#center-workspace-body")).toContainText("My Weekly Plan");
    await page
      .locator("button[data-action='switch-schedule-tab'][data-tab='deadlines']:visible")
      .first()
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText("UPCOMING DEADLINES");

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator("#offline-banner")).toBeVisible();
    await expect(page.locator("#api-health-pill")).toHaveText("Offline");
    await context.setOffline(false);

    await cleanupCoursesByPrefix(page.request, code);
  });

  test("7. Personal Weekly Timetable (Sample + Portal Text Extract) -> My Weekly Plan Auto-Scheduler", async ({
    page,
  }) => {
    const code = uniqueCode();
    await signUpAndEnterWorkspace(page, "Planner Student");

    const dueSoon = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const { assignmentId } = await createCourseAndAssignmentViaApi(page.request, code, {
      title: `Planner Project ${code}`,
      dueAt: dueSoon,
    });

    const taskTitle = `Auto-Scheduled Task ${code}`;
    const taskRes = await page.request.post(`/api/assignments/${assignmentId}/tasks`, {
      data: {
        tasks: [
          {
            title: taskTitle,
            assignee: "Planner Student",
            estimatedHours: 2,
            priority: "HIGH",
          },
        ],
      },
    });
    expect(taskRes.status()).toBe(201);

    await page.reload();
    await page.locator("#nav-schedule-btn").click();
    await expect(page.locator("#center-workspace-body")).toContainText("My Weekly Plan");

    // Switch to My Timetable tab, load sample timetable, and extract a class from portal text
    await page
      .locator("button[data-action='switch-schedule-tab'][data-tab='timetable']:visible")
      .first()
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText("My Weekly Timetable");

    await page
      .locator("button[data-action='schedule-load-sample-timetable']:visible")
      .first()
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText("FIXED WEEKLY CLASSES · 5", {
      timeout: 10_000,
    });

    await page
      .locator("#timetable-extract-text")
      .fill("MATH 2104 | Friday | 09:00 - 11:00 | Room 4B");
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/ai/parse-timetable") && res.request().method() === "POST"
      ),
      page.locator("#timetable-extract-form button[type='submit']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText("MATH 2104", {
      timeout: 15_000,
    });

    // Switch back to My Weekly Plan and verify task was auto-placed around classes
    await page
      .locator("button[data-action='switch-schedule-tab'][data-tab='plan']:visible")
      .first()
      .click();
    await expect(page.locator("#center-workspace-body")).toContainText(taskTitle, {
      timeout: 10_000,
    });

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(desktopOverflow).toBe(false);

    // Jump into project workspace and test Team Free-Time Overlap Finder
    await selectAssignmentInSidebar(page, code, `Planner Project ${code}`);
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/team-availability") && res.request().method() === "GET"
      ),
      page.locator("button[data-action='find-team-overlap']").click(),
    ]);
    await expect(page.locator("#center-workspace-body")).toContainText("Book 1h ↗", {
      timeout: 10_000,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    const mobileWorkspaceOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileWorkspaceOverflow).toBe(false);

    await page.locator("button[data-mobile-pane='schedule']").click();
    const mobileScheduleOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(mobileScheduleOverflow).toBe(false);

    await cleanupCoursesByPrefix(page.request, code);
  });
});
