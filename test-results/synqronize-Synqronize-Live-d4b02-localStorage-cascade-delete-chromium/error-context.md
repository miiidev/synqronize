# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: synqronize.spec.ts >> Synqronize Live E2E & Edge-Case Suite >> 2. Hierarchy CRUD + XSS escaping, Cmd+K search, corrupt localStorage & cascade delete
- Location: tests\e2e\synqronize.spec.ts:142:3

# Error details

```
TimeoutError: locator.selectOption: Timeout 12000ms exceeded.
Call log:
  - waiting for locator('#inline-assignment-form select[name=\'status\']')

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - complementary [ref=e4]:
    - generic [ref=e5]:
      - generic [ref=e6]:
        - generic [ref=e7]: S
        - generic [ref=e8]: Synqronize
      - generic [ref=e9]: API · Live
    - generic [ref=e11]:
      - searchbox "Search courses, topics, and assignments" [ref=e12]
      - generic [ref=e13]: ⌘K
    - navigation [ref=e14]:
      - generic [ref=e15]:
        - generic [ref=e16]: ACADEMIC WORKSPACE
        - button "+" [ref=e17]
      - generic [ref=e20]:
        - button "▾ E2E-12653-06P Distributed Systems E2E" [ref=e22]:
          - generic [ref=e23]: ▾
          - generic [ref=e24]: E2E-12653-06P
          - generic [ref=e25]: Distributed Systems E2E
        - generic [ref=e26]:
          - button "▾ Raft Consensus" [ref=e28]:
            - generic [ref=e29]: ▾
            - generic [ref=e30]: Raft Consensus
          - generic [ref=e32]:
            - button "<img src=x onerror=\"window.__xss=1\"> E2E-12653-06P" [ref=e33]
            - generic [ref=e34]: 30%
    - generic [ref=e36]:
      - generic [ref=e37]:
        - generic [ref=e38]: SJ
        - generic [ref=e39]:
          - generic [ref=e40]: Syahmi J.
          - generic [ref=e41]: Autopilot · Default
      - button "⚙" [ref=e43]
  - main [ref=e44]:
    - generic [ref=e45]:
      - generic [ref=e46]:
        - generic [ref=e47]: E2E-12653-06P
        - generic [ref=e48]: /
        - generic [ref=e49]: Raft Consensus
        - generic [ref=e50]: /
        - generic [ref=e51]: <img src=x onerror="window.__xss=1"> E2E-12653-06P
      - generic [ref=e52]:
        - generic "Syahmi J." [ref=e54]: SJ
        - generic [ref=e55]: 1 live
        - button "Hide Sidebar" [ref=e56]
        - button "Hide Schedule" [ref=e57]
    - generic [ref=e58]:
      - generic [ref=e59]:
        - generic [ref=e60]:
          - heading "<img src=x onerror=\"window.__xss=1\"> E2E-12653-06P" [level=1] [ref=e61]
          - link "Export .ics" [ref=e63] [cursor=pointer]:
            - /url: api/calendar/export.ics?assignmentId=cmy44oaex0004tj026mjozqb3
        - generic [ref=e64]:
          - generic [ref=e65]: Due No deadline set
          - generic [ref=e66]: "Weight: 30%"
          - generic [ref=e67]: TODO
          - generic [ref=e68]: ✦ Autopilot Ready
        - generic [ref=e69]:
          - button "Rubric & Tasks" [ref=e70]
          - button "Brief & Specs" [ref=e71]
          - button "Live Doc" [ref=e72]
          - button "Canvas" [ref=e73]
          - button "Resources" [ref=e74]
      - generic [ref=e75]:
        - generic [ref=e76]:
          - paragraph [ref=e77]: Real-Time Collaborative Document
          - generic [ref=e78]: v0 · Last edited by System
        - textbox "Start drafting your team spec, architecture notes, or consensus proof here…" [ref=e79]
  - complementary [ref=e80]:
    - generic [ref=e81]:
      - generic [ref=e82]:
        - generic [ref=e83]: Shared Schedule
        - generic [ref=e84]: Conflict-Free
      - generic [ref=e85]:
        - button "Import .ics" [ref=e86]
        - link "Export .ics" [ref=e87] [cursor=pointer]:
          - /url: api/calendar/export.ics
    - generic [ref=e89]:
      - generic [ref=e90]:
        - generic [ref=e91]: E2E-12653-06P · ACTIVE
        - generic [ref=e92]: <img src=x onerror="window.__xss=1"> E2E-12653-06P
        - generic [ref=e93]: No deadline set
      - generic [ref=e94]: UPCOMING DEADLINES
      - paragraph [ref=e96]: No scheduled deadlines yet. Add a due date to any assignment or import an .ics calendar.
    - generic [ref=e97]:
      - generic [ref=e98]:
        - generic [ref=e99]: Team Chat
        - generic [ref=e100]:
          - button "✦ Catch-Up" [ref=e101]
          - generic [ref=e102]: Live room
      - paragraph [ref=e104]: No messages yet. Say hi to your teammates!
      - generic [ref=e105]:
        - textbox "Message teammates…" [ref=e106]
        - button "Send" [ref=e107]
```

