import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

// Pull the named functions and constants out of app.js and run them against a
// fake localStorage, so the dates are exercised rather than just read.
function load() {
  const want = ['_BACKUP_AT_KEY', '_BACKUP_SINCE_KEY', '_BACKUP_NAG_KEY',
                '_BACKUP_STALE_MS', '_BACKUP_NAG_GAP'];
  const vars = want.map((n) => {
    const m = src.match(new RegExp('^var ' + n + ' +=[^;]+;', 'm'));
    if (!m) throw new Error('missing ' + n);
    return m[0];
  }).join('\n');

  const fns = ['_backupRecord', '_backupLastAt', '_backupClockFrom',
               '_backupAgeText', '_backupNudge'].map((name) => {
    const at = src.indexOf('function ' + name + '(');
    if (at < 0) throw new Error('missing ' + name);
    let i = src.indexOf('{', at), depth = 0, j = i;
    for (; j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}' && --depth === 0) { j++; break; }
    }
    return src.slice(at, j);
  }).join('\n');

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const toasts = [];
  const showToast = (m) => toasts.push(m);
  const api = new Function('localStorage', 'showToast',
    vars + '\n' + fns + '\nreturn {_backupRecord,_backupLastAt,_backupClockFrom,'
    + '_backupAgeText,_backupNudge};')(localStorage, showToast);
  return { ...api, store, toasts };
}

const DAY = 86400000;

describe('how old the backup is', () => {
  let a;
  beforeEach(() => { a = load(); vi.useRealTimers(); });

  it('says so plainly when there is no backup', () => {
    expect(a._backupAgeText()).toBe('No backup saved yet');
  });

  it('counts today, yesterday and days', () => {
    a.store.set('mymusic_last_backup_at', String(Date.now()));
    expect(a._backupAgeText()).toBe('Last backup: today');
    a.store.set('mymusic_last_backup_at', String(Date.now() - DAY));
    expect(a._backupAgeText()).toBe('Last backup: yesterday');
    a.store.set('mymusic_last_backup_at', String(Date.now() - 5 * DAY));
    expect(a._backupAgeText()).toBe('Last backup: 5 days ago');
  });

  it('switches to months once days stop being useful', () => {
    // "Last backup: 63 days ago" is a number to decode. Two months is not.
    a.store.set('mymusic_last_backup_at', String(Date.now() - 63 * DAY));
    expect(a._backupAgeText()).toBe('Last backup: about 2 months ago');
    a.store.set('mymusic_last_backup_at', String(Date.now() - 32 * DAY));
    expect(a._backupAgeText()).toBe('Last backup: about 1 month ago');
  });

  it('is not thrown by a corrupt stored value', () => {
    a.store.set('mymusic_last_backup_at', 'banana');
    expect(a._backupLastAt()).toBe(0);
    expect(a._backupAgeText()).toBe('No backup saved yet');
  });

  it('records the moment a backup succeeds', () => {
    const before = Date.now();
    a._backupRecord();
    expect(a._backupLastAt()).toBeGreaterThanOrEqual(before);
  });
});

describe('the nudge', () => {
  let a;
  beforeEach(() => { a = load(); });

  it('says nothing to someone who has just installed', () => {
    // No recorded backup is not the same as a stale one. Nagging on day one
    // teaches people to ignore it.
    a._backupNudge();
    expect(a.toasts).toEqual([]);
  });

  it('says nothing to someone who has just updated and backs up faithfully', () => {
    // They arrive with no record either; the clock starts now, not in 2019.
    const from = a._backupClockFrom();
    expect(Date.now() - from).toBeLessThan(5000);
    a._backupNudge();
    expect(a.toasts).toEqual([]);
  });

  it('says nothing while the backup is recent', () => {
    a.store.set('mymusic_last_backup_at', String(Date.now() - 10 * DAY));
    a._backupNudge();
    expect(a.toasts).toEqual([]);
  });

  it('speaks up once the backup is over a month old', () => {
    a.store.set('mymusic_last_backup_at', String(Date.now() - 40 * DAY));
    a._backupNudge();
    expect(a.toasts.length).toBe(1);
    expect(a.toasts[0]).toMatch(/over a month since your last backup/);
    expect(a.toasts[0]).toMatch(/Export Backup/);
  });

  it('speaks up for someone who has never backed up, a month in', () => {
    a.store.set('mymusic_backup_clock_from', String(Date.now() - 40 * DAY));
    a._backupNudge();
    expect(a.toasts.length).toBe(1);
    expect(a.toasts[0]).toMatch(/Worth saving a backup/);
  });

  it('does not repeat itself every launch', () => {
    // The whole point is that it stays ignorable. Once a week, not every open.
    a.store.set('mymusic_last_backup_at', String(Date.now() - 40 * DAY));
    a._backupNudge();
    a._backupNudge();
    a._backupNudge();
    expect(a.toasts.length).toBe(1);
  });

  it('comes back a week later if still not backed up', () => {
    a.store.set('mymusic_last_backup_at', String(Date.now() - 40 * DAY));
    a._backupNudge();
    a.store.set('mymusic_backup_nagged_at', String(Date.now() - 8 * DAY));
    a._backupNudge();
    expect(a.toasts.length).toBe(2);
  });

  it('goes quiet again as soon as a backup is taken', () => {
    a.store.set('mymusic_last_backup_at', String(Date.now() - 40 * DAY));
    a._backupNudge();
    a._backupRecord();
    a.store.set('mymusic_backup_nagged_at', '0');
    a._backupNudge();
    expect(a.toasts.length).toBe(1);
  });
});

describe('where it appears', () => {
  it('sits under Export Backup, where the buttons already are', () => {
    const html = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
    // The icons are inline SVG now, so the markup between them is longer.
    // What matters is that nothing else comes between the two.
    const seg = html.slice(html.indexOf('id="exportBackupBtn"'),
                           html.indexOf('id="backupAgeNote"'));
    expect(seg).toBeTruthy();
    expect(seg).not.toContain('drawer-item');
  });

  it('refreshes when the menu opens, not on a timer', () => {
    expect(src).toMatch(/if \(show\) _backupNoteRefresh\(\);/);
  });

  it('updates the moment a backup succeeds', () => {
    const i = src.indexOf('_exportStageClear();');
    expect(src.slice(i, i + 200)).toMatch(/_backupRecord\(\);[\s\S]*_backupNoteRefresh\(\);/);
  });

  it('is a line of text, never a dialog', () => {
    // Anything that has to be dismissed gets dismissed without being read.
    const i = src.indexOf('function _backupNudge');
    const body = src.slice(i, i + 900);
    expect(body).not.toMatch(/confirm\(|alert\(/);
    expect(body).toMatch(/showToast\(/);
  });
});
