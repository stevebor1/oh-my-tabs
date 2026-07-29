// Catalog for the options page's "known providers" picker (the caret next
// to "+ Add provider") — NOT a settings default. Picking one inserts a
// fresh, pre-filled, enabled row into settings.searchProviders; nothing
// downstream ever reads this catalog directly, and once inserted a row is
// indistinguishable from one the user typed in from scratch. Kept out of
// the stored default so a fresh install's table starts empty rather than
// pre-cluttered with disabled rows to scroll past.
//
// The three Atlassian entries need a real subdomain in place of "yourteam"
// — the options page focuses that field after inserting them.
//
// ChatGPT and Perplexity are included because both currently document/
// support a plain "?q=" query-string entry point for prefilling a prompt.
// Deliberately left out: Claude.ai, Gemini, Copilot, Grok, etc. — none has a
// public, stable query-param-prefill URL I could confirm (Grok specifically:
// only third-party "prompt link generator" sites claim a "?q=" param, no
// official docs or concrete example found), and this project avoids
// guessing at undocumented behavior. Add any of those yourself with
// "+ Add provider" if you've verified one works for you.
export const KNOWN_PROVIDERS = [
  { id: "google", name: "Google", urlTemplate: "https://www.google.com/search?q={query}", pattern: "" },
  { id: "duckduckgo", name: "DuckDuckGo", urlTemplate: "https://duckduckgo.com/?q={query}", pattern: "" },
  { id: "bing", name: "Bing", urlTemplate: "https://www.bing.com/search?q={query}", pattern: "" },
  { id: "github", name: "GitHub", urlTemplate: "https://github.com/search?q={query}", pattern: "" },
  { id: "stackoverflow", name: "Stack Overflow", urlTemplate: "https://stackoverflow.com/search?q={query}", pattern: "" },
  {
    id: "jira-ticket",
    name: "Jira Ticket",
    urlTemplate: "https://yourteam.atlassian.net/browse/{match}",
    // Project-key letters case-insensitive (Jira's own browse URL is too —
    // proj-123 resolves the same as PROJ-123) — the numeric part has no case.
    pattern: "^[A-Za-z][A-Za-z0-9]+-\\d+$",
  },
  {
    id: "jira-search",
    name: "Jira Search",
    urlTemplate: "https://yourteam.atlassian.net/issues/?jql=text ~ \"{query}\"",
    pattern: "",
  },
  {
    id: "confluence-search",
    name: "Confluence Search",
    urlTemplate: "https://yourteam.atlassian.net/wiki/search?text={query}",
    pattern: "",
  },
  { id: "chatgpt", name: "ChatGPT", urlTemplate: "https://chatgpt.com/?q={query}", pattern: "" },
  { id: "perplexity", name: "Perplexity", urlTemplate: "https://www.perplexity.ai/search?q={query}", pattern: "" },
];

// Configurable "search providers": URL templates for turning typed text into
// a direct navigation (e.g. a Jira issue key jumping straight to the issue
// instead of a generic web search). A provider with a match pattern that
// fires is ranked ahead of the default fallback action; one without a
// pattern is just always available as a manual option (e.g. a "search Jira"
// template with no auto-detection).

export function matchProvider(provider, query) {
  if (!provider.pattern) return null;
  try {
    return new RegExp(provider.pattern).exec(query);
  } catch {
    return null; // invalid user-entered regex — treat as non-matching, not fatal
  }
}

export function buildProviderUrl(provider, query, match) {
  const matchText = match ? match[1] ?? match[0] : query;
  return provider.urlTemplate
    .replaceAll("{match}", encodeURIComponent(matchText))
    .replaceAll("{query}", encodeURIComponent(query));
}

// Ranked list of {provider, match} for a typed query: providers whose
// pattern matches come first (best guess first, in configured order),
// followed by the rest in configured order — so a provider stays reachable
// by cycling even when its own pattern didn't fire, e.g. to force a generic
// Jira text search instead of the auto-matched direct issue link.
export function rankProviders(query, providers) {
  const withMatch = providers.map((provider) => ({
    provider,
    match: matchProvider(provider, query),
  }));
  return withMatch
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => {
      const aMatched = a.match ? 0 : 1;
      const bMatched = b.match ? 0 : 1;
      return aMatched - bMatched || a.index - b.index;
    });
}
