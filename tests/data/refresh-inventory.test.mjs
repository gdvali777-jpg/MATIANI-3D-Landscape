import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyInventory, fetchBitrixRows, patchRaw, aptId, READ_METHODS } from '../../scripts/refresh-inventory.mjs';
import { slotFor, alreadyRefreshed } from '../../scripts/refresh-slot.mjs';

const scriptUrl = new URL('../../scripts/refresh-inventory.mjs', import.meta.url);
const dataUrl = new URL('../../public/data/apartments.json', import.meta.url);
const workflowUrl = new URL('../../.github/workflows/refresh-inventory.yml', import.meta.url);
const source = readFileSync(scriptUrl, 'utf8');
const raw = readFileSync(dataUrl, 'utf8');
const doc = JSON.parse(raw);

const LABEL = { available: 'თავისუფალი', reserved: 'დაჯავშნილი', sold: 'გაყიდული', queue: 'ჯავშნის რიგი', nfs: 'NFS' };
const asIs = (source = doc) => source.apartments.map((a) => ({
  floor: a.floor,
  number: a.number,
  status: LABEL[a.status],
  price: a.price_usd ?? 150000,
  type: 'ბინა',
}));

function fixtureApt(n, status, price) {
  const area = 40 + n;
  const apt = {
    id: aptId(6, n), block: 'MT', floor: 6, number: String(n), status, area_m2: area,
    slot: { from: 0, to: 1 }, type_key: 'P', outline: [[0, 0], [1, 0]],
  };
  if (price != null) {
    apt.price_usd = price;
    apt.price_per_m2_usd = Math.round((price / area) * 100) / 100;
  }
  return apt;
}
function fixture(statuses = ['sold', 'available', 'sold', 'reserved', 'nfs', 'queue']) {
  return {
    apartments: statuses.map((status, i) => fixtureApt(i + 1, status, status === 'available' ? 100000 : null)),
    meta: {
      updated: '2020-01-01',
      notes: ['n', 'Status and list price are the Bitrix24 catalog snapshot of 2020-01-01 10:00 Asia/Tbilisi. Prices are stored only for available apartments.'],
      site_snapshot: { date: '2020-01-01', time: '10:00', note: 'keep-me' },
    },
  };
}

test('site ids are the floor and the apartment number', () => {
  assert.equal(aptId(6, 1), 'MT-06-001');
  assert.equal(aptId(29, 360), 'MT-29-360');
  for (const a of doc.apartments) assert.equal(a.id, aptId(a.floor, a.number));
});

test('unchanged catalog: no changes', () => {
  const { doc: next, changes, errors } = applyInventory(doc, asIs(), { date: '2030-01-01' });
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
  assert.equal(JSON.stringify(next), JSON.stringify(doc));
});

test('status and price change; no price on sold, reserved, nfs or queue', () => {
  const base = fixture();
  const rows = asIs(base);
  const sold = rows.find((r) => r.status === LABEL.available);
  sold.status = LABEL.sold;
  sold.price = 999999;
  const freed = rows.find((r) => r.status === LABEL.sold);
  freed.status = LABEL.available;
  freed.price = 123456.4;
  const queued = rows.find((r) => r.status === LABEL.reserved);
  queued.status = LABEL.queue;
  queued.price = 888888;
  const held = rows.find((r) => r !== sold && r !== freed && r !== queued && r.status === LABEL.sold);
  held.status = LABEL.nfs;
  held.price = 777777;
  const { doc: next, changes, errors } = applyInventory(base, rows, { date: '2030-01-01', maxChange: 1 });
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 4);
  const freedApt = next.apartments.find((x) => x.id === aptId(freed.floor, freed.number));
  assert.equal(freedApt.status, 'available');
  assert.equal(freedApt.price_usd, 123456.4);
  assert.equal(freedApt.price_per_m2_usd, Math.round((123456.4 / freedApt.area_m2) * 100) / 100);
  for (const status of ['sold', 'reserved', 'nfs', 'queue']) {
    assert.equal(next.apartments.some((x) => x.status === status && x.price_usd != null), false, status);
  }
  assert.equal(next.meta.updated, '2030-01-01');
  assert.equal(next.meta.site_snapshot.date, '2030-01-01');
  assert.equal(next.meta.site_snapshot.time, undefined);
  assert.match(next.meta.notes[1], /2030-01-01 Asia\/Tbilisi/);
  assert.deepEqual(next.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key, x.outline]), base.apartments.map((x) => [x.id, x.area_m2, x.slot, x.type_key, x.outline]));
});

