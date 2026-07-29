// Content script — injected via chrome.scripting.executeScript on the
// global shortcut. Deliberately thin: the actual UI lives in an iframe
// pointing at overlay-frame.html (a real chrome-extension:// page), not
// directly in this page's own DOM. That's not just style — a same-page
// Shadow DOM version was tried first and caused two real problems that an
// iframe's separate origin/document structurally rules out:
//   1. Keystrokes typed into it could bubble to the host page's own
//      keyboard-shortcut listeners (e.g. Jira's).
//   2. Typing/focusing inside it counted as "user activation" on the host
//      page itself, which could surface an unrelated queued site permission
//      prompt (e.g. notifications) that was just waiting for any qualifying
//      interaction.
// An iframe's content is a different document entirely — its events never
// reach the parent page's DOM at all, and its user activation belongs to
// the iframe, not the top-level page.
(() => {
  const HOST_ID = "__oh-my-tabs-overlay-host__";

  const existing = document.getElementById(HOST_ID);
  if (existing) {
    // Shortcut pressed again while open — toggle closed.
    existing.remove();
    return;
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    .backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.35);
      z-index: 2147483647;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      padding-top: 12vh;
    }
    iframe {
      width: min(560px, 90vw);
      height: 60px;
      max-height: 70vh;
      border: none;
      border-radius: 10px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
      background: #fff;
      opacity: 0;
    }
    /* No transition at all until after the first reveal (see the JS below
       for why) — otherwise the very first height change animates too, and
       the box visibly grows from the placeholder size while simultaneously
       fading in, instead of popping in already at its final size. */
    iframe.ready {
      opacity: 1;
      transition: height 0.08s ease-out, opacity 0.08s ease-out;
    }
  `;
  root.appendChild(style);

  const backdrop = document.createElement("div");
  backdrop.className = "backdrop";
  root.appendChild(backdrop);

  const iframe = document.createElement("iframe");
  iframe.src = chrome.runtime.getURL("overlay/overlay-frame.html");
  backdrop.appendChild(iframe);

  function close() {
    host.remove();
  }

  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) close();
  });

  // The iframe is a different origin from whatever page we're injected
  // into, so it can't reach into our DOM directly — it asks us to close or
  // resize via postMessage instead. targetOrigin "*" on its side is fine
  // here: the message carries no sensitive data, just a signal.
  let revealed = false;
  window.addEventListener("message", (e) => {
    if (e.source !== iframe.contentWindow || e.data?.source !== "oh-my-tabs-overlay") return;
    if (e.data.type === "close") {
      close();
      return;
    }
    if (e.data.type !== "resize" || typeof e.data.height !== "number") return;

    iframe.style.height = `${e.data.height}px`;
    if (!revealed) {
      // No transition rule is active yet, so this first height set applies
      // instantly. Force the browser to commit/paint it before turning on
      // transitions, so only opacity animates on this initial reveal —
      // later resizes (once .ready is present) DO transition height
      // smoothly, since the box is already visible by then.
      void iframe.offsetHeight;
      iframe.classList.add("ready");
      revealed = true;
    }
  });

  iframe.addEventListener("load", () => {
    iframe.contentWindow.focus();
  });
})();
