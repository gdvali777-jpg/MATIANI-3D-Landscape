#!/usr/bin/env python3
"""Build public/data/apartments.json for Matiani.

Inputs (read-only, passed as arguments):
  1. the biograpi.ge page data of /ka/mt/apartments (apartment catalogue and floor drawings)
  2. the saved Overpass response (osm_context.json), for the building outline

Only residential rows (property_type = ბინა) are used. Parking is never written.
Prices are kept only for available apartments. No client data exists in the source.

Usage: python3 -I scripts/build-matiani-data.py site_mt_apartments.json osm_context.json
"""
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'data' / 'apartments.json'
SNAPSHOT = {'date': '2026-12-03', 'time': '20:20'}
BUILDING_WAY = 1470074829  # OSM: "მატიანი", Akaki Tsereteli Ave 45
BLOCK = 'MT'
FLOOR_H = 3.2
FLOOR_FIRST = 6
FLOOR_FIRST_ELEV = 20.0

sys.path.insert(0, str(ROOT / 'scripts'))
from geom import parse_path, parse_points, area, centroid, hull  # noqa: E402

STATUS = {17: 'available', 18: 'reserved', 19: 'sold'}
KIND = {52: ('studio', 0), 10: ('1br', 1), 6: ('2br', 2), 11: ('3br', 3)}
# Plan order on the sales plans (Plans/"N name.pdf" and SALES/Apartments/FLOOR n/"N-NAME.pdf").
# Apartment N on a floor is plan N; the site numbers apartments 1–360 floor by floor.
ORDER = ['მიშერი', 'სათი', 'იასპი', 'სარდიონი', 'დიანოსი', 'ანდამატი', 'ბისონი', 'ადიმი', 'ამარტი', 'ოტარიდი',
         'ზესი', 'ნიშატი', 'ბაკმი', 'რომანული', 'ასპიროზი']
NAME = {
    'მიშერი': ('Misheri', 'Мишери'), 'სათი': ('Sati', 'Сати'), 'იასპი': ('Iaspi', 'Иаспи'),
    'სარდიონი': ('Sardioni', 'Сардиони'), 'დიანოსი': ('Dianosi', 'Дианоси'), 'ანდამატი': ('Andamati', 'Андамати'),
    'ბისონი': ('Bisoni', 'Бисони'), 'ადიმი': ('Adimi', 'Адими'), 'ამარტი': ('Amarti', 'Амарти'),
    'ოტარიდი': ('Otaridi', 'Отариди'), 'ზესი': ('Zesi', 'Зеси'), 'ნიშატი': ('Nishati', 'Нишати'),
    'ბაკმი': ('Bakmi', 'Бакми'), 'რომანული': ('Romanuli', 'Романули'), 'ასპიროზი': ('Aspirozi', 'Аспирози'),
}
# Facing and view from the SA sheet (SA ExL / 2024.10.17_Matiani_SA), by plan number.
VIEW = {
    'terrace': {'ka': 'გამწვანებული ტერასა', 'en': 'Green terrace', 'ru': 'Озеленённая терраса'},
    'neighbours': {'ka': 'სამეზობლო არეა', 'en': 'Neighbouring yard', 'ru': 'Соседний двор'},
    'avenue': {'ka': 'აკაკი წერეთლის გამზირი', 'en': 'Akaki Tsereteli Ave', 'ru': 'пр. Акакия Церетели'},
}
SA = {1: ('NE', 'terrace'), 2: ('NE', 'terrace'), 3: ('N', 'neighbours'), 4: ('NW', 'avenue'), 5: ('W', 'avenue'),
      6: ('W', 'avenue'), 7: ('SW', 'avenue'), 8: ('SW', 'avenue'), 9: ('SW', 'avenue'), 10: ('S', 'avenue'),
      11: ('SE', 'avenue'), 12: ('E', 'terrace'), 13: ('E', 'terrace'), 14: ('E', 'terrace'), 15: ('E', 'terrace')}
# The floor drawing is an axonometric view: plan edges run at 28 deg (the long side, along
# Tsereteli Ave, north to south) and 128 deg (across, east to west) in drawing pixels.
AXES = (28.0, 128.0)
# The long side of the OSM outline runs at a bearing of 154.7 deg (toward the south-south-east).
# three.js turns +X toward -Z for a +Y rotation, so the tower frame (x along the drawing's
# long axis, z across toward the avenue) needs -64.7 deg.
ROT = -64.7


