#!/usr/bin/env node
/*
 * Refresh apartment status and price in public/data/apartments.json from the Bitrix24 catalog.
 *
 * Only `status`, `price_usd` and `price_per_m2_usd` (plus the snapshot date) change.
 * Area, geometry, plans, types and positions are never touched.
 *
 * Matching (same rules as the 2026-12-05 11:55 data refresh):
 *   catalog section name MATIANI, product type ფართის ტიპი = ბინა,
 *   matched by floor and number, every site apartment exactly once.
 * Prices are stored only for available apartments. Sold, reserved, NFS and queue
 * apartments have no price. No deal id is read or written.
 *
 * Sources:
 *   --from-bitrix          read the MATIANI catalog section (env BITRIX_WEBHOOK_URL, list/get only)
 *   --from-file <rows.json> rows: [{ floor, number, status, price, type? }]
 * Options:
 *   --dry-run              print the changes, write nothing
 *   --date YYYY-MM-DD      snapshot date (default: today in Asia/Tbilisi)
 *   --max-change <0..1>    abort when more than this share of statuses changes at once (default 0.25)
 *
 * The file is written only when every site apartment is matched exactly once,
 * every status is known, and every available apartment has a positive USD price.
 * Otherwise nothing is written.
 * Never call Bitrix from the browser and never commit the webhook URL.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const DATA_FILE = new URL('../public/data/apartments.json', import.meta.url);
export const SECTION_NAME = 'MATIANI';
export const APARTMENT_TYPE = 'ბინა';
export const READ_METHODS = new Set([
  'crm.productsection.list',
  'crm.product.property.list',
  'crm.product.property.get',
  'crm.product.list',
]);
export const STATUS = {
  'თავისუფალი': 'available', 'დაჯავშნილი': 'reserved', 'გაყიდული': 'sold', 'ჯავშნის რიგი': 'queue', NFS: 'nfs',
  free: 'available', reserved: 'reserved', sold: 'sold', queue: 'queue', nfs: 'nfs',
};
// Property name patterns. Floor and number identify an apartment; type keeps apartments only.
export const PROPS = {
  status: /სტატუს/i,
  floor: /სართულ/i,
  number: /ბინის\s*ნომერ/i,
  type: /ფართის\s*ტიპ/i,
};
const KNOWN_STATUS = new Set(['available', 'reserved', 'sold', 'queue', 'nfs']);
const SNAPSHOT_NOTE = /Bitrix24 catalog snapshot of .*? Asia\/Tbilisi/;

export const aptId = (floor, number) => `MT-${String(floor).padStart(2, '0')}-${String(Number(number)).padStart(3, '0')}`;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date());
export const tbilisiTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const keyOf = (floor, number) => `${Number(floor)}|${Number(number)}`;
const roundCents = (n) => Math.round(Number(n) * 100) / 100;
const sameCents = (a, b) => {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
};
export const formatNum = (n) => {
  const cents = roundCents(n);
  if (!Number.isFinite(cents)) throw new Error('bad number');
  return Number.isInteger(cents) ? String(cents) : String(cents);
};

/** Apply catalog rows to the data document. Returns { doc, changes, errors, extras } and never mutates the input. */
export function applyInventory(input, rows, { date, time, maxChange = 0.25 } = {}) {
  const doc = structuredClone(input);
  const errors = [];
  const extras = [];
  const site = new Map(doc.apartments.map((a) => [keyOf(a.floor, a.number), a]));
  const seen = new Set();
  const updates = [];
  for (const r of rows) {
    if (r.type != null && r.type !== '' && norm(r.type) !== norm(APARTMENT_TYPE)) continue;
    const floor = Number(String(r.floor ?? '').trim());
    const number = Number(String(r.number ?? '').trim());
    if (!Number.isInteger(floor) || !Number.isInteger(number)) {
      errors.push(`bad floor/number ${r.floor}/${r.number}`);
      continue;
    }
    const apt = site.get(keyOf(floor, number));
    if (!apt) { extras.push(`floor ${floor} number ${number}`); continue; }
    if (seen.has(apt.id)) { errors.push(`duplicate: ${apt.id}`); continue; }
    seen.add(apt.id);
    const status = STATUS[String(r.status ?? '').trim()];
    if (!status) { errors.push(`unknown status "${r.status}" for ${apt.id}`); continue; }
    const raw = r.price === '' || r.price == null ? null : Number(String(r.price).replace(/\s/g, '').replace(',', '.'));
    if (!(apt.area_m2 > 0)) { errors.push(`area missing: ${apt.id}`); continue; }
    if (status === 'available') {
      if (r.currency && r.currency !== 'USD') { errors.push(`available price is not USD: ${apt.id}`); continue; }
      if (!(raw > 0)) { errors.push(`available without price: ${apt.id}`); continue; }
    }
    const price = status === 'available' ? roundCents(raw) : null;
    const perM2 = price == null ? null : roundCents(price / apt.area_m2);
    updates.push({ id: apt.id, status, price, perM2, area: apt.area_m2 });
  }
  for (const a of site.values()) if (!seen.has(a.id)) errors.push(`missing in Bitrix: ${a.id}`);
  if (errors.length) return { doc: input, changes: [], errors, extras };

  const changes = [];
  let statusChanges = 0;
  let priceChanges = 0;
  for (const u of updates) {
    const a = doc.apartments.find((x) => x.id === u.id);
    const before = { status: a.status, price: a.price_usd ?? null, area: a.area_m2 };
    if (before.area !== u.area) {
      return { doc: input, changes: [], errors: [`area changed for ${u.id}`], extras };
    }
    if (before.status === u.status && sameCents(before.price, u.price)) continue;
    a.status = u.status;
    if (u.price == null) { delete a.price_usd; delete a.price_per_m2_usd; }
    else { a.price_usd = u.price; a.price_per_m2_usd = u.perM2; }
    if (before.status !== u.status) statusChanges++;
    if (!sameCents(before.price, u.price)) priceChanges++;
    changes.push({
      id: u.id,
      from: { status: before.status, price: before.price, area: before.area },
      to: { status: u.status, price: u.price, perM2: u.perM2, area: u.area },
    });
  }
  if (statusChanges > site.size * maxChange) {
    return {
      doc: input,
      changes,
      extras,
      errors: [`${statusChanges} of ${site.size} statuses changed at once (limit ${Math.round(maxChange * 100)}%); refusing. Re-run with --max-change if this is expected.`],
    };
  }
  const explicitDate = date != null;
  const d = date || today();
  let clock = null;
  if (time != null) clock = time;
  else if (!explicitDate) clock = tbilisiTime();
  if (changes.length) stampMeta(doc, d, clock);
  return { doc, changes, errors: [], extras, statusChanges, priceChanges, areaChanges: 0, date: d, time: clock };
}

