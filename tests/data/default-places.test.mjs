import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
const start = source.indexOf('const POIS = ');
const end = source.indexOf('\n];', start);
const POIS = Function(`return (${source.slice(start + 'const POIS = '.length, end + 2)});`)();

function nearestPlaces(list, n = 3) {
  const best = new Map();
  for (const p of list) {
    const cur = best.get(p.cat);
    if (!cur || p.m < cur.m) best.set(p.cat, p);
  }
  return [...best.values()].sort((a, b) => a.m - b.m).slice(0, n);
}

test('the three default places are the nearest of three different categories', () => {
  const picked = nearestPlaces(POIS, 3);
  assert.deepEqual(picked.map((p) => [p.id, p.cat, p.ka, p.m]), [
    ['school166', 'school', '№166 საჯარო სკოლა', 84],
    ['bus-gvetadze', 'bus', 'გაჩერება — რაჟდენ გვეტაძის ქუჩა', 106],
    ['church', 'church', 'დიდუბის ღვთისმშობლის ეკლესია', 122],
  ]);
  assert.equal(new Set(picked.map((p) => p.cat)).size, 3);
  assert.match(source, /nearestPlaces\(POIS, 3\)/);
});
