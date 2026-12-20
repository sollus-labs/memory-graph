import { escapeHtml } from "./markdown.mjs";

export function renderHud({ graph, state, elements, folderColor, onChange }) {
  const { folders, tags, stats } = graph;
  const counts = {};
  for (const node of graph.nodes) counts[node.folder] = (counts[node.folder] || 0) + 1;

  elements.folderCount.textContent = `[${folders.length}]`;
  elements.domainList.innerHTML = "";
  folders.forEach((folder) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "domain-row" + (state.folders.has(folder) ? "" : " inactive");
    button.innerHTML = `<span class="domain-dot" style="background:${folderColor(folder)}"></span><span class="domain-name">${escapeHtml(folder)}</span><span class="tabular">${counts[folder] || 0}</span>`;
    button.addEventListener("click", () => {
      if (state.folders.has(folder)) state.folders.delete(folder);
      else state.folders.add(folder);
      if (!state.folders.size) folders.forEach((item) => state.folders.add(item));
      onChange();
    });
    elements.domainList.appendChild(button);
  });

  elements.tagChips.innerHTML = "";
  tags.forEach((tag) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tag-chip" + (state.tag === tag ? " active" : "");
    button.textContent = `#${tag}`;
    button.addEventListener("click", () => {
      state.tag = state.tag === tag ? "" : tag;
      onChange();
    });
    elements.tagChips.appendChild(button);
  });

  elements.stats.nodes.textContent = String(stats.node_count);
  elements.stats.wikilinks.textContent = String(stats.wikilink_count);
  elements.stats.semantic.textContent = String(stats.semantic_count);
  elements.stats.orphans.textContent = String(stats.orphan_count);
}