function stampMeta(doc, date, time) {
  doc.meta.updated = date;
  const stamp = time ? `${date} ${time}` : date;
  if (Array.isArray(doc.meta.notes)) {
    doc.meta.notes = doc.meta.notes.map((n) => (typeof n === 'string' ? n.replace(SNAPSHOT_NOTE, `Bitrix24 catalog snapshot of ${stamp} Asia/Tbilisi`) : n));
  }
  if (doc.meta.site_snapshot) {
    doc.meta.site_snapshot.date = date;
    if (time) doc.meta.site_snapshot.time = time;
    else delete doc.meta.site_snapshot.time;
  }
}

function apartmentSpan(raw, id) {
  const token = `{"id":"${id}"`;
  const start = raw.indexOf(token);
  if (start < 0) throw new Error(`apartment ${id} not found in the data file`);
  let depth = 0;
  let inStr = false;
  for (let i = start; i < raw.length; i++) {
    const c = raw[i];
    if (inStr) {
      if (c === '\\') { i += 1; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return [start, i + 1];
    }
  }
  throw new Error(`apartment ${id} is unterminated`);
}

function applyPriceText(obj, change) {
  const priceRe = /,"price_usd":-?\d+(?:\.\d+)?,"price_per_m2_usd":-?\d+(?:\.\d+)?/;
  const has = priceRe.test(obj);
  if (change.to.price == null) {
    if (!has) {
      if (change.from.price != null) throw new Error(`price fields missing for ${change.id}`);
      return obj;
    }
    return obj.replace(priceRe, '');
  }
  const frag = `,"price_usd":${formatNum(change.to.price)},"price_per_m2_usd":${formatNum(change.to.perM2)}`;
  if (has) return obj.replace(priceRe, frag);
  if (!obj.endsWith('}')) throw new Error(`bad apartment object for ${change.id}`);
  return `${obj.slice(0, -1)}${frag}}`;
}

/** Patch the on-disk JSON text so only status, price and the snapshot stamp move. */
export function patchRaw(raw, changes, { date, time } = {}) {
  const spans = changes.map((c) => ({ c, span: apartmentSpan(raw, c.id) })).sort((a, b) => b.span[0] - a.span[0]);
  let out = raw;
  for (const { c, span } of spans) {
    let obj = out.slice(span[0], span[1]);
    const found = obj.match(/"status":"([a-z]+)"/g);
    if (!found || found.length !== 1) throw new Error(`status field missing for ${c.id}`);
    obj = obj.replace(/"status":"[a-z]+"/, `"status":"${c.to.status}"`);
    obj = applyPriceText(obj, c);
    out = out.slice(0, span[0]) + obj + out.slice(span[1]);
  }
  if (!changes.length) return out;
  const stamp = time ? `${date} ${time}` : date;
  if (!/"updated":"\d{4}-\d{2}-\d{2}"/.test(out)) throw new Error('meta.updated missing');
  out = out.replace(/"updated":"\d{4}-\d{2}-\d{2}"/, `"updated":"${date}"`);
  out = out.replace(SNAPSHOT_NOTE, `Bitrix24 catalog snapshot of ${stamp} Asia/Tbilisi`);
  if (time) {
    out = out.replace(/("site_snapshot":\{"date":")\d{4}-\d{2}-\d{2}(")/, `$1${date}$2`);
    if (/"site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}","time":"/.test(out)) {
      out = out.replace(/("site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}","time":")\d{2}:\d{2}(")/, `$1${time}$2`);
    } else {
      out = out.replace(/("site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}")/, `$1,"time":"${time}"`);
    }
  } else {
    out = out.replace(/("site_snapshot":\{"date":")\d{4}-\d{2}-\d{2}(")/, `$1${date}$2`);
    out = out.replace(/("site_snapshot":\{"date":"\d{4}-\d{2}-\d{2}"),"time":"\d{2}:\d{2}"/, '$1');
  }
  return out;
}

function assertPatched(beforeRaw, afterRaw, changes) {
  const before = JSON.parse(beforeRaw);
  const after = JSON.parse(afterRaw);
  if (after.apartments.length !== before.apartments.length) throw new Error('apartment count changed');
  if (JSON.stringify(after.types) !== JSON.stringify(before.types)) throw new Error('types changed');
  if (JSON.stringify(after.blocks) !== JSON.stringify(before.blocks)) throw new Error('blocks changed');
  for (const key of Object.keys(before.meta)) {
    if (key === 'updated' || key === 'notes' || key === 'site_snapshot') continue;
    if (JSON.stringify(before.meta[key]) !== JSON.stringify(after.meta[key])) throw new Error(`meta.${key} changed`);
  }
  if (before.meta.site_snapshot?.note !== after.meta.site_snapshot?.note) throw new Error('snapshot note changed');
  const byId = new Map(changes.map((c) => [c.id, c]));
  for (let i = 0; i < before.apartments.length; i++) {
    const a = before.apartments[i];
    const b = after.apartments[i];
    if (a.id !== b.id) throw new Error('apartment order changed');
    if (a.area_m2 !== b.area_m2) throw new Error(`area changed ${a.id}`);
    const c = byId.get(a.id);
    if (!c) {
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`untouched apartment changed ${a.id}`);
      continue;
    }
    if (b.status !== c.to.status) throw new Error(`status mismatch ${a.id}`);
    if (!sameCents(b.price_usd ?? null, c.to.price)) throw new Error(`price mismatch ${a.id}`);
    if (c.to.price == null) {
      if ('price_usd' in b || 'price_per_m2_usd' in b) throw new Error(`price left on ${a.id}`);
    } else if (!KNOWN_STATUS.has(b.status) || b.status !== 'available') {
      throw new Error(`price stored on non-available ${a.id}`);
    }
    for (const k of ['outline', 'slot', 'type_key', 'block', 'floor', 'number', 'source', 'orientation', 'position']) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) throw new Error(`${k} changed ${a.id}`);
    }
  }
  const banned = (left, right) => afterRaw.includes(`"${left}_${right}"`);
  if (banned('deal', 'id') || banned('product', 'id') || afterRaw.includes('"client"')) {
    throw new Error('refusing to write client or deal fields');
  }
}

// ---------- Bitrix REST (read-only) ----------
const propValue = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return propValue(v[0]);
  if (typeof v === 'object') return v.value ?? v.VALUE ?? '';
  return v;
};

