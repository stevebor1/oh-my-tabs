import { getGroupKey } from "./common/domain.js";
import { colorForKey } from "./common/colors.js";
import { getSettings, onSettingsChanged } from "./common/storage.js";

const pendingWindows = new Map();
const DEBOUNCE_MS = 400;

function scheduleReorganize(windowId) {
  if (windowId == null || windowId === chrome.windows.WINDOW_ID_NONE) return;
  if (pendingWindows.has(windowId)) clearTimeout(pendingWindows.get(windowId));
  pendingWindows.set(
    windowId,
    setTimeout(() => {
      pendingWindows.delete(windowId);
      reorganizeWindow(windowId).catch((err) =>
        console.error("oh-my-tabs: reorganize failed", err)
      );
    }, DEBOUNCE_MS)
  );
}

function keyFromGroupTitle(title) {
  const match = /^(.*) \(\d+\)$/.exec(title || "");
  return match ? match[1] : title || "";
}

async function reorganizeWindow(windowId) {
  const settings = await getSettings();

  if (!settings.nativeGrouping) {
    await releaseManagedGroups(windowId);
    return;
  }

  const tabs = await chrome.tabs.query({ windowId });

  const groupsByKey = new Map();
  for (const tab of tabs) {
    if (tab.pinned) continue;
    const rawUrl = tab.url || tab.pendingUrl || "";
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;

    const key = getGroupKey(parsed.hostname, settings.considerSubdomains);
    if (settings.excludedDomains.includes(key)) continue;

    if (!groupsByKey.has(key)) groupsByKey.set(key, []);
    groupsByKey.get(key).push(tab);
  }

  const existingGroups = await chrome.tabGroups.query({ windowId });
  const existingGroupByKey = new Map();
  for (const group of existingGroups) {
    existingGroupByKey.set(keyFromGroupTitle(group.title), group);
  }

  for (const [key, keyTabs] of groupsByKey) {
    const existingGroup = existingGroupByKey.get(key);

    if (keyTabs.length < settings.minTabsToGroup) {
      if (existingGroup) {
        const idsInGroup = keyTabs
          .filter((t) => t.groupId === existingGroup.id)
          .map((t) => t.id);
        if (idsInGroup.length) {
          await chrome.tabs.ungroup(idsInGroup).catch(() => {});
        }
      }
      continue;
    }

    const desiredTitle = `${key} (${keyTabs.length})`;
    const tabIds = keyTabs.map((t) => t.id);

    if (existingGroup) {
      const idsNotInGroup = keyTabs
        .filter((t) => t.groupId !== existingGroup.id)
        .map((t) => t.id);
      if (idsNotInGroup.length) {
        await chrome.tabs.group({ groupId: existingGroup.id, tabIds: idsNotInGroup });
      }
      if (existingGroup.title !== desiredTitle) {
        await chrome.tabGroups.update(existingGroup.id, { title: desiredTitle });
      }
      await maybeCollapse(existingGroup.id, keyTabs, settings);
    } else {
      const newGroupId = await chrome.tabs.group({ tabIds, createProperties: { windowId } });
      await chrome.tabGroups.update(newGroupId, {
        title: desiredTitle,
        color: colorForKey(key),
      });
      await maybeCollapse(newGroupId, keyTabs, settings);
    }
  }
}

// Undoes grouping this extension previously created, when the user turns
// nativeGrouping off — identifies "our" groups by the "key (count)" title
// convention rather than touching groups the user made by hand.
async function releaseManagedGroups(windowId) {
  const existingGroups = await chrome.tabGroups.query({ windowId });
  const managed = existingGroups.filter((g) => /^(.*) \(\d+\)$/.test(g.title || ""));
  if (!managed.length) return;

  const tabs = await chrome.tabs.query({ windowId });
  for (const group of managed) {
    const idsInGroup = tabs.filter((t) => t.groupId === group.id).map((t) => t.id);
    if (idsInGroup.length) await chrome.tabs.ungroup(idsInGroup).catch(() => {});
  }
}

async function maybeCollapse(groupId, keyTabs, settings) {
  if (!settings.autoCollapse) return;
  const hasActiveTab = keyTabs.some((t) => t.active);
  if (hasActiveTab) return;
  const group = await chrome.tabGroups.get(groupId).catch(() => null);
  if (group && !group.collapsed) {
    await chrome.tabGroups.update(groupId, { collapsed: true }).catch(() => {});
  }
}

chrome.tabs.onCreated.addListener((tab) => scheduleReorganize(tab.windowId));
chrome.tabs.onRemoved.addListener((_tabId, removeInfo) => {
  if (!removeInfo.isWindowClosing) scheduleReorganize(removeInfo.windowId);
});
chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === "complete" || changeInfo.pinned !== undefined) {
    scheduleReorganize(tab.windowId);
  }
});
chrome.tabs.onAttached.addListener((_tabId, attachInfo) =>
  scheduleReorganize(attachInfo.newWindowId)
);
chrome.tabs.onActivated.addListener(({ windowId }) => scheduleReorganize(windowId));

onSettingsChanged(async () => {
  const windows = await chrome.windows.getAll();
  for (const win of windows) scheduleReorganize(win.id);
});

async function reorganizeAllWindows() {
  const windows = await chrome.windows.getAll();
  for (const win of windows) scheduleReorganize(win.id);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  reorganizeAllWindows();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  reorganizeAllWindows();
});

// Global shortcuts (see manifest "commands") — work from any tab, not just
// while the side panel has focus.
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id == null) return;

  if (command === "open-side-panel") {
    if (tab.windowId == null) return;
    // Must be the very first thing called here, no preceding await: it
    // only works inside the user-gesture context of this event, and any
    // await before it (even a fast one) drops out of that context and
    // makes the call silently do nothing.
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    return;
  }

  if (command === "focus-search") {
    // Injects the quick-search overlay directly into the current page
    // instead of opening the side panel: content scripts don't have the
    // sidePanel-close fragility (see below), since "closing" an overlay is
    // just removing DOM we created ourselves.
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["overlay/overlay.js"] })
      .catch(() => {
        // Fails on browser-internal pages (chrome://, the Web Store, etc.)
        // where content scripts can't run — nothing to do about that.
      });
  }
});

// There's no chrome.sidePanel.close(). The documented workaround is to
// briefly disable the panel for the specific tab it's showing (which closes
// it) and then re-enable so the tab can still open it later. This has to
// live here rather than in sidepanel.js — disabling the panel tears down
// its own document immediately, which would kill a timer scheduled there
// before it could re-enable itself.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "close-panel" || message.tabId == null) return;
  const tabId = message.tabId;
  chrome.sidePanel
    .setOptions({ tabId, enabled: false })
    .then(() => {
      setTimeout(() => {
        chrome.sidePanel
          .setOptions({ tabId, enabled: true, path: "sidepanel/sidepanel.html" })
          .catch(() => {});
      }, 300);
    })
    .catch(() => {});
});
