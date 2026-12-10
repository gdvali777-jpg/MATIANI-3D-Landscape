#!/usr/bin/env node
/*
 * Decide whether a scheduled inventory run should do the work.
 * GitHub often starts the 10:00 or 22:00 Tbilisi cron late, early, or not at all.
 * Backup crons call this first. A backup does nothing when a refresh already
 * succeeded for that slot (including one that started up to 30 minutes early).
 * A workflow_dispatch always runs.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const EARLY_MS = 30 * 60 * 1000;

export function tbilisiParts(date) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tbilisi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const o = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return { year: +o.year, month: +o.month, day: +o.day, hour: +o.hour, minute: +o.minute };
}

function tbilisiToUtc(year, month, day, hour, minute) {
  return new Date(Date.UTC(year, month - 1, day, hour - 4, minute));
}

/** The 10:00 or 22:00 Tbilisi slot this instant belongs to, or null outside the windows. */
export function slotFor(date) {
  const p = tbilisiParts(date);
  if (p.hour >= 10 && p.hour < 16) {
    return { name: '10:00', start: tbilisiToUtc(p.year, p.month, p.day, 10, 0) };
  }
  if (p.hour >= 22) {
    return { name: '22:00', start: tbilisiToUtc(p.year, p.month, p.day, 22, 0) };
  }
  if (p.hour < 4) {
    const prev = new Date(tbilisiToUtc(p.year, p.month, p.day, 0, 0).getTime() - 1);
    const q = tbilisiParts(prev);
    return { name: '22:00', start: tbilisiToUtc(q.year, q.month, q.day, 22, 0) };
  }
  return null;
}

export function alreadyRefreshed(runs, slotStart, currentRunId, earlyMs = EARLY_MS) {
  const from = slotStart.getTime() - earlyMs;
  return (runs || []).some((r) => String(r.databaseId) !== String(currentRunId)
    && r.conclusion === 'success'
    && r.status === 'completed'
    && new Date(r.updatedAt || r.createdAt).getTime() >= from);
}

function writeOut(line) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}

function summary(text) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

function listRuns() {
  const out = execFileSync('gh', [
    'run', 'list',
    '--workflow', 'refresh-inventory.yml',
    '--limit', '30',
    '--json', 'databaseId,conclusion,status,updatedAt,createdAt,event',
  ], { encoding: 'utf8' });
  return JSON.parse(out);
}

function main() {
  const event = process.env.GITHUB_EVENT_NAME || '';
  if (event !== 'schedule') {
    writeOut('skip=false');
    summary('### Inventory refresh\nManual run. The catalog will be read.');
    console.log('Manual run. The catalog will be read.');
    return;
  }
  const slot = slotFor(new Date());
  if (!slot) {
    writeOut('skip=false');
    summary('### Inventory refresh\nScheduled run outside the 10:00 and 22:00 windows. The catalog will be read.');
    console.log('Outside a slot window. The catalog will be read.');
    return;
  }
  let runs = [];
  try {
    runs = listRuns();
  } catch (err) {
    writeOut('skip=false');
    const reason = `Could not list earlier runs (${err.message || err}). The catalog will be read.`;
    summary(`### Inventory refresh\n${reason}`);
    console.log(reason);
    return;
  }
  const hit = alreadyRefreshed(runs, slot.start, process.env.GITHUB_RUN_ID || '');
  if (!hit) {
    writeOut('skip=false');
    summary(`### Inventory refresh\nNo successful refresh for the ${slot.name} Asia/Tbilisi slot yet. The catalog will be read.`);
    console.log(`No successful refresh for the ${slot.name} Asia/Tbilisi slot yet.`);
    return;
  }
  writeOut('skip=true');
  const line = `A successful refresh already covered the ${slot.name} Asia/Tbilisi slot. This backup run does nothing.`;
  summary(`### Inventory refresh\n${line}`);
  console.log(line);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