test('a catalog with no queue apartments can still change a status', () => {
  const base = fixture(['available', 'sold', 'nfs']);
  const rows = asIs(base);
  const sold = rows.find((r) => r.status === LABEL.sold);
  sold.status = LABEL.available;
  sold.price = 22222;
  const result = applyInventory(base, rows, { date: '2030-01-02', time: '22:00', maxChange: 1 });
  assert.deepEqual(result.errors, []);
  assert.equal(result.doc.apartments.some((a) => a.status === 'queue'), false);
  assert.equal(result.doc.apartments.some((a) => a.status === 'sold' && a.price_usd != null), false);
});

test('a same-day status change still writes the snapshot clock', () => {
  const base = fixture(['sold', 'available']);
  base.meta.updated = '2030-04-01';
  base.meta.site_snapshot.date = '2030-04-01';
  base.meta.site_snapshot.time = '10:00';
  const rows = asIs(base);
  const one = rows.find((r) => r.status === LABEL.sold);
  one.status = LABEL.available;
  one.price = 1000;
  const result = applyInventory(base, rows, { date: '2030-04-01', time: '22:05', maxChange: 1 });
  assert.deepEqual(result.errors, []);
  assert.equal(result.doc.meta.updated, '2030-04-01');
  assert.equal(result.doc.meta.site_snapshot.date, '2030-04-01');
  assert.equal(result.doc.meta.site_snapshot.time, '22:05');
});

test('a one-cent difference is a price change; sub-cent noise is not', () => {
  const base = fixture(['available', 'sold']);
  const rows = asIs(base);
  const av = rows.find((r) => r.status === LABEL.available);
  av.price = av.price + 0.004;
  const noise = applyInventory(base, rows);
  assert.deepEqual(noise.errors, []);
  assert.equal(noise.changes.length, 0);
  av.price = Number(av.price) + 0.01;
  const moved = applyInventory(base, rows);
  assert.equal(moved.changes.length, 1);
  assert.equal(moved.changes[0].to.price, Math.round((Number(base.apartments.find((a) => a.id === aptId(av.floor, av.number)).price_usd) + 0.014) * 100) / 100);
});

test('parking and other types are ignored; an extra apartment is not added', () => {
  const rows = asIs();
  rows.push({ floor: 6, number: 1, status: LABEL.sold, price: 1, type: 'პარკინგი' });
  rows.push({ floor: 3, number: 1, status: LABEL.sold, price: 1, type: 'ბინა' });
  const { changes, errors, extras } = applyInventory(doc, rows);
  assert.deepEqual(errors, []);
  assert.equal(changes.length, 0);
  assert.deepEqual(extras, ['floor 3 number 1']);
});

test('refuses: missing apartment, duplicate, unknown status, available without price', () => {
  const missing = applyInventory(doc, asIs().slice(1));
  assert.match(missing.errors.join(), /missing in Bitrix/);
  assert.equal(missing.doc, doc);

  const sample = fixture();
  const rows = asIs(sample);
  rows.push({ ...rows[0] });
  rows[rows.length - 2].status = 'რაღაც';
  const av = rows.find((r) => r.status === LABEL.available);
  av.price = '';
  const bad = applyInventory(sample, rows);
  const e = bad.errors.join('\n');
  assert.match(e, /duplicate/);
  assert.match(e, /unknown status/);
  assert.match(e, /available without price/);
  assert.equal(bad.doc, sample);
});

test('refuses a mass status change above the limit', () => {
  const base = fixture();
  const rows = asIs(base);
  rows[0].status = rows[0].status === LABEL.sold ? LABEL.available : LABEL.sold;
  const r = applyInventory(base, rows, { maxChange: 0 });
  assert.match(r.errors.join(), /refusing/);
  assert.equal(r.doc, base);
});

