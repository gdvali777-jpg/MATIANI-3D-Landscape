#!/usr/bin/env python3
"""Turn the Matiani "10. Marketing, Sales & IT" files into web media under public/.

Usage: python3 -I scripts/prep-matiani-media.py <folder holding the "10. Marketing, Sales & IT" tree>

Only resized WebP copies and the sales PDFs are written to the repo. Originals stay on
SharePoint. Parking (Parking, SALES/PARKINGS) and the 3D working files are never read.
There is no exterior film and no drone set for Matiani, so the site has neither.
"""
import difflib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / 'public'
SRC = Path(sys.argv[1])
ORDER = ['მიშერი', 'სათი', 'იასპი', 'სარდიონი', 'დიანოსი', 'ანდამატი', 'ბისონი', 'ადიმი', 'ამარტი', 'ოტარიდი',
         'ზესი', 'ნიშატი', 'ბაკმი', 'რომანული', 'ასპიროზი']
SLUG = ['misheri', 'sati', 'iaspi', 'sardioni', 'dianosi', 'andamati', 'bisoni', 'adimi', 'amarti', 'otaridi',
        'zesi', 'nishati', 'bakmi', 'romanuli', 'aspirozi']


def flat(im, bg=(255, 255, 255)):
    """RGB on a white background (the plan PNGs and TIFs are transparent)."""
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        base = Image.new('RGB', im.size, bg)
        base.paste(im, mask=im.split()[-1])
        return base
    return im.convert('RGB')


def trim(im, pad=24):
    """Crop the white margin around a drawing."""
    diff = ImageChops.difference(im, Image.new('RGB', im.size, (255, 255, 255)))
    box = diff.convert('L').point(lambda v: 255 if v > 12 else 0).getbbox()
    if not box:
        return im
    l, t, r, b = box
    return im.crop((max(0, l - pad), max(0, t - pad), min(im.width, r + pad), min(im.height, b + pad)))


def webp(im, out, max_w, max_h=None, q=80):
    im = flat(im)
    im.thumbnail((max_w, max_h or max_w * 4), Image.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, 'WEBP', quality=q, method=6)
    return list(im.size)


def renders():
    out = PUB / 'renders'
    ext = SRC / 'Exterior'
    sizes = {}
    # Hero: the street-level C003 view of the whole tower (render.ge, May 2024).
    im = Image.open(ext / '2024.05.15_Renders by render.ge' / 'C003.jpg')
    sizes['hero'] = webp(im, out / 'hero.webp', 1600, 1800, 82)
    webp(im, out / 'hero-1280.webp', 1140, 1280, 80)
    webp(im, out / 'hero-thumb.webp', 320, 400, 70)
    shots = (
        ('ext-01', ext / '2024.05.15_Renders by render.ge' / 'C002.jpg'),
        ('ext-02', ext / '2023.10.05_Renders by Anna' / '1.jpg'),
        ('ext-03', ext / '2024.08.09_Photomontage' / 'Matiani_Views-2.jpg'),
        ('ext-04', ext / '2024.11.11_Matiani_Seasonal' / 'C001_V3.jpg'),
        ('ext-05', ext / '2025.08.15_Matiani_render.ge' / 'C001.jpg'),
        ('ext-06', ext / '2025.08.15_Matiani_render.ge' / 'C003 fixed R.jpg'),
        ('ext-07', ext / '2026.01.13_Matiani_Chrismas vibes' / 'B-Matiani-01.jpg'),
        ('ext-08', ext / '2023.10.05_Renders by Anna' / '15.jpg'),
    )
    for key, path in shots:
        im = Image.open(path)
        sizes[key] = webp(im, out / f'{key}.webp', 1600, 1600, 80)
        webp(im, out / f'{key}-960.webp', 960, 960, 78)
        webp(im, out / f'{key}-thumb.webp', 360, 360, 70)
    return sizes


def lobby():
    """Interior / 2026.02.20_Lobby&Hallway: four lobby views, the lift hall and a corridor."""
    shots = []
    base = SRC / 'Interior' / '2026.02.20_Lobby&Hallway'
    for i, name in enumerate(('1.jpg', '2.jpg', '3.jpg', '4.jpg', '6.png', '8.png')):
        w, h = webp(Image.open(base / name), PUB / 'lobby' / f'{i + 1:02d}.webp', 1600, 2134, 80)
        shots.append({'file': f'lobby/{i + 1:02d}.webp', 'n': str(i + 1), 'w': w, 'h': h, 'hallway': name.endswith('.png')})
    return shots


