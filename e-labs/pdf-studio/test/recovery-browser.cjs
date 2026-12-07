const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const url =
  (process.env.PDF_STUDIO_TEST_URL || "http://127.0.0.1:8765") +
  "/e-labs/pdf-studio/";

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.PDF_STUDIO_BROWSER ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1320, height: 960 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    page.on("pageerror", (error) => console.error(error.message));
    await page.goto(url);
    await page.locator("#boot-screen").waitFor({ state: "detached" });
    await page
      .getByRole("heading", { name: "Edit & annotate", exact: true })
      .click();
    await page.locator("#load-example").click();
    await page.locator(".page-preview").nth(1).click();
    await page.locator("#zoom-in").click();
    await page.locator("#page-reviewed").check();
    assert.equal(await page.locator("#draft-enabled").isChecked(), false);
    assert.equal(await page.locator("#draft-delete").isHidden(), true);
    await page.locator("#draft-enabled").check();
    await page.locator("#marks").click({ position: { x: 120, y: 130 } });
    await page.locator("#inline-annotation-text").fill("Show your units");
    await page.waitForFunction(() =>
      document
        .querySelector("#draft-status")
        .textContent.startsWith("Saved on"),
    );
    await page.reload();
    await page.locator("#draft-restore").click();
    await page.waitForFunction(
      () => document.querySelector("#draft-enabled").checked,
    );
    assert.equal(
      await page.locator("#workspace-title").textContent(),
      "Edit & annotate",
    );
    assert.match(await page.locator("#editor-label").textContent(), /Page 2/);
    assert.equal(await page.locator("#zoom-level").textContent(), "125%");
    assert.equal(await page.locator("#page-reviewed").isChecked(), true);
    assert.equal(
      await page.locator("#inline-annotation-text").inputValue(),
      "Show your units",
    );
    await page.locator("#inline-annotation-text").press("Control+Enter");
    await page.waitForFunction(() =>
      document
        .querySelector("#draft-status")
        .textContent.startsWith("Saved on"),
    );
    await page.reload();
    await page.locator("#draft-restore").click();
    await page.waitForFunction(
      () => document.querySelector("#draft-enabled").checked,
    );
    assert.equal(await page.locator("#inline-annotation-text").count(), 0);
    assert.match(await page.locator("#marks").textContent(), /Show your units/);
    await page.locator("#draft-enabled").uncheck();
    await page.locator("#draft-enabled").check();
    await page.waitForFunction(() =>
      document
        .querySelector("#draft-status")
        .textContent.startsWith("Saved on"),
    );
    const second = await page.context().newPage();
    await second.goto(url);
    await second.locator("#draft-restore").click();
    await second.waitForFunction(
      () => document.querySelector("#draft-enabled").checked,
    );
    await page.locator("#output-name").fill("graded-exam");
    await page.waitForFunction(() =>
      document
        .querySelector("#draft-status")
        .textContent.startsWith("Saved on"),
    );
    await second.locator("#output-name").fill("stale-copy");
    await second.getByText(/draft changed in another tab/).waitFor();
    assert.equal(await second.locator("#draft-enabled").isChecked(), false);
    await second.close();
    await page.locator("#draft-delete").click();
    await page.getByText("Draft deleted from this device.").waitFor();
    assert.equal(await page.locator(".page-card").count(), 3);
    await page.reload();
    await page.locator("#boot-screen").waitFor({ state: "detached" });
    assert.equal(await page.locator("#draft-enabled").isChecked(), false);
    assert.equal(await page.locator("#draft-restore").isHidden(), true);
    console.log(
      "PASS opt-in IndexedDB recovery, working comments, completed marks, page review, tool, page, zoom and deletion",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
