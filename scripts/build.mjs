import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const index = new URL("index.html", root);
const source = readFileSync(index, "utf8");
const newline = source.includes("\r\n") ? "\r\n" : "\n";

function escapeHtml(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function renderCard(item, kind, indent) {
  const { title, url, label, image, alt = "", subtitle, description } = item;
  if (!title?.trim() || !/^https:\/\//i.test(url)) throw new Error("请填写标题和 HTTPS 链接");
  const link = new URL(url);
  if (link.username || link.password) throw new Error("链接中不能包含账户信息");
  const aria = label ? ` aria-label="${escapeHtml(label)}"` : "";
  const lines = [
    `<li><a href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer"${aria}>`
  ];
  const name = `<span>${escapeHtml(title)}</span>`;
  if (kind === "clips") {
    if (!description?.trim()) throw new Error("请填写录屏简介");
    lines.push(`  ${name}${escapeHtml(description)}`,
      '  <svg class="icon" aria-hidden="true"><use href="#i-play"/></svg>');
  } else {
    if (!/^[\w-]+\.(webp|png|jpe?g|avif|ico)$/i.test(image) ||
        !existsSync(new URL(`assets/interests/${image}`, root))) {
      throw new Error(`请检查封面文件 assets/interests/${image}`);
    }
    const [width, height] = kind === "games" ? [460, 215] : [280, 373];
    lines.push(`  <img src="assets/interests/${image}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" loading="lazy">`,
      `  ${name}` + (subtitle ? `<small>${escapeHtml(subtitle)}</small>` : ""));
  }
  lines.push("</a></li>");
  return lines.map(line => indent + line).join(newline);
}

let output = source;
for (const kind of ["games", "clips", "anime"]) {
  const file = `data/${kind}.json`;
  const items = JSON.parse(readFileSync(new URL(file, root), "utf8"));
  if (!Array.isArray(items) || !items.length) throw new Error(`${file} 应包含非空列表`);

  const markers = new RegExp(`^([ \\t]*)<!-- ${kind}:(start|end) -->[ \\t]*$`, "gm");
  const [start, end, extra] = output.matchAll(markers);
  if (start?.[2] !== "start" || end?.[2] !== "end" || extra) {
    throw new Error(`请检查 index.html 中的 ${kind} 起止标记`);
  }
  const cards = items.map((item, i) => {
    try {
      return renderCard(item, kind, start[1]);
    } catch (error) {
      throw new Error(`${file} 第 ${i + 1} 项 · ${error.message}`);
    }
  });
  const before = output.slice(0, start.index + start[0].length);
  output = before + newline + cards.join(newline) + newline + output.slice(end.index);
  const counter = new RegExp(`<span data-count="${kind}">[0-9]+</span>`, "g");
  if (output.match(counter)?.length !== 1) throw new Error(`请检查 ${kind} 的直达链接数量标记`);
  output = output.replace(counter, `<span data-count="${kind}">${items.length}</span>`);
}

// Hash images as raw bytes. Only text assets should ignore checkout line endings.
const hashes = new Map();
function versionAsset(_, prefix, path) {
  if (!hashes.has(path)) {
    const bytes = readFileSync(new URL(path, root));
    const content = /\.(?:css|js)$/i.test(path) ? bytes.toString("utf8").replaceAll("\r\n", "\n") : bytes;
    hashes.set(path, createHash("sha256").update(content).digest("hex").slice(0, 12));
  }
  return prefix + path + "?v=" + hashes.get(path);
}

const asset = /(<(?:link|script)\b[^>]*?\s(?:href|src)=["'])((?:\.\/)?(?:[\w-]+\/)*[\w.-]+\.(?:css|js))(?:\?v=[\w.-]*)?(?=["'])/gi;
const imageAttribute = /(\s(?:src|href|data-src|srcset|imagesrcset)\s*=\s*)(["'])(.*?)\2/gis;
const imageUrl = /^(\s*)((?:\.\/)?assets\/(?:[\w-]+\/)*[\w.-]+\.(?:webp|png|jpe?g|avif|ico))(?:\?v=[\w.-]*)?(?=\s|$)/i;

function updateImages(html, replace) {
  return html.replace(imageAttribute, (_, attr, quote, value) => {
    const candidates = /srcset/i.test(attr) ? value.split(",") : [value];
    const updated = candidates.map(candidate => candidate.replace(imageUrl, replace));
    return attr + quote + updated.join(",") + quote;
  });
}

// Run after rendering so static images and generated covers use the same keys.
const page = updateImages(output.replace(asset, versionAsset), versionAsset);

if (page === source) {
  console.log("页面内容和资源缓存标识已同步");
} else if (process.argv.includes("--check")) {
  const withoutImageKeys = html => updateImages(html, "$1$2");
  if (withoutImageKeys(source) !== withoutImageKeys(output)) console.error("游戏、录屏或番单与数据文件不一致");
  else console.error("样式、脚本或图片的缓存标识需要更新");
  console.error("请运行 node scripts/build.mjs 并保存更新后的 index.html");
  process.exitCode = 1;
} else {
  writeFileSync(index, page);
  console.log("已同步 index.html 中的内容和资源缓存标识");
}
