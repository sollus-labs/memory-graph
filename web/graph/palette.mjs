const DARK_DOMAIN_COLORS = {
  "bdk-main-work": "#F5F5F5",
  bdk_research: "#D4D4D4",
  blocksci: "#A3A3A3",
  coinswap: "#F3A871",
  general: "#737373",
  agents: "#E5E5E5",
  root: "#737373",
};
const DARK_FALLBACK_COLORS = ["#F5F5F5", "#D4D4D4", "#A3A3A3", "#737373", "#E5E5E5", "#F3A871"];

const LIGHT_DOMAIN_COLORS = {
  "bdk-main-work": "#262626",
  bdk_research: "#525252",
  blocksci: "#737373",
  coinswap: "#904D18",
  general: "#A3A3A3",
  agents: "#404040",
  root: "#737373",
};
const LIGHT_FALLBACK_COLORS = ["#262626", "#525252", "#737373", "#A3A3A3", "#404040", "#904D18"];

export function hashFolder(name) {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function folderColor(folder, theme = "dark") {
  const colors = theme === "dark" ? DARK_DOMAIN_COLORS : LIGHT_DOMAIN_COLORS;
  const fallback = theme === "dark" ? DARK_FALLBACK_COLORS : LIGHT_FALLBACK_COLORS;
  return colors[folder] ?? fallback[hashFolder(folder) % fallback.length];
}
