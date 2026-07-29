// A real extension page (loaded in an iframe by overlay.js, the content
// script that draws over the host page) — NOT a content script, so it has
// direct chrome.tabs/chrome.bookmarks access, same as the side panel. This
// also means keystrokes here can never bubble into the host page's own
// event system at all (separate document/origin), which is what actually
// fixes both the Jira-shortcut leak and the site-permission-prompt issue:
// typing here can no longer be mistaken for interacting with the host page.
import { getSettings } from "../common/storage.js";
import { findBookmarkMatches, openBookmark } from "../common/bookmarks.js";
import { buildActions } from "../common/openUrlOrSearch.js";

const input = document.getElementById("search-input");
const actionsRow = document.getElementById("actions-row");
const resultsEl = document.getElementById("results");

function postToParent(message) {
  window.parent.postMessage({ source: "oh-my-tabs-overlay", ...message }, "*");
}

function close() {
  postToParent({ type: "close" });
}

function reportHeight() {
  requestAnimationFrame(() => {
    postToParent({ type: "resize", height: document.documentElement.scrollHeight });
  });
}

// Ranked action list (search-provider matches, the built-in URL/search
// fallback, then unmatched providers) for whatever's currently typed — see
// buildActions() for the ranking rules.
let actions = [];
let actionIndex = 0;

async function runSelectedAction() {
  const query = input.value.trim();
  if (!query || !actions[actionIndex]) return;
  await actions[actionIndex].execute();
  close();
}

const ACTION_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M17 7H7M17 7V17" /></svg>';

// Every ranked action gets its own chip — clicking one runs it immediately
// (no need to Tab to it first), and Tab/Shift+Tab moves which chip is
// "selected" for Enter to run.
function renderActions() {
  actionsRow.innerHTML = "";
  actionsRow.hidden = actions.length === 0;
  actions.forEach((action, i) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "action-chip";
    if (i === actionIndex) chip.classList.add("selected");
    chip.title = action.hint;
    chip.innerHTML = ACTION_ICON;
    chip.append(document.createTextNode(action.label));
    chip.addEventListener("mousedown", (e) => e.stopPropagation());
    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      actionIndex = i;
      runSelectedAction();
    });
    actionsRow.appendChild(chip);
  });
  reportHeight();
}

// Wraps around at either end, like moveSelection below.
function moveAction(delta) {
  if (actions.length < 2) return;
  actionIndex = (actionIndex + delta + actions.length) % actions.length;
  renderActions();
}

let items = []; // flat list of {type: 'tab'|'bookmark', data, showTabDomain}
let selectedIndex = 0;

// Extension pages are always a secure context, so directly using an
// http:// favIconUrl (which some sites legitimately have) triggers a mixed-
// content warning/block. Only reroute through the _favicon endpoint when
// that's actually a risk — plain http, or no favIconUrl at all (bookmarks)
// — otherwise keep the live URL, since it reflects the current tab's
// favicon exactly (e.g. dynamic unread-count badges), which the _favicon
// endpoint's cached lookup wouldn't.
function faviconSrc(tabOrBookmark) {
  const direct = tabOrBookmark.favIconUrl;
  if (direct && !direct.startsWith("http://")) return direct;
  const endpoint = new URL(chrome.runtime.getURL("_favicon/"));
  endpoint.searchParams.set("pageUrl", tabOrBookmark.url || "");
  endpoint.searchParams.set("size", "16");
  return endpoint.toString();
}

function hostnameFor(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function buildRow(entry, showTabDomain, hotkeyNumber) {
  const row = document.createElement("div");
  row.className = "row";

  const hotkey = document.createElement("span");
  hotkey.className = "hotkey";
  if (hotkeyNumber != null) {
    hotkey.textContent = String(hotkeyNumber);
    hotkey.title = `Alt+${hotkeyNumber}`;
  } else {
    hotkey.style.visibility = "hidden";
  }
  row.appendChild(hotkey);

  const img = document.createElement("img");
  img.className = "favicon";
  img.src = faviconSrc(entry.data);
  img.alt = "";
  img.addEventListener("error", () => {
    img.style.visibility = "hidden";
  });
  row.appendChild(img);

  const text = document.createElement("div");
  text.className = "text";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = entry.data.title || entry.data.url || "Untitled";
  text.appendChild(title);
  if (showTabDomain) {
    const host = hostnameFor(entry.data.url);
    if (host) {
      const domain = document.createElement("div");
      domain.className = "domain";
      domain.textContent = host;
      text.appendChild(domain);
    }
  }
  row.appendChild(text);

  if (entry.type === "tab") {
    const closeBtn = document.createElement("button");
    closeBtn.className = "close-x";
    closeBtn.textContent = "✕";
    closeBtn.title = "Close tab";
    closeBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.tabs.remove(entry.data.id);
      items = items.filter((i) => i !== entry);
      selectedIndex = Math.min(selectedIndex, items.length - 1);
      renderRows();
    });
    row.appendChild(closeBtn);
  }

  row.addEventListener("click", () => activate(entry));
  return row;
}