const scrub = (message, hook) => {
  let t = String(message ?? '');
  if (hook) t = t.split(hook).join('[redacted]');
  return t.replace(/https?:\/\/\S+/g, '[url]');
};

async function call(base, method, params, fetchImpl) {
  if (!READ_METHODS.has(method)) throw new Error(`method not allowed: ${method}`);
  const url = base.replace(/\/?$/, '/') + method + '.json';
  let res;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) });
  } catch {
    throw new Error(`${method} failed`);
  }
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error}`);
  return json;
}

async function listAll(base, method, params, fetchImpl) {
  const rows = [];
  let start = 0;
  for (let guard = 0; guard < 200; guard++) {
    const page = await call(base, method, { ...params, start }, fetchImpl);
    const result = page.result;
    rows.push(...(Array.isArray(result) ? result : Object.values(result || {})));
    if (page.next == null) return rows;
    if (page.next === start) throw new Error(`${method}: paging stuck`);
    start = page.next;
  }
  throw new Error(`${method}: too many pages`);
}

function subtreeIds(sections, root) {
  const ids = new Set([String(root.ID)]);
  for (let grew = true; grew;) {
    grew = false;
    for (const s of sections) {
      if (!ids.has(String(s.ID)) && ids.has(String(s.SECTION_ID))) { ids.add(String(s.ID)); grew = true; }
    }
  }
  return ids;
}

function enumTable(values) {
  const map = {};
  const list = Array.isArray(values) ? values : Object.values(values || {});
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const id = v.ID ?? v.id;
    if (id == null) continue;
    map[String(id)] = v.VALUE ?? v.value ?? '';
  }
  if (!Array.isArray(values) && values && typeof values === 'object') {
    for (const [key, v] of Object.entries(values)) {
      if (!v || typeof v !== 'object') continue;
      map[String(v.ID ?? v.id ?? key)] = v.VALUE ?? v.value ?? map[String(v.ID ?? v.id ?? key)] ?? '';
    }
  }
  return map;
}

/** Read MATIANI apartments (type ბინა) and return rows for applyInventory(). Only list/get methods are called. */
export async function fetchBitrixRows(webhook, { fetchImpl = fetch, sectionName = SECTION_NAME } = {}) {
  if (!/^https:\/\/crm\.biograpi\.ge\/rest\//.test(webhook || '')) {
    throw new Error('BITRIX_WEBHOOK_URL must be a https://crm.biograpi.ge/rest/ inbound webhook');
  }
  const sections = await listAll(webhook, 'crm.productsection.list', { order: { ID: 'ASC' }, select: ['ID', 'NAME', 'SECTION_ID', 'CATALOG_ID'] }, fetchImpl);
  const named = sections.filter((s) => norm(s.NAME) === norm(sectionName));
  if (!named.length) throw new Error(`Bitrix section ${sectionName} not found`);
  const select = ['PRICE', 'CURRENCY_ID', 'SECTION_ID', 'PROPERTY_*'];
  let best = null;
  for (const root of named) {
    const ids = subtreeIds(sections, root);
    const products = [];
    for (const id of ids) {
      products.push(...await listAll(webhook, 'crm.product.list', {
        order: { ID: 'ASC' },
        filter: { SECTION_ID: String(id) },
        select,
      }, fetchImpl));
    }
    console.log(`Bitrix candidate section=${root.ID} catalog=${root.CATALOG_ID} subsections=${ids.size} products=${products.length}`);
    if (!best || products.length > best.products.length) best = { root, ids, products };
  }
  const { root, products } = best;
  if (!products.length) throw new Error(`Bitrix returned no products for ${sectionName}`);
  let props = await listAll(webhook, 'crm.product.property.list', { order: { SORT: 'ASC' }, filter: { CATALOG_ID: root.CATALOG_ID } }, fetchImpl);
  if (!props.length) props = await listAll(webhook, 'crm.product.property.list', { order: { SORT: 'ASC' } }, fetchImpl);
  const byName = {};
  for (const [field, re] of Object.entries(PROPS)) {
    const hits = props.filter((x) => re.test(String(x.NAME || '')));
    hits.sort((a, b) => String(a.NAME || '').trim().length - String(b.NAME || '').trim().length);
    const p = hits[0];
    if (!p) throw new Error(`Bitrix property for ${field} not found`);
    console.log(`Bitrix property ${field}: ${hits.map((x) => `${x.ID}:${String(x.NAME).trim()}`).join(' | ')}`);
    let values = p.VALUES;
    if (p.PROPERTY_TYPE === 'L') values = (await call(webhook, 'crm.product.property.get', { id: p.ID }, fetchImpl)).result?.VALUES || values;
    byName[field] = { id: p.ID, key: `PROPERTY_${p.ID}`, values: enumTable(values), name: p.NAME };
  }
  const rows = [];
  const types = new Set();
  for (const item of products) {
    const row = { price: item.PRICE, currency: item.CURRENCY_ID || undefined };
    for (const [field, p] of Object.entries(byName)) {
      let v = propValue(item[p.key]);
      if (v !== '' && v != null && p.values[String(v)] != null && p.values[String(v)] !== '') v = p.values[String(v)];
      row[field] = v;
    }
    if (row.type !== '' && row.type != null) types.add(String(row.type));
    if (norm(row.type) !== norm(APARTMENT_TYPE)) continue;
    rows.push(row);
  }
  const typeSample = [...types].slice(0, 12).join(' | ') || '(none)';
  console.log(`Bitrix products ${products.length}, apartments ${rows.length}, types: ${typeSample}`);
  console.log(`Apartment sample: ${rows.slice(0, 8).map((r) => `floor ${r.floor} number ${r.number} status ${r.status}`).join(' ; ')}`);
  if (!rows.length) throw new Error(`no products with type ${APARTMENT_TYPE} in ${sectionName} (${products.length} products, types: ${typeSample})`);
  return rows;
}

function money(n) {
  if (n == null) return '';
  return ` $${formatNum(n)}`;
}

// ---------- CLI ----------
async function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const dry = argv.includes('--dry-run');
  let rows;
  if (argv.includes('--from-bitrix')) {
    const hook = process.env.BITRIX_WEBHOOK_URL;
    if (!hook) { console.log('BITRIX_WEBHOOK_URL is not set; nothing to do.'); return 0; }
    try {
      rows = await fetchBitrixRows(hook);
    } catch (e) {
      console.error(scrub(e.message, hook));
      return 1;
    }
  } else if (arg('--from-file')) {
    rows = JSON.parse(await readFile(arg('--from-file'), 'utf8'));
  } else {
    console.error('Use --from-bitrix or --from-file <rows.json>');
    return 2;
  }
  const raw = await readFile(DATA_FILE, 'utf8');
  const doc = JSON.parse(raw);
  const applied = applyInventory(doc, rows, { date: arg('--date'), maxChange: arg('--max-change') ? Number(arg('--max-change')) : undefined });
  const { doc: next, changes, errors, extras } = applied;
  if (errors.length) {
    console.error(`Not updated (${errors.length} problems):\n- ${errors.slice(0, 30).join('\n- ')}`);
    if (extras?.length) {
      console.error(`Unmatched Bitrix apartments: ${extras.length}`);
      console.error(`Unmatched Bitrix sample: ${extras.slice(0, 12).join(' ; ')}`);
    }
    return 1;
  }
  const count = (d, s) => d.apartments.filter((a) => a.status === s).length;
  const statusN = applied.statusChanges || 0;
  const priceN = applied.priceChanges || 0;
  console.log(`Rows: ${rows.length}. Extras not on the site: ${extras.length}. Changes: ${changes.length}. status ${statusN}, price ${priceN}, area 0. Available: ${count(doc, 'available')} → ${count(next, 'available')}.`);
  if (extras.length) console.log(`Unmatched Bitrix sample: ${extras.slice(0, 8).join(' ; ')}`);
  for (const c of changes) console.log(`  ${c.id}: ${c.from.status}${money(c.from.price)} → ${c.to.status}${money(c.to.price)}`);
  console.log(`SUMMARY changed=${changes.length} status=${statusN} price=${priceN} area=0 matched=${doc.apartments.length} site=${doc.apartments.length} extras=${extras.length} available_before=${count(doc, 'available')} available_after=${count(next, 'available')}`);
  if (!changes.length || dry) return 0;
  let patched;
  try {
    patched = patchRaw(raw, changes, { date: applied.date, time: applied.time });
    assertPatched(raw, patched, changes);
  } catch (e) {
    console.error(scrub(e.message, process.env.BITRIX_WEBHOOK_URL));
    return 1;
  }
  await writeFile(DATA_FILE, patched);
  console.log('Updated public/data/apartments.json');
  return 0;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(scrub(e.message, process.env.BITRIX_WEBHOOK_URL));
    process.exit(1);
  });
}
