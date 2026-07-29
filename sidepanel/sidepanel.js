import { getSettings } from "../common/storage.js";
import { getGroupKey } from "../common/domain.js";
import { colorForKey } from "../common/colors.js";
import { looksLikeUrl, toUrl } from "../common/navigate.js";
import { findBookmarkMatches, openBookmark } from "../common/bookmarks.js";

const groupsEl = document.getElementById("groups");
const ungroupedEl = document.getElementById("ungrouped");
const bookmarksEl = document.getElementById("bookmarks");
const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");

// Hand-drawn action icons, not an icon font — stroke="currentColor" so they
// properly inherit theme color/hover states, unlike full-color emoji glyphs.
// Each shows the state that clicking it will *result in* (same convention
// as the plain-text "✕" for close), not the current state — e.g. the
// speaker-with-wave icon means "click to unmute," not "currently unmuted."
const ICON_CLOSE =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_SPEAKER_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v6h4l5 4V5L7 9H3z"/>' +
  '<path d="M16 9a4 4 0 0 1 0 6"/></svg>';
const ICON_SPEAKER_MUTED =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v6h4l5 4V5L7 9H3z"/>' +
  '<path d="M15 9l5 6M20 9l-5 6"/></svg>';
// Inbox tray — deliberately not a star/ribbon: an arrow pointing *into* a
// container reads as a one-way action, not a toggled/current-state
// indicator the way a bookmark star could be misread.
const ICON_INBOX =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v10"/>' +
  '<path d="M8 9l4 4 4-4"/><path d="M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/></svg>';

function iconButton(className, svg, title) {
  const btn = document.createElement("button");
  btn.className = className;
  btn.innerHTML = svg;
  btn.title = title;
  return btn;
}

// Chrome has no chrome.sidePanel.close() — background.js implements the
// disable/re-enable workaround. We only need to tell it which tab we're
// showing for.
async function closePanel() {
  try {
    const win = await chrome.windows.getCurrent();
    const [activeTab] = await chrome.tabs.query({ active: true, windowId: win.id });
    if (!activeTab) return;
    chrome.runtime.sendMessage({ type: "close-panel", tabId: activeTab.id });
  } catch {
    // ignore — closing is a nicety, never worth surfacing an error for
  }
}

// Called after actions that navigate somewhere (switch tab, open bookmark,
// open URL/search) — never after purely in-panel actions like expanding a
// group or muting/closing tabs.
function maybeAutoClose(settings) {
  if (settings?.autoCloseOnAction) closePanel();
}

// Only meaningful in panel-only ("virtual") grouping mode, where there's no
// real chrome.tabGroups.collapsed to read — tracks which domain keys the
// user has manually expanded in this panel session.
const expandedKeys = new Set();

// filterQuery drives live filtering (lowercased, for matching); rawQuery
// keeps the user's original casing/spacing for the Enter-to-open-or-search
// fallback below.
let filterQuery = "";
let rawQuery = "";

function matchesFilter(tab, query) {
  if (!query) return true;
  const haystack = `${tab.title || ""} ${tab.url || ""}`.toLowerCase();
  return haystack.includes(query);
}

searchInput.addEventListener("input", () => {
  rawQuery = searchInput.value;
  filterQuery = rawQuery.trim().toLowerCase();
  searchClear.hidden = !rawQuery;
  render();
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  rawQuery = "";
  filterQuery = "";
  searchClear.hidden = true;
  searchInput.focus();
  render();
});

