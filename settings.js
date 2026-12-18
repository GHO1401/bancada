// Preferências de aparência e layout, guardadas em localStorage.

const KEY = 'bancada:prefs';
export const FONT_MIN = 10;
export const FONT_MAX = 28;

export function defaultSettings() {
  return {
    theme: 'dark',
    fontSize: 14,
    lineHeight: 1.6,
    wrap: window.matchMedia('(max-width: 699px)').matches,
    tabSize: 2,
    arrangement: 'columns',
    device: 'fit',
    sizes: {},
    shown: { html: true, css: true, preview: true },
    mobileTab: 'html',
    lastProjectId: null,
  };
}

export const clampFont = (size) => Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(size)));

export function loadSettings() {
  const base = defaultSettings();
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
  } catch {
    stored = {};
  }
  const settings = { ...base, ...stored };
  const oneOf = (name, options) => { if (!options.includes(settings[name])) settings[name] = base[name]; };
  oneOf('theme', ['dark', 'light']);
  oneOf('lineHeight', [1.35, 1.6, 1.9]);
  oneOf('tabSize', [2, 4]);
  oneOf('arrangement', ['columns', 'stacked']);
  oneOf('device', ['fit', 'desktop', 'tablet', 'mobile']);
  oneOf('mobileTab', ['html', 'css', 'preview']);
  settings.fontSize = Number.isFinite(settings.fontSize) ? clampFont(settings.fontSize) : base.fontSize;
  settings.wrap = Boolean(settings.wrap);
  settings.shown = { ...base.shown, ...settings.shown };
  settings.sizes = typeof settings.sizes === 'object' && settings.sizes ? settings.sizes : {};
  return settings;
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* sem localStorage as preferências valem só nesta aba */
  }
}

export function applyAppearance(settings) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--code-size', `${settings.fontSize}px`);
  root.style.setProperty('--code-line', String(settings.lineHeight));
  document.querySelector('meta[name="theme-color"]').content = settings.theme === 'dark' ? '#171C25' : '#ffffff';
}