test('the raw file changes only the touched apartment and the snapshot stamp', () => {
  const rows = asIs();
  const target = rows.find((r) => r.floor === 6 && Number(r.number) === 1);
  assert.ok(target, 'floor 6 apartment 1 is missing from the catalog');
  target.status = LABEL.available;
  target.price = 101000.5;
  const applied = applyInventory(doc, rows, { date: '2030-06-01', time: '10:00' });
  assert.equal(applied.errors.length, 0);
  assert.equal(applied.areaChanges, 0);
  const patched = patchRaw(raw, applied.changes, { date: applied.date, time: applied.time });
  const next = JSON.parse(patched);
  const before = doc.apartments.find((a) => a.id === 'MT-06-001');
  const after = next.apartments.find((a) => a.id === 'MT-06-001');
  assert.equal(after.status, 'available');
  assert.equal(after.price_usd, 101000.5);
  assert.equal(after.area_m2, before.area_m2);
  assert.deepEqual(after.outline, before.outline);
  for (const a of doc.apartments) {
    if (a.id === 'MT-06-001') continue;
    assert.deepEqual(next.apartments.find((x) => x.id === a.id), a);
  }
  assert.equal(next.meta.updated, '2030-06-01');
  assert.equal(next.meta.site_snapshot.time, '10:00');
  assert.equal(next.meta.site_snapshot.note, doc.meta.site_snapshot.note);
  assert.equal(JSON.stringify(next.blocks), JSON.stringify(doc.blocks));
  assert.equal(patched.includes('"deal_id"'), false);
});

test('Bitrix REST: MATIANI apartments only, floor and number, read methods only', async () => {
  const calls = [];
  const sections = [
    { ID: '10', NAME: 'MATIANI', SECTION_ID: '0', CATALOG_ID: '3' },
    { ID: '11', NAME: 'Parking', SECTION_ID: '10', CATALOG_ID: '3' },
    { ID: '90', NAME: 'OTHER', SECTION_ID: '0', CATALOG_ID: '9' },
  ];
  const props = [
    { ID: 76, NAME: 'სტატუსი', PROPERTY_TYPE: 'L', SORT: 10 },
    { ID: 79, NAME: 'სართული', PROPERTY_TYPE: 'N', SORT: 20 },
    { ID: 82, NAME: 'ბინის ნომერი', PROPERTY_TYPE: 'S', SORT: 30 },
    { ID: 88, NAME: 'ფართის ტიპი', PROPERTY_TYPE: 'L', SORT: 40 },
  ];
  const pages = {
    10: [
      { result: [{ PRICE: '130950.00', CURRENCY_ID: 'USD', PROPERTY_76: { value: '301' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '4' }, PROPERTY_88: { value: '401' } }], next: 50 },
      { result: [{ PRICE: '0', CURRENCY_ID: 'USD', PROPERTY_76: { value: '302' }, PROPERTY_79: { value: '6' }, PROPERTY_82: { value: '1' }, PROPERTY_88: { value: '402' } }] },
    ],
    11: [{ result: [] }],
  };
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop().replace('.json', '');
    calls.push(method);
    assert.match(method, /\.(list|get)$/);
    const body = JSON.parse(init.body);
    let result;
    if (method === 'crm.productsection.list') result = { result: sections };
    else if (method === 'crm.product.property.list') result = { result: props };
    else if (method === 'crm.product.property.get') {
      result = { result: { VALUES: { 301: { VALUE: 'თავისუფალი' }, 302: { VALUE: 'გაყიდული' }, 401: { VALUE: 'ბინა' }, 402: { VALUE: 'პარკინგი' } } } };
    }     else if (method === 'crm.product.list') {
      const sid = String(body.filter.SECTION_ID);
      assert.ok(sid === '10' || sid === '11', `unexpected section ${sid}`);
      const batch = pages[sid];
      result = batch[body.start ? 1 : 0];
    } else {
      throw new Error(`unexpected ${method}`);
    }
    return { ok: true, json: async () => result };
  };
  const rows = await fetchBitrixRows('https://crm.biograpi.ge/rest/1/fixture/', { fetchImpl });
  assert.deepEqual(rows.map(({ floor, number, status, price, type }) => ({ floor, number, status, price, type })), [
    { floor: '6', number: '4', status: 'თავისუფალი', price: '130950.00', type: 'ბინა' },
  ]);
  assert.ok(calls.every((m) => READ_METHODS.has(m)), calls.join());
  assert.equal(calls.includes('crm.product.list'), true);
  assert.equal(calls.some((m) => /\.(add|update|delete)$/.test(m)), false);
});