searchInput.addEventListener("keydown", async (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    closePanel();
    return;
  }
  if (e.key !== "Enter") return;
  const query = rawQuery.trim();
  if (!query) return;

  const win = await chrome.windows.getCurrent();
  const [tabs, settings] = await Promise.all([
    chrome.tabs.query({ windowId: win.id }),
    getSettings(),
  ]);
  const q = query.toLowerCase();
  const matches = tabs.filter((t) => matchesFilter(t, q));

  if (matches.length) {
    if (settings.sortByRecency) matches.sort((a, b) => tabRecency(b) - tabRecency(a));
    const top = matches[0];
    chrome.tabs.update(top.id, { active: true });
    chrome.windows.update(top.windowId, { focused: true });
    maybeAutoClose(settings);
    return;
  }

  // No open tab matches — try a bookmark next (if enabled), then fall back
  // to treating the input as a URL or a search-provider query.
  if (settings.showBookmarks) {
    const bookmarkMatches = await findBookmarkMatches(query);
    if (bookmarkMatches.length) {
      openBookmark(bookmarkMatches[0]);
      searchInput.value = "";
      rawQuery = "";
      filterQuery = "";
      searchClear.hidden = true;
      render();
      maybeAutoClose(settings);
      return;
    }
  }

  if (looksLikeUrl(query)) {
    chrome.tabs.create({ url: toUrl(query) });
  } else {
    chrome.search.query({ text: query, disposition: "NEW_TAB" });
  }

  searchInput.value = "";
  rawQuery = "";
  filterQuery = "";
  searchClear.hidden = true;
  render();
  maybeAutoClose(settings);
});

let renderTimer = null;
function scheduleRender() {
  if (renderTimer) clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    renderTimer = null;
    render().catch((err) => console.error("oh-my-tabs panel render failed", err));
  }, 120);
}

function keyFromGroupTitle(title) {
  const match = /^(.*) \((\d+)\)$/.exec(title || "");
  return match ? match[1] : title || "";
}

// Extension pages are always a secure context, so directly using an
// http:// favIconUrl (which some sites legitimately have) triggers a mixed-
// content warning/block. Only reroute through the _favicon endpoint when
// that's actually a risk — plain http, or no favIconUrl at all (bookmarks)
// — otherwise keep the live URL, since it reflects the current tab's
// favicon exactly (e.g. dynamic unread-count badges), which the _favicon
// endpoint's cached lookup wouldn't.
function faviconSrc(item) {
  const direct = item?.favIconUrl;
  if (direct && !direct.startsWith("http://")) return direct;
  if (!item?.url) return direct || "";
  const endpoint = new URL(chrome.runtime.getURL("_favicon/"));
  endpoint.searchParams.set("pageUrl", item.url);
  endpoint.searchParams.set("size", "16");
  return endpoint.toString();
}

function faviconImg(item, className = "favicon") {
  const img = document.createElement("img");
  img.className = className;
  img.src = faviconSrc(item);
  img.alt = "";
  img.addEventListener("error", () => {
    img.style.visibility = "hidden";
  });
  return img;
}

function hostnameForUrl(rawUrl) {
  try {
    const url = new URL(rawUrl || "");
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function hostnameForTab(tab) {
  return hostnameForUrl(tab.url || tab.pendingUrl || "");
}

function buildTabRow(tab, settings, { showClose = true } = {}) {
  const row = document.createElement("div");
  row.className = "tab-item";
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-label", `Switch to tab: ${tab.title || tab.url || "Untitled"}`);
  row.appendChild(faviconImg(tab));

  const textWrap = document.createElement("div");
  textWrap.className = "tab-text";

  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = tab.title || tab.url || "Untitled";
  title.title = tab.url || "";
  textWrap.appendChild(title);

  if (settings?.showTabDomain) {
    const host = hostnameForTab(tab);
    if (host) {
      const domainEl = document.createElement("span");
      domainEl.className = "tab-domain";
      domainEl.textContent = host;
      textWrap.appendChild(domainEl);
    }
  }

  row.appendChild(textWrap);

  // Only shown for tabs actually making sound, or already muted (so a tab
  // that's gone quiet while muted doesn't lose its only way back to
  // unmuted) — most tabs have neither, so this stays hidden most of the time.
  const isMuted = Boolean(tab.mutedInfo?.muted);
  if (tab.audible || isMuted) {
    const muteBtn = iconButton(
      "tab-mute-btn",
      isMuted ? ICON_SPEAKER_ON : ICON_SPEAKER_MUTED,
      isMuted ? "Unmute tab" : "Mute tab"
    );
    muteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.tabs.update(tab.id, { muted: !isMuted });
    });
    row.appendChild(muteBtn);
  }

  if (showClose) {
    const bookmarkBtn = iconButton(
      "tab-bookmark-btn",
      ICON_INBOX,
      "Send to bookmarks (closes the tab)"
    );
    bookmarkBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.bookmarks.create({ title: tab.title || tab.url, url: tab.url });
      chrome.tabs.remove(tab.id);
    });
    row.appendChild(bookmarkBtn);

    const closeBtn = iconButton("close-x", ICON_CLOSE, "Close tab");
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.tabs.remove(tab.id);
    });
    row.appendChild(closeBtn);
  }

  const activate = () => {
    chrome.tabs.update(tab.id, { active: true });
    chrome.windows.update(tab.windowId, { focused: true });
    maybeAutoClose(settings);
  };

  row.addEventListener("click", (e) => {
    e.stopPropagation();
    activate();
  });

  row.addEventListener("keydown", (e) => {
    // Only react when the row itself is the focused/target element — a
    // bubbled Enter/Space from the nested close button is its own action.
    if (e.target !== row) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate();
    }
  });

  return row;
}

