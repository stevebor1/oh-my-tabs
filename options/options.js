import { getSettings, setSettings } from "../common/storage.js";
import { KNOWN_PROVIDERS } from "../common/searchProviders.js";

const els = {
  considerSubdomains: document.getElementById("considerSubdomains"),
  minTabsToGroup: document.getElementById("minTabsToGroup"),
  autoCollapse: document.getElementById("autoCollapse"),
  showTabDomain: document.getElementById("showTabDomain"),
  sortByRecency: document.getElementById("sortByRecency"),
  showBookmarks: document.getElementById("showBookmarks"),
  autoCloseOnAction: document.getElementById("autoCloseOnAction"),
  shiftEnterMatchExisting: document.getElementById("shiftEnterMatchExisting"),
  excludedDomains: document.getElementById("excludedDomains"),
  providersRows: document.getElementById("providers-rows"),
  addProviderBtn: document.getElementById("add-provider-btn"),
  addKnownProviderBtn: document.getElementById("add-known-provider-btn"),
  knownProvidersMenu: document.getElementById("known-providers-menu"),
  defaultProvider: document.getElementById("defaultProvider"),
  displayModeRadios: document.querySelectorAll('input[name="displayMode"]'),
  nativeGroupingRadios: document.querySelectorAll('input[name="nativeGrouping"]'),
  shiftEnterMatchLevelRadios: document.querySelectorAll('input[name="shiftEnterMatchLevel"]'),
  status: document.getElementById("status"),
};

// Working copy of settings.searchProviders, edited in place by the table
// below and only written back on save(). Each row's id is assigned once (at
// load, or when added) and never derived from its name/position — so
// renaming or reordering a row never breaks a defaultProviderId that points
// at it.
let providerRows = [];

function newProviderId() {
  return crypto.randomUUID ? crypto.randomUUID() : `p-${Math.random().toString(36).slice(2)}`;
}

// focus (optional): { index, field: "name" | "url" | "pattern" } — used
// right after adding a row so the user lands straight in whatever field
// they're most likely to need to fill in next (e.g. the URL template, to
// swap in a real subdomain for a Jira entry picked from the known-providers
// menu).
function renderProviderRows(focus) {
  els.providersRows.innerHTML = "";
  providerRows.forEach((provider, index) => {
    const row = document.createElement("div");
    row.className = "provider-row";

    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.title = "Enabled";
    enabled.checked = provider.enabled;
    enabled.addEventListener("change", () => {
      provider.enabled = enabled.checked;
      refreshDefaultProviderOptions();
      save();
    });

    const name = document.createElement("input");
    name.type = "text";
    name.placeholder = "Name";
    name.value = provider.name;
    name.addEventListener("change", () => {
      provider.name = name.value.trim();
      refreshDefaultProviderOptions();
      save();
    });

    const url = document.createElement("input");
    url.type = "text";
    url.placeholder = "https://example.com/search?q={query}";
    url.value = provider.urlTemplate;
    url.addEventListener("change", () => {
      provider.urlTemplate = url.value.trim();
      save();
    });

    const pattern = document.createElement("input");
    pattern.type = "text";
    pattern.placeholder = "optional regex, e.g. ^[A-Z]+-\\d+$";
    pattern.value = provider.pattern;
    pattern.addEventListener("change", () => {
      provider.pattern = pattern.value.trim();
      save();
    });

    const actions = document.createElement("span");
    actions.className = "provider-actions";

    const up = document.createElement("button");
    up.type = "button";
    up.textContent = "▲";
    up.title = "Move up";
    up.disabled = index === 0;
    up.addEventListener("click", () => {
      [providerRows[index - 1], providerRows[index]] = [providerRows[index], providerRows[index - 1]];
      renderProviderRows();
      save();
    });

    const down = document.createElement("button");
    down.type = "button";
    down.textContent = "▼";
    down.title = "Move down";
    down.disabled = index === providerRows.length - 1;
    down.addEventListener("click", () => {
      [providerRows[index + 1], providerRows[index]] = [providerRows[index], providerRows[index + 1]];
      renderProviderRows();
      save();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕";
    remove.title = "Remove";
    remove.addEventListener("click", () => {
      providerRows.splice(index, 1);
      renderProviderRows();
      refreshDefaultProviderOptions();
      save();
    });

    actions.append(up, down, remove);
    row.append(enabled, name, url, pattern, actions);
    els.providersRows.appendChild(row);

    if (focus && focus.index === index) {
      const focusEl = { name, url, pattern }[focus.field];
      if (focusEl) {
        focusEl.focus();
        // Select just the "yourteam" placeholder if there is one (e.g. a
        // Jira entry from the known-providers menu) so the next keystroke
        // replaces only that, not the whole template — otherwise just place
        // the cursor at the end.
        const placeholderStart = focusEl.value.indexOf("yourteam");
        if (placeholderStart !== -1) {
          focusEl.setSelectionRange(placeholderStart, placeholderStart + "yourteam".length);
        } else {
          focusEl.setSelectionRange(focusEl.value.length, focusEl.value.length);
        }
      }
    }
  });
}

els.addProviderBtn.addEventListener("click", () => {
  providerRows.push({ id: newProviderId(), name: "", urlTemplate: "", pattern: "", enabled: true });
  renderProviderRows({ index: providerRows.length - 1, field: "name" });
});

function renderKnownProvidersMenu() {
  els.knownProvidersMenu.innerHTML = "";
  for (const known of KNOWN_PROVIDERS) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = known.name;
    item.addEventListener("click", () => {
      closeKnownProvidersMenu();
      providerRows.push({
        id: newProviderId(),
        name: known.name,
        urlTemplate: known.urlTemplate,
        pattern: known.pattern,
        enabled: true,
      });
      renderProviderRows({ index: providerRows.length - 1, field: "url" });
      refreshDefaultProviderOptions();
      save();
    });
    els.knownProvidersMenu.appendChild(item);
  }
}

function closeKnownProvidersMenu() {
  els.knownProvidersMenu.hidden = true;
  els.addKnownProviderBtn.setAttribute("aria-expanded", "false");
}

els.addKnownProviderBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const opening = els.knownProvidersMenu.hidden;
  els.knownProvidersMenu.hidden = !opening;
  els.addKnownProviderBtn.setAttribute("aria-expanded", String(opening));
});

