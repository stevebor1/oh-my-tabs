const BOOKMARK_MATCH_LIMIT = 20;

// chrome.bookmarks.search(query) can also return folders (no `.url`); only
// keep actual bookmarks, and cap how many we show.
export async function findBookmarkMatches(query) {
  const results = await chrome.bookmarks.search(query);
  return results.filter((b) => b.url).slice(0, BOOKMARK_MATCH_LIMIT);
}

export async function openBookmark(bookmark) {
  let existing = [];
  try {
    existing = await chrome.tabs.query({ url: bookmark.url });
  } catch {
    existing = [];
  }
  if (existing.length) {
    const top = existing[0];
    chrome.tabs.update(top.id, { active: true });
    chrome.windows.update(top.windowId, { focused: true });
  } else {
    chrome.tabs.create({ url: bookmark.url });
  }
}