// `colorName` and `collapsed` are supplied by the caller so this same
// renderer works whether the group is a real chrome.tabGroups group (native
// mode) or a purely computed bucket that never touches the browser's actual
// tabs (panel-only mode). `onToggle` performs whichever action fits.
function buildGroupRow({ key, tabs, colorName, collapsed, onToggle }, settings) {
  const row = document.createElement("div");
  row.className = "group-row";

  const header = document.createElement("div");
  header.className = "group-header";
  header.tabIndex = 0;
  header.setAttribute("role", "button");
  header.setAttribute(
    "aria-label",
    tabs.length === 1
      ? `Switch to tab in ${key}`
      : `${key}, ${tabs.length} tabs, toggle expanded list`
  );
  header.style.setProperty("--dot-color", cssColor(colorName));

  const repTab = tabs.find((t) => t.active) || tabs[0];

  if (settings.displayMode === "icon" || settings.displayMode === "icon-domain") {
    header.appendChild(faviconImg(repTab));
  }
  if (settings.displayMode === "domain" || settings.displayMode === "icon-domain") {
    const domainText = document.createElement("span");
    domainText.className = "domain-text";
    domainText.textContent = key;
    header.appendChild(domainText);
  } else {
    const spacer = document.createElement("span");
    spacer.className = "domain-text";
    header.appendChild(spacer);
  }

  const badge = document.createElement("span");
  badge.className = "count-badge";
  badge.textContent = String(tabs.length);
  header.appendChild(badge);

  const actions = document.createElement("div");
  actions.className = "actions";

  // Only shown when at least one tab in the group is actually audible or
  // already muted — same reasoning as the per-tab mute button, and avoids
  // showing "Mute all" on groups where nothing has ever made a sound.
  if (tabs.some((t) => t.audible || t.mutedInfo?.muted)) {
    const allMuted = tabs.every((t) => t.mutedInfo && t.mutedInfo.muted);
    const muteBtn = iconButton(
      "",
      allMuted ? ICON_SPEAKER_ON : ICON_SPEAKER_MUTED,
      allMuted ? "Unmute all" : "Mute all"
    );
    muteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      for (const t of tabs) chrome.tabs.update(t.id, { muted: !allMuted });
    });
    actions.appendChild(muteBtn);
  }

  const closeBtn = iconButton("", ICON_CLOSE, "Close all in group");
  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    chrome.tabs.remove(tabs.map((t) => t.id));
  });
  actions.appendChild(closeBtn);

  header.appendChild(actions);

  const toggleOrActivate = () => {
    if (tabs.length === 1) {
      chrome.tabs.update(tabs[0].id, { active: true });
      chrome.windows.update(tabs[0].windowId, { focused: true });
      maybeAutoClose(settings);
      return;
    }
    // Expanding/collapsing a group is an in-panel action, not a navigation —
    // never auto-close for this branch.
    onToggle();
  };

  header.addEventListener("click", (e) => {
    if (e.target.closest(".actions")) return;
    toggleOrActivate();
  });

  header.addEventListener("keydown", (e) => {
    // Only react when the header itself is the focused/target element — a
    // bubbled Enter/Space from a nested mute/close button is its own action.
    if (e.target !== header) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleOrActivate();
    }
  });

  row.appendChild(header);

  const tabList = document.createElement("div");
  tabList.className = "tab-list";
  tabList.hidden = collapsed;
  for (const tab of tabs) tabList.appendChild(buildTabRow(tab, settings));
  row.appendChild(tabList);

  const flyout = document.createElement("div");
  flyout.className = "preview-flyout";
  for (const tab of tabs) flyout.appendChild(buildTabRow(tab, settings, { showClose: true }));
  row.appendChild(flyout);

  return row;
}

