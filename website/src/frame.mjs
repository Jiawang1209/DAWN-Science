import { icon } from "./icons.mjs";
export const repo = "https://github.com/Jiawang1209/DAWN-Science";
export const site = "https://jiawang1209.github.io/DAWN-Science/";
export const releases = repo + "/releases";
export const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

export function frame({ title, description, version, inside = false, en = false, content }) {
  const base = inside ? "../" : "";
  const t = (zh, eng) => (en ? eng : zh);
  const nav = [
    ["index.html#workbench", "工作台", "Workbench"],
    ["index.html#literature", "文献库", "Library"],
    ["index.html#team", "团队协作", "Teams"],
    ["index.html#example", "科研实例", "Examples"],
    ["guide/index.html", "使用手册", "Handbook"],
    ["guide/quickstart-en.html", "English", "Quick start"],
  ];
  const find = t("搜索手册", "Search guides");
  return `<!doctype html>
<html lang="${t("zh-CN", "en")}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · DAWN Science</title>
<meta name="description" content="${escape(description)}"><meta name="theme-color" content="#0c6356">
<link rel="icon" type="image/png" href="${base}assets/icon.png">
<link rel="stylesheet" href="${base}assets/site.css">
<script defer src="${base}assets/search.js"></script>
<script defer src="${base}assets/site.js"></script>
</head>
<body data-base="${base}">
<a class="skip" href="#main">${t("跳至正文", "Skip to content")}</a>
<header><div class="wrap bar">
<a class="brand" href="${base}index.html"><img src="${base}assets/icon.png" width="34" height="34" alt="">DAWN Science</a>
<nav id="primary" aria-label="${t("主导航", "Primary")}">
${nav.map(([path, zh, eng]) => `<a href="${base + path}"${inside && path === "guide/index.html" ? ' class="selected"' : ""}>${t(zh, eng)}</a>`).join("")}
<a href="${repo}">GitHub ${icon("external")}</a></nav>
<button id="search" aria-label="${find}">${icon("search")}<span>${find}</span><kbd>/</kbd></button>
<a class="btn mini" href="${base}index.html#download">${icon("download")}${t("下载", "Get app")}</a>
<button class="menu" aria-expanded="false" aria-controls="primary" aria-label="${t("导航菜单", "Menu")}">${icon("menu")}</button>
</div></header>
${content}
<footer class="wrap foot"><span>© 2026 DAWN Science　·　v${version}</span>
<nav aria-label="${t("页脚链接", "Footer")}"><a href="${base}readme-zh.html">中文 README</a><a href="${base}readme-en.html">English README</a><a href="${base}guide/faq.html">${t("常见问题", "FAQ")}</a><a href="${repo}/issues">${t("反馈问题", "Feedback")}</a><a href="${repo}/blob/main/LICENSE">AGPL-3.0</a></nav></footer>
<dialog id="finder" aria-label="${find}"><form role="search">
${icon("search")}<input type="search" aria-label="${find}" placeholder="${t("搜索章节或正文，例如「返工」「内核」", "Find a topic, e.g. Python or SSH")}" autocomplete="off">
<button type="button" data-close aria-label="${t("关闭", "Close")}">Esc</button></form>
<div id="hits" aria-live="polite"></div></dialog>
<dialog id="viewer" aria-label="${t("实机截图", "Screenshot")}"><button data-close aria-label="${t("关闭", "Close")}">${icon("close")}</button><img alt=""></dialog>
</body></html>`;
}
