import { escapeHtml } from "./markdown.mjs";

export function searchNotes(query, nodes) {
  const normalized = query.trim().toLowerCase().replace(/^#/, "");
  if (!normalized) return nodes.slice(0, 12);
  return nodes
    .map((node) => {
      const title = node.title.toLowerCase();
      const path = node.path.toLowerCase();
      const tags = (node.tags || []).join(" ").toLowerCase();
      const snippet = (node.snippet || "").toLowerCase();
      let score = 0;
      if (title === normalized) score += 100;
      else if (title.startsWith(normalized)) score += 80;
      else if (title.includes(normalized)) score += 60;
      if (path.includes(normalized)) score += 30;
      if (tags.includes(normalized)) score += 20;
      if (snippet.includes(normalized)) score += 10;
      return { node, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || left.node.title.localeCompare(right.node.title))
    .slice(0, 20)
    .map((item) => item.node);
}

function lockIcon() {
  return '<svg class="lock-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="11" width="12" height="8" rx="1.5" fill="currentColor"/><path d="M8.5 11V8.6a3.5 3.5 0 0 1 7 0V11" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
}

export function renderSearchResults(container, query, nodes, folderColor, onSelect) {
  const results = searchNotes(query, nodes);
  container.innerHTML = "";
  results.forEach((node, index) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-hit" + (index === 0 ? " active" : "");
    const tags = (node.tags || []).map((tag) => `#${tag}`).join(" ");
    button.innerHTML = `<span class="domain-dot" style="background:${folderColor(node.folder)}"></span><span><strong>${escapeHtml(
      node.title
    )}${node.locked ? lockIcon() : ""}</strong><span class="search-path">${escapeHtml(node.path)}${
      tags ? " · " + escapeHtml(tags) : ""
    }</span></span><span class="fly-to">Fly to →</span>`;
    button.addEventListener("click", () => onSelect(node.id));
    item.appendChild(button);
    container.appendChild(item);
  });
  return results;
}