function cssColor(name) {
  const map = {
    grey: "#9aa0a6",
    blue: "#4285f4",
    red: "#ea4335",
    yellow: "#fbbc04",
    green: "#34a853",
    pink: "#ff8bcb",
    purple: "#a142f4",
    cyan: "#24c1e0",
    orange: "#fa903e",
  };
  return map[name] || "transparent";
}

// tab.lastAccessed (Chrome/Edge 121+) is a real MRU timestamp updated every
// time a tab becomes focused — unlike the `active` flag, it's set for every
// tab, so it lets us rank by recency instead of just knowing the one
// currently-active tab. Falls back to 0 (stable/native order) on older
// browsers where the field is undefined.
function tabRecency(tab) {
  return typeof tab.lastAccessed === "number" ? tab.lastAccessed : 0;
}

function renderEmptyState() {
  const empty = document.createElement("div");
  empty.className = "empty-state";
  empty.textContent = filterQuery
    ? `No open tabs match "${rawQuery.trim()}" — press Enter to open it.`
    : "No domain groups yet. Open a few tabs on the same site.";
  groupsEl.appendChild(empty);
}

function renderUngrouped(list, settings) {
  ungroupedEl.innerHTML = "";
  if (!list.length) return;
  const label = document.createElement("div");
  label.className = "section-label";
  label.textContent = "Other tabs";
  ungroupedEl.appendChild(label);
  for (const tab of list) ungroupedEl.appendChild(buildTabRow(tab, settings));
}

function buildBookmarkRow(bookmark, settings) {
  const row = document.createElement("div");
  row.className = "tab-item";
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-label", `Open bookmark: ${bookmark.title || bookmark.url}`);
  row.appendChild(faviconImg(bookmark));

  const textWrap = document.createElement("div");
  textWrap.className = "tab-text";

  const title = document.createElement("span");
  title.className = "tab-title";
  title.textContent = bookmark.title || bookmark.url;
  title.title = bookmark.url;
  textWrap.appendChild(title);

  if (settings?.showTabDomain) {
    const host = hostnameForUrl(bookmark.url);
    if (host) {
      const domainEl = document.createElement("span");
      domainEl.className = "tab-domain";
      domainEl.textContent = host;
      textWrap.appendChild(domainEl);
    }
  }

  row.appendChild(textWrap);

  const activate = () => {
    openBookmark(bookmark);
    maybeAutoClose(settings);
  };

  row.addEventListener("click", (e) => {
    e.stopPropagation();
    activate();
  });

  row.addEventListener("keydown", (e) => {
    if (e.target !== row) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate();
    }
  });

  return row;
}

function renderBookmarks(list, settings) {
  bookmarksEl.innerHTML = "";
  if (!list.length) return;
  const label = document.createElement("div");
  label.className = "section-label";
  label.textContent = "Bookmarks";
  bookmarksEl.appendChild(label);
  for (const bookmark of list) bookmarksEl.appendChild(buildBookmarkRow(bookmark, settings));
}

