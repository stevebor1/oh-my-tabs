# Store listing copy

Draft copy for the Chrome Web Store / Edge Add-ons listing forms. This is
separate from README.md on purpose: the README is developer documentation
(implementation notes, keyboard shortcuts, settings internals); this is
user-facing marketing copy for people who've never seen the extension.

## Short description (Chrome: 132 characters max)

Groups your tabs by domain to save space, with a fast side panel and
quick-search overlay to jump between them instantly.

(132 chars max — trim further if this runs long once you paste it in; the
dashboard will show a live counter.)

## Full description

Oh My Tabs keeps a busy tab strip under control by automatically grouping
your open tabs by domain and collapsing those groups down to a single
colored pill, so your tab strip stays readable no matter how many tabs you
have open.

**Side panel** — A persistent, taskbar-style panel shows your tabs grouped by
domain, with live search that filters and auto-expands matching groups as
you type.

**Quick-search overlay** — Press Ctrl+Shift+F on any page to bring up a
lightweight search box over whatever you're looking at: filter your open
tabs, jump to one instantly, or press Enter to open a URL or run a search
without ever leaving the page.

**Configurable search providers** — Beyond the browser's own search, set up
your own shortcuts: jump straight to a Jira ticket by typing its issue key,
search your team's Confluence, or send a query to Google, GitHub, ChatGPT,
and more, all from the same search box. Providers you define can auto-detect
what you typed (like an issue-key pattern) and suggest themselves first.

**Bookmarks, built in** — Turn on bookmark search to see matching bookmarks
alongside your open tabs, so a search box is one place to find anything.

**Privacy-first** — Oh My Tabs has no backend server and sends no data
anywhere. Everything happens locally in your browser. See the privacy policy
for details.

## Category

Productivity / Tools (Chrome Web Store); Productivity (Edge Add-ons).

## Privacy policy URL

Both stores' submission forms ask for a live privacy-policy link (not an
uploaded file). Assuming this repo is pushed to GitHub as
`github.com/stevebor1/oh-my-tabs` on the `main` branch, GitHub's own file
viewer already renders Markdown nicely, so the simplest zero-setup link is:

```
https://github.com/stevebor1/oh-my-tabs/blob/main/PRIVACY.md
```

That works the moment the repo is pushed and public — no GitHub Pages setup
needed. If the branch turns out to be `master` instead of `main`, or the repo
gets a different name, update the link accordingly. If you'd rather have a
cleaner-looking page later (e.g. via GitHub Pages), that's a straightforward
follow-up, just ask.

## Notes for whoever submits this

- Paste the privacy policy URL above into both stores' submission forms.
- Screenshots (Chrome: at least one, 1280x800 or 640x400; small promo tile
  440x280) are still needed — see the earlier prep checklist.
