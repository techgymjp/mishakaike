// 24 か国語の切り替え。?lang=xx > 保存した設定 > ブラウザの言語 > 英語 の順に決める
import ja from './lang/ja.js';
import en from './lang/en.js';

export const LANGS = [
  ['ja', '日本語'], ['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ko', '한국어'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'],
  ['ru', 'Русский'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'], ['th', 'ไทย'],
  ['vi', 'Tiếng Việt'], ['tr', 'Türkçe'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['uk', 'Українська'],
  ['bn', 'বাংলা'], ['ur', 'اردو'], ['sw', 'Kiswahili'], ['ta', 'தமிழ்'],
];
const CODES = LANGS.map((l) => l[0]);
const RTL = new Set(['ar', 'ur']);

let dict = ja;
let cur = 'ja';
const listeners = [];

/** ブラウザの言語などから使う言語を決める */
export function detectLang() {
  const q = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try { saved = localStorage.getItem('mishaka_lang'); } catch (e) { /* noop */ }
  for (const c of [q, saved]) if (c && CODES.includes(c)) return c;
  for (const raw of navigator.languages || [navigator.language || 'en']) {
    const l = String(raw);
    if (CODES.includes(l)) return l;
    const low = l.toLowerCase();
    if (low.startsWith('zh')) return /tw|hk|mo|hant/.test(low) ? 'zh-TW' : 'zh-CN';
    const base = low.split('-')[0];
    if (CODES.includes(base)) return base;
  }
  return 'en';
}

/** 文言を引く。{x} を vars で差し込む */
export function t(key, vars) {
  let s = dict[key] ?? en[key] ?? ja[key] ?? key;
  if (vars && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (m, n) => (vars[n] != null ? vars[n] : m));
  return s;
}
export const lang = () => cur;
export const onLang = (f) => listeners.push(f);

/** data-i18n (文字) / data-i18n-html (HTML を含む) の付いた要素を訳す */
export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.title = t('meta.title');
  const md = document.querySelector('meta[name="description"]');
  if (md) md.setAttribute('content', t('meta.desc'));
}

export async function setLang(code) {
  if (!CODES.includes(code)) code = 'en';
  let d = ja;
  if (code === 'en') d = en;
  else if (code !== 'ja') {
    try { d = (await import(`./lang/${code}.js`)).default; } catch (e) { console.warn('lang load failed', code, e); d = en; }
  }
  dict = d;
  cur = code;
  try { localStorage.setItem('mishaka_lang', code); } catch (e) { /* noop */ }
  document.documentElement.lang = code;
  const g = document.getElementById('game');
  if (g) g.dir = RTL.has(code) ? 'rtl' : 'ltr';
  applyDom();
  for (const f of listeners) f(code);
}
