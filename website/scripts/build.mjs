import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { marked } from "marked";
import JSZip from "jszip";
import { frame, repo, site } from "../src/frame.mjs";
import { home } from "../src/home.mjs";
import { icon } from "../src/icons.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (name) => readFileSync(resolve(root, name), "utf8");
// The handbook may be prepared before the desktop release is tagged.
const version = read("VERSION").trim();
if (!/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version)) throw new Error("Invalid website/VERSION");
const dist = resolve(root, "dist");
const put = (name, data) => {
  const out = resolve(dist, name);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, data);
};
rmSync(dist, { recursive: true, force: true });
put("assets/site.css", ["site", "guide", "home"].map((name) => read("src/" + name + ".css")).join("\n"));
put("assets/site.js", read("src/site.js"));
copyFileSync(resolve(root, "../packaging/icon.png"), resolve(dist, "assets/icon.png"));
for (const name of [
  "workbench",
  "workbench-dark",
  "plot",
  "python-ide",
  "python-ml",
  "r-network",
  "network-gephi",
  "network-adjacent",
  "r-fit-ide",
  "python-pca-ide",
  "r-fit",
  "python-pca",
  "team",
  "repair",
  "delivery",
  "roles",
  "reader",
  "library",
  "literature",
  "literature-methods",
  "literature-revision",
  "literature-project",
]) {
  const image = "assets/" + name + ".png";
  copyFileSync(resolve(root, image), resolve(dist, image));
}