document.addEventListener("click", (e) => {
  if (els.knownProvidersMenu.hidden) return;
  if (e.target === els.addKnownProviderBtn || els.knownProvidersMenu.contains(e.target)) return;
  closeKnownProvidersMenu();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.knownProvidersMenu.hidden) closeKnownProvidersMenu();
});

renderKnownProvidersMenu();

// Rebuilds the <option> list from whichever rows are currently enabled and
// filled in, keeping the previous selection if it still exists — otherwise
// falls back to "browser" (e.g. the provider it pointed at just got
// disabled/removed/emptied).
function refreshDefaultProviderOptions() {
  const previous = els.defaultProvider.value || "browser";
  els.defaultProvider.innerHTML = "";

  const browserOption = document.createElement("option");
  browserOption.value = "browser";
  browserOption.textContent = "Browser's default search engine";
  els.defaultProvider.appendChild(browserOption);

  for (const provider of providerRows) {
    if (!provider.enabled || !provider.name || !provider.urlTemplate) continue;
    const option = document.createElement("option");
    option.value = provider.id;
    option.textContent = provider.name;
    els.defaultProvider.appendChild(option);
  }

  const stillExists = [...els.defaultProvider.options].some((o) => o.value === previous);
  els.defaultProvider.value = stillExists ? previous : "browser";
}

let statusTimer = null;
function flashStatus(text) {
  els.status.textContent = text;
  if (statusTimer) clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    els.status.textContent = "";
  }, 1500);
}

async function load() {
  const settings = await getSettings();
  els.considerSubdomains.checked = settings.considerSubdomains;
  els.minTabsToGroup.value = settings.minTabsToGroup;
  els.autoCollapse.checked = settings.autoCollapse;
  els.showTabDomain.checked = settings.showTabDomain;
  els.sortByRecency.checked = settings.sortByRecency;
  els.showBookmarks.checked = settings.showBookmarks;
  els.autoCloseOnAction.checked = settings.autoCloseOnAction;
  els.shiftEnterMatchExisting.checked = settings.shiftEnterMatchExisting;
  els.excludedDomains.value = settings.excludedDomains.join("\n");
  providerRows = settings.searchProviders.map((p) => ({ ...p }));
  renderProviderRows();
  refreshDefaultProviderOptions();
  if ([...els.defaultProvider.options].some((o) => o.value === settings.defaultProviderId)) {
    els.defaultProvider.value = settings.defaultProviderId;
  }
  for (const radio of els.displayModeRadios) {
    radio.checked = radio.value === settings.displayMode;
  }
  for (const radio of els.nativeGroupingRadios) {
    radio.checked = radio.value === String(settings.nativeGrouping);
  }
  for (const radio of els.shiftEnterMatchLevelRadios) {
    radio.checked = radio.value === settings.shiftEnterMatchLevel;
  }
}

function currentDisplayMode() {
  for (const radio of els.displayModeRadios) {
    if (radio.checked) return radio.value;
  }
  return "icon-domain";
}

function currentNativeGrouping() {
  for (const radio of els.nativeGroupingRadios) {
    if (radio.checked) return radio.value === "true";
  }
  return true;
}

function currentShiftEnterMatchLevel() {
  for (const radio of els.shiftEnterMatchLevelRadios) {
    if (radio.checked) return radio.value;
  }
  return "path";
}

