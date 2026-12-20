function isTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  if (/^\|?[\s:|-]+$/.test(trimmed) && trimmed.includes("-")) return true;
  if (trimmed.startsWith("|") && trimmed.endsWith("|")) return true;
  return (trimmed.match(/\|/g) || []).length >= 2;
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatFrontmatterValue(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value == null) return "null";
  return String(value);
}

function resolveClient(target, noteIndex, graphNodes) {
  const raw = target.replace(/\\/g, "/").replace(/^\.\//, "");
  const candidates = [raw, raw.endsWith(".md") ? raw : `${raw}.md`];
  for (const candidate of candidates) {
    if (noteIndex.has(candidate)) return candidate;
    const lower = candidate.toLowerCase();
    for (const path of noteIndex.keys()) {
      if (path.toLowerCase() === lower) return path;
    }
  }
  const stem = raw.split("/").pop().replace(/\.md$/i, "").toLowerCase();
  for (const node of graphNodes) {
    const nodeStem = node.path.split("/").pop().replace(/\.md$/i, "").toLowerCase();
    if (nodeStem === stem || node.title.toLowerCase() === raw.toLowerCase()) return node.path;
  }
  return null;
}

function inline(text, noteIndex, graphNodes) {
  let out = text.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/\[\[([^\[\]]+?)\]\]/g, (_, inner) => {
    const [targetPart, alias] = inner.split("|");
    const target = targetPart.split("#")[0].trim();
    const label = (alias || targetPart).trim();
    const resolved = resolveClient(target, noteIndex, graphNodes);
    if (!resolved) return `<span class="wikilink missing">${label}</span>`;
    return `<a href="#" class="wikilink" data-note="${escapeHtml(resolved)}">${label}</a>`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const clean = href.split("#")[0];
    if (!clean.toLowerCase().endsWith(".md")) return `<a href="${href}" rel="noreferrer">${label}</a>`;
    const resolved = resolveClient(clean, noteIndex, graphNodes);
    if (!resolved) return label;
    return `<a href="#" class="wikilink" data-note="${escapeHtml(resolved)}">${label}</a>`;
  });
  return out;
}

export function renderMarkdown(markdown, noteIndex, graphNodes) {
  const escaped = escapeHtml(markdown);
  const lines = escaped.split(/\r?\n/);
  const html = [];
  let inCode = false;
  let code = [];
  let listType = null;
  let table = [];

  const flushList = () => {
    if (!listType) return;
    html.push(listType === "ol" ? "</ol>" : "</ul>");
    listType = null;
  };
  const flushTable = () => {
    if (!table.length) return;
    const rows = table.filter((row) => !/^\s*\|?\s*:?-{3,}/.test(row));
    html.push("<table>");
    rows.forEach((row, index) => {
      const cells = row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
      const tag = index === 0 ? "th" : "td";
      html.push("<tr>" + cells.map((cell) => `<${tag}>${inline(cell, noteIndex, graphNodes)}</${tag}>`).join("") + "</tr>");
    });
    html.push("</table>");
    table = [];
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
      flushList();
      flushTable();
      if (inCode) {
        html.push(`<pre><code>${code.join("\n")}</code></pre>`);
        code = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (isTableRow(line)) {
      flushList();
      table.push(line);
      continue;
    }
    flushTable();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2], noteIndex, graphNodes)}</h${level}>`);
      continue;
    }
    const unordered = /^\s*[-*]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    if (unordered || ordered) {
      const type = unordered ? "ul" : "ol";
      if (listType !== type) {
        flushList();
        html.push(type === "ol" ? "<ol>" : "<ul>");
        listType = type;
      }
      html.push(`<li>${inline((unordered || ordered)[1], noteIndex, graphNodes)}</li>`);
      continue;
    }
    flushList();
    if (!line.trim()) continue;
    html.push(`<p>${inline(line, noteIndex, graphNodes)}</p>`);
  }
  flushList();
  flushTable();
  if (inCode) html.push(`<pre><code>${code.join("\n")}</code></pre>`);
  return html.join("");
}
