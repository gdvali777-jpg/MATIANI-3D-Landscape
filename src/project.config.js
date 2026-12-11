import { addLangs } from './i18n-rtl.js';
// Matiani by Biograpi Living. Measurements and wording for the site live in this file.
// Counts are from the biograpi.ge catalogue and the SA sheet; levels from the info card.
// Floors -1 to 5 are commercial, parking and offices: they are drawn as the podium only.
// Parking, offices and commercial space are not part of this site.

export const PROJECT = {
  id: 'matiani',
  commitMeta: 'matiani-commit',
  storage: {
    lang: 'matiani-lang',
    overview: 'matiani-overview',
    chunk: 'matiani-chunk-reload',
  },
  siteUrl: 'https://matiani.biograpi.ge/',
  name: { ka: 'მატიანი', en: 'Matiani', ru: 'Матиани' },
  brandLine: { ka: 'ბიოგრაფი ლივინგ', en: 'Biograpi Living', ru: 'Биографи Ливинг' },
  // One residential tower. The id is the site block code.
  block: { id: 'MT' },
  blocks: [
    // mark: the letter on the tower pin (the code MT means nothing to a buyer).
    { id: 'MT', top: 29, mark: 'M', name: { ka: 'მატიანი', en: 'Matiani', ru: 'Матиани' }, storeys: { ka: 'სართულები 6–29', en: 'Floors 6–29', ru: 'Этажи 6–29' } },
  ],
  geometry: {
    aboveGround: 29,
    belowGround: 2,
    // Roof parapet over floor 29 (illustrative; the info card's 145 m does not match the catalogue's floors).
    structuralHeightM: 110,
    residentialFrom: 6,
    residentialTo: 29,
    apartmentsPerFloor: 15,
    // Floor 6 starts at the +28.40 m terrace level on the info card (top of the podium,
    // floors -1 to 5). Ceilings are 3.00 m; 3.30 m a floor is assumed above that.
    floorToFloorM: 3.3,
    firstResidentialElevationM: 28.4,
    ceilingM: 3.0,
    podiumTopM: 28.4,
  },
  podium: {
    commercialM2: 2735,
    commercial: 'ground',
  },
  // One floor plate for every residential floor (Plans: 15 apartments, plan numbers 1–15).
  plates: { P: Array.from({ length: 24 }, (_, i) => i + 6) },
  map: {
    lat: 41.72937835,
    lng: 44.787226875,
    // The info card has no map link. This opens the building on Akaki Tsereteli Ave.
    google: 'https://www.google.com/maps/search/?api=1&query=41.72937835,44.787226875',
  },
  // As published on biograpi.ge (project page).
  address: {
    ka: 'აკაკი წერეთლის გამზირი N45, დიდუბე, თბილისი',
    en: 'Akaki Tsereteli Ave N45, Didube, Tbilisi',
    ru: 'пр. Акакия Церетели N45, Дидубе, Тбилиси',
  },
  contact: {
    phone: '0322 500 505',
    tel: 'tel:+995322500505',
    whatsappPhone: '577 35 35 81',
    whatsapp: 'https://api.whatsapp.com/send?phone=995577353581',
  },
  // The lead form stays the existing stub. Nothing is posted until a URL is set on purpose.
  lead: { url: '' },
};

export const BLOCK_IDS = PROJECT.blocks.map((b) => b.id);
export const blockInfo = (id) => PROJECT.blocks.find((b) => b.id === id) || null;
export const blockTop = (id) => blockInfo(id)?.top ?? PROJECT.geometry.residentialTo;

export function floorElevation(floor) {
  const g = PROJECT.geometry;
  if (floor >= g.residentialFrom && floor <= g.residentialTo) {
    return Math.round((g.firstResidentialElevationM + (floor - g.residentialFrom) * g.floorToFloorM) * 100) / 100;
  }
  if (floor === 1) return 0;
  return null;
}

export function floorTop(floor) {
  const g = PROJECT.geometry;
  const base = floorElevation(floor);
  if (base == null) return null;
  if (floor < g.residentialTo) return floorElevation(floor + 1);
  return Math.round((base + g.ceilingM) * 100) / 100;
}

export function plateOf(floor) {
  const f = Number(floor);
  return Object.keys(PROJECT.plates).find((k) => PROJECT.plates[k].includes(f)) || null;
}

addLangs(PROJECT);
