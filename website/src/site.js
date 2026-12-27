// The same files work from file:// and from a GitHub Pages project subdirectory.
const $ = (selector, parent = document) => parent.querySelector(selector);
const all = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const en = document.documentElement.lang === "en";
const t = (zh, eng) => (en ? eng : zh);

for (const toggle of all("[aria-controls]")) {
  const target = document.getElementById(toggle.getAttribute("aria-controls"));
  function expand(open) {
    toggle.setAttribute("aria-expanded", String(open));
    target.classList.toggle("open", open);
  }
  toggle.addEventListener("click", () => expand(!target.classList.contains("open")));
  target.addEventListener("click", () => expand(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && target.classList.contains("open")) {
      expand(false);
      toggle.focus();
    }
  });
  document.addEventListener("click", (event) => {
    if (!toggle.contains(event.target) && !target.contains(event.target)) expand(false);
  });
}
for (const dialog of all("dialog")) {
  $("[data-close]", dialog).addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
const finder = $("#finder");
const input = $("input", finder);
const hits = $("#hits");
function search() {
  const words = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const results = [];
  for (const entry of window.guideIndex) {
    const { title, page, body, url } = entry;
    const haystack = `${page} ${title} ${body}`.toLowerCase();
    if (words.length ? !words.every((word) => haystack.includes(word)) : url.includes("#")) continue;
    const score =
      words.reduce(
        (n, word) =>
          n + (title.toLowerCase().includes(word) ? 8 : 0) + (page.toLowerCase().includes(word) ? 4 : 0),
        0,
      ) + (en && url.startsWith("quickstart-en") ? 2 : 0);
    results.push({ entry, score });
  }
  results.sort((a, b) => b.score - a.score);
  hits.replaceChildren();
  for (const { entry } of results.slice(0, 25)) {
    const { url, title, page, body } = entry;
    const a = document.createElement("a");
    a.href = document.body.dataset.base + "guide/" + url;
    a.textContent = page === title ? title : page + " · " + title;
    const snippet = document.createElement("span");
    const start = Math.max(0, body.toLowerCase().indexOf(words[0] || "") - 18);
    snippet.textContent =
      (start ? "…" : "") + body.slice(start, start + 78) + (body.length > start + 78 ? "…" : "");
    a.append(snippet);
    a.addEventListener("click", () => finder.close());
    hits.append(a);
  }
  if (!results.length) {
    const empty = document.createElement("p");
    empty.textContent = t("没有找到匹配的章节。试试更短的关键词。", "No matches. Try a shorter query.");
    hits.append(empty);
  }
  hits.scrollTop = 0;
}
$("#search").addEventListener("click", () => {
  input.value = "";
  search();
  finder.showModal();
  input.focus();
});
input.addEventListener("input", search);
$("form", finder).addEventListener("submit", (event) => {
  event.preventDefault();
  $("a", hits)?.click();
});
finder.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  const a = all("a", hits);
  const i = a.indexOf(document.activeElement);
  if (["ArrowDown", "ArrowUp"].includes(e.key) && a.length) {
    e.preventDefault();
    const target = e.key === "ArrowDown" ? a[i + 1] : i === -1 ? a.at(-1) : a[i - 1];
    (target || input).focus();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.metaKey && !e.altKey && !e.ctrlKey && !e.isComposing && !$("dialog[open]")) {
    e.preventDefault();
    $("#search").click();
  }
});
const viewer = $("#viewer");
for (const link of all(".zoom")) {
  link.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    viewer.classList.remove("full");
    const img = $("img", viewer);
    img.src = link.href;
    img.alt = $("img", link).alt;
    viewer.showModal();
    viewer.scrollTo(0, 0);
  });
}
$("img", viewer).addEventListener("click", () => viewer.classList.toggle("full"));

for (const block of all("pre")) {
  const code = $("code", block);
  if (!code) continue;
  block.dataset.language = code.className.replace("language-", "") || "text";
  const button = document.createElement("button");
  const initial = t("复制", "Copy");
  button.textContent = initial;
  let timer;
  button.addEventListener("click", async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd());
      button.textContent = t("已复制", "Copied");
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      button.textContent = t("已选中，请手动复制", "Selected. Copy manually.");
    }
    timer = setTimeout(() => {
      button.textContent = initial;
    }, 2000);
  });
  block.append(button);
}
const toc = all(".toc a");
if (toc.length) {
  const heads = all(".article h2");
  const highlight = () => {
    const index = Math.max(
      0,
      heads.findLastIndex((el) => el.getBoundingClientRect().top <= 128),
    );
    toc.forEach((el, i) => el.classList.toggle("current", i === index));
  };
  document.addEventListener("scroll", highlight, { passive: true });
  highlight();
  const current = $(".side .on");
  if (current) $(".side").scrollTop = Math.max(0, current.offsetTop - $(".side").clientHeight + 90);
}
function calculate(includeMissing) {
  for (const row of all("[data-observations]")) {
    const inputs = row.dataset.observations.split(",");
    const valid = inputs.filter((s) => s !== "NA").map(Number);
    const sum = valid.reduce((a, b) => a + b, 0);
    const count = includeMissing ? inputs.length : valid.length;
    const mean = sum / count;
    $("strong", row).textContent = mean;
    $(".track div", row).style.width = (mean / 30) * 100 + "%";
    $("small", row).textContent = `${sum} ÷ ${count} = ${mean} g/m²`;
  }
  $("#explanation").textContent = includeMissing
    ? "把 NA 当成 0 后，A 组均值比有效样方均值低 5 g/m²，B 组低 4.2 g/m²。"
    : "两组均排除 NA，分别有 2 个和 4 个有效样方。实测零值仍应计入。";
  $("#explanation").classList.toggle("caution", includeMissing);
}
for (const button of all(".switch button")) {
  button.addEventListener("click", () => {
    for (const sibling of all("button", button.parentElement))
      sibling.setAttribute("aria-pressed", String(sibling === button));
    const { image, caption, os, denominator } = button.dataset;
    if (image) {
      const figure = button.closest("figure");
      const img = $("img", figure);
      img.src = `assets/${image}.png`;
      img.alt = caption;
      $(".zoom", figure).href = img.src;
      for (const link of all("[data-for-image]", figure)) link.hidden = link.dataset.forImage !== image;
      const note = $("[data-note]", figure);
      if (note) note.textContent = caption;
    }
    if (os !== undefined) for (const desc of all("[data-system]")) desc.hidden = desc.dataset.system !== os;
    if (denominator) calculate(denominator === "all");
  });
}
const os = /Windows/.test(navigator.userAgent)
  ? 1
  : /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)
    ? 2
    : 0;
$(`[data-os="${os}"]`)?.click();
