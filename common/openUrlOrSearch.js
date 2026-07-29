import { looksLikeUrl, toUrl } from "./navigate.js";
import { rankProviders, buildProviderUrl } from "./searchProviders.js";

// Reduces a URL to the portion that has to match at a given granularity, so
// e.g. a trailing slash or a differing query string doesn't cause a false
// mismatch (or a false match, for "domain"/"path" levels that intentionally
// ignore query params). www. is stripped so github.com and www.github.com
// count as the same domain.
function normalizeForMatch(urlString, matchLevel) {
  try {
    const u = new URL(urlString);
    const hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = u.pathname.replace(/\/+$/, "");
    if (matchLevel === "domain") return hostname;
    if (matchLevel === "full") return `${hostname}${pathname}${u.search}`;
    return `${hostname}${pathname}`; // "path" (default)
  } catch {
    return null;
  }
}

// Searches all windows, matching openBookmark's existing-tab check — the
// point is avoiding a duplicate tab, regardless of which window it's in.
async function findMatchingOpenTab(targetUrl, matchLevel) {
  const key = normalizeForMatch(targetUrl, matchLevel);
  if (!key) return null;
  const tabs = await chrome.tabs.query({});
  return tabs.find((t) => t.url && normalizeForMatch(t.url, matchLevel) === key) || null;
}

async function navigateToUrl(targetUrl, settings) {
  if (settings.shiftEnterMatchExisting) {
    const match = await findMatchingOpenTab(targetUrl, settings.shiftEnterMatchLevel);
    if (match) {
      chrome.tabs.update(match.id, { active: true });
      chrome.windows.update(match.windowId, { focused: true });
      return;
    }
  }
  chrome.tabs.create({ url: targetUrl });
}

export async function openUrlOrSearch(query, settings) {
  if (!looksLikeUrl(query)) {
    chrome.search.query({ text: query, disposition: "NEW_TAB" });
    return;
  }
  await navigateToUrl(toUrl(query), settings);
}

// Enabled, fully-filled-in rows from the options page's provider table —
// incomplete rows (still being typed in) are dropped here rather than in the
// options page itself, so an in-progress edit doesn't vanish mid-entry.
function getAllProviders(settings) {
  return (settings.searchProviders || []).filter((p) => p.enabled && p.name && p.urlTemplate);
}

// The action used for non-URL text once no other provider's pattern claims
// it: either today's browser-search behavior, or a specific provider the
// user picked as the default (Options → "Default search action") — which
// always wins here regardless of whether its own pattern matched, since
// picking a default is an explicit "always use this" choice.
function buildDefaultAction(query, settings, chosenDefault) {
  if (looksLikeUrl(query)) {
    const targetUrl = toUrl(query);
    return {
      id: "default",
      label: "Open as URL",
      hint: targetUrl,
      execute: () => navigateToUrl(targetUrl, settings),
    };
  }

  if (chosenDefault) {
    return {
      id: "default",
      label: chosenDefault.name,
      hint: buildProviderUrl(chosenDefault, query, null),
      execute: () => chrome.tabs.create({ url: buildProviderUrl(chosenDefault, query, null) }),
    };
  }

  return {
    id: "default",
    label: "Search",
    hint: `Search the web for "${query}"`,
    execute: () => chrome.search.query({ text: query, disposition: "NEW_TAB" }),
  };
}

// Ranked list of actions the overlay's action chips can offer for a typed
// query: configured providers whose pattern matches the query come first
// (best guess), the default action (see buildDefaultAction) is woven in
// right after them (or first, if nothing matched, preserving today's
// behavior), and any remaining providers whose pattern didn't fire trail at
// the end — still reachable, just not suggested.
export function buildActions(query, settings) {
  const allProviders = getAllProviders(settings);
  const chosenDefault = allProviders.find((p) => p.id === settings.defaultProviderId) || null;
  // The chosen default is represented by the default slot itself, not also
  // as a separate ranked chip — avoids listing it twice.
  const rankable = chosenDefault ? allProviders.filter((p) => p !== chosenDefault) : allProviders;

  const ranked = rankProviders(query, rankable);
  const matchedCount = ranked.filter((r) => r.match).length;

  const providerActions = ranked.map(({ provider, match }) => ({
    id: `provider:${provider.id}`,
    label: provider.name,
    hint: buildProviderUrl(provider, query, match),
    execute: () => chrome.tabs.create({ url: buildProviderUrl(provider, query, match) }),
  }));

  const defaultAction = buildDefaultAction(query, settings, chosenDefault);

  if (matchedCount === 0) return [defaultAction, ...providerActions];
  return [
    ...providerActions.slice(0, matchedCount),
    defaultAction,
    ...providerActions.slice(matchedCount),
  ];
}