// Explicit lists keep generated plots, local environments and trial outputs private.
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
for (const [id, files] of Object.entries(exercises)) {
  const zip = new JSZip();
  for (const file of ["README.md", ...files]) {
    const name = `examples/${id}/${file}`;
    const contents = readFileSync(resolve(root, name));
    if (file !== "README.md") put(name, contents);
    zip.file(file, contents, { date: new Date("1980-01-01T00:00:00Z"), createFolders: false });
  }
  put(`examples/${id}.zip`, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

// The Markdown contents page is also the manual navigation manifest.
const index = read("guide/index.md");
const groups = [{ name: "", pages: [{ id: "index", label: "手册目录" }] }];
for (const line of index.split("\n")) {
  if (line.startsWith("## ")) groups.push({ name: line.slice(3), pages: [] });
  const m = line.match(/^- \[(.+?)\]\(([\w-]+)\.md\)/);
  if (m) groups.at(-1).pages.push({ id: m[2], label: m[1] });
}
const pages = groups.flatMap((group) => group.pages.map((page) => ({ ...page, group: group.name })));
const side = (current) =>
  groups
    .map(
      ({ name, pages }) =>
        (name ? `<strong>${name}</strong>` : "") +
        pages
          .map(
            ({ id, label }) =>
              `<a href="${id}.html"${id === current ? ' class="on" aria-current="page"' : ""}>${icon(id)}${label}</a>`,
          )
          .join(""),
    )
    .join("");

function webLink(path, base) {
  // Keep the published README links usable in offline copies of the site.
  if (path.startsWith(site)) return base + (path.slice(site.length) || "index.html");
  if (path.startsWith("https://")) return path;
  if (path === "README.md") return "readme-en.html";
  if (path === "README.zh-CN.md") return "readme-zh.html";
  if (path === "website/README.md" || path === "LICENSE" || path.startsWith("docs/"))
    return repo + "/blob/main/" + path;
  const exercise = path.match(/^(?:website\/|\.\.\/)?examples\/([\w-]+)\/(?:reference\/)?$/);
  if (exercise && Object.hasOwn(exercises, exercise[1])) return `${base}examples/${exercise[1]}.zip`;
  return path
    .replace(/^website\//, "")
    .replace(/^packaging\//, "assets/")
    .replace(/\.md(?=#|$)/, ".html");
}
function render(md, base = "") {
  return marked
    .parse(md)
    .replace(/(href|src)="([^"]+)"/g, (_, attr, path) => {
      const target = webLink(path, base);
      const download = attr === "href" && /^(?:\.\.\/)?examples\/[\w-]+\.zip$/.test(target);
      return `${attr}="${target}"${download ? " download" : ""}`;
    })
    .replaceAll("<table>", '<div class="tables"><table>')
    .replaceAll("</table>", "</table></div>")
    .replace(/<img src="([^"]+\.png)"([^>]*)>/g, (tag, src) =>
      src.endsWith("/icon.png") ? tag : `<a class="zoom" href="${src}">${tag}</a>`,
    );
}
const text = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const entries = [];
for (const [i, page] of [
  ...pages,
  { id: "quickstart-en", label: "Quick start", group: "English" },
].entries()) {
  const { id, group, label } = page;
  const en = id === "quickstart-en";
  const headings = [];
  const html = render(read(`guide/${id}.md`), "../").replace(/<h2>(.*?)<\/h2>/g, (_, title) => {
    const anchor = "section-" + (headings.length + 1);
    headings.push({ title: text(title), anchor });
    return `<h2 id="${anchor}">${title}</h2>`;
  });
  const title = text(html.match(/<h1>(.*)<\/h1>/)[1]);
  const description = text(html.match(/<p>(.*?)<\/p>/s)?.[1] || title).slice(0, 150);
  html.split(/<h2 .*?<\/h2>/g).forEach((section, j) => {
    const heading = headings[j - 1];
    entries.push({
      url: id + ".html" + (heading ? "#" + heading.anchor : ""),
      page: label,
      title: heading?.title || title,
      body: text(section),
    });
  });
  const prev = pages[i - 1],
    next = pages[i + 1];
  const content = `<main class="layout" id="main">
 <button class="chapters" aria-expanded="false" aria-controls="chapters">${icon("reading")} ${en ? "Handbook" : label} ${icon("down")}</button>
 <nav class="side" id="chapters" aria-label="手册目录" lang="zh-CN">${side(id)}</nav>
 <div class="article"><div class="eyebrow"><a href="index.html">${en ? "Handbook" : "使用手册"}</a>　/　${group || "概览"}　·　v${version}</div>
 <article>${html}</article><nav class="arrows" aria-label="${en ? "Chapter navigation" : "相邻章节"}">
 ${
   en
     ? '<a href="../readme-en.html">← English README</a><a href="index.html">中文手册 →</a>'
     : `<a href="${prev ? prev.id : "../index"}.html">← ${prev?.label || "官网首页"}</a>
 <a href="${next ? next.id : "index"}.html">${next?.label || "手册目录"} →</a>`
 }
 </nav></div>
 <aside class="toc"><b>${en ? "On this page" : "本页内容"}</b>${headings.map((h) => `<a href="#${h.anchor}">${h.title}</a>`).join("")}</aside></main>`;
  put(`guide/${id}.html`, frame({ title, description, version, inside: true, en, content }));
}
put("assets/search.js", `window.guideIndex = ${JSON.stringify(entries)};\n`);
for (const en of [true, false]) {
  const name = en ? "README.md" : "README.zh-CN.md";
  const content = `<main id="main" class="readbox"><div class="readbar">${name}<span>v${version}</span></div>
 <article>${render(read("../" + name))}</article></main>`;
  put(
    en ? "readme-en.html" : "readme-zh.html",
    frame({ title: name, description: "DAWN Science " + name, en, version, content }),
  );
}
put(
  "index.html",
  frame({
    title: "面向科研的开源桌面工作台",
    description: "在本地文献库中解析 PDF、跨篇比较研究方法，边读论文边用 R 和 Python 分析自己的数据，协作核对图表和来源。",
    version,
    content: home(version, read),
  }),
);
console.log(
  `DAWN Science v${version} · ${pages.length - 1} chapters, English quick start, ${entries.length} search entries`,
);
