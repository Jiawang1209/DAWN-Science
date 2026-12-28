import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import JSZip from "jszip";
import { repo, releases, site } from "../src/frame.mjs";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const content = (file) => readFileSync(file, "utf8");
const read = (name) => content(resolve(dist, name));
const files = readdirSync(dist, { recursive: true })
  .filter((f) => statSync(resolve(dist, f)).isFile())
  .map((f) => f.replaceAll(sep, "/"));
const pages = files.filter((f) => f.endsWith(".html"));
const version = content(resolve(root, "VERSION")).trim();

test("both README headers link to the public homepage and handbook", () => {
  for (const name of ["../README.md", "../README.zh-CN.md"]) {
    const header = content(resolve(root, name)).split("</div>")[0];
    assert.ok(header.includes(`](${site})`), name);
    assert.ok(header.includes(`](${site}guide/index.html)`), name);
  }
});

test("READMEs and handbook copy match the pinned website version", () => {
  const label = "v" + version;
  for (const name of ["../README.md", "../README.zh-CN.md"]) {
    const heading = content(resolve(root, name)).match(/^# .+$/m)?.[0];
    assert.equal(heading, "# DAWN Science " + label, name);
  }
  for (const name of ["index", "start", "quickstart-en", "faq"]) {
    const file = "guide/" + name + ".md";
    const versions = content(resolve(root, file)).match(/v\d+\.\d+\.\d+(?:-[\w.-]+)?/g);
    assert.deepEqual(versions, [label], file);
  }
  assert.ok(read("index.html").includes(`<span>${label}</span>`));
});

function checkLink(source, link) {
  if (link.startsWith("https://")) {
    const url = new URL(link);
    assert.equal(url.hostname, "github.com");
    const blob = repo + "/blob/main/";
    if (link.startsWith(blob)) assert.ok(existsSync(resolve(root, "..", link.slice(blob.length))), link);
    return;
  }
  assert.ok(!link.startsWith("/") && !link.includes(":"), link);
  const [path, hash] = link.split("#");
  const file = resolve(dist, path ? dirname(source) : "", path || source);
  assert.ok(
    file.startsWith(dist + sep) && existsSync(file) && statSync(file).isFile(),
    source + " -> " + link,
  );
  if (hash) assert.ok(content(file).includes(`id="${hash}"`), source + " -> " + link);
}
test("every chapter is reachable and every generated link has a target", () => {
  const chapters = readdirSync(resolve(root, "guide")).filter((n) => n.endsWith(".md"));
  assert.equal(pages.length, chapters.length + 3);
  for (const name of chapters) assert.ok(pages.includes("guide/" + name.replace(/\.md$/, ".html")));
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes("v" + version), page);
    assert.equal((html.match(/<h1>/g) || []).length, 1, page);
    assert.doesNotMatch(html, /="undefined"|\/Users\/|\/private\/var\/|file:\/\/|127\.0\.0\.1|localhost/);
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, page);
    for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) checkLink(page, link);
    for (const [, file] of html.matchAll(/data-image="([^"]+)"/g))
      checkLink(page, "assets/" + file + ".png");
  }
  assert.ok(read("index.html").includes(releases));
});
test("the workbench gallery labels match the screenshots in order", () => {
  const hero = read("index.html").match(/<section\b[^>]*id="workbench"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(hero, "Missing workbench section");
  const tabs = [...hero.matchAll(/<button\b[^>]*data-image="([^"]+)"[^>]*>([^<]+)<\/button>/g)];
  assert.deepEqual(tabs.map(([, file, label]) => [file, label.trim()]), [
    ["workbench", "工作台"],
    ["r-network", "R 脚本"],
    ["python-ml", "Python 脚本"],
    ["literature", "文献模式"],
    ["workbench-dark", "深色模式"],
  ]);
});
test("the homepage and both READMEs lead to the paper library tutorial", () => {
  for (const page of ["index.html", "readme-zh.html", "readme-en.html"]) {
    assert.ok(read(page).includes('href="guide/literature.html"'), page);
  }
  const tutorial = read("guide/literature.html");
  for (const file of ["biomass.zip", "biomass/Grassland-biomass.pdf", "biomass/reading-list.bib", "biomass/figure1.py"]) {
    assert.ok(tutorial.includes(`href="../examples/${file}"`), file);
  }
  for (const file of ["library", "literature-methods", "literature-revision", "literature-project"]) {
    assert.ok(tutorial.includes(`src="../assets/${file}.png"`), file);
    assert.ok(read("index.html").includes(`data-image="${file}"`), file);
  }
  for (const page of ["readme-zh.html", "readme-en.html", "guide/quickstart-en.html"]) {
    assert.match(read(page), /src="(?:\.\.\/)?assets\/literature-project\.png"/, page);
    assert.match(read(page), /href="(?:\.\.\/)?examples\/biomass\/figure1\.py"/, page);
  }
});
test("the research examples lead to the fitting and PCA guides and include their plots", () => {
  const home = read("index.html");
  for (const [id, image] of [["fit", "r-fit"], ["pca", "python-pca"]]) {
    assert.ok(home.includes(`href="guide/${id}.html"`), id);
    assert.ok(home.includes(`src="assets/${image}.png"`), image);
    assert.ok(files.includes(`assets/${image}-ide.png`), image + " IDE");
    assert.ok(read(`guide/${id}.html`).includes(`href="../examples/${id}.zip"`), id);
  }
});
test("the static search index contains usable section links", () => {
  const entries = JSON.parse(
    read("assets/search.js")
      .replace(/^window\.guideIndex = /, "")
      .trim()
      .replace(/;$/, ""),
  );
  for (const { url } of entries) checkLink("index.html", "guide/" + url);
  const indexed = new Set(entries.map(({ url }) => "guide/" + url));
  for (const page of pages.filter((name) => name.startsWith("guide/"))) {
    assert.ok(indexed.has(page), "Missing from the search index: " + page);
  }
  assert.ok(entries.some((e) => e.url.startsWith("team.html#") && e.body.includes("返工")));
  assert.ok(entries.some((e) => e.url.startsWith("quickstart-en.html")));
});
test("both READMEs and handbook links also resolve directly in a checkout", () => {
  const docs = [
    "../README.md",
    "../README.zh-CN.md",
    "README.md",
    ...readdirSync(resolve(root, "guide")).map((n) => "guide/" + n),
  ];
  for (const file of docs) {
    const source = resolve(root, file);
    for (const [, link] of content(source).matchAll(/(?:\]\(|<img src=")([^")\s]+)/g)) {
      if (link.startsWith(site)) {
        checkLink("index.html", link.slice(site.length) || "index.html");
        continue;
      }
      if (link.startsWith("https://")) continue;
      assert.ok(existsSync(resolve(dirname(source), link.split("#")[0])), file + " -> " + link);
    }
  }
});
const exercises = {
  biomass: [
    "plots-a.csv",
    "plots-b.csv",
    "Grassland-biomass.pdf",
    "mean.py",
    "mean.R",
    "compare.py",
    "figure1.py",
    "reading-list.bib",
    "reference/a.csv",
    "reference/b.csv",
  ],
  iris: ["requirements.txt", "select_model.py"],
  network: ["network.R"],
  fit: ["fit.R"],
  pca: ["requirements.txt", "pca.py"],
};
test("only intended public files ship with the site", () => {
  const examples = Object.entries(exercises).flatMap(([id, names]) => [
    `examples/${id}.zip`,
    ...names.map((name) => `examples/${id}/${name}`),
  ]);
  assert.deepEqual(files.filter((file) => file.startsWith("examples/")).sort(), examples.sort());
  for (const file of files.filter((file) => !file.startsWith("examples/"))) {
    assert.match(file, /^(?:[\w-]+\.html|guide\/[\w-]+\.html|assets\/[\w-]+\.(?:png|js|css))$/);
  }
});
test("all exercises can be downloaded from the offline handbook", () => {
  const linked = new Set();
  for (const page of pages) {
    for (const [anchor, id] of read(page).matchAll(/<a\b[^>]*href="(?:\.\.\/)?examples\/([\w-]+)\.zip"[^>]*>/g)) {
      assert.match(anchor, /\sdownload(?:[\s=>])/, page + " -> " + id);
      if (page.startsWith("guide/")) linked.add(id);
    }
  }
  assert.deepEqual(linked, new Set(Object.keys(exercises)));
});
for (const [id, names] of Object.entries(exercises)) {
  test(`${id} archive and individual downloads match the source files`, async () => {
    const zip = await JSZip.loadAsync(readFileSync(resolve(dist, `examples/${id}.zip`)), { checkCRC32: true });
    const expected = ["README.md", ...names];
    assert.deepEqual(Object.keys(zip.files).sort(), expected.sort());
    for (const file of expected) {
      const path = `examples/${id}/${file}`;
      const source = readFileSync(resolve(root, path));
      const entry = zip.file(file);
      assert.equal(entry.date.toISOString(), "1980-01-01T00:00:00.000Z", path);
      assert.deepEqual(await entry.async("nodebuffer"), source, path);
      if (file !== "README.md") assert.deepEqual(readFileSync(resolve(dist, path)), source, path);
    }
  });
}
test("sample, interactive demonstration and reference outputs agree", () => {
  for (const id of ["a", "b"]) {
    const rows = read("examples/biomass/plots-" + id + ".csv")
      .trim()
      .split(/\r?\n/)
      .slice(1);
    const valid = rows.filter((s) => s !== "NA").map(Number);
    assert.ok(read("index.html").includes(`data-observations="${rows.join(",")}"`));
    const table = read("examples/biomass/reference/" + id + ".csv")
      .trim()
      .split(/\r?\n/)[1]
      .split(",");
    assert.equal(table[0], id.toUpperCase());
    assert.deepEqual(table.slice(1).map(Number), [
      valid.length,
      rows.length - valid.length,
      valid.reduce((a, b) => a + b, 0) / valid.length,
    ]);
  }
});
