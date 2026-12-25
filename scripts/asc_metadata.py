#!/usr/bin/env python3
"""App Store Connect に、各言語の掲載文とスクリーンショットを登録する (GitHub Actions 用)。

入力: docs/store/ios/listings.json (App Store の言語コード → 名前・サブタイトル・キーワード・プロモーション用テキスト・概要・スクリーンショット)
環境変数: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID, VERSION (package.json の version)
          ONLY (カンマ区切りの言語コード。空なら全部), SCREENSHOTS (true/false)
審査へのメモ (docs/store/ios/review-notes.txt) も入れる。審査への提出はしない (App のプライバシーなどは App Store Connect の画面で入れる)。
"""
import hashlib, json, os, sys, time, urllib.error, urllib.request
import jwt  # PyJWT

API = 'https://api.appstoreconnect.apple.com/v1'
ROOT = os.path.join(os.path.dirname(__file__), '..')
STORE = os.path.join(ROOT, 'docs', 'store', 'ios')
SUPPORT_URL = 'https://techgym.jp/'
MARKETING_URL = 'https://techgym.jp/column/claude-code-game-mishakaike/'
PRIVACY_URL = 'https://techgym.jp/privacy-policy/'
COPYRIGHT = '2026 TECH GYM K.K.'
# 2622 x 1206 (6.3 インチ、Dynamic Island 搭載 iPhone の中型ディスプレイ)
DISPLAY_TYPE = os.environ.get('DISPLAY_TYPE') or 'APP_IPHONE_61'

key = open(os.environ['ASC_KEY_PATH']).read()
_tok = {'t': 0, 'v': ''}


def token():
    if time.time() - _tok['t'] > 600:
        now = int(time.time())
        _tok['v'] = jwt.encode({'iss': os.environ['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'},
                               key, algorithm='ES256', headers={'kid': os.environ['ASC_KEY_ID'], 'typ': 'JWT'})
        _tok['t'] = time.time()
    return _tok['v']


class ApiError(Exception):
    pass


def call(method, path, body=None):
    url = path if path.startswith('http') else API + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                txt = r.read()
                return json.loads(txt) if txt else {}
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:1500]
            if e.code in (500, 502, 503, 504) and attempt < 3:
                time.sleep(5 * (attempt + 1))
                continue
            raise ApiError(f'{method} {path} -> {e.code}: {msg}')


def all_pages(path):
    out, url = [], path
    while url:
        r = call('GET', url)
        out += r.get('data', [])
        url = (r.get('links') or {}).get('next')
    return out


def state(o):
    a = o['attributes']
    return a.get('appVersionState') or a.get('appStoreState') or a.get('state') or ''


EDITABLE = {'PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'}
IN_REVIEW = {'WAITING_FOR_REVIEW', 'IN_REVIEW', 'PENDING_DEVELOPER_RELEASE', 'PROCESSING_FOR_DISTRIBUTION'}

listings = json.load(open(os.path.join(STORE, 'listings.json')))
only = [x.strip() for x in os.environ.get('ONLY', '').split(',') if x.strip()]
if only:
    listings = {k: v for k, v in listings.items() if k in only}
shots = os.environ.get('SCREENSHOTS', 'true') == 'true'
version = os.environ['VERSION']
errors = []

apps = call('GET', f"/apps?filter[bundleId]={os.environ['BUNDLE_ID']}")['data']
if not apps:
    sys.exit(f"App Store Connect に {os.environ['BUNDLE_ID']} のアプリがありません (新規 App を作ってから実行する)")
app = apps[0]
print(f"アプリ: {app['attributes']['name']} (主言語 {app['attributes'].get('primaryLocale')})")

# ---- バージョン (なければ作る。バージョン番号を package.json に合わせる)
vers = all_pages(f"/apps/{app['id']}/appStoreVersions?filter[platform]=IOS")
ver = next((v for v in vers if state(v) in EDITABLE), None)
busy = next((v for v in vers if state(v) in IN_REVIEW), None)
if busy and not ver:
    sys.exit(f"バージョン {busy['attributes']['versionString']} が審査中 ({state(busy)}) なので、何も変えずに終わります")
# ---- App 情報 (名前・サブタイトル・プライバシーポリシー URL)
infos = all_pages(f"/apps/{app['id']}/appInfos")
info = next((i for i in infos if state(i) not in ('READY_FOR_DISTRIBUTION', 'READY_FOR_SALE')), infos[0])
info_locs = {l['attributes']['locale']: l for l in all_pages(f"/appInfos/{info['id']}/appInfoLocalizations")}
for loc, d in listings.items():
    attrs = {'name': d['name'], 'subtitle': d['subtitle'], 'privacyPolicyUrl': PRIVACY_URL}
    try:
        if loc in info_locs:
            call('PATCH', f"/appInfoLocalizations/{info_locs[loc]['id']}", {'data': {'type': 'appInfoLocalizations', 'id': info_locs[loc]['id'], 'attributes': attrs}})
        else:
            call('POST', '/appInfoLocalizations', {'data': {'type': 'appInfoLocalizations', 'attributes': {'locale': loc, **attrs},
                 'relationships': {'appInfo': {'data': {'type': 'appInfos', 'id': info['id']}}}}})
        print(f'[{loc}] 名前・サブタイトル OK')
    except ApiError as e:
        errors.append(f'[{loc}] 名前・サブタイトル: {e}')
        print(errors[-1])

if not ver:
    ver = call('POST', '/appStoreVersions', {'data': {'type': 'appStoreVersions', 'attributes': {'platform': 'IOS', 'versionString': version},
               'relationships': {'app': {'data': {'type': 'apps', 'id': app['id']}}}}})['data']
    print(f'バージョン {version} を作成')
