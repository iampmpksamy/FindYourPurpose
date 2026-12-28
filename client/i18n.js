// ─────────────────────────────────────────────────────────────────────────────
// client/i18n.js
// Interface text in English and Tamil. Story text is translated by the server.
//
// HTML elements with data-i18n="key" (or data-i18n-placeholder / -label) are
// filled in automatically and follow language changes.
// ─────────────────────────────────────────────────────────────────────────────

import { getSetting, onSettingChange } from './settings.js';

const TEXT = {
  en: {
    'title': 'Find Your Purpose',
    'loading': 'a world is being made for you',
    'credit': 'Created by Maalig Parthipan',
    'name.prompt': 'Before you step in — what shall we call you?',
    'name.placeholder': 'your name',
    'name.default': 'Stranger',
    'name.enter': 'Enter the World',
    'menu.open': 'Menu',
    'menu.how': 'How to play',
    'menu.about': 'About',
    'menu.settings': 'Settings',
    'menu.resume': 'Back to the world',
    'menu.back': 'Back',
    'set.language': 'Language',
    'set.music': 'Music',
    'set.sound': 'Nature sounds',
    'set.voice': 'Voices',
    'set.on': 'On',
    'set.off': 'Off',
    'set.noVoice': 'This browser has no English voice, so dialogue will be silent.',
    'how.intro': 'There is nothing to win here, and no wrong way to play. Walk, meet people, and notice what you do.',
    'how.move': 'Walk',
    'how.move.keys': 'W A S D or arrow keys',
    'how.run': 'Run',
    'how.run.keys': 'Hold Shift',
    'how.look': 'Look around',
    'how.look.keys': 'Drag the mouse',
    'how.zoom': 'Zoom',
    'how.zoom.keys': 'Scroll',
    'how.talk': 'Talk to someone nearby',
    'how.talk.keys': 'E',
    'how.answer': 'Choose an answer',
    'how.answer.keys': '1 2 3 or click',
    'how.leave': 'Walk away, or open the menu',
    'how.leave.keys': 'Esc',
    'how.tip1': 'Follow the paths. The village is ahead, the forest to the left, and the tower behind you.',
    'how.tip2': 'Come back to people. They remember you, and they open up over time.',
    'how.tip3': 'Every choice counts, and so does standing still. After enough time, the world will tell you what it saw in you.',
    'how.tip4': 'Your progress is saved in this browser. The other travellers you meet are real people.',
    'about.1': 'Find Your Purpose is a quiet multiplayer journey about identity, choice and purpose. No scores, no quests, no enemies.',
    'about.2': 'The world listens. How you treat others changes the sky, the people you meet, and in the end, what the world has to say about you.',
    'about.3': 'It is not a test. It is a mirror.',
    'intro.1': 'You have arrived.',
    'intro.2': 'The world does not yet know what to make of you.',
    'intro.skip': 'any key to continue',
    'hint.start': 'drag to look around · shift to run · esc for the menu',
    'hint.dismiss': 'esc to walk away',
    'hint.approach': 'talk',
    'hint.purpose': 'press any key to carry this with you',
    'note.arrived': 'someone arrived',
    'note.left': 'someone left',
    'note.replaced': 'your journey continues in another window',
    'note.withdrawn': '{name} has withdrawn',
    'npc.mira': 'Mira', 'npc.dorian': 'Dorian', 'npc.sable': 'Sable', 'npc.herald': 'The Herald', 'npc.kael': 'Kael', 'npc.pip': 'Pip',
    'role.GUIDE': 'The Guide', 'role.BUILDER': 'The Builder', 'role.SEEKER': 'The Seeker', 'role.CONNECTOR': 'The Connector',
  },
  ta: {
    'title': 'உன் நோக்கத்தைக் கண்டுபிடி',
    'loading': 'உங்களுக்காக ஓர் உலகம் உருவாகிறது',
    'credit': 'உருவாக்கியவர்: Maalig Parthipan',
    'name.prompt': 'உள்ளே வருவதற்கு முன், உங்களை எப்படி அழைப்பது?',
    'name.placeholder': 'உங்கள் பெயர்',
    'name.default': 'புதியவர்',
    'name.enter': 'உலகிற்குள் நுழையுங்கள்',
    'menu.open': 'பட்டி',
    'menu.how': 'எப்படி விளையாடுவது',
    'menu.about': 'விளையாட்டைப் பற்றி',
    'menu.settings': 'அமைப்புகள்',
    'menu.resume': 'உலகிற்குத் திரும்பு',
    'menu.back': 'பின்செல்',
    'set.language': 'மொழி',
    'set.music': 'இசை',
    'set.sound': 'இயற்கை ஒலிகள்',
    'set.voice': 'குரல்கள்',
    'set.on': 'உண்டு',
    'set.off': 'இல்லை',
    'set.noVoice': 'இந்த உலாவியில் தமிழ்க் குரல் இல்லை. அதனால் உரையாடல்கள் ஒலியின்றி வரும்.',
    'how.intro': 'இங்கே வெல்வதற்கு எதுவும் இல்லை, தவறாக விளையாடவும் முடியாது. நடங்கள், மனிதர்களைச் சந்தியுங்கள், நீங்கள் என்ன செய்கிறீர்கள் என்பதைக் கவனியுங்கள்.',
    'how.move': 'நடக்க',
    'how.move.keys': 'W A S D அல்லது அம்புக்குறி விசைகள்',
    'how.run': 'ஓட',
    'how.run.keys': 'Shift அழுத்திப் பிடிக்கவும்',
    'how.look': 'சுற்றிப் பார்க்க',
    'how.look.keys': 'மவுஸை அழுத்தி இழுக்கவும்',
    'how.zoom': 'அருகில் / தூரம்',
    'how.zoom.keys': 'மவுஸ் சக்கரத்தைச் சுழற்றவும்',
    'how.talk': 'அருகில் இருப்பவரிடம் பேச',
    'how.talk.keys': 'E',
    'how.answer': 'பதிலைத் தேர்ந்தெடுக்க',
    'how.answer.keys': '1 2 3 அல்லது கிளிக்',
    'how.leave': 'விலகிச் செல்ல, அல்லது பட்டியைத் திறக்க',
    'how.leave.keys': 'Esc',
    'how.tip1': 'பாதைகளைப் பின்தொடருங்கள். முன்னால் கிராமம், இடப்பக்கம் காடு, பின்னால் கோபுரம்.',
    'how.tip2': 'சந்தித்தவர்களிடம் மீண்டும் செல்லுங்கள். அவர்கள் உங்களை நினைவில் வைத்திருப்பார்கள், போகப் போக மனம் திறப்பார்கள்.',
    'how.tip3': 'ஒவ்வொரு தேர்வும் முக்கியம், அசையாமல் நிற்பதும்கூட. போதுமான நேரம் கழிந்ததும், உங்களிடம் என்ன கண்டது என்பதை உலகம் சொல்லும்.',
    'how.tip4': 'உங்கள் முன்னேற்றம் இந்த உலாவியில் சேமிக்கப்படும். நீங்கள் சந்திக்கும் மற்ற பயணிகள் உண்மையான மனிதர்கள்.',
    'about.1': 'இது அடையாளம், தேர்வு, நோக்கம் பற்றிய ஓர் அமைதியான பலர் விளையாடும் பயணம். மதிப்பெண்கள் இல்லை, பணிகள் இல்லை, எதிரிகள் இல்லை.',
    'about.2': 'இந்த உலகம் கவனிக்கிறது. மற்றவர்களை நீங்கள் நடத்தும் விதம் வானத்தையும், சந்திக்கும் மனிதர்களையும், இறுதியில் உலகம் உங்களைப் பற்றிச் சொல்வதையும் மாற்றும்.',
    'about.3': 'இது தேர்வு அல்ல. ஒரு கண்ணாடி.',
    'intro.1': 'நீங்கள் வந்துவிட்டீர்கள்.',
    'intro.2': 'நீங்கள் யார் என்று இந்த உலகுக்கு இன்னும் தெரியவில்லை.',
    'intro.skip': 'தொடர ஏதேனும் விசையை அழுத்தவும்',
    'hint.start': 'சுற்றிப் பார்க்க இழுக்கவும் · ஓட Shift · பட்டிக்கு Esc',
    'hint.dismiss': 'விலகிச் செல்ல Esc',
    'hint.approach': 'பேசு',
    'hint.purpose': 'இதை உங்களோடு எடுத்துச் செல்ல ஏதேனும் விசையை அழுத்தவும்',
    'note.arrived': 'யாரோ வந்திருக்கிறார்',
    'note.left': 'யாரோ சென்றுவிட்டார்',
    'note.replaced': 'உங்கள் பயணம் வேறொரு சாளரத்தில் தொடர்கிறது',
    'note.withdrawn': '{name} விலகிவிட்டார்',
    'npc.mira': 'மீரா', 'npc.dorian': 'டோரியன்', 'npc.sable': 'சேபிள்', 'npc.herald': 'ஹெரால்ட்', 'npc.kael': 'கேல்', 'npc.pip': 'பிப்',
    'role.GUIDE': 'வழிகாட்டி', 'role.BUILDER': 'படைப்பாளர்', 'role.SEEKER': 'தேடுபவர்', 'role.CONNECTOR': 'இணைப்பாளர்',
  },
};

export function t(key, values = {}) {
  const text = TEXT[getSetting('language')][key] ?? TEXT.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
}

export function translatePage(root = document) {
  document.documentElement.lang = getSetting('language');
  document.title = t('title');
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
}

onSettingChange((key) => { if (key === 'language') translatePage(); });

/** Splits text into what a reader sees as letters, so Tamil never types out broken */
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const letters = (text) => (segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text));
