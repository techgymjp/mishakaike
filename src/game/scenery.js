import { t } from './i18n.js';
// 毎回変わる景色: 季節・時間帯・靄・さざ波・風向き
const SEASONS = [
  ['spring', '新緑', 1],
  ['autumn', '紅葉', 1],
  ['lateAutumn', '晩秋', 1.2],
  ['winter', '初冬', 0.8],
];
const BANDS = [
  // [名前, 開始, 終了, 重み]
  ['早朝', 6.0, 7.4, 1.1],
  ['朝', 7.4, 10.0, 1],
  ['昼', 10.0, 14.0, 1],
  ['午後', 14.0, 15.8, 0.9],
  ['夕暮れ', 15.8, 17.4, 1],
];
const pick = (arr, w, r) => {
  const sum = arr.reduce((a, x) => a + x[w], 0);
  let t = r() * sum;
  for (const x of arr) if ((t -= x[w]) <= 0) return x;
  return arr[arr.length - 1];
};

/** 季節・時刻・靄・風を乱数で決める */
export function randomScenery(r = Math.random, prev = null) {
  let season, tries = 0;
  do season = pick(SEASONS, 2, r); while (prev && season[0] === prev.season && r() < 0.6 && ++tries < 5);
  const band = pick(BANDS, 3, r);
  let hour = band[1] + r() * (band[2] - band[1]);
  // 冬は日の出が遅く日の入りが早い
  if (season[0] === 'winter') hour = Math.min(Math.max(hour, 7.1), 16.2);
  // 靄: 朝は濃く、日中はたまに霧の日
  let fog;
  if (hour < 7.6) fog = 0.35 + r() * 0.5;
  else if (hour < 9.5) fog = 0.12 + r() * 0.4;
  else fog = r() < 0.15 ? 0.35 + r() * 0.3 : r() * 0.22;
  // 風: 鏡のような無風の日も
  const calm = r() < 0.35;
  const wind = calm ? r() * 0.06 : 0.1 + Math.pow(r(), 1.4) * 0.55;
  const windDir = r() * Math.PI * 2; // 風が吹いていく方角 (x=東, z=南 の平面で)
  return { season: season[0], hour, fog, wind, windDir };
}

const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const BAND_KEYS = { '早朝': 'dawn', '朝': 'morning', '昼': 'noon', '午後': 'afternoon', '夕暮れ': 'dusk' };

export function describe(sc) {
  const seasonT = t(`season.${sc.season}`);
  const band = (BANDS.find((b) => sc.hour < b[2]) || BANDS[BANDS.length - 1])[0];
  const bandT = t(`band.${BAND_KEYS[band]}`);
  const fogT = t(sc.fog > 0.6 ? 'fog.dense' : sc.fog > 0.38 ? (sc.hour < 9.5 ? 'fog.morning' : 'fog.fog') : sc.fog > 0.16 ? 'fog.light' : 'fog.clear');
  const waterT = t(sc.wind < 0.07 ? 'water.mirror' : sc.wind < 0.28 ? 'water.ripple' : 'water.waves');
  // 風が吹いてくる方角 (吹いていく方向の逆)
  const from = (Math.atan2(-Math.cos(sc.windDir), Math.sin(sc.windDir)) * 180 / Math.PI + 360) % 360;
  const dirT = t('dir')[Math.round(from / 45) % 8];
  const windT = sc.wind < 0.07 ? t('wind.calm') : t('wind.from', { dir: dirT, s: t(sc.wind < 0.28 ? 'wind.weak' : 'wind.strong') });
  return {
    line: `${seasonT} · ${bandT} ${hhmm(sc.hour)} · ${fogT} · ${waterT}`,
    wind: windT,
    poem: t(`poem.${sc.season}`),
    hhmm: hhmm(sc.hour),
  };
}