test('Bitrix REST: rejects a webhook outside crm.biograpi.ge', async () => {
  await assert.rejects(fetchBitrixRows('https://example.com/rest/1/x/'), /crm\.biograpi\.ge/);
});

test('the script allows only list and get methods and stores no secret', () => {
  for (const method of READ_METHODS) assert.match(method, /\.(list|get)$/);
  assert.match(source, /READ_METHODS/);
  assert.doesNotMatch(source, /crm\.\w+\.(add|update|delete)/);
  assert.doesNotMatch(source, /deal_id/);
  assert.doesNotMatch(source, /AIza|VITE_GOOGLE|GOOGLE_MAPS/);
  assert.doesNotMatch(source, /\/rest\/\d+\/[A-Za-z0-9]{8,}/);
  const workflow = readFileSync(workflowUrl, 'utf8');
  assert.match(workflow, /cron:\s*'0 6,18 \* \* \* 1-6'|cron:\s*'0 6,18 \* \* 1-6'/);
  assert.match(workflow, /30 6,18 \* \* 1-6/);
  assert.match(workflow, /refresh-slot\.mjs/);
  assert.match(workflow, /refresh-publish\.sh/);
  assert.match(workflow, /statuses: write/);
  assert.match(workflow, /dry_run/);
  assert.match(workflow, /--from-bitrix/);
  assert.doesNotMatch(workflow, /17 \* \* \* \*/);
  assert.doesNotMatch(workflow, /AIza|deal_id/);
  const publish = readFileSync(new URL('../../scripts/refresh-publish.sh', import.meta.url), 'utf8');
  assert.match(publish, /\.state \+ " " \+ \.context/);
  assert.match(publish, /commits\/\$\{EXPECTED_SHA\}\/statuses/);
  assert.doesNotMatch(publish, /--jq '\.sha'/);
});

test('a backup slot does nothing after a successful refresh, including one that started early', () => {
  const ten = slotFor(new Date('2026-12-10T07:40:00Z'));
  assert.equal(ten.name, '10:00');
  assert.equal(ten.start.toISOString(), '2026-12-10T06:00:00.000Z');
  const evening = slotFor(new Date('2026-12-10T18:10:00Z'));
  assert.equal(evening.name, '22:00');
  assert.equal(evening.start.toISOString(), '2026-12-10T18:00:00.000Z');
  const afterMidnight = slotFor(new Date('2026-12-10T20:20:00Z'));
  assert.equal(afterMidnight.name, '22:00');
  assert.equal(afterMidnight.start.toISOString(), '2026-12-10T18:00:00.000Z');
  assert.equal(slotFor(new Date('2026-12-10T05:51:00Z')), null);
  const runs = [{
    databaseId: 10,
    conclusion: 'success',
    status: 'completed',
    updatedAt: '2026-12-10T05:51:00.000Z',
  }];
  assert.equal(alreadyRefreshed(runs, ten.start, 99), true);
  assert.equal(alreadyRefreshed(runs, evening.start, 99), false);
  assert.equal(alreadyRefreshed([{ ...runs[0], databaseId: 99 }], ten.start, 99), false);
  assert.equal(alreadyRefreshed([{ ...runs[0], conclusion: 'failure' }], ten.start, 99), false);
});

test('without the secret, --from-bitrix does nothing and does not change the file', () => {
  const before = readFileSync(dataUrl);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  const run = spawnSync(process.execPath, [fileURLToPath(scriptUrl), '--from-bitrix'], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /BITRIX_WEBHOOK_URL is not set; nothing to do/);
  assert.equal(readFileSync(dataUrl).equals(before), true);
});

test('a rejected webhook is not printed', () => {
  const token = 'super-secret-token-value';
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, BITRIX_WEBHOOK_URL: `https://evil.example/rest/1/${token}/` };
  const run = spawnSync(process.execPath, [fileURLToPath(scriptUrl), '--from-bitrix'], { encoding: 'utf8', env });
  assert.equal(run.status, 1);
  assert.equal(`${run.stdout}${run.stderr}`.includes(token), false);
  assert.doesNotMatch(`${run.stdout}${run.stderr}`, /https?:\/\//);
});
