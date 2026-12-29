// ─────────────────────────────────────────────────────────────────────────────
// client/ui/PurposeCard.js
// The player's purpose as a picture to save or send. Drawn in the browser;
// nothing is uploaded.
// ─────────────────────────────────────────────────────────────────────────────

import { getSetting } from '../settings.js';
import { t } from '../i18n.js';

const SITE   = 'findyourpurpose.pmpksamy.com';
const WIDTH  = 1080;
const HEIGHT = 1350;
const SERIF  = '"EB Garamond", "Noto Serif Tamil", Georgia, serif';
const SANS   = '"Inter", "Noto Sans Tamil", sans-serif';

/** Splits text into lines that fit */
function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(longer).width > width) { lines.push(line); line = word; }
    else line = longer;
  }
  return line ? [...lines, line] : lines;
}

function drawScene(ctx, aura) {
  const night = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  night.addColorStop(0, '#0d0920');
  night.addColorStop(0.7, '#2a1d45');
  night.addColorStop(1, '#4a3150');
  ctx.fillStyle = night;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = '#fff8eb';
  for (let i = 1; i <= 90; i++) { // always the same stars
    ctx.globalAlpha = 0.12 + (i * 0.37 % 1) * 0.4;
    ctx.beginPath();
    ctx.arc((i * 0.618034 % 1) * WIDTH, (i * 0.754878 % 1) * HEIGHT * 0.72, 1 + (i * 0.29 % 1) * 1.6, 0, 7);
    ctx.fill();
  }

  const glow = ctx.createRadialGradient(WIDTH / 2, 430, 0, WIDTH / 2, 430, 620);
  glow.addColorStop(0, aura);
  glow.addColorStop(1, `${aura}00`);
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;

  for (const [y, color] of [[1130, '#2c2347'], [1190, '#1b1533']]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, y + 30);
    ctx.bezierCurveTo(260, y - 70, 420, y + 60, 640, y + 10);
    ctx.bezierCurveTo(820, y - 40, 960, y - 20, WIDTH, y + 20);
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.lineTo(0, HEIGHT);
    ctx.fill();
  }
}

/** @returns {Promise<HTMLCanvasElement>} */
async function draw({ display, archetype, statement, auraColor, name }) {
  const everything = display + archetype + statement + name + t('title');
  // A canvas does not wait for web fonts. Without them the fallback font is fine.
  await Promise.race([
    Promise.allSettled(['400 90px', 'italic 400 40px'].flatMap((f) => ['"EB Garamond"', '"Noto Serif Tamil"'].map((family) => document.fonts.load(`${f} ${family}`, everything)))
      .concat(['"Inter"', '"Noto Sans Tamil"'].map((family) => document.fonts.load(`400 30px ${family}`, everything)))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  drawScene(ctx, auraColor);
  ctx.textAlign = 'center';

  ctx.fillStyle = 'rgba(255, 248, 235, 0.8)';
  ctx.font = `400 38px ${SERIF}`;
  ctx.fillText(t('title'), WIDTH / 2, 120);

  ctx.font = `400 34px ${SANS}`;
  ctx.fillText(name, WIDTH / 2, 330, WIDTH - 160);

  let size = 118;
  do ctx.font = `400 ${size -= 4}px ${SERIF}`; while (size > 50 && ctx.measureText(display).width > WIDTH - 140);
  ctx.fillStyle = '#fff8eb';
  ctx.fillText(display, WIDTH / 2, 460);

  ctx.fillStyle = '#ffd9a8';
  ctx.font = `400 34px ${SANS}`;
  ctx.fillText(archetype, WIDTH / 2, 530, WIDTH - 140);

  // As large as fits between the role and the hills
  let lines, step;
  size = 48;
  do {
    size -= 2;
    step = size * 1.5;
    ctx.font = `italic 400 ${size}px ${SERIF}`;
    lines = wrap(ctx, statement, WIDTH - 180);
  } while (size > 24 && lines.length * step > 480);
  ctx.fillStyle = 'rgba(255, 248, 235, 0.95)';
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, 640 + i * step));

  ctx.fillStyle = '#ffd9a8';
  ctx.font = `400 34px ${SANS}`;
  ctx.fillText(SITE, WIDTH / 2, 1290);
  return canvas;
}

export class PurposeCard {
  constructor() {
    this._el      = document.getElementById('purpose-card');
    this._image   = document.getElementById('purpose-card-image');
    this._share   = document.getElementById('purpose-card-share');
    this._save    = document.getElementById('purpose-card-save');
    this._purpose = null;
    this._file    = null;
    this._url     = null;

    this._share.addEventListener('click', () => this._send());
    this._save.addEventListener('click', () => this._download());
    this._el.querySelector('[data-card-close]').addEventListener('click', () => this.close());
    document.getElementById('set-purpose-button').addEventListener('click', () => this.open());

    const onReveal = document.getElementById('purpose-keep');
    // The ceremony ends on any click or key; this button must not end it
    onReveal.addEventListener('click', (e) => { e.stopPropagation(); this.open(); });

    // Capture: runs before the game, the menu and the ceremony see the key
    window.addEventListener('keydown', (e) => {
      if (this.isOpen()) {
        if (e.code === 'Escape') this.close();
      } else if (document.activeElement !== onReveal || (e.code !== 'Enter' && e.code !== 'Space')) {
        return;
      }
      e.stopImmediatePropagation();
    }, true);
  }

  isOpen() { return this._el.classList.contains('open'); }

  /** Called when the purpose is known: in the ceremony, or when a player returns */
  setPurpose(purpose) {
    this._purpose = purpose;
    document.getElementById('set-purpose').hidden = false;
  }

  async open() {
    if (!this._purpose || this.isOpen()) return;
    this._returnFocus = document.activeElement;
    this._share.hidden = true;
    this._save.disabled = true;
    this._image.removeAttribute('src');
    this._el.classList.add('open');
    this._el.querySelector('[data-card-close]').focus();

    const words = this._purpose.texts?.[getSetting('language')] ?? this._purpose;
    this._image.alt = `${words.display}. ${words.statement}`;
    const canvas = await draw({
      ...words,
      auraColor: this._purpose.auraColor,
      name: document.getElementById('player-name-display').textContent,
    });
    // Made ready now: phones only allow sharing directly after a tap
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !this.isOpen()) return;
    this._file = new File([blob], 'find-your-purpose.png', { type: 'image/png' });
    URL.revokeObjectURL(this._url);
    this._url = URL.createObjectURL(blob);
    this._image.src = this._url;
    this._save.disabled = false;
    this._share.hidden = !navigator.canShare?.({ files: [this._file] });
  }

  close() {
    this._el.classList.remove('open');
    this._returnFocus?.focus?.();
    this._returnFocus = null;
  }

  async _send() {
    try {
      await navigator.share({ files: [this._file], text: `${t('card.text')} https://${SITE}/` });
    } catch (err) {
      if (err.name !== 'AbortError') this._download(); // AbortError: they changed their mind
    }
  }

  _download() {
    const link = document.createElement('a');
    link.href = this._url;
    link.download = this._file.name;
    link.click();
  }
}
