# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: synqronize.spec.ts >> Synqronize Live E2E & Edge-Case Suite >> 1. Desktop 3-pane shell, API health, PWA assets, and pane collapse persistence
- Location: tests\e2e\synqronize.spec.ts:96:3

# Error details

```
TimeoutError: locator.click: Timeout 12000ms exceeded.
Call log:
  - waiting for locator('#toggle-right-pane')
    - locator resolved to <button type="button" id="toggle-right-pane" class="hidden rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:bg-[#f8f9fb] lg:inline-flex">Hide Schedule</button>
  - attempting click action
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
  - retrying click action
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - element is outside of the viewport
  - retrying click action
    - waiting 20ms
    2 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
    - retrying click action
      - waiting 100ms
    5 × waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - element is outside of the viewport
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
    - retrying click action
      - waiting 500ms
      - waiting for element to be visible, enabled and stable
      - element is visible, enabled and stable
      - scrolling into view if needed
      - done scrolling
      - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
    - retrying click action
      - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - <span class="text-[13px] font-semibold text-[#0f172a]">Shared Schedule</span> from <aside id="pane-right" class="min-h-0 flex-col overflow-hidden border-l border-[#e5e7eb] bg-white lg:flex flex">…</aside> subtree intercepts pointer events
  - retrying click action
    - waiting 500ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - element is outside of the viewport
  - retrying click action
    - waiting 500ms

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - main:
    - generic [ref=e4]:
      - generic:
        - generic [ref=e5]: SYNQRONIZE
        - generic [ref=e6]: /
        - generic [ref=e7]: Workspace Overview
      - generic [ref=e8]:
        - generic [ref=e9]: 1 live
        - button "Show Sidebar" [active] [ref=e10]
        - button "Hide Schedule" [ref=e11]
    - generic [ref=e12]:
      - generic [ref=e13]: ✦
      - heading "Select or create an Assignment" [level=1] [ref=e14]
      - paragraph [ref=e15]:
        - text: Organize your coursework under
        - strong [ref=e16]: Courses → Topics → Assignments
        - text: in the left sidebar to manage rubrics, briefs, live docs, and schedules.
      - generic [ref=e17]:
        - button "+ New Course" [ref=e18]
        - button "✦ Seed Sample Workspace" [ref=e19]
  - complementary [ref=e20]:
    - generic [ref=e21]:
      - generic [ref=e22]:
        - generic [ref=e23]: Shared Schedule
        - generic [ref=e24]: Conflict-Free
      - generic [ref=e25]:
        - button "Import .ics" [ref=e26]
        - link "Export .ics" [ref=e27] [cursor=pointer]:
          - /url: api/calendar/export.ics
    - generic [ref=e29]:
      - generic [ref=e30]: UPCOMING DEADLINES
      - paragraph [ref=e32]: No scheduled deadlines yet. Add a due date to any assignment or import an .ics calendar.
    - generic [ref=e33]:
      - generic [ref=e34]:
        - generic [ref=e35]: Team Chat
        - generic [ref=e36]:
          - button "✦ Catch-Up" [ref=e37]
          - generic [ref=e38]: No room
      - paragraph [ref=e40]: No messages yet. Say hi to your teammates!
      - generic [ref=e41]:
        - textbox "Message teammates…" [ref=e42]
        - button "Send" [ref=e43]
```

# Test source

