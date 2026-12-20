import { escapeHtml, escapeRegExp, formatFrontmatterValue, renderMarkdown } from "./markdown.mjs";

function renderBacklinks(container, items, onSelect) {
  container.innerHTML = "";
  if (!items.length) {
    container.innerHTML = '<div class="card-path">None</div>';
    return;
  }
  items.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-card";
    button.innerHTML = `<div class="card-top"><strong>${escapeHtml(item.title)}</strong><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M10 8h6v6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></div><span class="card-path">${escapeHtml(item.path)}</span>`;
    button.addEventListener("click", () => onSelect(item.path));
    container.appendChild(button);
  });
}

function renderSimilar(container, items, onSelect) {
  container.innerHTML = "";
  if (!items.length) {
    container.innerHTML = '<div class="card-path">None</div>';
    return;
  }
  items.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-card";
    button.innerHTML = `<div class="card-top"><strong>${escapeHtml(item.title)}</strong><span class="score">${item.score.toFixed(2)}</span></div><span class="card-path">${escapeHtml(item.path)}</span>`;
    button.addEventListener("click", () => onSelect(item.path));
    container.appendChild(button);
  });
}

export function createNoteReader({ elements, fetchJson, getGraph, folderColor, onSelect }) {
  async function open(path) {
    const note = await fetchJson(`/api/note?path=${encodeURIComponent(path)}`);
    const graph = getGraph();
    const noteIndex = new Map(graph.nodes.map((node) => [node.path, node]));
    elements.reader.hidden = false;
    document.body.classList.add("reader-open");
    elements.readerPath.textContent = note.path;
    elements.readerTitle.textContent = note.title;
    elements.readerBadges.innerHTML = "";

    const folderBadge = document.createElement("span");
    folderBadge.className = "domain-badge";
    folderBadge.innerHTML = `<span class="domain-dot" style="background:${folderColor(note.folder)}"></span>${escapeHtml(note.folder)}`;
    elements.readerBadges.appendChild(folderBadge);
    if (note.locked) {
      const locked = document.createElement("span");
      locked.className = "locked-pill";
      locked.textContent = "Locked";
      elements.readerBadges.appendChild(locked);
    }

    const entries = Object.entries(note.frontmatter || {}).filter(([key]) => key !== "tags");
    const cells = entries.map(([key, value]) =>
      `<div class="fm-key">${escapeHtml(key)}</div><div class="fm-val">${escapeHtml(formatFrontmatterValue(value))}</div>`
    ).join("");
    const tagRow = note.tags.length
      ? `<div class="fm-tags"><span class="fm-key">tags</span>${note.tags.map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join("")}</div>`
      : "";
    elements.readerFrontmatter.innerHTML = cells + tagRow;

    const markdown = note.markdown.replace(new RegExp(`^#\\s+${escapeRegExp(note.title)}\\s*\\n+`), "");
    elements.readerBody.innerHTML = renderMarkdown(markdown, noteIndex, graph.nodes);
    elements.readerBody.querySelectorAll("[data-note]").forEach((anchor) => {
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        onSelect(anchor.getAttribute("data-note"));
      });
    });

    elements.backlinkCount.textContent = String(note.backlinks.length);
    renderBacklinks(elements.readerBacklinks, note.backlinks, onSelect);
    renderSimilar(elements.readerSimilar, note.similar_notes, onSelect);
  }

  return { open };
}
