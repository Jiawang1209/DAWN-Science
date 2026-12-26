// This optional check reuses the desktop project's Playwright installation.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { preview } from "./preview.mjs";

const root = resolve(import.meta.dirname, "../dist");
const pages = readdirSync(root, { recursive: true }).filter((file) => file.endsWith(".html"));
const browser = await chromium.launch({ headless: true });
const { server, url } = await preview();
const errors = [];
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (!response.ok() && response.status() !== 302) errors.push(response.url() + " " + response.status());
  });
  await page.route("**/*", (route) => {
    const req = route.request().url();
    if (req.startsWith("file:") || req.startsWith(url)) return route.continue();
    errors.push("Unexpected network request " + req);
    return route.abort();
  });
  assert.equal((await fetch(url + "..%2Fpackage.json")).status, 404);
  assert.equal((await fetch(url + "assets/missing.png")).status, 404);
  for (const width of [1440, 1180, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of pages) {
      await page.goto(url + name);
      const info = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        broken: [...document.querySelectorAll("img[src]")]
          .filter((img) => !img.naturalWidth)
          .map((img) => img.src),
        navOverflow:
          document.querySelector(".bar").scrollWidth > document.querySelector(".bar").clientWidth + 1,
      }));
      assert.deepEqual(info, { overflow: 0, broken: [], navOverflow: false }, name + " at " + width);
    }
    console.log(pages.length + " pages at " + width + "px");
  }
  for (const base of [url, pathToFileURL(root + "/").href]) {
    const mobile = base.startsWith("file:");
    await page.setViewportSize({ width: mobile ? 390 : 1366, height: 844 });
    await page.goto(base + "index.html");
    for (const tab of await page.locator("[data-image]").all()) {
      await tab.click();
      const image = await tab.getAttribute("data-image");
      const shot = tab.locator("xpath=ancestor::figure").locator("img");
      await shot.evaluate((img) => img.decode());
      assert.equal(await shot.getAttribute("src"), "assets/" + image + ".png");
      assert.equal(await tab.getAttribute("aria-pressed"), "true");
    }
    await page.locator("#team .zoom").click();
    assert.ok(await page.locator("#viewer").isVisible());
    await page.locator("#viewer img").click();
    assert.ok(await page.locator("#viewer.full").isVisible());
    await page.keyboard.press("Escape");
    await page.locator('[data-denominator="all"]').click();
    assert.deepEqual(await page.locator(".series strong").allTextContents(), ["10", "16.8"]);
    await page.locator('[data-denominator="valid"]').click();
    assert.deepEqual(await page.locator(".series strong").allTextContents(), ["15", "21"]);
    for (const [i, format] of [".dmg", ".exe", ".deb"].entries()) {
      await page.locator(`[data-os="${i}"]`).click();
      assert.ok((await page.locator("[data-system]:visible").innerText()).includes(format));
    }
    const save = page.waitForEvent("download");
    await page.locator("#example a[download]").click();
    const file = await save;
    assert.equal(file.suggestedFilename(), "biomass.zip");
    assert.equal(await file.failure(), null);
    if (mobile) {
      await page.locator(".menu").click();
      await page.locator("#primary").getByText("使用手册").click();
      await page.locator(".chapters").click();
      await page.locator("#chapters a[href='team.html']").click();
      await page.waitForLoadState("load");
      assert.ok(page.url().endsWith("guide/team.html"));
    }
    await page.keyboard.press("/");
    await page.locator("#finder").waitFor({ state: "visible" });
    const input = page.locator("#finder input");
    await input.fill("<unknown>");
    assert.equal(await page.locator("#hits a").count(), 0);
    await input.fill("返工上限");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForURL(/guide\/team\.html#section-\d+$/);
    assert.equal(await page.locator("#finder").isVisible(), false);
    await page.locator("#search").click();
    await input.fill("独立复算");
    await page.locator("#hits a").filter({ hasText: "样地分析实例" }).first().click();
    await page.waitForURL(/guide\/biomass\.html#section-\d+$/);
    // Exercise both paths without writing to the operator's clipboard.
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
        configurable: true,
      }),
    );
    await page.locator("pre button").first().click();
    assert.equal(
      await page.evaluate(() => window.copied),
      (await page.locator("pre code").first().textContent()).trimEnd(),
    );
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
    await page.locator("pre button").first().click();
    assert.ok((await page.evaluate(() => window.getSelection().toString())).includes("plots-a.csv"));
    await page.locator(".article .arrows a").last().click();
    assert.ok(page.url().endsWith("guide/ide.html"));
    console.log(mobile ? "Offline mobile navigation passed" : "Project Pages navigation passed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
