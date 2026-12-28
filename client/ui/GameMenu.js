// ─────────────────────────────────────────────────────────────────────────────
// client/ui/GameMenu.js
// The menu: language, sound, how to play, about. Opened from the start screen,
// the button in the corner, or Esc.
// ─────────────────────────────────────────────────────────────────────────────

import { getSetting, setSetting, onSettingChange } from '../settings.js';
import { t, translatePage } from '../i18n.js';
import { voice } from '../audio/Voice.js';

const CONTROLS = ['move', 'run', 'look', 'zoom', 'talk', 'answer', 'emote', 'note', 'leave'];

export class GameMenu {
  /** @param {() => boolean} canOpen  false while a dialogue or ceremony is on screen */
  constructor(canOpen) {
    this._canOpen = canOpen;
    this._el = document.getElementById('game-menu');
    this._button = document.getElementById('menu-button');

    const list = document.getElementById('how-controls');
    for (const key of CONTROLS) {
      const term = document.createElement('dt'), keys = document.createElement('dd');
      term.dataset.i18n = `how.${key}`;
      keys.dataset.i18n = `how.${key}.keys`;
      list.append(term, keys);
    }

    // Language buttons appear on the start screen and in the settings
    for (const button of document.querySelectorAll('[data-language]')) {
      button.addEventListener('click', () => setSetting('language', button.dataset.language));
    }
    for (const key of ['music', 'sound']) {
      const slider = document.getElementById(`set-${key}`);
      slider.value = Math.round(getSetting(key) * 100);
      slider.addEventListener('input', () => setSetting(key, slider.value / 100));
    }
    document.getElementById('set-voice').addEventListener('click', () => setSetting('voice', !getSetting('voice')));

    for (const button of document.querySelectorAll('[data-menu]')) {
      button.addEventListener('click', () => this.open(button.dataset.menu));
    }
    for (const button of this._el.querySelectorAll('[data-close]')) button.addEventListener('click', () => this.close());
    this._button.addEventListener('click', () => { if (this._canOpen()) this.open('settings'); });

    // Capture: runs before the game sees the key
    window.addEventListener('keydown', (e) => {
      if (this.isOpen()) {
        if (e.code === 'Escape') this.close();
        e.stopImmediatePropagation(); // no walking behind the menu
      } else if (e.code === 'Escape' && this._canOpen()) {
        this.open('settings');
        e.stopImmediatePropagation();
      }
    }, true);

    window.speechSynthesis?.addEventListener?.('voiceschanged', () => this._refresh());
    onSettingChange(() => this._refresh());
    translatePage();
    this._refresh();
  }

  isOpen() { return this._el.classList.contains('open'); }

  open(page) {
    this._returnFocus ??= document.activeElement;
    for (const section of this._el.querySelectorAll('[data-page]')) section.hidden = section.dataset.page !== page;
    for (const tab of this._el.querySelectorAll('[role="tab"]')) tab.setAttribute('aria-selected', String(tab.dataset.menu === page));
    this._el.classList.add('open');
    document.body.classList.add('menu-open');
    this._refresh();
    this._el.querySelector(`[role="tab"][data-menu="${page}"]`)?.focus();
  }

  close() {
    this._el.classList.remove('open');
    document.body.classList.remove('menu-open');
    // Back to the name field on the start screen; in the game, back to the keyboard
    if (this._returnFocus?.id === 'name-input') this._returnFocus.focus();
    else document.activeElement?.blur();
    this._returnFocus = null;
  }

  /** The corner button, once the player is in the world */
  showButton() { this._button.classList.add('visible'); }

  _refresh() {
    const language = getSetting('language');
    for (const button of document.querySelectorAll('[data-language]')) {
      button.setAttribute('aria-pressed', String(button.dataset.language === language));
    }
    const on = getSetting('voice'), toggle = document.getElementById('set-voice');
    toggle.textContent = t(on ? 'set.on' : 'set.off');
    toggle.setAttribute('aria-pressed', String(on));
    document.getElementById('set-no-voice').hidden = !on || voice.isAvailable();
  }
}
