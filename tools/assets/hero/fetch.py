# tools/assets/hero/fetch.py - re-check the live license of every hero piece and
# download the raw .glb from the public Objaverse mirror on Hugging Face.
#
#   python3 -I fetch.py <pieces.mjs> <cache dir> <licenses dir>
#
# Saves the Sketchfab API answer for each uid as <licenses>/<uid>.json, refuses
# anything that is not CC-BY or CC0, and writes <cache>/hero_<uid>/<uid>.glb.
import gzip, json, os, re, sys, time, urllib.request

pieces, cache, licenses = sys.argv[1:4]
AGENT = {'User-Agent': 'threejs-asset-fetch/1.0'}
MIRROR = 'https://huggingface.co/datasets/allenai/objaverse/resolve/main/'


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=600).read()


index = os.path.join(cache, 'hero_objaverse_index', 'object-paths.json.gz')
if not os.path.exists(index):
    os.makedirs(os.path.dirname(index), exist_ok=True)
    with open(index, 'wb') as f:
        f.write(get(MIRROR + 'object-paths.json.gz'))
paths = json.load(gzip.open(index))

bad = 0
for uid in dict.fromkeys(re.findall(r"uid: '([0-9a-f]{32})'", open(pieces).read())):
    raw = get('https://api.sketchfab.com/v3/models/' + uid)
    with open(os.path.join(licenses, uid + '.json'), 'wb') as f:
        f.write(raw)
    info = json.loads(raw)
    slug = (info.get('license') or {}).get('slug')
    print(uid, slug, '|', info['name'], '|', info['user']['username'])
    if slug not in ('by', 'cc0'):
        bad += 1
        continue
    out = os.path.join(cache, 'hero_' + uid, uid + '.glb')
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, 'wb') as f:
            f.write(get(MIRROR + paths[uid]))
    time.sleep(0.5)
sys.exit(1 if bad else 0)