// Native mode: groups mirror real chrome.tabGroups (created/collapsed by
// background.js), so the browser's own tab strip is also collapsed to one
// pill per domain.
async function renderNative(windowId, settings) {
  const [tabs, groups] = await Promise.all([
    chrome.tabs.query({ windowId }),
    chrome.tabGroups.query({ windowId }),
  ]);

  const groupsById = new Map(groups.map((g) => [g.id, g]));
  const tabsByGroup = new Map();
  let ungrouped = [];

  for (const tab of tabs) {
    if (tab.groupId != null && tab.groupId !== -1 && groupsById.has(tab.groupId)) {
      if (!tabsByGroup.has(tab.groupId)) tabsByGroup.set(tab.groupId, []);
      tabsByGroup.get(tab.groupId).push(tab);
    } else if (!tab.pinned) {
      ungrouped.push(tab);
    }
  }

  if (filterQuery) {
    for (const [groupId, groupTabs] of [...tabsByGroup]) {
      const filtered = groupTabs.filter((t) => matchesFilter(t, filterQuery));
      if (filtered.length) tabsByGroup.set(groupId, filtered);
      else tabsByGroup.delete(groupId);
    }
    ungrouped = ungrouped.filter((t) => matchesFilter(t, filterQuery));
  }

  let orderedGroups = groups.filter((g) => (tabsByGroup.get(g.id) || []).length);
  if (settings.sortByRecency) {
    for (const groupTabs of tabsByGroup.values()) {
      groupTabs.sort((a, b) => tabRecency(b) - tabRecency(a));
    }
    ungrouped.sort((a, b) => tabRecency(b) - tabRecency(a));
    orderedGroups = orderedGroups
      .map((group) => ({
        group,
        recency: Math.max(0, ...tabsByGroup.get(group.id).map(tabRecency)),
      }))
      .sort((a, b) => b.recency - a.recency)
      .map((entry) => entry.group);
  }

  groupsEl.innerHTML = "";
  if (orderedGroups.length === 0) {
    // Don't show "no match" here if the match is sitting in Other Tabs below
    // — one message for the whole panel is enough.
    if (!(filterQuery && ungrouped.length)) renderEmptyState();
  } else {
    for (const group of orderedGroups) {
      const groupTabs = tabsByGroup.get(group.id) || [];
      if (!groupTabs.length) continue;
      if (groupTabs.length === 1) {
        groupsEl.appendChild(buildTabRow(groupTabs[0], settings));
        continue;
      }
      const key = keyFromGroupTitle(group.title);
      groupsEl.appendChild(
        buildGroupRow(
          {
            key,
            tabs: groupTabs,
            colorName: group.color,
            // While filtering, force every remaining group open so matches
            // aren't hidden behind a click — this only affects what the
            // panel renders, not the real tab group's own collapsed state.
            collapsed: filterQuery ? false : group.collapsed,
            onToggle: () => chrome.tabGroups.update(group.id, { collapsed: !group.collapsed }),
          },
          settings
        )
      );
    }
  }

  renderUngrouped(ungrouped, settings);
}

