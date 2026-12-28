// ─────────────────────────────────────────────────────────────────────────────
// client/ui/PlayerCount.js
// "3 here now · 12 today · 240 in total", on the start screen and in
// the settings.
// ─────────────────────────────────────────────────────────────────────────────

import { t } from '../i18n.js';
import { onSettingChange } from '../settings.js';

const REFRESH_MS = 30_000;
let latest = null;

function show() {
  if (!latest) return;
  const parts = ['online', 'today', 'total'].filter((key) => latest[key] > 0); // nobody yet: say nothing
  const text = parts.map((key) => t(`count.${key}`, latest)).join(' · ');
  for (const el of document.querySelectorAll('.player-count')) el.textContent = text;
}

async function refresh() {
  if (document.hidden) return;
  try {
    const response = await fetch('stats'); // relative: also works behind a path prefix
    if (!response.ok) return;
    latest = await response.json();
    show();
  } catch { /* offline: keep the last numbers */ }
}

export function startPlayerCount() {
  refresh();
  setInterval(refresh, REFRESH_MS);
  onSettingChange((key) => { if (key === 'language') show(); });
}