# Test source

```ts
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
  124 |     await page.locator("#toggle-right-pane").click();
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
> 196 |       .selectOption("DONE");
      |        ^ TimeoutError: locator.selectOption: Timeout 12000ms exceeded.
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
  225 |     await page.reload();
  226 |     await expect(page.locator("#api-health-pill")).toHaveText("API · Live");
  227 | 
  228 |     // Cascade delete course via modal
  229 |     const reloadedCourse = page
  230 |       .locator("#hierarchy-tree button[data-action='toggle-course']")
  231 |       .filter({ hasText: code })
  232 |       .first();
  233 |     await reloadedCourse.locator("..").hover();
  234 |     await reloadedCourse
  235 |       .locator("..")
  236 |       .locator("button[data-action='delete-course']")
  237 |       .click();
  238 |     await page.locator("#crud-modal-submit").click();
  239 |     await expect(
  240 |       page
  241 |         .locator("#hierarchy-tree button[data-action='toggle-course']")
  242 |         .filter({ hasText: code })
  243 |     ).toHaveCount(0);
  244 |   });
  245 | 
  246 |   test("3. Conflict-free calendar sync, overlapping conflict detection, .ics export & invalid .ics edge case", async ({
  247 |     page,
  248 |     request,
  249 |   }) => {
  250 |     const code = uniqueCode();
  251 |     createdPrefixes.push(code);
  252 |     const { topicId, assignmentId } = await createCourseHierarchyViaApi(
  253 |       request,
  254 |       code
  255 |     );
  256 | 
  257 |     // Create overlapping assignment (15:30 vs 15:00 UTC on 2026-11-15)
  258 |     const overlapRes = await request.post(`/api/topics/${topicId}/assignments`, {
  259 |       data: {
  260 |         title: `Overlap ${code}`,
  261 |         dueAt: "2026-11-15T15:30:00.000Z",
  262 |         weightPct: 10,
  263 |       },
  264 |     });
  265 |     expect(overlapRes.status()).toBe(201);
  266 | 
  267 |     await page.goto("/");
  268 |     await selectAssignmentInSidebar(page, code, `Assignment ${code}`);
  269 | 
  270 |     // Conflict badge & GCal link should appear
  271 |     await expect(page.locator("#schedule-conflict-badge")).toContainText(
  272 |       "Conflict"
  273 |     );
  274 |     const gcalLink = page
  275 |       .locator("#center-workspace-body a", { hasText: "GCal" })
  276 |       .first();
  277 |     await expect(gcalLink).toHaveAttribute(
  278 |       "href",
  279 |       /https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/
  280 |     );
  281 | 
  282 |     // Export .ics endpoint check
  283 |     const icsRes = await request.get(
  284 |       `/api/calendar/export.ics?assignmentId=${encodeURIComponent(assignmentId)}`
  285 |     );
  286 |     expect(icsRes.status()).toBe(200);
  287 |     expect(icsRes.headers()["content-type"]).toContain("text/calendar");
  288 |     const icsBody = await icsRes.text();
  289 |     expect(icsBody).toContain("BEGIN:VCALENDAR");
  290 |     expect(icsBody).toContain(`Assignment ${code}`);
  291 | 
  292 |     // Invalid .ics import edge case
  293 |     await page.locator("button[data-action='import-ics']").click();
  294 |     await page.locator("#ics-text-input").fill("NOT A VALID ICS");
  295 |     await page.locator("#crud-modal-submit").click();
  296 |     await expect(page.locator("#crud-modal-error")).toBeVisible();
```