function activate(entry) {
  if (entry.type === "tab") {
    chrome.tabs.update(entry.data.id, { active: true });
    chrome.windows.update(entry.data.windowId, { focused: true });
  } else {
    openBookmark(entry.data);
  }
  close();
}

function renderRows() {
  resultsEl.innerHTML = "";
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No open tabs match — press Enter to open it.";
    resultsEl.appendChild(empty);
    reportHeight();
    return;
  }
  const sectionsSeen = new Set();
  items.forEach((entry, i) => {
    if (!sectionsSeen.has(entry.type)) {
      sectionsSeen.add(entry.type);
      const label = document.createElement("div");
      label.className = "section-label";
      label.textContent = entry.type === "tab" ? "Open tabs" : "Bookmarks";
      resultsEl.appendChild(label);
    }
    const row = buildRow(entry, entry.showTabDomain, i < 9 ? i + 1 : null);
    if (i === selectedIndex) row.classList.add("selected");
    resultsEl.appendChild(row);
  });
  reportHeight();
}

let requestId = 0;
async function runQuery(rawQuery) {
  const thisRequest = ++requestId;
  const trimmed = rawQuery.trim();
  const query = trimmed.toLowerCase();

  // These two don't depend on each other — run them concurrently rather
  // than one-after-another, since each chrome.* call has its own real IPC
  // round-trip cost that adds up when serialized.
  const [settings, currentTab] = await Promise.all([
    getSettings(),
    chrome.tabs.getCurrent().catch(() => undefined),
  ]);
  if (thisRequest !== requestId) return;

  actions = trimmed ? buildActions(trimmed, settings) : [];
  actionIndex = 0;
  renderActions();

  const windowId = currentTab?.windowId;
  const currentTabId = currentTab?.id;

  // Tabs and bookmarks are independent lookups too.
  const [rawTabs, bookmarks] = await Promise.all([
    windowId != null ? chrome.tabs.query({ windowId }) : Promise.resolve([]),
    settings.showBookmarks && trimmed ? findBookmarkMatches(trimmed) : Promise.resolve([]),
  ]);

  if (thisRequest !== requestId) return; // a newer keystroke already superseded this

  // No benefit in offering the tab the overlay is sitting on top of.
  let tabs = rawTabs.filter((t) => !t.pinned && t.id !== currentTabId);
  if (query) {
    tabs = tabs.filter((t) => `${t.title || ""} ${t.url || ""}`.toLowerCase().includes(query));
  }
  if (settings.sortByRecency) {
    tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  }
  tabs = tabs.slice(0, 30);

  items = [
    ...tabs.map((t) => ({ type: "tab", data: t, showTabDomain: settings.showTabDomain })),
    ...bookmarks.map((b) => ({ type: "bookmark", data: b, showTabDomain: settings.showTabDomain })),
  ];
  // Auto-select the top match, like a browser address bar's suggestion
  // list. Shift+Enter (or clicking an action chip) always bypasses whatever
  // tab/bookmark is selected and runs the selected action instead.
  selectedIndex = items.length ? 0 : -1;
  renderRows();
}

// items.length acts as the "nothing selected" wraparound point: -1 -> 0 ->
// 1 -> ... -> last -> -1 -> ...
function moveSelection(delta) {
  if (!items.length) return;
  selectedIndex += delta;
  if (selectedIndex >= items.length) selectedIndex = -1;
  if (selectedIndex < -1) selectedIndex = items.length - 1;
  renderRows();
}

input.addEventListener("input", () => {
  runQuery(input.value);
});

// Digit codes (not e.key) so this works regardless of keyboard layout —
// Alt rather than a plain digit, since 1-9 must stay typeable as ordinary
// search text (years, numeric URLs, etc.).
const HOTKEY_CODES = [
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "Digit5",
  "Digit6",
  "Digit7",
  "Digit8",
  "Digit9",
];

input.addEventListener("keydown", (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    const idx = HOTKEY_CODES.indexOf(e.code);
    if (idx !== -1) {
      e.preventDefault();
      if (items[idx]) activate(items[idx]);
      return;
    }
  }
  if (e.key === "Escape") {
    e.preventDefault();
    close();
    return;
  }
  if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey && actions.length > 1) {
    e.preventDefault();
    moveAction(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.key === "ArrowDown") {
    e.preventDefault();
    moveSelection(1);
    return;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    moveSelection(-1);
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) {
      runSelectedAction();
      return;
    }
    if (selectedIndex >= 0 && items[selectedIndex]) {
      activate(items[selectedIndex]);
      return;
    }
    runSelectedAction();
  }
});

input.focus();
runQuery("");
