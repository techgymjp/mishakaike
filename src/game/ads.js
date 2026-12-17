// Google AdMob 広告（Android / iOS アプリのときだけ動く。Web 版では何もしない）
//
// 広告を出す場面（docs/ANDROID.md の「広告の基本ルール」）
//   バナー        … タイトル・遊び方・一時停止・結果の画面だけ（画面の下中央）。プレイ中は出さない
//   全画面広告    … プレイを始める / タイトルに戻る / 一時停止から再開 / 結果画面からもう一度 のたびに毎回
//   リワード広告  … 白馬の光で池に落ちたとき「広告を見て舟に戻る」（1 ゲーム 1 回）
import { native, plugin } from './native.js';

const platform = native && window.Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

// AdMob では Android と iOS を別のアプリとして登録しているので、広告ユニットも OS ごとに分かれている
const UNITS = {
  android: {
    // Google 公式のテスト用広告ユニット
    test: {
      interstitial: 'ca-app-pub-3940256099942544/1033173712',
      rewarded: 'ca-app-pub-3940256099942544/5224354917',
      banner: 'ca-app-pub-3940256099942544/9214589741',
    },
    // 本番の広告ユニット（空の種類は本番ビルドで出さない）
    production: {
      interstitial: 'ca-app-pub-6411535997477460/6771929382',
      rewarded: 'ca-app-pub-6411535997477460/9453933042',
      banner: 'ca-app-pub-6411535997477460/4046382056',
    },
  },
  ios: {
    test: {
      interstitial: 'ca-app-pub-3940256099942544/4411468910',
      rewarded: 'ca-app-pub-3940256099942544/1712485313',
      banner: 'ca-app-pub-3940256099942544/2435281174',
    },
    // iOS 用の本番広告ユニット（AdMob で iOS アプリを登録して作ったものを入れる）
    production: {
      interstitial: 'ca-app-pub-6411535997477460/2066698938',
      rewarded: 'ca-app-pub-6411535997477460/1521747331',
      banner: 'ca-app-pub-6411535997477460/4692862270',
    },
  },
};
const RETRY_MS = 20000; // 読み込みに失敗したら少し待って再挑戦する
const WAIT_MS = 8000;   // 表示するときに読み込み中なら、ここまで待つ

const AdMob = native ? plugin('AdMob') : null;
const testing = window.AD_MODE !== 'production';
const ids = UNITS[platform][testing ? 'test' : 'production'];

let ready = false;           // 広告をリクエストしてよい状態（初期化と同意確認が済んだ）
let showing = false;
let privacyRequired = false; // 「広告の設定」を開けるようにする必要があるか（EU など）
const waiters = {};
let audio = { suspend() {}, resume() {} };

const slots = {
  inter: { id: ids.interstitial, loaded: false, pending: null, load: () => AdMob.prepareInterstitial({ adId: ids.interstitial, isTesting: testing }) },
  reward: { id: ids.rewarded, loaded: false, pending: null, load: () => AdMob.prepareRewardVideoAd({ adId: ids.rewarded, isTesting: testing }) },
};

function prepare(kind) {
  const s = slots[kind];
  if (!ready || !s.id) return Promise.resolve(false);
  if (s.loaded) return Promise.resolve(true);
  if (!s.pending) {
    s.pending = s.load()
      .then(() => { s.loaded = true; return true; })
      .catch(() => { setTimeout(() => prepare(kind), RETRY_MS); return false; })
      .finally(() => { s.pending = null; });
  }
  return s.pending;
}
function ensureLoaded(kind, timeout) {
  if (slots[kind].loaded) return Promise.resolve(true);
  return Promise.race([prepare(kind), new Promise((r) => setTimeout(() => r(false), timeout))]);
}

function finish(kind, result) {
  showing = false;
  audio.resume();
  const w = waiters[kind];
  waiters[kind] = null;
  if (w) w(result);
  updateBanner();
}