// Panel-only ("virtual") mode: the browser's real tabs are never grouped —
// background.js leaves them alone entirely. This computes the exact same
// domain buckets from scratch, purely to decide what the panel displays.
async function renderVirtual(windowId, settings) {
  const tabs = await chrome.tabs.query({ windowId });

  const byKey = new Map();
  let ungrouped = [];

  for (const tab of tabs) {
    if (tab.pinned) continue;

    const rawUrl = tab.url || tab.pendingUrl || "";
    let parsed = null;
    try {
      parsed = new URL(rawUrl);
    } catch {
      // leave parsed as null
    }

    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      ungrouped.push(tab);
      continue;
    }

    const key = getGroupKey(parsed.hostname, settings.considerSubdomains);
    if (settings.excludedDomains.includes(key)) {
      ungrouped.push(tab);
      continue;
    }

    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(tab);
  }

  if (filterQuery) {
    for (const [key, keyTabs] of [...byKey]) {
      const filtered = keyTabs.filter((t) => matchesFilter(t, filterQuery));
      if (filtered.length) byKey.set(key, filtered);
      else byKey.delete(key);
    }
    ungrouped = ungrouped.filter((t) => matchesFilter(t, filterQuery));
  }

  const keyGroups = [];
  for (const [key, keyTabs] of byKey) {
    if (keyTabs.length < settings.minTabsToGroup) {
      ungrouped.push(...keyTabs);
    } else {
      keyGroups.push({ key, tabs: keyTabs });
    }
  }

  if (settings.sortByRecency) {
    for (const g of keyGroups) g.tabs.sort((a, b) => tabRecency(b) - tabRecency(a));
    ungrouped.sort((a, b) => tabRecency(b) - tabRecency(a));
    keyGroups.sort(
      (a, b) =>
        Math.max(0, ...b.tabs.map(tabRecency)) - Math.max(0, ...a.tabs.map(tabRecency))
    );
  } else {
    keyGroups.sort((a, b) => a.key.localeCompare(b.key));
  }

  groupsEl.innerHTML = "";
  if (keyGroups.length === 0) {
    // Don't show "no match" here if the match is sitting in Other Tabs below
    // — one message for the whole panel is enough.
    if (!(filterQuery && ungrouped.length)) renderEmptyState();
  } else {
    for (const { key, tabs: keyTabs } of keyGroups) {
      if (keyTabs.length === 1) {
        groupsEl.appendChild(buildTabRow(keyTabs[0], settings));
        continue;
      }
      groupsEl.appendChild(
        buildGroupRow(
          {
            key,
            tabs: keyTabs,
            colorName: colorForKey(key),
            // While filtering, force every remaining group open so matches
            // aren't hidden behind a click — doesn't touch expandedKeys
            // itself, so the manual expand/collapse state is unaffected
            // once the filter is cleared.
            collapsed: filterQuery ? false : !expandedKeys.has(key),
            onToggle: () => {
              if (expandedKeys.has(key)) expandedKeys.delete(key);
              else expandedKeys.add(key);
              scheduleRender();
            },
          },
          settings
        )
      );
    }
  }

  renderUngrouped(ungrouped, settings);
}

// When filtering has narrowed things down to exactly one item that Enter
// would act on, highlight it. Mirrors the Enter handler's own priority: an
// open-tab match wins over a bookmark match, so only fall through to
// highlighting a single bookmark when there are zero tab matches.
function highlightSingleMatch() {
  if (!filterQuery) return;
  const tabItems = [
    ...groupsEl.querySelectorAll(".tab-item"),
    ...ungroupedEl.querySelectorAll(".tab-item"),
  ];
  if (tabItems.length === 1) {
    tabItems[0].classList.add("single-match");
    return;
  }
  if (tabItems.length === 0) {
    const bookmarkItems = bookmarksEl.querySelectorAll(".tab-item");
    if (bookmarkItems.length === 1) bookmarkItems[0].classList.add("single-match");
  }
}

async function render() {
  const win = await chrome.windows.getCurrent();
  const settings = await getSettings();
  if (settings.nativeGrouping) {
    await renderNative(win.id, settings);
  } else {
    await renderVirtual(win.id, settings);
  }

  if (settings.showBookmarks && filterQuery) {
    const bookmarkMatches = await findBookmarkMatches(rawQuery.trim());
    renderBookmarks(bookmarkMatches, settings);
  } else {
    renderBookmarks([], settings);
  }

  highlightSingleMatch();
}

const events = [
  chrome.tabs.onCreated,
  chrome.tabs.onRemoved,
  chrome.tabs.onUpdated,
  chrome.tabs.onMoved,
  chrome.tabs.onActivated,
  chrome.tabs.onAttached,
  chrome.tabs.onDetached,
  chrome.tabGroups.onCreated,
  chrome.tabGroups.onRemoved,
  chrome.tabGroups.onUpdated,
  chrome.tabGroups.onMoved,
];
for (const evt of events) evt.addListener(scheduleRender);
chrome.storage.onChanged.addListener(scheduleRender);

searchInput.focus();
render();
