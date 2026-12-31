// Two fixes for "skipping isn't instant" were judged on a desktop and both
// read the opposite of the truth on the phone, because reopening a local file
// here costs nothing. This records the timings on the device instead.
//
// What is pinned here is that it records the right things, closes a run at the
// right moment, keeps a change that never finished rather than dropping it —
// that one is the symptom itself — and that the text handed over carries
// numbers only, no song names or paths.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

function block(name) {
  const i = app.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('no such function: ' + name);
  let d = 0, started = false;
  for (let j = i; j < app.length; j++) {
    if (app[j] === '{') { d++; started = true; }
    else if (app[j] === '}') { d--; if (started && d === 0) return app.slice(i, j + 1); }
  }
  throw new Error('unbalanced braces in ' + name);
}

function run(body) {
  return new Function(`
    let now = 0;
    const performance = { now: () => now };
    const _appVersion = { versionName: '1.9.41' };
    var _diag = { on: false, runs: [], cur: null, obs: null, worst: 0, unlock: 0 };
    // the report also states how much memory the covers are holding
    var _artCacheBytes = 12 * 1048576, _artCacheCount = 240;
    var _ART_CACHE_BYTES_MAX = 24 * 1048576;
    ${block('_diagStart')}
    ${block('_diagPush')}
    ${block('_diagMark')}
    ${block('_diagMedian')}
    ${block('_diagReport')}
    const tick = ms => { now += ms; };
    ${body}
  `)();
}

describe('measuring a track change on the device', () => {

  it('records nothing until it is switched on', () => {
    const r = run(`_diagStart(true, 4); tick(50); _diagMark('meta'); return _diag.runs.length;`);
    expect(r).toBe(0);
  });

  it('times the three moments that matter and closes on the last', () => {
    const r = run(`
      _diag.on = true;
      _diagStart(true, 4);
      tick(120); _diagMark('meta');   // seek bar usable
      tick(30);  _diagMark('can');    // enough arrived to play
      tick(50);  _diagMark('move');   // counter actually moved
      return { n: _diag.runs.length, run: _diag.runs[0], open: _diag.cur };
    `);
    expect(r.n).toBe(1);
    expect(r.run.meta).toBe(120);
    expect(r.run.can).toBe(150);
    expect(r.run.move).toBe(200);
    expect(r.run.hit).toBe(true);
    expect(r.run.pre).toBe(4);
    expect(r.open).toBe(null);   // closed, ready for the next change
  });

  it('keeps the longest screen stall seen during the change', () => {
    const r = run(`
      _diag.on = true;
      _diagStart(false, 0);
      _diag.worst = 412.7;            // as the longtask observer would set it
      tick(900); _diagMark('move');
      return _diag.runs[0].block;
    `);
    expect(r).toBe(413);
  });

  it('a change that never finished is kept, not dropped', () => {
    // Flicking fast: the next press arrives before the last one got going.
    // That run IS the complaint, so losing it would hide the evidence.
    const r = run(`
      _diag.on = true;
      _diagStart(true, 2);
      tick(40);
      _diagStart(true, 1);            // pressed again before 'move'
      tick(80); _diagMark('move');
      return { n: _diag.runs.length, first: _diag.runs[0], second: _diag.runs[1] };
    `);
    expect(r.n).toBe(2);
    expect(r.first.cut).toBe(true);
    expect(r.first.move).toBe(null);
    expect(r.second.cut).toBe(false);
    expect(r.second.move).toBe(80);
  });

  it('a mark is never overwritten by a later one of the same kind', () => {
    const r = run(`
      _diag.on = true;
      _diagStart(true, 4);
      tick(10); _diagMark('meta');
      tick(99); _diagMark('meta');
      return _diag.cur.meta;
    `);
    expect(r).toBe(10);
  });

  it('does not grow without bound while recording is left on', () => {
    const r = run(`
      _diag.on = true;
      for (let i = 0; i < 200; i++) { _diagStart(true, 4); tick(5); _diagMark('move'); }
      return _diag.runs.length;
    `);
    expect(r).toBeLessThanOrEqual(80);
  });

  it('the median ignores changes that never reported a time', () => {
    const r = run(`return _diagMedian([10, null, 30, null, 20]);`);
    expect(r).toBe(20);
  });
});

describe('the text handed over', () => {

  const report = () => run(`
    _diag.on = true;
    const mk = (hit, pre, meta, can, move, worst) => {
      _diagStart(hit, pre);
      tick(meta); _diagMark('meta');
      tick(can - meta); _diagMark('can');
      _diag.worst = worst;
      tick(move - can); _diagMark('move');
    };
    mk(true, 4, 120, 150, 200, 30);
    mk(false, 0, 2100, 2400, 3100, 480);
    mk(true, 2, 300, 340, 420, 60);
    return _diagReport();
  `);

  it('says nothing when there is nothing to say', () => {
    expect(run(`return _diagReport();`)).toMatch(/No track changes recorded/);
  });

  it('carries the version, a row per change and a median', () => {
    const t = report();
    expect(t).toMatch(/v1\.9\.41/);
    expect(t).toMatch(/changes recorded: 3/);
    expect(t).toMatch(/median/);
    expect(t).toMatch(/2100/);          // the slow one must be visible
    expect(t).toMatch(/served from the preload: 2 of 3/);
  });

  it('reports how much memory the covers are holding', () => {
    // The cache being unbounded is why Android was killing the app; the size
    // has to be visible or it goes back to being guessed at.
    expect(report()).toMatch(/cover cache: 12 MB in 240 covers \(ceiling 24 MB\)/);
  });

  it('explains its own columns, so the numbers can be read without me', () => {
    const t = report();
    expect(t).toMatch(/seekbar/);
    expect(t).toMatch(/duration known/);
    expect(t).toMatch(/longest screen stall/);
  });

  it('is numbers only — no song, no path, no library detail', () => {
    // The claim made to the user when switching it on. Worth a test.
    const t = report();
    expect(t).not.toMatch(/\.mp3|\.m4a|\.flac/);
    expect(t).not.toMatch(/content:\/\/|file:\/\/|http/);
  });
});

describe('it stays out of the way until it is wanted', () => {

  it('the menu row ships hidden', () => {
    const html = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/id="diagBtn"/);
    expect(html).toMatch(/class="drawer-item hidden" id="diagBtn"/);
  });

  it('takes five taps on the version line to reveal', () => {
    const b = block('_diagUnlockTap');
    expect(b).toMatch(/< 5/);
    expect(b).toMatch(/classList\.remove\('hidden'\)/);
  });

  it('costs one boolean test per timeupdate while off', () => {
    // The app is sensitive to main-thread work; this must not add any.
    const tu = app.slice(app.indexOf("audio.addEventListener('timeupdate'"));
    expect(tu.slice(0, 300)).toMatch(/if \(_diag\.on && currentTime > 0\)/);
  });

  it('the observer is only running while recording', () => {
    expect(block('_diagAttach')).toMatch(/observe\(/);
    expect(block('_diagDetach')).toMatch(/disconnect\(\)/);
    expect(block('_diagDetach')).toMatch(/removeEventListener\('canplay'/);
  });
});