async function init() {
  try {
    await AdMob.initialize({ initializeForTesting: testing });
  } catch (e) {
    return;
  }
  // EU・英国などで必要な広告の同意確認（必要な地域でだけフォームが出る）。
  // 確認自体が失敗しても（AdMob 側でメッセージ未設定など）広告は出せるように続ける
  try {
    let consent = await AdMob.requestConsentInfo();
    if (consent.status === 'REQUIRED' && consent.isConsentFormAvailable) consent = await AdMob.showConsentForm();
    ready = consent.canRequestAds !== false;
    privacyRequired = consent.privacyOptionsRequirementStatus === 'REQUIRED';
  } catch (e) {
    ready = true;
  }
  // iOS では、広告用の ID を使ってよいか（App Tracking Transparency）を利用者に確認する。
  // 同意確認のあとに一度だけ出る。断られても広告は出せる（パーソナライズされないだけ）
  if (platform === 'ios') {
    try {
      const { status } = await AdMob.trackingAuthorizationStatus();
      if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
    } catch (e) {}
  }
  AdMob.addListener('bannerAdSizeChanged', (info) => { bannerHeight = (info && info.height) || 0; applyBannerSpace(); });
  AdMob.addListener('bannerAdFailedToLoad', () => { bannerHeight = 0; applyBannerSpace(); });
  let rewarded = false;
  AdMob.addListener('interstitialAdDismissed', () => finish('inter'));
  AdMob.addListener('interstitialAdFailedToShow', () => finish('inter'));
  AdMob.addListener('onRewardedVideoAdShowed', () => { rewarded = false; });
  AdMob.addListener('onRewardedVideoAdReward', () => { rewarded = true; });
  AdMob.addListener('onRewardedVideoAdDismissed', () => finish('reward', rewarded));
  AdMob.addListener('onRewardedVideoAdFailedToShow', () => finish('reward', false));
  prepare('inter');
  prepare('reward');
  updateBanner();
}

// ---- バナー
let bannerWanted = false;
let bannerCreated = false;
let bannerVisible = false;
let bannerHeight = 0;
function applyBannerSpace() {
  document.documentElement.style.setProperty('--banner-h', (bannerVisible ? bannerHeight : 0) + 'px');
}
function updateBanner() {
  if (!AdMob || !ready || !ids.banner) return;
  const want = bannerWanted && !showing;
  if (want === bannerVisible) return;
  bannerVisible = want;
  applyBannerSpace();
  if (want && !bannerCreated) {
    bannerCreated = true;
    AdMob.showBanner({ adId: ids.banner, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', margin: 0, isTesting: testing })
      .catch(() => { bannerCreated = false; bannerVisible = false; applyBannerSpace(); });
  } else if (want) {
    AdMob.resumeBanner().catch(() => {});
  } else if (bannerCreated) {
    AdMob.hideBanner().catch(() => {});
  }
}

// 全画面広告を出し、閉じられたら resolve（読み込めていなければ出さずにすぐ resolve）
function showInterstitial() {
  if (!AdMob || !ready || !slots.inter.loaded || showing) return Promise.resolve();
  showing = true; slots.inter.loaded = false;
  updateBanner();
  audio.suspend();
  return new Promise((resolve) => {
    waiters.inter = () => { prepare('inter'); resolve(); };
    AdMob.showInterstitial().catch(() => finish('inter'));
  });
}

// リワード広告。'rewarded'（最後まで見た）/ 'skipped'（途中で閉じた）/ 'unavailable'（読み込めなかった）
async function showRewarded() {
  if (!AdMob || showing || !ids.rewarded) return 'unavailable';
  await initDone;
  if (!ready || !(await ensureLoaded('reward', WAIT_MS))) return 'unavailable';
  showing = true; slots.reward.loaded = false;
  updateBanner();
  audio.suspend();
  return new Promise((resolve) => {
    waiters.reward = (ok) => { prepare('reward'); resolve(ok ? 'rewarded' : 'skipped'); };
    AdMob.showRewardVideoAd().catch(() => finish('reward', false));
  });
}

function showPrivacyOptions() {
  if (!AdMob) return Promise.resolve();
  return AdMob.showPrivacyOptionsForm().catch(() => {});
}

const initDone = AdMob ? init() : Promise.resolve();

export const Ads = {
  get available() { return !!AdMob; },
  get rewardAvailable() { return !!AdMob && !!ids.rewarded; },
  get showing() { return showing; },
  get privacyOptionsRequired() { return privacyRequired; },
  initDone,
  setAudio(a) { audio = a; },
  showInterstitial,
  showRewarded,
  showPrivacyOptions,
  setBanner(on) { bannerWanted = on; updateBanner(); },
};