async function save() {
  const excludedDomains = els.excludedDomains.value
    .split("\n")
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean);

  await setSettings({
    considerSubdomains: els.considerSubdomains.checked,
    minTabsToGroup: Math.max(1, parseInt(els.minTabsToGroup.value, 10) || 2),
    autoCollapse: els.autoCollapse.checked,
    showTabDomain: els.showTabDomain.checked,
    sortByRecency: els.sortByRecency.checked,
    showBookmarks: els.showBookmarks.checked,
    autoCloseOnAction: els.autoCloseOnAction.checked,
    shiftEnterMatchExisting: els.shiftEnterMatchExisting.checked,
    excludedDomains,
    searchProviders: providerRows,
    defaultProviderId: els.defaultProvider.value,
    displayMode: currentDisplayMode(),
    nativeGrouping: currentNativeGrouping(),
    shiftEnterMatchLevel: currentShiftEnterMatchLevel(),
  });
  flashStatus("Saved");
}

els.considerSubdomains.addEventListener("change", save);
els.minTabsToGroup.addEventListener("change", save);
els.autoCollapse.addEventListener("change", save);
els.showTabDomain.addEventListener("change", save);
els.sortByRecency.addEventListener("change", save);
els.showBookmarks.addEventListener("change", save);
els.autoCloseOnAction.addEventListener("change", save);
els.shiftEnterMatchExisting.addEventListener("change", save);
els.excludedDomains.addEventListener("change", save);
els.defaultProvider.addEventListener("change", save);
for (const radio of els.displayModeRadios) radio.addEventListener("change", save);
for (const radio of els.nativeGroupingRadios) radio.addEventListener("change", save);
for (const radio of els.shiftEnterMatchLevelRadios) radio.addEventListener("change", save);

// Live filter combining the text search with the scope pill toggles above
// it — a block must match the text query (if any) AND have at least one of
// the currently-active scopes (if any are active; none active means no
// scope filtering at all). Also hides buckets left with nothing visible,
// shows a no-results message when everything's filtered out, and keeps
// exactly one "last visible" block per bucket free of its border-bottom
// divider (CSS :last-child can't do this once filtering hides the true
// last child while an earlier block is what's actually shown last).
const searchInput = document.getElementById("settings-search");
const pillButtons = [...document.querySelectorAll(".pill-filter-btn")];
const buckets = [...document.querySelectorAll(".bucket")];
const noResults = document.getElementById("no-results");
const activeScopes = new Set();

function blockScopes(block) {
  return [...block.querySelectorAll(".scope-tag")].map((el) => el.dataset.scope);
}

function applyFilters() {
  const query = searchInput.value.trim().toLowerCase();
  let anyVisible = false;

  for (const bucket of buckets) {
    let lastVisibleBlock = null;
    for (const block of bucket.querySelectorAll(".setting-block")) {
      const matchesText = !query || block.textContent.toLowerCase().includes(query);
      const matchesScope =
        activeScopes.size === 0 || blockScopes(block).some((s) => activeScopes.has(s));
      const visible = matchesText && matchesScope;
      block.hidden = !visible;
      block.classList.remove("is-last-visible");
      if (visible) lastVisibleBlock = block;
    }
    if (lastVisibleBlock) lastVisibleBlock.classList.add("is-last-visible");
    bucket.dataset.empty = String(!lastVisibleBlock);
    if (lastVisibleBlock) anyVisible = true;
  }

  noResults.style.display = anyVisible ? "none" : "block";
}

searchInput.addEventListener("input", applyFilters);

for (const btn of pillButtons) {
  btn.addEventListener("click", () => {
    const scope = btn.dataset.scope;
    if (activeScopes.has(scope)) {
      activeScopes.delete(scope);
      btn.classList.remove("active");
    } else {
      activeScopes.add(scope);
      btn.classList.add("active");
    }
    applyFilters();
  });
}

applyFilters();

// Reads the *actual* current bindings from chrome.commands rather than
// hardcoding the manifest's suggested defaults — Chrome/Edge silently
// leaves a shortcut unassigned instead of erroring if it conflicts with
// something else, and the user may have rebound it anyway, so this stays
// accurate either way.
async function renderShortcuts() {
  const list = document.getElementById("shortcuts-list");
  const commands = await chrome.commands.getAll();
  list.innerHTML = "";
  for (const cmd of commands) {
    if (!cmd.description) continue; // skips the reserved "_execute_action" entry
    const li = document.createElement("li");

    if (cmd.shortcut) {
      for (const key of cmd.shortcut.split("+")) {
        const kbd = document.createElement("kbd");
        kbd.textContent = key;
        li.appendChild(kbd);
      }
    } else {
      const span = document.createElement("span");
      span.className = "unassigned";
      span.textContent = "Not assigned";
      li.appendChild(span);
    }

    li.appendChild(document.createTextNode(" — "));
    const desc = document.createElement("span");
    desc.textContent = cmd.description;
    li.appendChild(desc);

    list.appendChild(li);
  }
}

renderShortcuts();
load();
