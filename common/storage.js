// displayMode: "icon" | "domain" | "icon-domain"
export const DEFAULT_SETTINGS = {
  considerSubdomains: false,
  displayMode: "icon-domain",
  autoCollapse: true,
  minTabsToGroup: 2,
  excludedDomains: [],
  sortByRecency: true,
  showTabDomain: true,
  // true: real chrome.tabGroups are created/collapsed in the actual tab strip.
  // false: the browser's tabs are left untouched; the side panel computes
  // the same domain buckets itself, purely for display.
  nativeGrouping: true,
  // Optional: when true and the search box has a query, matching bookmarks
  // show up in their own "Bookmarks" section alongside matching tabs.
  showBookmarks: false,
  // Closes the panel after switching to a tab, opening a bookmark, or
  // initiating a URL/search-provider navigation — not after purely
  // in-panel actions like expanding a group or muting/closing.
  autoCloseOnAction: true,
  // When forcing typed text open as a URL (Shift+Enter / an overlay action
  // chip), switch to an already-open tab instead of creating a duplicate,
  // if one matches at shiftEnterMatchLevel:
  // "domain" | "path" | "full" (domain+path+query params).
  shiftEnterMatchExisting: true,
  shiftEnterMatchLevel: "path",
  // Configurable direct-navigation shortcuts for the overlay's action chips
  // (e.g. jumping a Jira-issue-shaped query straight to the issue instead of
  // a generic search). Each entry: { id, name, urlTemplate, pattern, enabled },
  // where urlTemplate uses {query}/{match} placeholders and pattern is an
  // optional regex. Starts empty — the options page's "+ Add provider"
  // caret offers a catalog of known providers (common/searchProviders.js'
  // KNOWN_PROVIDERS) to insert from, alongside adding a blank row from
  // scratch.
  searchProviders: [],
  // What the overlay's action list falls back to for non-URL text that no
  // provider's pattern matched: "browser" (today's chrome.search.query
  // behavior) or a specific provider's id, which then always gets used as
  // the suggested search action instead.
  defaultProviderId: "browser",
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function setSettings(partial) {
  await chrome.storage.sync.set(partial);
}

export function onSettingsChanged(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync") callback(changes);
  });
}
