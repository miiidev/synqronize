# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: synqronize.spec.ts >> Synqronize Live E2E & Edge-Case Suite >> 7. Resource Hub CRUD, filtering, and unsafe javascript: URL rejection
- Location: tests\e2e\synqronize.spec.ts:458:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('#center-workspace-body')
Timeout: 5000ms
- Expected substring  -   1
+ Received string     + 106

- Raft Paper
+
+       
+         
+           Assignment E2E-49477-UTP
+           
+             Export .ics
+             GCal ↗
+           
+         
+         
+           Due Sun, Nov 15, 11:00 PM
+           Weight: 25%
+           IN_PROGRESS
+           ✦ Autopilot Ready
+         
+         
+           Rubric & Tasks
+         
+           Brief & Specs
+         
+           Live Doc
+         
+           Canvas
+         
+           Resources
+         
+       
+       
+         
+         
+           
+             Resource Hub
+             Snippets · Diagrams · Links
+           
+           
+             
+               Type
+               
+                 Code Snippet
+                 Architecture Diagram
+                 External Link
+               
+             
+             
+               Title
+               
+             
+           
+           
+             
+               Language (for Code/Diagram)
+               
+             
+             
+               URL (for Link)
+               
+             
+           
+           
+             Snippet / Diagram Content
+             
+           
+           
+             
+               + Add Resource
+             
+           
+         
+
+         
+           
+             
+               ALL
+             
+               CODE
+             
+               DIAGRAM
+             
+               LINK
+             
+           
+           
+         
+
+         
+           
+                 
+                   
+                     
+                       CODE
+                       Vote Helper
+                       typescript
+                     
+                     
+                       Copy
+                       Delete
+                     
+                   
+                   export const vote = () => true;
+                   
+                 
+               
+         
+       
+       
+     

Call log:
  - Expect "toContainText" locator('#center-workspace-body') with timeout 5000ms
  - waiting for locator('#center-workspace-body')
    14 × locator resolved to <div class="flex-1" id="center-workspace-body">…</div>
       - unexpected value "
      
        
          Assignment E2E-49477-UTP
          
            Export .ics
            GCal ↗
          
        
        
          Due Sun, Nov 15, 11:00 PM
          Weight: 25%
          IN_PROGRESS
          ✦ Autopilot Ready
        
        
          Rubric & Tasks
        
          Brief & Specs
        
          Live Doc
        
          Canvas
        
          Resources
        
      
      
        
        
          
            Resource Hub
            Snippets · Diagrams · Links
          
          
            
              Type
              
                Code Snippet
                Architecture Diagram
                External Link
              
            
            
              Title
              
            
          
          
            
              Language (for Code/Diagram)
              
            
            
              URL (for Link)
              
            
          
          
            Snippet / Diagram Content
            
          
          
            
              + Add Resource
            
          
        

        
          
            
              ALL
            
              CODE
            
              DIAGRAM
            
              LINK
            
          
          
        

        
          
                
                  
                    
                      CODE
                      Vote Helper
                      typescript
                    
                    
                      Copy
                      Delete
                    
                  
                  export const vote = () => true;
                  
                
              
        
      
      
    "

```

```yaml
- heading "Assignment E2E-49477-UTP" [level=1]
- link "Export .ics":
  - /url: /api/calendar/export.ics?assignmentId=cmy44r152000qtj02j2smx6uk
- link "GCal ↗":
  - /url: https://calendar.google.com/calendar/render?action=TEMPLATE&text=E2E-49477-UTP%3A+Assignment+E2E-49477-UTP&dates=20261115T140000Z%2F20261115T150000Z&details=Initial+rubric+notes
- text: "Due Sun, Nov 15, 11:00 PM Weight: 25% IN_PROGRESS ✦ Autopilot Ready"
- button "Rubric & Tasks"
- button "Brief & Specs"
- button "Live Doc"
- button "Canvas"
- button "Resources"
- heading "Resource Hub" [level=2]
- text: Snippets · Diagrams · Links Type
- combobox "Type":
  - option "Code Snippet" [selected]
  - option "Architecture Diagram"
  - option "External Link"
- text: Title
- textbox "Title" [required]:
  - /placeholder: Raft RequestVote RPC / Architecture Mermaid
  - text: Raft Paper
- text: Language (for Code/Diagram)
- textbox "Language (for Code/Diagram)":
  - /placeholder: typescript, mermaid, sql…
- text: URL (for Link)
- textbox "URL (for Link)":
  - /placeholder: https://raft.github.io
  - text: https://raft.github.io
- text: Snippet / Diagram Content
- textbox "Snippet / Diagram Content":
  - /placeholder: Paste code or Mermaid/ASCII diagram…
- button "+ Add Resource"
- button "ALL"
- button "CODE"
- button "DIAGRAM"
- button "LINK"
- searchbox "Filter resources…"
- text: CODE Vote Helper typescript
- button "Copy"
- button "Delete"
- text: export const vote = () => true;
```

# Test source

```ts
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
> 511 |     await expect(page.locator("#center-workspace-body")).toContainText(
      |                                                          ^ Error: expect(locator).toContainText(expected) failed
  512 |       "Raft Paper"
  513 |     );
  514 | 
  515 |     // Filter by CODE
  516 |     await page
  517 |       .locator("button[data-action='resource-filter'][data-kind='CODE']")
  518 |       .click();
  519 |     await expect(page.locator("#center-workspace-body")).toContainText(
  520 |       "Vote Helper"
  521 |     );
  522 |     await expect(page.locator("#center-workspace-body")).not.toContainText(
  523 |       "Raft Paper"
  524 |     );
  525 | 
  526 |     // Delete CODE resource
  527 |     await page.locator("button[data-action='delete-resource']").first().click();
  528 |     await expect(page.locator("#workspace-toast")).toContainText(
  529 |       "Resource deleted"
  530 |     );
  531 |   });
  532 | 
  533 |   test("8. Mobile responsive navigation (390x844) and offline resilience banner", async ({
  534 |     page,
  535 |     context,
  536 |   }) => {
  537 |     await page.setViewportSize({ width: 390, height: 844 });
  538 |     await page.goto("/");
  539 |     await expect(page.locator("#api-health-pill")).toHaveText("API · Live");
  540 | 
  541 |     // Switch mobile panes via bottom bar
  542 |     await page.locator("button[data-mobile-pane='hierarchy']").click();
  543 |     await expect(page.locator("#pane-left")).toBeVisible();
  544 |     await expect(page.locator("#pane-center")).toBeHidden();
  545 | 
  546 |     await page.locator("button[data-mobile-pane='schedule']").click();
  547 |     await expect(page.locator("#pane-right")).toBeVisible();
  548 | 
  549 |     // Simulate offline state
  550 |     await context.setOffline(true);
  551 |     await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  552 |     await expect(page.locator("#offline-banner")).toBeVisible();
  553 |     await expect(page.locator("#api-health-pill")).toHaveText("PWA Offline");
  554 | 
  555 |     await context.setOffline(false);
  556 |   });
  557 | });
  558 | 
```