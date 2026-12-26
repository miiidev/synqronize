# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: synqronize.spec.ts >> Synqronize Live E2E & Edge-Case Suite >> 4. Real-time collaboration across two simultaneous browser pages (Presence, Live Doc, Canvas, Chat)
- Location: tests\e2e\synqronize.spec.ts:315:3

# Error details

```
TimeoutError: locator.fill: Timeout 12000ms exceeded.
Call log:
  - waiting for locator('#collab-doc-editor')

```

# Test source

```ts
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
  297 | 
  298 |     // Valid .ics preview import
  299 |     const validIcs = [
  300 |       "BEGIN:VCALENDAR",
  301 |       "VERSION:2.0",
  302 |       "BEGIN:VEVENT",
  303 |       "UID:e2e-ics-1",
  304 |       "DTSTART:20261201T100000Z",
  305 |       "DTEND:20261201T110000Z",
  306 |       "SUMMARY:E2E Review Session",
  307 |       "END:VEVENT",
  308 |       "END:VCALENDAR",
  309 |     ].join("\r\n");
  310 |     await page.locator("#ics-text-input").fill(validIcs);
  311 |     await page.locator("#crud-modal-submit").click();
  312 |     await expect(page.locator("#workspace-toast")).toContainText("Parsed 1 event(s)");
  313 |   });
  314 | 
  315 |   test("4. Real-time collaboration across two simultaneous browser pages (Presence, Live Doc, Canvas, Chat)", async ({
  316 |     browser,
  317 |     request,
  318 |   }) => {
  319 |     const code = uniqueCode();
  320 |     createdPrefixes.push(code);
  321 |     await createCourseHierarchyViaApi(request, code);
  322 | 
  323 |     const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  324 |     const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  325 |     const pageA = await contextA.newPage();
  326 |     const pageB = await contextB.newPage();
  327 | 
  328 |     try {
  329 |       await Promise.all([pageA.goto("/"), pageB.goto("/")]);
  330 |       await Promise.all([
  331 |         selectAssignmentInSidebar(pageA, code, `Assignment ${code}`),
  332 |         selectAssignmentInSidebar(pageB, code, `Assignment ${code}`),
  333 |       ]);
  334 | 
  335 |       await expect(pageA.locator("#presence-pill")).toHaveText("2 live", {
  336 |         timeout: 15_000,
  337 |       });
  338 | 
  339 |       // Live Doc sync
  340 |       await pageA.locator("button[data-tab='doc']").click();
  341 |       await pageB.locator("button[data-tab='doc']").click();
  342 |       await pageA
  343 |         .locator("#collab-doc-editor")
> 344 |         .fill(`Synced spec ${code}`);
      |          ^ TimeoutError: locator.fill: Timeout 12000ms exceeded.
  345 |       await expect(pageB.locator("#collab-doc-editor")).toHaveValue(
  346 |         `Synced spec ${code}`,
  347 |         { timeout: 10_000 }
  348 |       );
  349 | 
  350 |       // Team Chat sync + blank message edge case
  351 |       const chatText = `Hello from Page A ${code}`;
  352 |       await pageA.locator("#chat-input").fill("   ");
  353 |       await pageA.locator("#chat-form button[type='submit']").click();
  354 |       await pageA.locator("#chat-input").fill(chatText);
  355 |       await pageA.locator("#chat-form button[type='submit']").click();
  356 |       await expect(pageB.locator("#chat-messages")).toContainText(chatText, {
  357 |         timeout: 10_000,
  358 |       });
  359 | 
  360 |       // Canvas draw & clear
  361 |       await pageA.locator("button[data-tab='canvas']").click();
  362 |       const canvas = pageA.locator("#collab-canvas");
  363 |       await expect(canvas).toBeVisible();
  364 |       const box = await canvas.boundingBox();
  365 |       if (box) {
  366 |         await pageA.mouse.move(box.x + 40, box.y + 40);
  367 |         await pageA.mouse.down();
  368 |         await pageA.mouse.move(box.x + 120, box.y + 90);
  369 |         await pageA.mouse.up();
  370 |       }
  371 |       await pageA.locator("button[data-action='canvas-clear']").click();
  372 |     } finally {
  373 |       await contextA.close();
  374 |       await contextB.close();
  375 |     }
  376 |   });
  377 | 
  378 |   test("5. AI Brief Parsing, Workload Split, Catch-Up Summary & 400 validation edge case", async ({
  379 |     page,
  380 |     request,
  381 |   }) => {
  382 |     const code = uniqueCode();
  383 |     createdPrefixes.push(code);
  384 |     await createCourseHierarchyViaApi(request, code);
  385 | 
  386 |     const badAi = await request.post("/api/ai/parse-brief", { data: {} });
  387 |     expect(badAi.status()).toBe(400);
  388 | 
  389 |     await page.goto("/");
  390 |     await selectAssignmentInSidebar(page, code, `Assignment ${code}`);
  391 | 
  392 |     // Brief & Specs tab
  393 |     await page.locator("button[data-tab='brief']").click();
  394 |     await page
  395 |       .locator("#brief-parser-form textarea[name='briefText']")
  396 |       .fill("Weight: 25%\n- Implement RequestVote\n- Implement AppendEntries\n- Write tests");
  397 |     await page
  398 |       .locator("#brief-parser-form button[type='submit']")
  399 |       .click();
  400 | 
  401 |     await expect(page.locator("#center-workspace-body")).toContainText(
  402 |       "WORKLOAD SPLIT"
  403 |     );
  404 |     await page.locator("button[data-action='rebalance-sprint']").click();
  405 |     await expect(page.locator("#workspace-toast")).toContainText(
  406 |       "Workload re-balanced"
  407 |     );
  408 | 
  409 |     // Catch-Up summary
  410 |     await page.locator("#chat-input").fill("Decided to use 300ms timeout");
  411 |     await page.locator("#chat-form button[type='submit']").click();
  412 |     await page.locator("button[data-action='catch-up']").click();
  413 |     await expect(page.locator("#catch-up-card")).toBeVisible();
  414 |     await expect(page.locator("#catch-up-card")).toContainText("Decisions:");
  415 |     await page.locator("button[data-action='close-catch-up']").click();
  416 |     await expect(page.locator("#catch-up-card")).toBeHidden();
  417 |   });
  418 | 
  419 |   test("6. BYOK Multi-Provider AI settings, zero raw-key leakage, and revoke", async ({
  420 |     page,
  421 |     request,
  422 |   }) => {
  423 |     await page.goto("/");
  424 |     const rawSecret = "sk-e2e-secret-key-99998888";
  425 | 
  426 |     await page.locator("button[data-action='byok-settings']").click();
  427 |     await expect(page.locator("#crud-modal-backdrop")).toBeVisible();
  428 |     await page
  429 |       .locator("#crud-modal-fields select[name='provider']")
  430 |       .selectOption("openai");
  431 |     await page
  432 |       .locator("#crud-modal-fields select[name='storageMode']")
  433 |       .selectOption("server");
  434 |     await page.locator("#byok-key-input").fill(rawSecret);
  435 |     await page.locator("#crud-modal-submit").click();
  436 | 
  437 |     await expect(page.locator("#byok-status-badge")).toHaveText(
  438 |       "BYOK · OpenAI (Encrypted)"
  439 |     );
  440 | 
  441 |     // Verify server never leaks raw key
  442 |     const keysRes = await request.get("/api/byok/keys", {
  443 |       headers: { "X-User-Id": "user-syahmi" },
  444 |     });
```