def plans():
    """2D plans (Plans/PNG) and 3D plans (Isometry/Appartments) by plan number 1–15."""
    found = {}
    for n, (ka, en) in enumerate(zip(ORDER, SLUG), start=1):
        p2 = next((p for p in (SRC / 'Plans' / 'PNG').glob(f'{n}-*.png')), None)
        if p2:
            webp(trim(flat(Image.open(p2))), PUB / 'plans' / '2d' / f'{en}.webp', 1100, 1500, 84)
            found.setdefault(ka, {})['plan_2d'] = f'plans/2d/{en}.webp'
        p3 = next((p for p in (SRC / 'Isometry' / 'Appartments').glob(f'{n} *.*')), None)
        if p3:
            webp(trim(flat(Image.open(p3))), PUB / 'plans' / '3d' / f'{en}.webp', 1400, 1400, 80)
            found.setdefault(ka, {})['plan_3d'] = f'plans/3d/{en}.webp'
    full = SRC / 'Plans' / 'PNG' / 'სრული-სართული.png'
    if full.exists():
        webp(trim(flat(Image.open(full))), PUB / 'plans' / '2d' / 'full-floor.webp', 1800, 1800, 84)
    return found


def sales_pdfs(apartments):
    """SALES/FLOORS: one PDF per floor. SALES/Apartments/FLOOR n/"N-NAME.pdf": plan N on floor n,
    which is apartment (n - 6) * 15 + N in the site numbering."""
    floors, units = {}, {}
    dest = PUB / 'plans' / 'sales'
    dest.mkdir(parents=True, exist_ok=True)
    for p in (SRC / 'SALES' / 'FLOORS').glob('FLOOR *.pdf'):
        n = int(re.search(r'FLOOR (\d+)', p.name).group(1))
        shutil.copyfile(p, dest / f'floor-{n:02d}.pdf')
        floors[str(n)] = f'plans/sales/floor-{n:02d}.pdf'
    for p in (SRC / 'SALES' / 'Apartments').glob('FLOOR */*.pdf'):
        fl = int(re.search(r'FLOOR (\d+)', p.parent.name).group(1))
        # Most files are "N-NAME.pdf"; some floors use the site number ("151-MISHERI.pdf") or the
        # name alone ("ASPIROZI.pdf"), so the plan is taken from the name.
        # A few names are misspelt ("SARDIONNI"), so the closest plan name is used.
        name = re.sub(r'^\d+-', '', p.stem).strip().lower()
        pos = SLUG.index(difflib.get_close_matches(name, SLUG, n=1, cutoff=0.7)[0]) + 1
        no = (fl - 6) * 15 + pos
        shutil.copyfile(p, dest / f'unit-{no:03d}.pdf')
        units[str(no)] = f'plans/sales/unit-{no:03d}.pdf'
    by_block = {}
    for a in apartments:
        b = by_block.setdefault(a['block'], {'floors': {}, 'units': {}})
        if str(a['floor']) in floors:
            b['floors'][str(a['floor'])] = floors[str(a['floor'])]
        if a['number'] in units:
            b['units'][a['number']] = units[a['number']]
    (PUB / 'data' / 'plan-pdfs.json').write_text(json.dumps(by_block, ensure_ascii=False), encoding='utf-8')
    return {'floors': len(floors), 'units': len(units)}


def interiors():
    """Interior / Apartments: illustrative photos per apartment kind."""
    base = SRC / 'Interior' / 'Apartments'
    kinds = {'studio': 'Studio_*', '1br': '1-bedroom-*', '2br': '2-bedroom-*', '3br': '3-bedroom-*'}
    index = {}
    for kind, pat in kinds.items():
        files = sorted(base.glob(pat), key=lambda p: [int(x) for x in re.findall(r'\d+', p.stem)[-1:]] or [0])
        for i, p in enumerate(files):
            rel = f'interiors/{kind}-{i + 1:02d}.webp'
            webp(Image.open(p), PUB / rel, 1600, 1600, 78)
            index.setdefault(kind, []).append(rel)
    (PUB / 'data' / 'interiors.json').write_text(json.dumps({'MT': index}, ensure_ascii=False), encoding='utf-8')
    return {k: len(v) for k, v in index.items()}


def main():
    apts = json.loads((PUB / 'data' / 'apartments.json').read_text(encoding='utf-8'))['apartments']
    (PUB / 'data' / 'drone-views.json').write_text('{}', encoding='utf-8')
    report = {'renders': renders(), 'lobby': lobby(), 'plans': plans(), 'sales': sales_pdfs(apts), 'interiors': interiors()}
    (PUB / 'data' / 'media-index.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(json.dumps({k: (len(v) if isinstance(v, (dict, list)) else v) for k, v in report.items()}))


if __name__ == '__main__':
    main()
