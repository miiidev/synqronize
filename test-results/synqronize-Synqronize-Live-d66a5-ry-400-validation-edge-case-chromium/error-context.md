# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: synqronize.spec.ts >> Synqronize Live E2E & Edge-Case Suite >> 5. AI Brief Parsing, Workload Split, Catch-Up Summary & 400 validation edge case
- Location: tests\e2e\synqronize.spec.ts:378:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('#catch-up-card')
Timeout: 5000ms
- Expected substring  - 1
+ Received string     + 9

- Decisions:
+
+             
+               ✦ Assignment E2E-11251-VZ1: 0 message(s), 0 decision(s), 0 action item(s)
+               ✕
+             
+             
+             
+             
+           

Call log:
  - Expect "toContainText" locator('#catch-up-card') with timeout 5000ms
  - waiting for locator('#catch-up-card')
    14 × locator resolved to <div id="catch-up-card" class="border-b border-[#ddd6fe] bg-[#f5f3ff] p-2.5 text-[11px] text-[#0f172a]">…</div>
       - unexpected value "
            
              ✦ Assignment E2E-11251-VZ1: 0 message(s), 0 decision(s), 0 action item(s)
              ✕
            
            
            
            
          "

```

```yaml
- text: "✦ Assignment E2E-11251-VZ1: 0 message(s), 0 decision(s), 0 action item(s)"
- button "✕"
```

# Test source

```ts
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
  344 |         .fill(`Synced spec ${code}`);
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
> 414 |     await expect(page.locator("#catch-up-card")).toContainText("Decisions:");
      |                                                  ^ Error: expect(locator).toContainText(expected) failed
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
  445 |     expect(keysRes.status()).toBe(200);
  446 |     const keysText = await keysRes.text();
  447 |     expect(keysText).not.toContain(rawSecret);
  448 |     expect(keysText).toContain("••••8888");
  449 | 
  450 |     // Revoke key
  451 |     await page.locator("button[data-action='byok-settings']").click();
  452 |     await page.locator("button[data-action='byok-revoke']").click();
  453 |     await expect(page.locator("#byok-status-badge")).toHaveText(
  454 |       "Autopilot · Default"
  455 |     );
  456 |   });
  457 | 
  458 |   test("7. Resource Hub CRUD, filtering, and unsafe javascript: URL rejection", async ({
  459 |     page,
  460 |     request,
  461 |   }) => {
  462 |     const code = uniqueCode();
  463 |     createdPrefixes.push(code);
  464 |     const { assignmentId } = await createCourseHierarchyViaApi(request, code);
  465 | 
  466 |     const unsafeRes = await request.post(
  467 |       `/api/assignments/${assignmentId}/resources`,
  468 |       {
  469 |         data: { kind: "LINK", title: "Bad", url: "javascript:alert(1)" },
  470 |       }
  471 |     );
  472 |     expect(unsafeRes.status()).toBe(400);
  473 | 
  474 |     await page.goto("/");
  475 |     await selectAssignmentInSidebar(page, code, `Assignment ${code}`);
  476 |     await page.locator("button[data-tab='resources']").click();
  477 | 
  478 |     // Add CODE resource
  479 |     await page
  480 |       .locator("#resource-create-form select[name='kind']")
  481 |       .selectOption("CODE");
  482 |     await page
  483 |       .locator("#resource-create-form input[name='title']")
  484 |       .fill("Vote Helper");
  485 |     await page
  486 |       .locator("#resource-create-form input[name='language']")
  487 |       .fill("typescript");
  488 |     await page
  489 |       .locator("#resource-create-form textarea[name='content']")
  490 |       .fill("export const vote = () => true;");
  491 |     await page
  492 |       .locator("#resource-create-form button[type='submit']")
  493 |       .click();
  494 |     await expect(page.locator("#center-workspace-body")).toContainText(
  495 |       "Vote Helper"
  496 |     );
  497 | 
  498 |     // Add LINK resource
  499 |     await page
  500 |       .locator("#resource-create-form select[name='kind']")
  501 |       .selectOption("LINK");
  502 |     await page
  503 |       .locator("#resource-create-form input[name='title']")
  504 |       .fill("Raft Paper");
  505 |     await page
  506 |       .locator("#resource-create-form input[name='url']")
  507 |       .fill("https://raft.github.io");
  508 |     await page
  509 |       .locator("#resource-create-form button[type='submit']")
  510 |       .click();
  511 |     await expect(page.locator("#center-workspace-body")).toContainText(
  512 |       "Raft Paper"
  513 |     );
  514 | 
```