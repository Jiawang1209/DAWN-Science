// This optional check reuses the desktop project's Playwright installation.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { preview } from "./preview.mjs";

const root = resolve(import.meta.dirname, "../dist");
const pages = readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith(".html"))
  .map((file) => file.replaceAll("\\", "/"));
const browser = await chromium.launch({ headless: true });
const { server, url } = await preview();
const errors = [];
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  // Test copying without writing to the operator's clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => { window.copied = text; } },
      configurable: true,
    });
  });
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
  for (const name of ["reading-list.bib", "figure1.py"]) {
    const file = "examples/biomass/" + name;
    const response = await fetch(url + file);
    assert.equal(response.status, 200, name);
    assert.equal(await response.text(), readFileSync(resolve(root, file), "utf8"), name);
  }
  for (const width of [1440, 1261, 1180, 1031, 1024, 768, 390, 320]) {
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
      if (name === "guide/network.html") {
        const sizes = await page.locator("article td img").evaluateAll((imgs) => imgs.map((i) => i.width));
        assert.equal(sizes.length, 2);
        assert.ok(Math.abs(sizes[0] - sizes[1]) <= 1, "Compare layouts at the same scale");
      }
    }
    console.log(pages.length + " pages at " + width + "px");
  }
  for (const base of [url, pathToFileURL(root + "/").href]) {
    const mobile = base.startsWith("file:");
    await page.setViewportSize({ width: mobile ? 390 : 1366, height: 844 });
    await page.goto(base + "index.html");
    async function download(link, id) {
      const save = page.waitForEvent("download");
      await link.click();
      const file = await save;
      assert.equal(file.suggestedFilename(), id + ".zip");
      assert.equal(await file.failure(), null);
    }
    for (const tab of await page.locator("[data-image]").all()) {
      await tab.click();
      const image = await tab.getAttribute("data-image");
      const shot = tab.locator("xpath=ancestor::figure").locator("img");
      await shot.evaluate((img) => img.decode());
      assert.equal(await shot.getAttribute("src"), "assets/" + image + ".png");
      assert.equal(await tab.getAttribute("aria-pressed"), "true");
    }
    await page.locator('.hero [data-image="literature"]').click();
    await page.locator(".hero figcaption a:visible").click();
    await verifyTutorial("literature", "library", "biomass");
    const papers = page.locator("#literature");
    const steps = ["library", "literature-methods", "literature-revision", "literature-project"];
    assert.deepEqual(await papers.locator("[data-image]").evaluateAll((tabs) => tabs.map((t) => t.dataset.image)), steps);
    for (const image of steps) {
      const tab = papers.locator(`[data-image="${image}"]`);
      await tab.click();
      assert.equal(await papers.locator("[aria-pressed=true]").getAttribute("data-image"), image);
      assert.equal(await papers.locator("[data-note]").textContent(), await tab.getAttribute("data-caption"));
      await papers.locator(".zoom").click();
      assert.equal(await page.locator("#viewer img").getAttribute("src"), base + `assets/${image}.png`);
      await page.keyboard.press("Escape");
    }
    await download(papers.locator("a[download]"), "biomass");
    for (const [image, id] of [["r-network", "network"], ["python-ml", "iris"]]) {
      await page.locator(`[data-image="${image}"]`).click();
      const tutorial = page.locator(".hero figcaption a:visible");
      assert.equal(await tutorial.getAttribute("href"), `guide/${id}.html`);
      await page.locator(".hero .zoom").click();
      assert.equal(await page.locator("#viewer img").getAttribute("src"), base + `assets/${image}.png`);
      await page.keyboard.press("Escape");
      await tutorial.click();
      await verifyTutorial(id, image);
    }
    for (const [image, id, script] of [["r-fit", "fit", "fit.R"], ["python-pca", "pca", "pca.py"]]) {
      const example = page.locator("#example figure").filter({
        has: page.locator(`img[src="assets/${image}.png"]`),
      });
      assert.equal(await example.locator(".more").getAttribute("href"), `guide/${id}.html`);
      await example.locator(".zoom").click();
      assert.equal(await page.locator("#viewer img").getAttribute("src"), base + `assets/${image}.png`);
      await page.keyboard.press("Escape");
      const source = readFileSync(resolve(root, "examples", id, script), "utf8").replaceAll("\r\n", "\n").trimEnd();
      await example.locator("summary").click();
      assert.equal(await example.locator("code [data-line]").count(), source.split("\n").length);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await example.locator("pre button").click();
      assert.equal(await page.evaluate(() => window.copied), source);
      await example.locator("summary").click();
      await download(example.locator("a[download]"), id);
      await example.locator(".more").click();
      await verifyTutorial(id, image + "-ide");
    }
    async function verifyTutorial(id, screenshotName, exercise = id) {
      await page.waitForURL(base + `guide/${id}.html`);
      const screenshot = page.locator("article .zoom img").first();
      assert.equal(await screenshot.getAttribute("src"), `../assets/${screenshotName}.png`);
      await download(page.locator("article a[download]"), exercise);
      await page.goto(base + "index.html");
    }
    for (const [id, query] of [
      ["network", "ggNetView"],
      ["iris", "五折交叉验证"],
      ["fit", "线性拟合"],
      ["pca", "主成分分析"],
      ["literature", "证据凝练"],
    ]) {
      await page.locator("#search").click();
      await page.locator("#finder input").fill(query);
      await page.locator(`#hits a[href^="guide/${id}.html"]`).first().click();
      await page.waitForURL((url) => url.pathname.endsWith(`/guide/${id}.html`));
      await page.goto(base + "index.html");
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
    await download(page.locator("#biomass a[download]"), "biomass");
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
