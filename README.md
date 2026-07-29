# Oh My Tabs

Automatically groups browser tabs by domain (using Chrome's native `tabGroups`
API) and collapses them to keep the tab strip small, plus a side panel that
gives a taskbar-style compact view: one row per domain, with an icon, the
domain name, and a count badge — hover for a quick preview of the grouped
tabs, click to expand the full list or switch straight to the tab if there's
only one.

If this is useful to you, consider [buying me a coffee](https://www.buymeacoffee.com/stevebor1).

## Loading the extension (unpacked)

**Chrome**
1. Go to `chrome://extensions`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" and select this folder

**Edge**
1. Go to `edge://extensions`
2. Enable "Developer mode" (left sidebar)
3. Click "Load unpacked" and select this folder

After loading, click the extension's toolbar icon to open the side panel
(or press **Ctrl+Shift+S** — see "Keyboard shortcuts" below). The panel's
own header is a search box (see below); to configure grouping behavior,
right-click the extension's toolbar icon → "Options", or go to
`chrome://extensions` (`edge://extensions`) → the extension's card →
"Extension options". (The panel doesn't have its own settings button — the
browser's side panel frame already shows the extension's name in its native
header, and there's no API to add anything next to that or its close button,
so a second in-panel title/gear would just be redundant chrome.)

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| **Ctrl+Shift+F** | Open the quick-search overlay on the current page |
| **Ctrl+Shift+S** | Open the side panel |

Both are configurable at `chrome://extensions/shortcuts` (`edge://extensions/shortcuts`
in Edge) — Chrome/Edge leaves a shortcut unassigned rather than erroring if
it conflicts with something else, so check there if one doesn't seem to
work. The Options page (`options/options.html`) also shows these dynamically
via `chrome.commands.getAll()`, so it stays accurate even if you rebind them.

### Quick-search overlay

**Ctrl+Shift+F** (default, configurable at `chrome://extensions/shortcuts` or
`edge://extensions/shortcuts`) injects a search dialog directly onto the
current page — any tab, any page — rather than opening the side panel.
Pressing the shortcut again while it's open toggles it closed.

**Architecture:** `overlay/overlay.js` (the content script, injected via
`chrome.scripting.executeScript`) is deliberately thin — it just creates a
backdrop and an `<iframe>` pointing at `overlay/overlay-frame.html`, a real
`chrome-extension://` page. The actual search UI (`overlay-frame.js`) lives
in that iframe, not directly in the host page's own DOM, and talks to the
parent only via `postMessage` (to ask it to close or resize). This isn't
just architectural tidiness — a same-page Shadow DOM version was tried
first and had two real bugs an iframe's separate origin fixes structurally:

1. Keystrokes could bubble to the host page's own keyboard shortcuts (e.g.
   Jira's) — an iframe's events never reach the parent page's DOM at all,
   so this is now impossible rather than merely mitigated.
2. Typing/focusing inside it counted as "user activation" on the host page
   itself, which could surface an unrelated queued site permission prompt
   (notifications, etc.) that was just waiting for any qualifying
   interaction — activation belongs to the iframe now, not the top-level
   page.

Being a real extension page also means `overlay-frame.js` has direct
`chrome.tabs`/`chrome.bookmarks` access (same as the side panel) instead of
relaying everything through `background.js` via runtime messages — it
figures out which tab it's embedded in via `chrome.tabs.getCurrent()`, which
resolves correctly for a script running inside a tab, iframe included.

The iframe approach has a real cost the old same-page version didn't:
spinning up an actual new document (parse HTML/CSS, load the JS module
chain, several `chrome.*` async calls) takes measurably longer than
continuing execution in an already-loaded page. Two things mitigate this:
`overlay-frame.js`'s `runQuery()` runs independent async calls (settings +
current tab; tabs + bookmarks) concurrently via `Promise.all` rather than
one after another, and the iframe stays fully hidden (`opacity: 0`) until
the first `resize` message arrives — rather than appearing small and
visibly growing once data loads (which read as flicker/jank), it now pops
in already at its final size in one step.

