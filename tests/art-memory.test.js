// "As I'm riding the bike, for no apparent reason the music cuts off."
//
// Album art is held in memory so scrolling stays smooth. The cap was a count,
// 500 entries, with a comment putting that at about 25 MB. Two places then
// raised the cap to fit every unique cover in the library so that nothing was
// evicted mid-load — which on 3,500 albums turns a 25 MB cache into something
// nearer 180 MB, held for the life of the app and never given back.
//
// An app that size sitting in the background is the first thing Android takes
// when it needs memory. That is the music stopping in a pocket with nothing
// touched, and no fix inside the player can prevent being killed.
//
// So the limit counts bytes, holds whatever the library size, and the covers
// are handed back when the app is off screen. Every one of them is in
// IndexedDB, so the cost of eviction is a ~5ms read.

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

// Real artCacheSet / _artCacheTrim / releaseIdleMemory, small budgets so the
// arithmetic is readable.
function run(body, { max = 1000, idle = 200 } = {}) {
  return new Function(`
    var artCache = {}, artCacheHD = {};
    var _artCacheCount = 0, _artCacheBytes = 0;
    var _ART_CACHE_BYTES_MAX = ${max};
    var _ART_CACHE_BYTES_IDLE = ${idle};
    ${block('_artCacheTrim')}
    ${block('artCacheSet')}
    ${block('releaseIdleMemory')}
    const cover = (n, bytes) => artCacheSet('uri' + n, 'x'.repeat(bytes));
    ${body}
  `)();
}

describe('the cover cache has a ceiling again', () => {

  it('stays inside its budget however many covers arrive', () => {
    const r = run(`
      for (let i = 0; i < 500; i++) cover(i, 100);   // 50,000 bytes offered
      return { bytes: _artCacheBytes, held: Object.keys(artCache).length };
    `);
    expect(r.bytes).toBeLessThanOrEqual(1000);
    expect(r.held).toBeLessThanOrEqual(10);
  });

  it('drops the least recently used first', () => {
    const r = run(`
      cover(1, 400); cover(2, 400); cover(3, 400);   // the third forces a trim
      return Object.keys(artCache);
    `);
    expect(r).not.toContain('uri1');   // oldest goes
    expect(r).toContain('uri3');       // newest stays
  });

  it('a cover read again is not the next one evicted', () => {
    const r = run(`
      cover(1, 300); cover(2, 300);
      artCacheSet('uri1', 'x'.repeat(300));          // re-set promotes, as a read does
      cover(3, 300);
      return Object.keys(artCache);
    `);
    expect(r).toContain('uri1');
  });

  it('the byte count does not drift as covers come and go', () => {
    // A wrong count would either strangle the cache or stop bounding it.
    const r = run(`
      for (let i = 0; i < 40; i++) cover(i, 70);
      artCacheSet('uri5', 'x'.repeat(70));
      let real = 0;
      for (const k in artCache) real += artCache[k].length;
      return { tracked: _artCacheBytes, real, count: _artCacheCount, keys: Object.keys(artCache).length };
    `);
    expect(r.tracked).toBe(r.real);
    expect(r.count).toBe(r.keys);
  });

  it('replacing a cover with a bigger one is accounted for', () => {
    const r = run(`
      artCacheSet('a', 'x'.repeat(100));
      artCacheSet('a', 'x'.repeat(300));
      return { bytes: _artCacheBytes, keys: Object.keys(artCache).length };
    `, { max: 100000 });
    expect(r.bytes).toBe(300);
    expect(r.keys).toBe(1);
  });
});

describe('memory is handed back when the app is not on screen', () => {

  it('trims to the idle budget and lets go of the full-size covers', () => {
    const r = run(`
      for (let i = 0; i < 20; i++) cover(i, 50);
      artCacheHD['big1'] = 'y'.repeat(9000);
      artCacheHD['big2'] = 'y'.repeat(9000);
      releaseIdleMemory();
      return { bytes: _artCacheBytes, hd: Object.keys(artCacheHD).length };
    `);
    expect(r.bytes).toBeLessThanOrEqual(200);
    expect(r.hd).toBe(0);
  });

  it('keeps something, so coming back is not a blank screen', () => {
    const r = run(`
      for (let i = 0; i < 20; i++) cover(i, 50);
      releaseIdleMemory();
      return Object.keys(artCache).length;
    `);
    expect(r).toBeGreaterThan(0);
  });

  it('runs when the app is hidden, alongside saving state', () => {
    const vis = app.slice(app.indexOf("document.addEventListener('visibilitychange'"));
    expect(vis.slice(0, 400)).toMatch(/releaseIdleMemory\(\)/);
  });

  it('answers Android asking for memory back by dropping everything', () => {
    const i = app.indexOf("'mymusicTrimMemory'");
    expect(i).toBeGreaterThan(-1);
    expect(app.slice(i, i + 300)).toMatch(/_artCacheTrim\(0\)/);
  });
});

describe('the two lines that removed the limit are gone', () => {

  it('nothing raises the cap to fit the library any more', () => {
    expect(app).not.toMatch(/_ART_CACHE_MAX\s*=\s*uris\.length/);
    expect(app).not.toMatch(/_ART_CACHE_MAX\s*=\s*keys\.length/);
  });

  it('the startup read stops at the byte budget too', () => {
    expect(app).toMatch(/bytes < _ART_CACHE_BYTES_MAX/);
  });

  it('the ceiling is a size, and a sane one for a phone', () => {
    const m = app.match(/var _ART_CACHE_BYTES_MAX\s*=\s*(\d+) \* 1024 \* 1024/);
    expect(m).toBeTruthy();
    const mb = +m[1];
    expect(mb).toBeGreaterThanOrEqual(8);    // too small and scrolling suffers
    expect(mb).toBeLessThanOrEqual(48);      // too large and we are back to being killed
  });
});

describe('the native side asks for the release', () => {

  const java = readFileSync(
    new URL('../android/app/src/main/java/io/github/dathaze20/mymusic/MainActivity.java', import.meta.url),
    'utf8');

  it('listens for Android running short of memory', () => {
    expect(java).toMatch(/onTrimMemory/);
    expect(java).toMatch(/mymusicTrimMemory/);
  });

  it('ignores the routine low levels that fire all the time', () => {
    expect(java).toMatch(/level < TRIM_MEMORY_RUNNING_LOW/);
  });
});
