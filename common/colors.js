// chrome.tabGroups.Color values as of MV3.
export const GROUP_COLORS = [
  "grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange",
];

// Deterministic so the same domain always gets the same group color across
// sessions (no need to persist a domain->color map separately).
export function colorForKey(key) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}