```ts
  24  | async function createCourseHierarchyViaApi(
  25  |   request: APIRequestContext,
  26  |   code: string
  27  | ): Promise<{ courseId: string; topicId: string; assignmentId: string }> {
  28  |   const cRes = await request.post("/api/courses", {
  29  |     data: { code, title: `Course ${code}` },
  30  |   });
  31  |   expect(cRes.status()).toBe(201);
  32  |   const course = (await cRes.json()) as { id: string };
  33  | 
  34  |   const tRes = await request.post(`/api/courses/${course.id}/topics`, {
  35  |     data: { title: "Topic One", order: 1 },
  36  |   });
  37  |   expect(tRes.status()).toBe(201);
  38  |   const topic = (await tRes.json()) as { id: string };
  39  | 
  40  |   const aRes = await request.post(`/api/topics/${topic.id}/assignments`, {
  41  |     data: {
  42  |       title: `Assignment ${code}`,
  43  |       description: "Initial rubric notes",
  44  |       weightPct: 25,
  45  |       dueAt: "2026-11-15T15:00:00.000Z",
  46  |       status: "IN_PROGRESS",
  47  |     },
  48  |   });
  49  |   expect(aRes.status()).toBe(201);
  50  |   const assignment = (await aRes.json()) as { id: string };
  51  | 
  52  |   return { courseId: course.id, topicId: topic.id, assignmentId: assignment.id };
  53  | }
  54  | 
  55  | async function selectAssignmentInSidebar(
  56  |   page: Page,
  57  |   code: string,
  58  |   assignmentTitle: string
  59  | ): Promise<void> {
  60  |   const courseBtn = page
  61  |     .locator("#hierarchy-tree button[data-action='toggle-course']")
  62  |     .filter({ hasText: code })
  63  |     .first();
  64  |   await courseBtn.waitFor({ state: "visible" });
  65  | 
  66  |   // Ensure course is expanded if assignment isn't visible yet
  67  |   const assignBtn = page
  68  |     .locator("#hierarchy-tree button[data-action='select-assignment']")
  69  |     .filter({ hasText: assignmentTitle })
  70  |     .first();
  71  | 
  72  |   if (!(await assignBtn.isVisible())) {
  73  |     await courseBtn.click();
  74  |   }
  75  |   if (!(await assignBtn.isVisible())) {
  76  |     const topicBtn = page
  77  |       .locator("#hierarchy-tree button[data-action='toggle-topic']")
  78  |       .first();
  79  |     if (await topicBtn.isVisible()) {
  80  |       await topicBtn.click();
  81  |     }
  82  |   }
  83  |   await assignBtn.waitFor({ state: "visible" });
  84  |   await assignBtn.click();
  85  | }
  86  | 
  87  | test.describe("Synqronize Live E2E & Edge-Case Suite", () => {
  88  |   const createdPrefixes: string[] = [];
  89  | 
  90  |   test.afterEach(async ({ request }) => {
  91  |     for (const prefix of createdPrefixes.splice(0)) {
  92  |       await cleanupCoursesByPrefix(request, prefix);
  93  |     }
  94  |   });
  95  | 
  96  |   test("1. Desktop 3-pane shell, API health, PWA assets, and pane collapse persistence", async ({
  97  |     page,
  98  |     request,
  99  |   }) => {
  100 |     const consoleErrors: string[] = [];
  101 |     const pageErrors: string[] = [];
  102 |     page.on("console", (msg) => {
  103 |       if (msg.type() === "error") consoleErrors.push(msg.text());
  104 |     });
  105 |     page.on("pageerror", (err) => pageErrors.push(err.message));
  106 | 
  107 |     await page.goto("/");
  108 |     await expect(page.locator("#api-health-pill")).toHaveText("API · Live", {
  109 |       timeout: 15_000,
  110 |     });
  111 | 
  112 |     // Verify PWA manifest & service worker headers
  113 |     const manifestRes = await request.get("/manifest.webmanifest");
  114 |     expect(manifestRes.status()).toBe(200);
  115 |     const manifest = (await manifestRes.json()) as { short_name: string };
  116 |     expect(manifest.short_name).toBe("Synqronize");
  117 | 
  118 |     const swRes = await request.get("/sw.js");
  119 |     expect(swRes.status()).toBe(200);
  120 |     expect(swRes.headers()["cache-control"]).toContain("no-cache");
  121 | 
  122 |     // Collapse left & right panes and verify persistence across reload
  123 |     await page.locator("#toggle-left-pane").click();
> 124 |     await page.locator("#toggle-right-pane").click();
      |                                              ^ TimeoutError: locator.click: Timeout 12000ms exceeded.
  125 |     await expect(page.locator("#pane-left")).toBeHidden();
  126 |     await expect(page.locator("#pane-right")).toBeHidden();
  127 | 
  128 |     await page.reload();
  129 |     await expect(page.locator("#pane-left")).toBeHidden();
  130 |     await expect(page.locator("#pane-right")).toBeHidden();
  131 | 
  132 |     // Restore panes
  133 |     await page.locator("#toggle-left-pane").click();
  134 |     await page.locator("#toggle-right-pane").click();
  135 |     await expect(page.locator("#pane-left")).toBeVisible();
  136 |     await expect(page.locator("#pane-right")).toBeVisible();
  137 | 
  138 |     expect(consoleErrors).toEqual([]);
  139 |     expect(pageErrors).toEqual([]);
  140 |   });
  141 | 
  142 |   test("2. Hierarchy CRUD + XSS escaping, Cmd+K search, corrupt localStorage & cascade delete", async ({
  143 |     page,
  144 |   }) => {
  145 |     const code = uniqueCode();
  146 |     createdPrefixes.push(code);
  147 |     const xssTitle = `<img src=x onerror="window.__xss=1"> ${code}`;
  148 | 
  149 |     await page.goto("/");
  150 |     await expect(page.locator("#api-health-pill")).toHaveText("API · Live");
  151 | 
  152 |     // Create Course via UI modal
  153 |     await page.locator("button[data-action='new-course']").first().click();
  154 |     await expect(page.locator("#crud-modal-backdrop")).toBeVisible();
  155 |     await page.locator("#crud-modal-fields input[name='code']").fill(code);
  156 |     await page
  157 |       .locator("#crud-modal-fields input[name='title']")
  158 |       .fill("Distributed Systems E2E");
  159 |     await page.locator("#crud-modal-submit").click();
  160 | 
  161 |     const courseRow = page
  162 |       .locator("#hierarchy-tree button[data-action='toggle-course']")
  163 |       .filter({ hasText: code })
  164 |       .first();
  165 |     await expect(courseRow).toBeVisible();
  166 | 
  167 |     // Create Topic via hover + button
  168 |     const courseWrapper = courseRow.locator("..");
  169 |     await courseWrapper.hover();
  170 |     await courseWrapper.locator("button[data-action='new-topic']").click();
  171 |     await page.locator("#crud-modal-fields input[name='title']").fill("Raft Consensus");
  172 |     await page.locator("#crud-modal-submit").click();
  173 | 
  174 |     const topicRow = page
  175 |       .locator("#hierarchy-tree button[data-action='toggle-topic']")
  176 |       .filter({ hasText: "Raft Consensus" })
  177 |       .first();
  178 |     await expect(topicRow).toBeVisible();
  179 | 
  180 |     // Create Assignment with XSS payload in title
  181 |     const topicWrapper = topicRow.locator("..");
  182 |     await topicWrapper.hover();
  183 |     await topicWrapper.locator("button[data-action='new-assignment']").click();
  184 |     await page.locator("#crud-modal-fields input[name='title']").fill(xssTitle);
  185 |     await page.locator("#crud-modal-fields input[name='weightPct']").fill("30");
  186 |     await page.locator("#crud-modal-submit").click();
  187 | 
  188 |     // Verify XSS did NOT execute and title is escaped
  189 |     const xssFlag = await page.evaluate(() => (window as { __xss?: number }).__xss);
  190 |     expect(xssFlag).toBeUndefined();
  191 |     await expect(page.locator("#center-workspace-body h1")).toContainText("<img src=x");
  192 | 
  193 |     // Update Assignment inline and verify persistence after reload
  194 |     await page
  195 |       .locator("#inline-assignment-form select[name='status']")
  196 |       .selectOption("DONE");
  197 |     await page
  198 |       .locator("#inline-assignment-form input[name='weightPct']")
  199 |       .fill("35");
  200 |     await page
  201 |       .locator("#inline-assignment-form button[type='submit']")
  202 |       .click();
  203 |     await expect(page.locator("#workspace-toast")).toContainText("Assignment saved");
  204 | 
  205 |     await page.reload();
  206 |     await selectAssignmentInSidebar(page, code, xssTitle);
  207 |     await expect(
  208 |       page.locator("#inline-assignment-form select[name='status']")
  209 |     ).toHaveValue("DONE");
  210 |     await expect(
  211 |       page.locator("#inline-assignment-form input[name='weightPct']")
  212 |     ).toHaveValue("35");
  213 | 
  214 |     // Search edge case: Ctrl+K + non-matching query
  215 |     await page.keyboard.press("Control+k");
  216 |     await expect(page.locator("#hierarchy-search")).toBeFocused();
  217 |     await page.locator("#hierarchy-search").fill("no-such-item-xyz-999");
  218 |     await expect(page.locator("#hierarchy-tree")).toContainText("No matches");
  219 |     await page.locator("#hierarchy-search").fill("");
  220 | 
  221 |     // Corrupt localStorage edge case
  222 |     await page.evaluate(() => {
  223 |       localStorage.setItem("synqronize:workspace:v1", "{corrupt-json-payload");
  224 |     });
```