attrs = {'copyright': COPYRIGHT}
# バージョン番号は、まだ提出していない (PREPARE_FOR_SUBMISSION) ときか、VERSION_FORCE のときだけ合わせる
if ver['attributes']['versionString'] != version and (state(ver) == 'PREPARE_FOR_SUBMISSION' or os.environ.get('VERSION_FORCE') == 'true'):
    attrs['versionString'] = version
try:
    call('PATCH', f"/appStoreVersions/{ver['id']}", {'data': {'type': 'appStoreVersions', 'id': ver['id'], 'attributes': attrs}})
    print(f"バージョン {version} ({state(ver)}) 著作権 OK")
except ApiError as e:
    errors.append(f'バージョン: {e}')
    print(errors[-1])

# ---- App Review に関する情報 (メモ。ログイン不要)。連絡先は App Store Connect の画面で入れる
notes = open(os.path.join(STORE, 'review-notes.txt')).read().strip()
try:
    rd = call('GET', f"/appStoreVersions/{ver['id']}/appStoreReviewDetail").get('data')
    attrs = {'notes': notes, 'demoAccountRequired': False}
    if rd:
        call('PATCH', f"/appStoreReviewDetails/{rd['id']}", {'data': {'type': 'appStoreReviewDetails', 'id': rd['id'], 'attributes': attrs}})
    else:
        call('POST', '/appStoreReviewDetails', {'data': {'type': 'appStoreReviewDetails', 'attributes': attrs,
             'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': ver['id']}}}}})
    print(f'審査へのメモ OK ({len(notes)} 文字)')
except ApiError as e:
    errors.append(f'審査へのメモ: {e}')
    print(errors[-1])

# ---- バージョンの各言語 (概要・キーワード・プロモーション用テキスト・URL)
ver_locs = {l['attributes']['locale']: l for l in all_pages(f"/appStoreVersions/{ver['id']}/appStoreVersionLocalizations")}
for loc, d in listings.items():
    attrs = {'description': d['description'], 'keywords': d['keywords'], 'promotionalText': d['promotionalText'],
             'supportUrl': SUPPORT_URL, 'marketingUrl': MARKETING_URL}
    try:
        if loc in ver_locs:
            vl = call('PATCH', f"/appStoreVersionLocalizations/{ver_locs[loc]['id']}", {'data': {'type': 'appStoreVersionLocalizations', 'id': ver_locs[loc]['id'], 'attributes': attrs}})['data']
        else:
            vl = call('POST', '/appStoreVersionLocalizations', {'data': {'type': 'appStoreVersionLocalizations', 'attributes': {'locale': loc, **attrs},
                      'relationships': {'appStoreVersion': {'data': {'type': 'appStoreVersions', 'id': ver['id']}}}}})['data']
        ver_locs[loc] = vl
        print(f'[{loc}] 概要・キーワード OK')
    except ApiError as e:
        errors.append(f'[{loc}] 概要・キーワード: {e}')
        print(errors[-1])

# ---- スクリーンショット (その言語の 6.3 インチの欄を入れ替える)
def upload(set_id, path):
    data = open(path, 'rb').read()
    s = call('POST', '/appScreenshots', {'data': {'type': 'appScreenshots', 'attributes': {'fileName': os.path.basename(path), 'fileSize': len(data)},
             'relationships': {'appScreenshotSet': {'data': {'type': 'appScreenshotSets', 'id': set_id}}}}})['data']
    for op in s['attributes']['uploadOperations']:
        part = data[op['offset']:op['offset'] + op['length']]
        r = urllib.request.Request(op['url'], method=op['method'], data=part, headers={h['name']: h['value'] for h in op.get('requestHeaders', [])})
        urllib.request.urlopen(r, timeout=300).read()
    call('PATCH', f"/appScreenshots/{s['id']}", {'data': {'type': 'appScreenshots', 'id': s['id'],
         'attributes': {'uploaded': True, 'sourceFileChecksum': hashlib.md5(data).hexdigest()}}})
    for _ in range(40):
        a = call('GET', f"/appScreenshots/{s['id']}")['data']['attributes']
        st = (a.get('assetDeliveryState') or {}).get('state')
        if st == 'COMPLETE':
            return
        if st == 'FAILED':
            raise ApiError(f"{os.path.basename(path)}: {(a.get('assetDeliveryState') or {}).get('errors')}")
        time.sleep(3)


if shots:
    for loc, d in listings.items():
        if loc not in ver_locs:
            continue
        try:
            sets = all_pages(f"/appStoreVersionLocalizations/{ver_locs[loc]['id']}/appScreenshotSets")
            st = next((x for x in sets if x['attributes']['screenshotDisplayType'] == DISPLAY_TYPE), None)
            if not st:
                st = call('POST', '/appScreenshotSets', {'data': {'type': 'appScreenshotSets', 'attributes': {'screenshotDisplayType': DISPLAY_TYPE},
                          'relationships': {'appStoreVersionLocalization': {'data': {'type': 'appStoreVersionLocalizations', 'id': ver_locs[loc]['id']}}}}})['data']
            for old in all_pages(f"/appScreenshotSets/{st['id']}/appScreenshots"):
                call('DELETE', f"/appScreenshots/{old['id']}")
            for f in d['screenshots']:
                upload(st['id'], os.path.join(STORE, f))
            print(f"[{loc}] スクリーンショット {len(d['screenshots'])} 枚 OK")
        except ApiError as e:
            errors.append(f'[{loc}] スクリーンショット: {e}')
            print(errors[-1])

print(f'\n完了: {len(listings)} 言語、エラー {len(errors)} 件')
for e in errors:
    print(e)
sys.exit(1 if errors else 0)