Favicons (both here and in the side panel) prefer the tab's live
`favIconUrl` for freshness (e.g. dynamic unread-count badges), but reroute
through the `_favicon` internal endpoint when that URL is plain `http://`
— extension pages are always a secure context, so loading an insecure
image directly triggers a mixed-content warning/block.

Behavior:

- Opens showing your current window's other tabs (most-recently-used first,
  if that setting is on), capped to 30 — the tab the overlay is sitting on
  top of is left out, since it's not a useful thing to jump to.
- Typing filters by title/URL, and auto-selects the top match — same
  suggestion-list feel as a browser address bar. **↑/↓** move the selection
  (cycles through and wraps back to "nothing selected"). **Enter** activates
  whatever's selected.
- **Shift+Enter**, or clicking an action chip below the search box, always
  bypasses whatever tab/bookmark is selected and runs an action against the
  typed text instead. The built-in fallback treats it as a URL (opening it
  directly) or, failing that, a browser search-provider query. If that text
  is itself a URL and it matches an already-open tab (Options → "Overlay:
  avoid duplicate tabs" — on by default, matching by domain+path), it
  switches to that tab rather than opening a duplicate; the match
  granularity (domain / domain+path / domain+path+query) is configurable
  there too.
- Configurable **search providers** (Options → "Search providers") add more
  chips. Each row is a name, a URL template, and an optional match pattern
  (regex), with a checkbox to enable it and ▲/▼ buttons to reorder it. The
  table starts empty — **"+ Add provider"** adds a blank row, and the **▾**
  next to it opens a menu of known providers (Google, DuckDuckGo, Bing,
  GitHub, Stack Overflow, ChatGPT, Perplexity, Jira Ticket, Jira Search,
  Confluence Search) to insert pre-filled and already enabled. The three
  Atlassian ones need your org's real subdomain swapped in for the
  placeholder `yourteam` — picking any of them from the menu drops you
  straight into that field with the placeholder pre-selected, ready to type
  over. When a provider's pattern
  matches the typed text (e.g. an issue-key shape like `PROJ-123` for Jira
  Ticket), its chip is ranked first — ahead of the fallback action — as the
  suggested action. **Tab** / **Shift+Tab** cycle which chip is selected (for
  **Enter**/**Shift+Enter** to run), or click any chip directly to run it
  immediately, regardless of which one was suggested.
- The fallback action itself (used for non-URL text with no pattern match)
  is also configurable — Options → "Search providers" → "Default action" —
  either the browser's own default search engine (today's behavior) or one
  specific provider (prepackaged or custom) you'd rather always land on
  instead.
- Plain **Enter** falls back to the same URL/search behavior automatically
  whenever nothing in the list matches.
- **Esc** or clicking the backdrop closes the overlay.
- **Alt+1** through **Alt+9** jump straight to that row (the first nine rows
  show a small number badge) — plain digits are left alone so you can still
  type numbers into the search box normally.
- If bookmarks are enabled and the query has no open-tab matches, matching
  bookmarks appear in their own section.
- Opening a URL/search always closes the overlay afterward — it's meant to
  be a quick in-and-out, unlike the side panel's optional auto-close
  setting.
- Requires the `scripting` and `activeTab` permissions. Chrome may reject
  the shortcut silently on internal pages (`chrome://...`, the Web Store)
  where content scripts can't run at all — nothing to be done about that.
- Keystrokes typed into the overlay's input call `stopPropagation()` so they
  don't also trigger the host page's own keyboard shortcuts (some sites,
  Jira included, register global ones). This covers the common case —
  bubble-phase listeners on `document`/`window` — but can't help against a
  page's capture-phase listeners registered before the overlay opens; those
  run on the way down to our input, before our code gets a chance to react.

This is a v1: it's intentionally a flat tab list rather than the side
panel's domain-grouping display (that richer, persistent view is what the
side panel is for).

The side panel's own header is a separate, persistent live search box,
reachable via the toolbar icon (not this shortcut):

- Typing filters the visible tabs/groups by title or URL as you type. Any
  group left with a match auto-expands so it's visible without a click —
  this only overrides what's rendered while filtering, it doesn't change
  the group's actual collapsed state (real or virtual), which is restored
  once the filter is cleared.
- Pressing **Enter** jumps to the top match if there is one.
- If **nothing matches**, Enter instead opens a new tab: if the text looks
  like a URL or bare domain (e.g. `github.com/foo`) it navigates there
  directly; otherwise it's run through the browser's default search provider
  (`chrome.search.query`) in a new tab.
- When exactly one item (tab or, failing that, bookmark) matches, it's
  visually highlighted to show what Enter will act on.
- Pressing **Esc** always closes the panel, regardless of the setting below.
- Optionally (Options → "Panel behavior", on by default): the panel
  auto-closes after any action that navigates somewhere — switching to a
  tab, opening a bookmark, opening a URL, or running a search-provider
  query. It does *not* close for in-panel-only actions like expanding a
  group or muting/closing tabs.

Chrome has no API to close the side panel directly. The workaround (in
`background.js`) is to briefly disable the panel for the active tab via
`chrome.sidePanel.setOptions({ tabId, enabled: false })`, which closes it,
then re-enable it ~300ms later so that tab can still open the panel again
later.

### Bookmarks (optional)

Off by default (Options → "Bookmarks"). When enabled, typing a search query
also searches your bookmarks (`chrome.bookmarks.search`, capped to 20
results) and shows matches in their own "Bookmarks" section below any
matching tabs — bookmarks never appear when the search box is empty, to keep
the panel from being dominated by your bookmark list. Clicking one switches
to a tab already showing that URL if one exists, otherwise opens it in a new
tab. Enter also falls back to the top bookmark match before treating the
text as a URL/search when there are no open-tab matches.

## How it works

Grouping can happen in one of two places (toggle in Options → "Where grouping
happens"):

- **In the browser (native, default).** `background.js` watches for tab
  creation/navigation/removal, computes a "domain key" for each tab, and
  creates/updates a real `chrome.tabGroups` group per key (title
  `domain (count)`, deterministic color). Groups are auto-collapsed once they
  don't contain the currently active tab, so the real tab strip shrinks to
  one colored pill per domain. Downside: Chrome's collapsed pills stay
  wherever that group's tabs originally were in the strip, so they can end
  up bunched together rather than spread out usefully.
- **Panel only.** `background.js` does nothing (and ungroups anything it
  previously created), so tabs are left completely untouched in the real tab
  strip. The side panel computes the exact same domain buckets itself, purely
  for its own display — expand/collapse state lives only in the panel
  (resets when the panel is closed and reopened) since there's no real
  `chrome.tabGroups.collapsed` to track.

Either way, the side panel (`sidepanel/`) is where the taskbar-style display
modes (icon only / domain only / icon + domain), the count badge, hover
preview, and mute-all/close-all actions live, since Chrome's native
collapsed-group pill can only show a plain text label. Both the group's
"Mute all" and each individual tab's own mute toggle only appear when
relevant — a group needs at least one tab that's audible or already muted,
same rule per tab (so a tab that's gone quiet while muted doesn't lose its
only way back to unmuted from the panel). Clicking "Mute all" still affects
every tab in the group, not just the audible ones — it's a bulk action,
just no longer shown on groups with nothing to mute.

## Known limitations

- **Domain detection is a heuristic, not a full public-suffix list.**
  `common/domain.js` special-cases common two-label ccTLDs (`co.uk`,
  `com.au`, etc.) but isn't exhaustive. Edge cases on obscure ccTLDs may
  group slightly differently than a browser would compute the "real" eTLD+1.
- **No live thumbnails in the hover preview.** Chrome only lets an extension
  capture a screenshot of a window's currently visible tab
  (`chrome.tabs.captureVisibleTab`) — there's no API to snapshot a background
  tab without switching to it. The preview instead shows each tab's favicon
  and title, which works uniformly for every tab regardless of whether it's
  been visited recently.
- Pinned tabs are intentionally left out of grouping.