def main():
    site, osm = sys.argv[1], sys.argv[2]
    d = json.load(open(site, encoding='utf-8'))
    cat = d['apartmentCatalogue']
    types = {t['id']: t for t in cat['types']}
    site_apts = {str(a['id']): a for a in cat['apartments'] if a['property_type'] == 'ბინა'}
    if len(site_apts) != 360:
        raise SystemExit(f'expected 360 apartments, got {len(site_apts)}')
    floors = d['pageData']['blocks'][0]['data']['data_bindings'][0]['binding']['data']
    floor_no = {f['id']: int(f['number']) for f in floors}

    U = (math.cos(math.radians(AXES[0])), math.sin(math.radians(AXES[0])))
    V = (math.cos(math.radians(AXES[1])), math.sin(math.radians(AXES[1])))
    det = U[0] * V[1] - U[1] * V[0]

    def ab(p):
        x, y = p
        return ((x * V[1] - y * V[0]) / det, (U[0] * y - U[1] * x) / det)

    # Every floor uses the same drawing; the plan of apartment N is taken from floor 6.
    px = {}
    for f in floors:
        dr = f.get('drawing') or {}
        if not dr.get('svg'):
            continue
        for tag, attrs in re.findall(r'<(path|polygon)\b([^>]*)/?>', dr['svg']):
            u = re.search(r'data-uuid="([^"]+)"', attrs)
            if not u:
                continue
            a = site_apts.get(str((dr['polygons'].get(u.group(1)) or {}).get('resource_id') or ''))
            if not a:
                continue
            pts = parse_path(re.search(r'\sd="([^"]+)"', attrs).group(1)) if tag == 'path' else parse_points(re.search(r'points="([^"]+)"', attrs).group(1))
            px[str(a['id'])] = [ab(p) for p in pts]
    missing = [k for k in site_apts if k not in px]
    if missing:
        raise SystemExit(f'no drawing polygon for {len(missing)} apartments')

    def pos_of(a):
        return (int(a['number']) - 1) % 15 + 1

    for k, a in site_apts.items():
        fn = floor_no[a['floor_id']]
        n = int(a['number'])
        if not (fn - FLOOR_FIRST) * 15 < n <= (fn - FLOOR_FIRST + 1) * 15:
            raise SystemExit(f'apartment {n} is not on floor {fn}')

    first = [k for k, a in site_apts.items() if floor_no[a['floor_id']] == FLOOR_FIRST]
    ratios = sorted(float(site_apts[k]['space']) / abs(area(px[k])) for k in first)
    mpp = math.sqrt(ratios[len(ratios) // 2])
    plan = {pos_of(site_apts[k]): [(x * mpp, y * mpp) for x, y in px[k]] for k in first}
    allp = [p for v in plan.values() for p in v]
    cu = (min(x for x, _ in allp) + max(x for x, _ in allp)) / 2
    cv = (min(y for _, y in allp) + max(y for _, y in allp)) / 2

    def local(poly):
        out = []
        for x, y in poly:
            q = (round(x - cu, 2), round(y - cv, 2))
            if not out or abs(out[-1][0] - q[0]) + abs(out[-1][1] - q[1]) > 0.05:
                out.append(q)
        if len(out) > 2 and abs(out[0][0] - out[-1][0]) + abs(out[0][1] - out[-1][1]) <= 0.05:
            out.pop()
        if area(out) < 0:
            out.reverse()
        return [list(p) for p in out]

    outline = {p: local(v) for p, v in plan.items()}

    # Tower centre: the centroid of the OSM building outline; the origin is the same point.
    els = json.load(open(osm, encoding='utf-8'))['elements']
    w = next(e for e in els if e['type'] == 'way' and e['id'] == BUILDING_WAY)
    g = [(p['lat'], p['lon']) for p in w['geometry']][:-1]
    lat0 = sum(a for a, _ in g) / len(g)
    lon0 = sum(b for _, b in g) / len(g)

    def slot(poly, span):
        c = centroid(poly)
        ang = math.atan2(c[1], c[0]) % math.tau
        mid = ang / math.tau
        return {'from': round((mid - span / 2) % 1, 4), 'to': round((mid + span / 2) % 1, 4)}

    media = ROOT / 'public' / 'data' / 'media-index.json'
    plans_idx = json.loads(media.read_text(encoding='utf-8')).get('plans', {}) if media.exists() else {}
    types_out, apartments = [], []
    for pos in range(1, 16):
        name = ORDER[pos - 1]
        rep = next(a for k, a in site_apts.items() if pos_of(a) == pos and types[a['type_id']]['name'].strip() == name)
        t = types[rep['type_id']]
        kind, beds = KIND[t['type_id']]
        rooms = {kk.strip(): float(str(v).strip()) for kk, v in (t.get('extra_attributes') or {}).items() if re.fullmatch(r'[\d.]+', str(v).strip())}
        en, ru = NAME[name]
        side, view = SA[pos]
        types_out.append({
            'key': f'P-{pos:02d}', 'type_no': pos, 'plate': 'P', 'block': BLOCK, 'kind': kind, 'bedrooms': beds,
            'name': {'ka': name, 'en': en, 'ru': ru},
            'area_m2': float(rep['space']), 'rooms_m2': rooms,
            'orientation': side, 'view': VIEW[view], 'slot': slot(outline[pos], 1 / 15), 'outline': outline[pos],
            'plan_2d': plans_idx.get(name, {}).get('plan_2d'),
            'plan_3d': plans_idx.get(name, {}).get('plan_3d'),
        })
    tmap = {t['type_no']: t for t in types_out}
    for k, a in sorted(site_apts.items(), key=lambda kv: int(kv[1]['number'])):
        fn = floor_no[a['floor_id']]
        no = int(a['number'])
        pos = pos_of(a)
        tt = tmap[pos]
        status = STATUS.get(a['status_id'])
        if not status:
            raise SystemExit(f'unknown status {a["status_id"]} on {no}')
        apt = {
            'id': f'{BLOCK}-{fn:02d}-{no:03d}', 'block': BLOCK, 'floor': fn, 'number': str(no),
            'position': pos, 'type_key': tt['key'], 'area_m2': float(a['space']),
            'status': status, 'orientation': tt['orientation'], 'slot': tt['slot'], 'outline': tt['outline'],
            'source': f'biograpi.ge-{SNAPSHOT["date"]}',
        }
        if status == 'available':
            price = float(a['price']) if a.get('price') else None
            if not price:
                raise SystemExit(f'available apartment {no} has no price')
            apt['price_usd'] = round(price)
            ppm = str(a.get('price_per_m2') or '').split('|')[0]
            if ppm:
                apt['price_per_m2_usd'] = round(float(ppm))
        apartments.append(apt)

    shaft = hull([p for v in outline.values() for p in v])
    top = max(a['floor'] for a in apartments)
    out = {
        'schema_version': 2,
        'meta': {
            'project': 'Matiani by Biograpi Living',
            'updated': SNAPSHOT['date'],
            'floor_height_m': FLOOR_H,
            'floor_6_elevation_m': FLOOR_FIRST_ELEV,
            'residential_floors': [FLOOR_FIRST, top],
            'notes': [
                f'{len(apartments)} apartments, 15 on each of floors {FLOOR_FIRST}–{top} (floor numbers as on biograpi.ge and the sales PDFs).',
                f'Status and list price are the biograpi.ge snapshot of {SNAPSHOT["date"]} {SNAPSHOT["time"]} Asia/Tbilisi. Prices are stored only for available apartments.',
                'Parking, offices and commercial space are not part of this site.',
                'Apartment N on a floor is plan N (1 Misheri … 15 Aspirozi). On biograpi.ge, floor 6 apartments 5 and 9 carry the wrong type name; the plan number is used.',
                'Outlines are the public biograpi.ge floor-drawing polygons, taken out of their axonometric view onto plan axes and turned to the OSM building outline (way 1470074829). They show where each apartment is, not its surveyed shape. Facing and view are from the SA sheet.',
            ],
            'site_snapshot': {**SNAPSHOT, 'note': 'Sold and reserved prices are omitted.'},
            'origin': [lat0, lon0], 'rot_deg': ROT, 'metres_per_unit': round(mpp, 5),
            'axonometric_axes_deg': list(AXES),
        },
        'blocks': [
            {'id': BLOCK, 'name': {'ka': 'მატიანი', 'en': 'Matiani', 'ru': 'Матиани'}, 'floors': top, 'residential_floors': [FLOOR_FIRST, top],
             'has_data': True, 'apartments_per_floor': 15, 'shaft': shaft, 'centre': [0.0, 0.0]},
        ],
        'types': types_out,
        'apartments': apartments,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(len(apartments), Counter(a['status'] for a in apartments), 'mpp', round(mpp, 4),
          'plate', round(max(x for x, _ in shaft) - min(x for x, _ in shaft), 1), 'x', round(max(z for _, z in shaft) - min(z for _, z in shaft), 1))


if __name__ == '__main__':
    main()
