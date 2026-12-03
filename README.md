# Matiani by Biograpi Living

Interactive 3D site for Matiani, in Didube, Tbilisi, at Akaki Tsereteli Ave N45, opposite the Didube Church of the Virgin Mary.

- One tower, block code `MT`: 15 apartments on each of floors 6–29, 360 apartments in all (biograpi.ge catalogue).
- Floors -1 to 5 (commercial, parking and offices) are drawn as the podium only. Parking is not part of this site; offices and commercial space are labels only.
- Languages: Georgian, English, and Russian

The site is meant for [https://matiani.biograpi.ge/](https://matiani.biograpi.ge/). `public/CNAME` is that domain. It replaces the earlier 360° site ([MATIANI-360](https://github.com/gdvali777-jpg/MATIANI-360)), whose two drone panoramas (view1, view2) the 360° button still shows from `gdvali777-jpg.github.io/MATIANI-360/`.

Built from the Chantan site ([CHANTAN-3D-Landscape](https://github.com/gdvali777-jpg/CHANTAN-3D-Landscape)), which came from the Libretto, Gardani and Hisni sites.

Sales phone: 0322 500 505 (`tel:+995322500505`). WhatsApp: [https://api.whatsapp.com/send?phone=995577353581](https://api.whatsapp.com/send?phone=995577353581).

## Run locally

```bash
npm ci
npm run dev
```

Vite uses `base: '/'`. Open [http://localhost:5173/](http://localhost:5173/). GTM loads only on matiani.biograpi.ge.

## Deploy

Pushes to `main`, and manual runs from the Actions tab, build the site and upload `dist/` to GitHub Pages (`.github/workflows/pages.yml`). On the repository, **Settings → Pages → Source** is **GitHub Actions**.

## Data

| Output | Script | Source |
| --- | --- | --- |
| `public/data/apartments.json` | `scripts/build-matiani-data.py` | biograpi.ge `/ka/mt/apartments` (status, list price, areas, floor drawing), snapshot 3 Dec 2026 20:20 |
| `public/data/context.json` | `scripts/prep-matiani-context.py` | OpenStreetMap extract, 720 m around the building (OSM way 1470074829) |
| `public/data/isometry-floors.json` | `scripts/prep-matiani-isometry.py` | biograpi.ge block drawing |
| renders, lobby, plans, sales PDFs, interiors | `scripts/prep-matiani-media.py` | SharePoint Design Development / 02. Matiani / 10. Marketing, Sales & IT |

Run `build-matiani-data.py` before `prep-matiani-context.py` and `prep-matiani-media.py`. Prices are stored only for available apartments. The source holds no client data.

What is approximate:

- Apartment outlines come from the public floor drawing, an axonometric view. They are projected onto plan axes and turned to the OSM building outline (long side along Tsereteli Ave). The facing of each plan number matches the SA sheet. They show where each apartment is, not its surveyed shape.
- Floor levels: floor 6 at the +28.40 m terrace level on the info card, 3.30 m floor to floor (ceilings 3.00 m). The info card's 145 m height and floors 6–36 do not match the catalogue (floors 6–29), so the catalogue is used.
- On biograpi.ge, floor 6 apartments 5 and 9 carry the wrong type name; the plan number is used. The sales PDF for apartment 155 (floor 16, Dianosi) is missing on SharePoint.

## UI

Explorer: floor, then apartment. The apartment card shows the 2D/3D plan, area, type, status, a price only when the apartment is available, the official floor and apartment PDFs, and illustrative interiors for the apartment kind. The project panel has the lobby and hallway renders, renders and the info-card facts. There is no exterior film and no drone set for Matiani.

The landing still is the C003 street render of the Tsereteli Ave facade. Each floor band is green for the share of free apartments and red for the rest.

Deep links: `?view=floor&tower=MT&floor=14`, `?apt=MT-14-122`, `?lang=ka|en|ru`, `?view=3d`, `?light=night`.

## Tests

```bash
npm run test:data
npx playwright test --config=playwright.smoke.config.js
```
