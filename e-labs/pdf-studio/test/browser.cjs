/* Optional integration suite. Install playwright-core externally and set NODE_PATH. */
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const P = require("../vendor/pdf-lib.min.js");
const fflate = require("../vendor/fflate.min.js");
globalThis.PDFLib = P;
globalThis.fflate = fflate;
require("../premium-core.js");
require("../document-tools.js");
const base = process.env.PDF_STUDIO_TEST_URL || "http://127.0.0.1:8765";
(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-studio-results-"));
  const doc = await P.PDFDocument.create();
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([400 + i * 20, 600]);
    page.drawText(i === 0 ? "SECRET TEXT HERE" : `PAGE ${i + 1}`, {
      x: 30,
      y: 500,
      size: 18,
    });
  }
  const input = path.join(dir, "input.pdf");
  await fs.writeFile(input, await doc.save());
  const formDoc = await P.PDFDocument.create(),
    formPage = formDoc.addPage([400, 600]),
    form = formDoc.getForm();
  const name = form.createTextField("Full name");
  name.addToPage(formPage, { x: 30, y: 450, width: 250, height: 35 });
  const check = form.createCheckBox("Approved");
  check.addToPage(formPage, { x: 30, y: 380, width: 20, height: 20 });
  const dropdown = form.createDropdown("Choice");
  dropdown.addOptions(["One", "Two"]);
  dropdown.addToPage(formPage, { x: 30, y: 320, width: 100, height: 25 });
  const formInput = path.join(dir, "form.pdf");
  await fs.writeFile(formInput, await formDoc.save());
  const browser = await chromium.launch({
    executablePath:
      process.env.PDF_STUDIO_BROWSER ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1100 },
      acceptDownloads: true,
    });
    const errors = [],
      requests = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.error("Browser error:", error.message);
    });
    page.on("console", (message) => {
      if (message.type() === "error")
        console.error("Browser console:", message.text());
    });
    page.on("request", (request) => {
      if (
        !request.url().startsWith(base) &&
        !request.url().startsWith("blob:") &&
        !request.url().startsWith("data:")
      )
        requests.push(request.url());
    });
    await page.goto(base + "/e-labs/pdf-studio/");
    await page.locator("#boot-screen").waitFor({ state: "detached" });
    assert.equal(await page.locator(".tool-card").count(), 12);
    await page.locator("#show-all-tools").click();
    assert.equal(await page.locator(".tool-card").count(), 35);
    const choose = async (name) => {
      await page.locator("#search").fill("");
      await page
        .locator(".tool-card")
        .filter({ has: page.getByRole("heading", { name, exact: true }) })
        .click();
      await page.waitForTimeout(100);
    };
    const upload = async (file) => {
      await page.locator("#file-input").setInputFiles(file);
      await page.waitForFunction(
        () =>
          document.querySelector("#workspace").getAttribute("aria-busy") ===
          "false",
      );
      await page.locator(".page-card").first().waitFor();
    };
    const clear = async () => {
      await page.locator("#clear").click();
      await page.locator("#document-area").waitFor({ state: "hidden" });
    };
    const output = async () => {
      const download = page.waitForEvent("download");
      await page.locator("#run").click();
      const result = await download;
      const destination = path.join(dir, result.suggestedFilename());
      await result.saveAs(destination);
      await page.waitForFunction(
        () =>
          document.querySelector("#workspace").getAttribute("aria-busy") ===
          "false",
      );
      const bytes = new Uint8Array(await fs.readFile(destination));
      assert.ok(bytes.length > 0);
      return bytes;
    };
    const dragOnPage = async (from, to) => {
      const surface = page.locator("#marks");
      await surface.waitFor();
      await surface.evaluate((node) =>
        node.scrollIntoView({ block: "center", behavior: "instant" }),
      );
      const { x, y, width, height } = await surface.boundingBox();
      await page.mouse.move(x + from[0] * width, y + from[1] * height);
      await page.mouse.down();
      await page.mouse.move(x + to[0] * width, y + to[1] * height, {
        steps: 8,
      });
      await page.mouse.up();
    };
    const dragHandle = async (handle, dx, dy) => {
      await handle.scrollIntoViewIfNeeded();
      const { x, y, width, height } = await handle.boundingBox();
      const centerX = x + width / 2;
      const centerY = y + height / 2;
      await page.mouse.move(centerX, centerY);
      await page.mouse.down();
      await page.mouse.move(centerX + dx, centerY + dy, { steps: 5 });
      await page.mouse.up();
    };
    await upload(input);
    await upload(input);
    let result = await P.PDFDocument.load(await output());
    assert.equal(result.getPageCount(), 6);
    console.log("PASS merge");
    await clear();
    await choose("Organize pages");
    await upload(input);
    await page
      .getByRole("button", { name: "Move page right (1)", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Rotate page 90 degrees (1)", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Duplicate page (1)", exact: true })
      .click();
    result = await P.PDFDocument.load(await output());
    assert.equal(result.getPageCount(), 4);
    assert.equal(result.getPage(0).getWidth(), 420);
    assert.equal(result.getPage(0).getRotation().angle, 90);
    await page.locator("#undo-pages").click();
    assert.equal(await page.locator(".page-card").count(), 3);
    console.log("PASS organize and undo");
    await choose("Split PDF");
    let archive = fflate.unzipSync(await output());
    assert.equal(Object.keys(archive).length, 3);
    console.log("PASS split");
    await choose("Compress PDF");
    await page.locator("#compression").selectOption("balanced");
    result = await P.PDFDocument.load(await output());
    assert.equal(result.getPageCount(), 3);
    console.log("PASS compression");
    await clear();
    await choose("Edit & annotate");
    await upload(input);
    await page
      .getByRole("button", { name: "Open page 1 from input.pdf", exact: true })
      .click();
    await page.locator('[data-mode="word-highlight"]').click();
    const words = page.locator("#word-selection [data-word]");
    await words.first().waitFor();
    await words.first().scrollIntoViewIfNeeded();
    const firstWord = await words.first().boundingBox(), lastWord = await words.last().boundingBox();
    await page.mouse.move(firstWord.x + firstWord.width / 2, firstWord.y + firstWord.height / 2);
    await page.mouse.down();
    await page.mouse.move(lastWord.x + lastWord.width / 2, lastWord.y + lastWord.height / 2, {steps: 8});
    await page.mouse.up();
    assert.equal(await page.locator("#marks .mark").count(), 3);
    await page.locator("#undo-mark").click();
    await page.locator('[data-mode="word-underline"]').click();
    await words.first().click();
    assert.equal(await page.locator("#marks svg").count(), 1);
    await page.locator("#undo-mark").click();
    await page.locator('[data-mode="pen"]').click();
    await page.locator("#straight-stroke").click();
    await dragOnPage([0.2, 0.4], [0.5, 0.5]);
    assert.equal(await page.locator("#straight-stroke").getAttribute("aria-pressed"), "false");
    await page.locator('[data-mode="eraser"]').click();
    const drawn = await page.locator("#marks .mark").boundingBox();
    await page.mouse.click(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
    assert.equal(await page.locator("#marks .mark").count(), 0);
    await page.locator("#undo-mark").click();
    assert.equal(await page.locator("#marks .mark").count(), 1);
    await page.locator("#undo-mark").click();
    await page.locator('[data-mode="pen"]').click();
    const device = await page.context().newCDPSession(page);
    const inkPoint = await page.locator(".preview-scroll").evaluate(view => {
      view.scrollIntoView({behavior: "instant", block: "start"});
      view.scrollTop = 0;
      const rect = view.querySelector("#marks").getBoundingClientRect();
      return {x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + 120)};
    });
    const penEvent = (type, x, y, buttons) => device.send("Input.dispatchMouseEvent", {
      type, x, y, buttons, pointerType: "pen", button: type === "mouseMoved" ? "none" : "left", clickCount: 1,
    });
    await penEvent("mousePressed", inkPoint.x, inkPoint.y, 1);
    await penEvent("mouseMoved", inkPoint.x + 40, inkPoint.y + 15, 1);
    await penEvent("mouseReleased", inkPoint.x + 40, inkPoint.y + 15, 0);
    assert.equal(await page.locator("#marks .mark").count(), 1);
    const panPosition = () => page.locator(".preview-scroll").evaluate(view => view.scrollTop + window.scrollY);
    const startPan = await panPosition();
    await device.send("Emulation.setTouchEmulationEnabled", {enabled: true});
    await device.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [inkPoint]});
    await device.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: inkPoint.x, y: inkPoint.y - 50}]});
    await device.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    assert.ok(await panPosition() > startPan);
    assert.equal(await page.locator("#marks .mark").count(), 1);
    await device.send("Emulation.setTouchEmulationEnabled", {enabled: false});
    await device.detach();
    await page.locator("#undo-mark").click();
    await page.locator('[data-mode="text"]').click();
    console.log("PASS word selection, underline, temporary straight stroke and eraser undo");
    await page.locator("#marks").click({ position: { x: 80, y: 200 } });
    const editor = page.locator("#inline-annotation-text");
    await editor.fill("STUDIO NOTE");
    await editor.press("Control+Enter");
    const textMark = page.locator("#marks .mark-text");
    await textMark.waitFor();
    await textMark.dblclick();
    assert.equal(await editor.inputValue(), "STUDIO NOTE");
    await editor.fill("Feedback\n8 / 10");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await editor.waitFor({ state: "detached" });
    await page.locator("#marks").press("F2");
    await editor.fill("Discard this draft");
    await editor.press("Escape");
    assert.match(await textMark.textContent(), /Feedback/);
    assert.equal(await page.locator("#inspector-heading").textContent(), "Selected text");
    const oldFont = await textMark.evaluate(node => node.style.fontSize);
    const fontSize = page.locator("#font-size");
    await fontSize.focus();
    await fontSize.evaluate(input => {
      for (const size of ["22", "26"]) {
        input.value = size;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    assert.notEqual(await textMark.evaluate(node => node.style.fontSize), oldFont);
    await page.getByRole("button", { name: "Undo mark" }).click();
    assert.equal(await textMark.evaluate(node => node.style.fontSize), oldFont);
    const originalLeft = await page
      .locator("#marks .mark")
      .evaluate((node) => node.style.left);
    const note = await page.locator("#marks .mark").boundingBox();
    await page.mouse.move(note.x + 4, note.y + 4);
    await page.mouse.down();
    await page.mouse.move(note.x + 35, note.y + 35, { steps: 5 });
    await page.mouse.up();
    assert.notEqual(
      await page.locator("#marks .mark").evaluate((node) => node.style.left),
      originalLeft,
    );
    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    assert.equal(await page.locator("#marks .mark").count(), 2);
    await page.getByRole("button", { name: "Undo mark" }).click();
    assert.equal(await page.locator("#marks .mark").count(), 1);
    await page.getByRole("button", { name: "Redo mark" }).click();
    assert.equal(await page.locator("#marks .mark").count(), 2);
    await page
      .locator("#page-tools")
      .getByRole("button", { name: "Arrow" })
      .click();
    assert.equal(await page.locator("#mark-kind").inputValue(), "arrow");
    const overlay = await page.locator("#marks").boundingBox();
    await page.mouse.move(overlay.x + 120, overlay.y + 100);
    await page.mouse.down();
    await page.mouse.move(overlay.x + 30, overlay.y + 145, { steps: 5 });
    await page.mouse.up();
    assert.equal(await page.locator("#marks .mark-shape polyline").count(), 2);
    await page.locator("#mark-kind").selectOption("equation");
    await page.locator("#marks").click({ position: { x: 70, y: 175 } });
    await editor.fill("x² + y² = 25");
    await editor.press("Control+Enter");
    await page.locator("#marks .mark").nth(3).waitFor();
    await page.locator("#grading-tools summary").click();
    await page.locator("#new-pin").fill("Check signs");
    await page.getByRole("button", { name: "Pin feedback", exact: true }).click();
    await page.locator("#feedback-pins").getByRole("button", { name: "Check signs" }).click();
    await page.locator("#marks").click({ position: { x: 75, y: 60 } });
    await page.locator("#marks").click({ position: { x: 75, y: 90 } });
    assert.equal(await textMark.filter({ hasText: "Check signs" }).count(), 2);
    await page.locator("#page-reviewed").check();
    await page.locator("#next-edit-page").click();
    await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 2"));
    assert.equal(await page.locator("#page-reviewed").isChecked(), false);
    await page.locator("#marks").click({ position: { x: 60, y: 60 } });
    assert.equal(await textMark.filter({ hasText: "Check signs" }).count(), 1);
    await page.locator("#next-edit-page").click();
    await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 3"));
    await page.locator("#page-reviewed").check();
    assert.equal(await page.locator("#review-count").textContent(), "2 of 3 reviewed");
    await page.locator("#rubric-panel summary").click();
    await page.locator("#rubric-name").fill("Q1");
    await page.getByRole("button", {name: "Add question"}).click();
    const rubricDownload = page.waitForEvent("download");
    await page.locator("#save-rubric").click();
    const rubricFile = path.join(dir, "exam-rubric.json");
    await (await rubricDownload).saveAs(rubricFile);
    const template = JSON.parse(await fs.readFile(rubricFile, "utf8"));
    assert.equal(template.questions[0].max, 5);
    await page.locator("#load-rubric").setInputFiles(rubricFile);
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Rubric loaded"));
    const question = page.locator("#rubric-rows button").first();
    await question.click();
    await page.locator("#marks").click({position: {x: 80, y: 100}});
    await editor.fill("3/5");
    await editor.press("Control+Enter");
    const examScore = page.locator("#exam-score");
    assert.equal(await examScore.textContent(), "3 / 5 points · 0 ungraded");
    await question.click();
    await editor.fill("0");
    await editor.press("Control+Enter");
    assert.equal(await examScore.textContent(), "0 / 5 points · 0 ungraded");
    await page.locator("#selection-actions").getByRole("button", {name: "Delete"}).click();
    assert.equal(await examScore.textContent(), "0 / 5 points · 1 ungraded");
    await page.locator("#undo-mark").click();
    await page.locator("#next-unreviewed").click();
    await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 2"));
    await page.locator("#show-exam-overview").click();
    const overview = page.locator("#exam-overview-dialog");
    assert.equal(await overview.locator(".exam-page").count(), 3);
    await overview.locator(".exam-page").first().locator("summary").click();
    await overview.getByRole("button", {name: "Check signs", exact: true}).first().click();
    await page.waitForFunction(() => document.querySelector("#marks .selected")?.textContent === "Check signs");
    await page.locator("#feedback-pins").getByRole("button", { name: "Check signs" }).click();
    const saveWorkspace = page.waitForEvent("download");
    await page.locator("#save-project").click();
    const workspace = path.join(dir, "graded.pdfstudio");
    await (await saveWorkspace).saveAs(workspace);
    await page.locator("#open-project").setInputFiles(workspace);
    await page.waitForFunction(() =>
      document
        .querySelector("#status")
        .textContent.includes("Workspace restored"),
    );
    await page
      .getByRole("button", { name: "Open page 1 from input.pdf", exact: true })
      .click();
    await page.locator("#marks .mark").nth(3).waitFor();
    assert.equal(await page.locator("#page-reviewed").isChecked(), true);
    assert.equal(await examScore.textContent(), "0 / 5 points · 0 ungraded");
    assert.equal(await page.locator("#review-count").textContent(), "2 of 3 reviewed");
    console.log("PASS rubric templates, score edits, deletion, undo, overview jumps and workspace recovery");
    assert.equal(await page.locator("#feedback-pins").getByRole("button", { name: "Check signs" }).getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#marks .mark-shape polyline").count(), 2);
    const originalOutput = await output();
    const markBounds = () => page.locator("#marks .mark").evaluateAll((marks) =>
      marks.map(({ style }) => [style.left, style.top, style.width, style.height].map(parseFloat)),
    );
    const originalBounds = await markBounds();
    await page.getByRole("button", { name: "Rotate page 90 degrees (1)", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#preview").width > document.querySelector("#preview").height);
    const turnedBounds = await markBounds();
    assert.equal(turnedBounds.length, originalBounds.length);
    for (const [i, [left, top, width, height]] of originalBounds.entries()) {
      const expected = [100 - top - height, left, height, width];
      assert.ok(turnedBounds[i].every((n, j) => Math.abs(n - expected[j]) < 0.01));
    }
    const turnedOutput = await output();
    assert.equal((await P.PDFDocument.load(turnedOutput)).getPage(0).getRotation().angle, 90);
    // Render both exports in source orientation and compare every pixel of the graded page.
    const sameContent = await page.evaluate(async (files) => {
      const pdfjs = await import("/pdfjs/build/pdf.mjs");
      const renders = [];
      for (const data of files) {
        const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
        const pdfPage = await doc.getPage(1);
        const viewport = pdfPage.getViewport({ scale: 1, rotation: 0 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const context = canvas.getContext("2d");
        await pdfPage.render({ viewport, canvasContext: context }).promise;
        renders.push(context.getImageData(0, 0, canvas.width, canvas.height).data);
        await doc.destroy();
      }
      return renders[0].every((value, index) => value === renders[1][index]);
    }, [Array.from(originalOutput), Array.from(turnedOutput)]);
    assert.ok(sameContent, "Rotated PDF kept the text, equation and arrow aligned");
    await page.locator("#undo-pages").click();
    await page.waitForFunction(() => document.querySelector("#preview").height > document.querySelector("#preview").width);
    assert.deepEqual(await markBounds(), originalBounds);
    console.log("PASS annotation, rotation, exported mark alignment and undo");
    await page.locator("#mark-kind").selectOption("text");
    await dragOnPage([0.093, 0.62], [0.49, 0.69]);
    await editor.fill("Explain the units in your final answer.");
    await editor.press("Control+Enter");
    const feedbackBox = page.locator("#marks .mark-text").filter({ hasText: "Explain" });
    const wrapped = await feedbackBox.textContent();
    assert.ok(wrapped.includes("\n"));
    assert.ok(Math.abs(parseFloat(await feedbackBox.evaluate(node => node.style.left)) - 9) < 0.1);
    const wide = parseFloat(await feedbackBox.evaluate(node => node.style.width));
    await dragHandle(feedbackBox.locator('[data-resize="right"]'), -45, 0);
    assert.ok(parseFloat(await feedbackBox.evaluate(node => node.style.width)) < wide - 2);
    await page.locator("#marks").press("Control+z");
    assert.equal(await feedbackBox.textContent(), wrapped);
    const savedBox = page.waitForEvent("download");
    await page.locator("#save-project").click();
    const boxProject = path.join(dir, "text-box.pdfstudio");
    await (await savedBox).saveAs(boxProject);
    await page.locator("#open-project").setInputFiles(boxProject);
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Workspace restored"));
    await page.getByRole("button", { name: "Open page 1 from input.pdf", exact: true }).click();
    assert.equal(await feedbackBox.textContent(), wrapped);
    const boxExport = await output();
    const extractedLines = await page.evaluate(async bytes => {
      const pdfjs = await import("/pdfjs/build/pdf.mjs");
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
      try {
        return (await (await doc.getPage(1)).getTextContent()).items.map(item => item.str);
      } finally {
        await doc.destroy();
      }
    }, Array.from(boxExport));
    for (const line of wrapped.split("\n")) assert.ok(extractedLines.includes(line), line);
    console.log("PASS drag-sized text boxes, margin alignment, resizing undo, workspace and PDF wrapping");
    await choose("Sign PDF");
    await page.locator("#signature").scrollIntoViewIfNeeded();
    const sig = await page.locator("#signature").boundingBox();
    await page.mouse.move(sig.x + 20, sig.y + 30);
    await page.mouse.down();
    await page.mouse.move(sig.x + 100, sig.y + 70, { steps: 8 });
    await page.mouse.up();
    await page
      .getByRole("button", { name: "Open page 1 from input.pdf", exact: true })
      .click();
    await page.locator("#marks").click({ position: { x: 100, y: 300 } });
    assert.match(await page.locator("#status").textContent(), /Mark added/);
    await page.locator("#mark-kind").selectOption("select");
    const signature = page
      .locator("#marks .mark")
      .filter({ has: page.locator("img") });
    await signature.click();
    await page.locator("#signature-width").fill("20");
    await page.getByRole("button", { name: "Apply changes" }).click();
    assert.equal(await signature.evaluate((node) => node.style.width), "20%");
    const ratio = await signature.evaluate(
      (node) => node.offsetWidth / node.offsetHeight,
    );
    await dragHandle(signature.locator(".resize-grip"), 28, 9);
    assert.ok(
      parseFloat(await signature.evaluate((node) => node.style.width)) > 20,
    );
    assert.ok(
      Math.abs(
        (await signature.evaluate(
          (node) => node.offsetWidth / node.offsetHeight,
        )) - ratio,
      ) < 0.4,
    );
    await output();
    await page.locator("#mark-kind").selectOption("place");
    console.log("PASS signature placement and resizing");
    await page.locator("#signature-text").fill("Jane Example");
    const markCount = await page.locator(".mark").count();
    await page.locator("#marks").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(".mark").count(), markCount + 1);
    await output();
    console.log("PASS typed signature and keyboard annotation placement");
    for (const name of [
      "Watermark PDF",
      "Page numbers",
      "Crop pages",
      "Flatten PDF",
    ]) {
      await choose(name);
      result = await P.PDFDocument.load(await output());
      assert.equal(result.getPageCount(), 3);
      if (name === "Crop pages") {
        assert.equal(result.getPage(0).getCropBox().width, 360);
        await page
          .getByRole("button", {
            name: "Open page 1 from input.pdf",
            exact: true,
          })
          .click();
        await page.locator(".crop-guide").waitFor();
        await dragOnPage([0.25, 0.25], [0.75, 0.75]);
        assert.ok(
          Math.abs(
            Number(await page.locator("#crop-left").inputValue()) - 100,
          ) < 2,
        );
        result = await P.PDFDocument.load(await output());
        assert.ok(Math.abs(result.getPage(0).getCropBox().width - 200) < 2);
        await dragHandle(
          page.locator('.crop-guide [data-resize="end"]'),
          30,
          15,
        );
        assert.ok(Number(await page.locator("#crop-right").inputValue()) < 95);
        await page.locator("#crop-scope").selectOption("page");
        await page.locator("#crop-left").fill("30");
        await page.locator("#next-edit-page").click();
        await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 2"));
        assert.equal(await page.locator("#crop-left").inputValue(), "0");
        await page.locator("#crop-top").fill("15");
        result = await P.PDFDocument.load(await output());
        assert.equal(result.getPage(0).getCropBox().width, 370);
        assert.equal(result.getPage(1).getCropBox().height, 585);
        assert.equal(result.getPage(2).getCropBox().height, 600);
        await page.setViewportSize({ width: 390, height: 844 });
        const firstCard = page.locator(".page-card").first();
        assert.ok((await firstCard.locator(".page-rotate").boundingBox()).height >= 44);
        assert.equal(await firstCard.locator(".page-secondary").first().isVisible(), false);
        await firstCard.locator(".page-actions-toggle").click();
        assert.equal(await firstCard.locator(".page-secondary").first().isVisible(), true);
        assert.ok((await page.locator('.crop-guide [data-resize="end"]').boundingBox()).width >= 44);
        await page.setViewportSize({ width: 1440, height: 1100 });
      }
      console.log("PASS " + name);
    }
    await choose("PDF to images");
    archive = fflate.unzipSync(await output());
    assert.equal(Object.keys(archive).length, 3);
    const pngPath = path.join(dir, "page.png");
    await fs.writeFile(pngPath, Object.values(archive)[0]);
    console.log("PASS PDF to images");
    await choose("PDF to Word");
    archive = fflate.unzipSync(await output());
    assert.match(
      new TextDecoder().decode(archive["word/document.xml"]),
      /SECRET TEXT HERE/,
    );
    const docxPath = path.join(dir, "export.docx");
    await fs.writeFile(docxPath, fflate.zipSync(archive));
    console.log("PASS PDF to DOCX");
    await choose("Extract text");
    assert.match(new TextDecoder().decode(await output()), /SECRET TEXT HERE/);
    console.log("PASS text extraction");
    await clear();
    await choose("Images to PDF");
    await upload(pngPath);
    result = await P.PDFDocument.load(await output());
    assert.equal(result.getPageCount(), 1);
    console.log("PASS images to PDF");
    await clear();
    await choose("Word & text to PDF");
    await upload(docxPath);
    result = await P.PDFDocument.load(await output());
    assert.ok(result.getPageCount() >= 1);
    console.log("PASS DOCX to PDF");
    await clear();
    await choose("Document details");
    await upload(input);
    await page.locator("#meta-title").fill("Studio test");
    result = await P.PDFDocument.load(await output());
    assert.equal(result.getTitle(), "Studio test");
    console.log("PASS metadata");
    await clear();
    await choose("Fill PDF forms");
    await upload(formInput);
    await page.locator('[data-form-name="Full name"]').fill("Jane Example");
    await page.locator('[data-form-name="Approved"]').check();
    await page.locator('[data-form-name="Choice"]').selectOption("Two");
    await page.locator("#flatten-form").uncheck();
    result = await P.PDFDocument.load(await output());
    assert.equal(
      result.getForm().getTextField("Full name").getText(),
      "Jane Example",
    );
    assert.equal(result.getForm().getCheckBox("Approved").isChecked(), true);
    console.log("PASS form filling");
    await clear();
    await choose("Redact PDF");
    await upload(input);
    await page
      .getByRole("button", { name: "Open page 1 from input.pdf", exact: true })
      .click();
    await dragOnPage([0.05, 0.08], [0.9, 0.32]);
    assert.equal(await page.locator("#marks .mark").count(), 1);
    await page.locator("#mark-kind").selectOption("select");
    await page.locator("#marks .mark").click();
    const areaHeight = Number(
      await page.locator("#redact-height").inputValue(),
    );
    await dragHandle(page.locator("#marks .resize-grip"), -8, 20);
    assert.ok(
      Number(await page.locator("#redact-height").inputValue()) > areaHeight,
    );
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    assert.equal(await page.locator("#marks .mark").count(), 0);
    await page.locator("#marks").press("Control+z");
    assert.equal(await page.locator("#marks .mark").count(), 1);
    assert.equal(await page.locator("#redaction-count").textContent(), "1 region on 1 selected page");
    await page.locator("#next-edit-page").click();
    await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 2"));
    await page.locator("#mark-kind").selectOption("redact");
    await dragOnPage([0.2, 0.2], [0.6, 0.4]);
    assert.equal(await page.locator("#redaction-count").textContent(), "2 regions on 2 selected pages");
    await page.locator("#redaction-pages").selectOption({ index: 0 });
    await page.getByRole("button", { name: "Open marked page" }).click();
    await page.waitForFunction(() => document.querySelector("#editor-label").textContent.startsWith("Page 1"));
    await page.getByRole("button", { name: "Rotate page 90 degrees (1)", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#preview").width > document.querySelector("#preview").height);
    const redacted = await output();
    result = await P.PDFDocument.load(redacted);
    assert.equal(result.getPageCount(), 3);
    // Independent PDF.js text extraction confirms original text objects were removed.
    const redactionCheck = await page.evaluate(async (bytes) => {
      const pdfjs = await import("/pdfjs/build/pdf.mjs");
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) })
        .promise;
      let text = "";
      for (let i = 1; i <= doc.numPages; i++)
        text += (await (await doc.getPage(i)).getTextContent()).items
          .map((item) => item.str || "")
          .join("");
      const first = await doc.getPage(1);
      const viewport = first.getViewport({ scale: 1 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const context = canvas.getContext("2d");
      await first.render({ viewport, canvasContext: context }).promise;
      const redAt = (x, y) => context.getImageData(x * canvas.width, y * canvas.height, 1, 1).data[0];
      // The original horizontal band becomes a vertical band on the right.
      const result = { text, inside: redAt(0.8, 0.5), outside: redAt(0.4, 0.2) };
      await doc.destroy();
      return result;
    }, Array.from(redacted));
    assert.equal(redactionCheck.text, "");
    assert.ok(redactionCheck.inside < 10 && redactionCheck.outside > 245);
    console.log("PASS rotated redaction covers the original region and removes text");
    await page.locator("#search").fill("zzzz");
    assert.equal(await page.locator(".tool-card").count(), 0);
    await page.locator("#no-tools").waitFor({ state: "visible" });
    await page.locator("#search").fill("");
    await clear();
    await page.locator("#load-example").click();
    await page.waitForFunction(
      () => document.querySelectorAll(".page-card").length === 3,
    );
    console.log("PASS example document and tool search");
    await page.screenshot({
      path: path.join(dir, "desktop.png"),
      fullPage: true,
    });
    await page.locator("#theme").click();
    await page.screenshot({ path: path.join(dir, "dark.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: path.join(dir, "mobile.png"),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      "Mobile layout overflows",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await page
        .locator(".tool-card")
        .first()
        .evaluate((node) => getComputedStyle(node).animationName),
      "none",
    );
    assert.deepEqual(
      requests,
      [],
      "PDF Studio must not contact external services",
    );
    console.log("PASS document processing makes no external requests");
    await clear();
    await choose("Merge PDF");
    const invalid = path.join(dir, "invalid.pdf");
    await fs.writeFile(invalid, "not a PDF");
    await page.locator("#file-input").setInputFiles(invalid);
    await page.waitForFunction(
      () =>
        document.querySelector("#workspace").getAttribute("aria-busy") ===
        "false",
    );
    assert.equal(await page.locator("#status").getAttribute("class"), "error");
    assert.equal(await page.locator("#run").isDisabled(), true);
    console.log("PASS invalid-file guidance and recovery");
    await upload(input);
    await page.locator("#page-ranges").fill("0-99");
    await page.locator("#output-name").click();
    assert.match(await page.locator("#status").textContent(), /between/);
    await page.locator("#page-ranges").fill("1-2");
    await page.locator("#output-name").click();
    assert.match(
      await page.locator("#selection-summary").textContent(),
      /2 of 3/,
    );
    await page
      .getByRole("checkbox", { name: "Include page 3", exact: true })
      .check();
    assert.equal(await page.locator("#page-ranges").inputValue(), "");
    assert.match(
      await page.locator("#selection-summary").textContent(),
      /3 of 3/,
    );
    console.log("PASS range validation and manual selection");
    await clear();
    const jpegBytes = new Uint8Array(
      await page.evaluate(async () => {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 12;
        const context = canvas.getContext("2d");
        context.fillStyle = "#3a6";
        context.fillRect(0, 0, 24, 12);
        context.fillStyle = "#c33";
        context.fillRect(6, 3, 8, 6);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      }),
    );
    const book = await P.PDFDocument.create();
    for (let i = 0; i < 5; i++)
      book.addPage([300, 400]).drawText(`CHAPTER PAGE ${i + 1}`, { x: 20, y: 300, size: 14 });
    PDFStudioPremium.addBookmarks(book, "2 | Intro\n4 | Results");
    book.setAuthor("Secret Author");
    await book.attach(Buffer.from("hello attachment"), "notes.txt", { mimeType: "text/plain" });
    book.getPage(0).drawImage(await book.embedJpg(jpegBytes), { x: 20, y: 20, width: 48, height: 24 });
    const bookFile = path.join(dir, "book.pdf");
    await fs.writeFile(bookFile, await book.save());
    const pageCounts = async (archive) =>
      Promise.all(Object.values(archive).map(async (bytes) => (await P.PDFDocument.load(bytes)).getPageCount()));
    await choose("Split PDF");
    await upload(bookFile);
    await page.locator("#split-mode").selectOption("ranges");
    assert.equal(await page.locator("#group-size").isVisible(), false);
    await page.locator("#split-ranges").fill("1-9");
    assert.equal(await page.locator("#split-ranges").getAttribute("aria-invalid"), "true");
    assert.match(await page.locator("#split-ranges + small").textContent(), /1 to 5/);
    await page.locator("#split-ranges").fill("1-2, 4-");
    assert.equal(await page.locator("#split-ranges + small").textContent(), "2 PDFs");
    archive = fflate.unzipSync(await output());
    assert.deepEqual(Object.keys(archive), ["pages-001-002.pdf", "pages-004-005.pdf"]);
    assert.deepEqual(await pageCounts(archive), [2, 2]);
    await page.locator("#split-mode").selectOption("bookmarks");
    assert.equal(await page.locator("#split-sections").textContent(), "3 sections");
    archive = fflate.unzipSync(await output());
    assert.deepEqual(Object.keys(archive), ["01-front matter.pdf", "02-Intro.pdf", "03-Results.pdf"]);
    assert.deepEqual(await pageCounts(archive), [1, 2, 2]);
    console.log("PASS split by custom ranges and top-level bookmarks");
    await choose("Remove hidden data");
    await page.locator("#hidden-data .inventory-list").waitFor();
    assert.match(await page.locator("#hidden-data").innerText(), /Document information entries/);
    assert.match(await page.locator("#hidden-data").innerText(), /Embedded files/);
    const cleaned = await output();
    const cleanDoc = await P.PDFDocument.load(cleaned, { updateMetadata: false });
    assert.equal(cleanDoc.getPageCount(), 5);
    assert.equal(cleanDoc.context.trailerInfo.Info, undefined);
    assert.equal(cleanDoc.catalog.has(P.PDFName.of("Names")), false);
    assert.equal(cleanDoc.catalog.has(P.PDFName.of("Outlines")), true);
    assert.equal(PDFStudioTools.listAttachments(cleanDoc).length, 0);
    assert.match(await page.locator("#analysis-panel").innerText(), /Embedded files: 1/);
    console.log("PASS hidden data removed with pages and bookmarks kept");
    await choose("Attachments");
    await page.getByRole("button", { name: "Download notes.txt" }).waitFor();
    archive = fflate.unzipSync(await output());
    assert.equal(Buffer.from(archive["notes.txt"]).toString(), "hello attachment");
    await page.locator("#attach-mode").selectOption("attach");
    assert.equal((await page.locator("#run").innerText()).trim(), "Attach files");
    await page.locator("#attach-files").setInputFiles({ name: "data.csv", mimeType: "text/csv", buffer: Buffer.from("a,b\n1,2\n") });
    await page.getByRole("button", { name: "Remove data.csv" }).waitFor();
    const withFiles = await P.PDFDocument.load(await output());
    const attachedNames = PDFStudioTools.listAttachments(withFiles).map((item) => item.name);
    assert.deepEqual(attachedNames, ["notes.txt", "data.csv"]);
    assert.equal(Buffer.from(PDFStudioTools.attachmentBytes(PDFStudioTools.listAttachments(withFiles)[1])).toString(), "a,b\n1,2\n");
    console.log("PASS attachments listed, extracted and added");
    await choose("Extract images");
    assert.match(await page.locator("#image-inventory").innerText(), /Images\s+1/);
    archive = fflate.unzipSync(await output());
    assert.deepEqual(Object.keys(archive), ["page-001-01.jpg"]);
    assert.deepEqual(Buffer.from(archive["page-001-01.jpg"]), Buffer.from(jpegBytes));
    assert.match(await page.locator("#analysis-panel").innerText(), /24 × 12 · JPEG/);
    console.log("PASS embedded JPEG extracted byte for byte");
    await choose("Organize pages");
    await page.getByRole("checkbox", { name: "Include page 5", exact: true }).uncheck();
    await page.locator("#blank-page").click();
    await page.waitForFunction(() => document.querySelectorAll(".page-card").length === 6);
    assert.match(await page.locator("#status").textContent(), /page 5/);
    result = await P.PDFDocument.load(await output());
    assert.equal(result.getPageCount(), 5);
    assert.deepEqual([result.getPage(4).getWidth(), result.getPage(4).getHeight()], [300, 400]);
    assert.equal(result.getPage(4).node.Contents(), undefined, "inserted page is blank");
    await page.locator("#undo-pages").click();
    await page.waitForFunction(() => document.querySelectorAll(".page-card").length === 5);
    console.log("PASS blank page inserted after the selection and undone");
    await page.locator("#output-name").focus();
    await page.keyboard.press("Control+k");
    assert.equal(await page.evaluate(() => document.activeElement.id), "search");
    await page.keyboard.type("hidden");
    assert.equal(await page.locator(".tool-card h3").first().textContent(), "Remove hidden data");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    assert.notEqual(await page.evaluate(() => document.activeElement.textContent), "Remove hidden data");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Remove hidden data");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("#workspace-title").textContent === "Remove hidden data");
    await page.locator("#search").fill("");
    console.log("PASS Ctrl+K search ranks names first and arrows open tools");
    await page.goto(base + "/E-Labs.html");
    await page
      .locator('a.launch-btn[href="e-labs/pdf-studio/index.html"]')
      .waitFor();
    console.log(
      "PASS responsive layout, reduced motion, and E-Labs integration",
    );
    assert.deepEqual(errors, []);
    console.log("PASS no browser runtime errors");
    console.log("Artifacts: " + dir);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
