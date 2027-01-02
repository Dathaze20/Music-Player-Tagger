// Two things that were wrong on a real phone with 15,504 songs and shuffle on.
//
// 1. "Next is taking too long, it's not as fast as it was before."
//    peekNextSong() bailed out whenever shuffle was on, and the gapless
//    handoff in handleNext demanded !isShuffled too. Both dated from a shuffle
//    that picked a random song at the moment you pressed Next — back then
//    there was no next song to load ahead. Shuffle has not worked that way for
//    a long time: playSong shuffles the rest of the queue in place and
//    handleNext takes queue[idx + 1] either way. So with shuffle on nothing
//    was ever preloaded and the handoff could never fire: every track change
//    opened a file cold.
//
//    The preload also only armed in the last 8 seconds, which is all an
//    auto-advance needs. Next gets pressed anywhere in a track.
//
// 2. "It still has to load all the songs over, 2,000 to 15,000."
//    Only ~2,000 songs fit in localStorage, so the first paint counts those
//    and IndexedDB corrects it a few hundred ms later — in full view. The real
//    totals were already known from the previous run but were not being kept.
//    Nothing here changes WHEN the app paints; only what number is in the tab.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../www/style.css', import.meta.url), 'utf8');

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

// handleNext is long and calls into the renderer; we only need its gapless arm.
const handleNext = block('handleNext');

describe('the next song is ready before you ask for it', () => {
  // Run the real peekNextSong/maybePreloadNext against a 15,504-song queue.
  function harness(shuffled, repeat) {
    const setup = `
      let currentSong = null, queue = [], isShuffled = ${shuffled}, repeatMode = '${repeat}';
      let preloadedUrl = '', preloadedSong = null;
      const audioPreload = { src: '', loads: 0, load() { this.loads++; } };
      const audio = { nativeEngine: false };
      ${block('_queueIndexOf')}
      ${block('peekNextSong')}
      ${block('maybePreloadNext')}
      const q = [];
      for (let i = 0; i < 15504; i++) q.push({ id: 's' + i, url: 'content://media/external/audio/media/' + i });
      queue = q; currentSong = q[7000];
      maybePreloadNext();
      return { peeked: peekNextSong(), preloaded: preloadedSong, loads: audioPreload.loads, url: preloadedUrl };
    `;
    return new Function(setup)();
  }

  it('preloads the next song with shuffle OFF', () => {
    const r = harness(false, 'off');
    expect(r.preloaded).not.toBeNull();
    expect(r.preloaded.id).toBe('s7001');
    expect(r.loads).toBe(1);
  });

  it('preloads the next song with shuffle ON — this is the fix', () => {
    const r = harness(true, 'off');
    expect(r.preloaded, 'nothing was preloaded with shuffle on').not.toBeNull();
    expect(r.preloaded.id).toBe('s7001');
    expect(r.loads).toBe(1);
  });

  it('peeks the same song either way, because the queue is already shuffled', () => {
    expect(harness(true, 'off').peeked.id).toBe(harness(false, 'off').peeked.id);
  });

  it('still preloads nothing when a single track is on repeat', () => {
    expect(harness(false, 'one').preloaded).toBeNull();
    expect(harness(true, 'one').preloaded).toBeNull();
  });

  it('peekNextSong no longer tests isShuffled at all', () => {
    expect(block('peekNextSong')).not.toMatch(/isShuffled/);
  });

  it('the gapless handoff no longer demands !isShuffled', () => {
    const arm = handleNext.slice(handleNext.indexOf('preloadedSong && preloadedSong.id'));
    expect(arm.length).toBeGreaterThan(0);
    expect(handleNext).not.toMatch(/!isShuffled\s*&&\s*preloadedSong/);
  });

  it('arms the preload mid-track, not only in the last 8 seconds', () => {
    // A manual Next at 0:29 of 5:09 had nothing buffered.
    const line = app.split('\n').find(l => l.includes('maybePreloadNext()') && l.includes('duration'));
    expect(line, 'no armed call site found').toBeTruthy();
    const armed = new Function('currentTime', 'duration',
      'let hit = false; const maybePreloadNext = () => { hit = true; };' + line + '; return hit;');
    expect(armed(29, 309), 'still cold 29s into a 5:09 track').toBe(true);
    expect(armed(303, 309), 'end-of-track handoff must still arm').toBe(true);
    expect(armed(1, 309), 'should not fire before the track has settled').toBe(false);
  });
});

describe('a handoff counts as a play, and Previous can find its way back', () => {
  // The gapless path skips playSong, which is where both of these live. With
  // shuffle now using that path it is the common case, not the rare one.
  const arm = handleNext.slice(
    handleNext.indexOf('preloadedSong && preloadedSong.id'),
    handleNext.indexOf('} else {'));

  it('pushes the outgoing song onto the history', () => {
    // By filename now, not id. genId() hands out fresh ids on every load, so a
    // trail of ids said nothing after a restart — and this app gets restarted
    // constantly. The filename is the same string every time.
    expect(arm).toMatch(/_playHistory\.push\(currentSong\.fn\)/);
  });

  it('keeps the history bounded, as playSong does', () => {
    expect(arm).toMatch(/_playHistory\.length > 200/);
  });

  it('counts the play and stamps it', () => {
    expect(arm).toMatch(/playCount = \(song\.playCount \|\| 0\) \+ 1/);
    expect(arm).toMatch(/song\.lastPlayed = Date\.now\(\)/);
  });

  it('persists that, or the count is lost when the app closes', () => {
    expect(arm).toMatch(/saveLibraryLater\(\)/);
  });
});

describe('the tab counts do not climb while you watch', () => {
  function counts(list, preview, stored) {
    const store = {};
    if (stored) store['muzio_library_totals'] = JSON.stringify(stored);
    const setup = `
      const _store = ${JSON.stringify(store)};
      const localStorage = {
        getItem: k => (_store[k] === undefined ? null : _store[k]),
        setItem: (k, v) => { _store[k] = v; },
      };
      let songs = arguments[0], _countsCache = null, _libraryPreview = arguments[1];
      let _totalsWritten = '';
      ${block('getSongCounts')}
      const out = getSongCounts();
      out._written = _store['muzio_library_totals'] || null;
      return out;
    `;
    return new Function(setup)(list, preview);
  }

  // 15,504 songs, 2,363 artists, 90 genres — the reported library.
  const all = [];
  for (let i = 0; i < 15504; i++) {
    all.push({ artist: 'A' + (i % 2363), album: 'B' + (i % 3545), genre: 'G' + (i % 90), fav: i % 500 === 0 });
  }
  const full = counts(all, false, null);
  const totals = { songs: full.songs, artists: full.artists, albums: full.albums, genres: full.genres };

  it('counts the real library correctly when it is all loaded', () => {
    expect(full.songs).toBe(15504);
    expect(full.artists).toBe(2363);
    expect(full.genres).toBe(90);
  });

  it('shows the real totals on the first paint, from the 2,000-song preview', () => {
    const first = counts(all.slice(0, 2000), true, totals);
    expect(first.songs).toBe(15504);
    expect(first.artists).toBe(2363);
  });

  it('so nothing moves when IndexedDB answers', () => {
    const first = counts(all.slice(0, 2000), true, totals);
    const after = counts(all, false, totals);
    for (const k of ['songs', 'artists', 'albums', 'genres']) {
      expect(first[k], k + ' changed between first paint and corrected').toBe(after[k]);
    }
  });

  it('falls back to the live counts when nothing was stored', () => {
    expect(counts(all.slice(0, 2000), true, null).songs).toBe(2000);
  });

  it('never lets a stale total shrink the library below what is loaded', () => {
    const stale = { songs: 10, artists: 2, albums: 2, genres: 1 };
    expect(counts(all, true, stale).songs).toBe(15504);
  });

  it('keeps the favourites count live even while the preview is up', () => {
    // Hearts change as you use the app; a stale one would be worse than a brief one.
    const first = counts(all.slice(0, 2000), true, totals);
    expect(first.favs).toBe(4);
  });

  it('writes the totals down off the pass it has just done', () => {
    // Free: the counting loop has already run. Doing it from saveLibrary
    // instead cost a whole extra pass over 15,504 songs, synchronously, at
    // the moment the app goes to the background.
    expect(full._written, 'nothing was stored from a full count').toBeTruthy();
    expect(JSON.parse(full._written)).toEqual(
      { songs: full.songs, artists: full.artists, albums: full.albums, genres: full.genres });
  });

  it('does not write totals from a preview, which would store the wrong ones', () => {
    expect(counts(all.slice(0, 2000), true, null)._written).toBeNull();
  });

  it('saveLibrary does not recount just to store them', () => {
    const save = block('saveLibrary');
    expect(save).not.toMatch(/muzio_library_totals/);
    expect(save).not.toMatch(/getSongCounts\(\)/);
  });

  it('forgets them when the library is cleared', () => {
    expect(app).toMatch(/removeItem\('muzio_library_totals'\)/);
  });

});

describe('the transport buttons do not blend into each other', () => {
  // The halo was two hard rings — `0 0 0 8px` and `0 0 0 16px` — which are
  // discs of solid colour, not glows. The gap to the skip buttons is 9px at
  // best and 4px on a narrow phone, so the 16px disc was painted on top of
  // its neighbours by 7px at 412px wide and 12px at 320px. Three buttons read
  // as one shape.
  // Comments are stripped first: the note above these rules quotes the old
  // `0 0 0 16px` to explain it, and that is prose, not a declaration.
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...bare.matchAll(/\.np-play-btn[^{]*\{[^}]*\}/g)].map(m => m[0]);

  it('has play-button rules to check', () => {
    expect(rules.length).toBeGreaterThan(2);
  });

  it('no play-button shadow paints a hard ring any more', () => {
    for (const r of rules) {
      const rings = [...r.matchAll(/0\s+0\s+0\s+(\d+(?:\.\d+)?)px/g)].map(m => +m[1]);
      expect(rings, 'hard spread ring still present:\n' + r).toEqual([]);
    }
  });

  it('keeps a glow, so the button still reads as raised and lit', () => {
    const lit = rules.filter(r => /box-shadow/.test(r) && /rgba\(0,\s*2[02]0,/.test(r));
    expect(lit.length).toBeGreaterThan(0);
  });

  it('gives the skip buttons a visible rim of their own', () => {
    // A teal rim, the same family as the play button's glow: it ties the three
    // together as one set of controls while keeping them three buttons.
    const m = bare.match(/\.np-skip\s*\{[^}]*border:\s*1\.5px solid rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
    expect(m, 'skip button border rule not found').toBeTruthy();
    expect(Number(m[4]), 'rim too faint to separate the buttons').toBeGreaterThanOrEqual(0.4);
  });

  it('keeps the rim while the button is held down', () => {
    const active = bare.match(/\.np-skip:active\s*\{[^}]*\}/);
    expect(active, 'no :active rule for the skip buttons').toBeTruthy();
    expect(active[0], 'the rim disappears on press').toMatch(/border-color/);
  });

  it('the glyph size is the same in every rule that sets it', () => {
    // Three separate rules set this, two of them with !important and one of
    // them after the others, so changing only the first silently does nothing.
    const sizes = [...bare.matchAll(/\.np-skip[^{]*\{[^}]*?font-size:\s*(\d+)px/g)].map(m => m[1]);
    expect(sizes.length, 'expected several rules to set it').toBeGreaterThan(1);
    expect(new Set(sizes).size, 'skip glyph size disagrees between rules: ' + sizes.join(', ')).toBe(1);
  });
});

// The stand-in player added in v1.9.36 silently disabled the gapless preload.
//
// It paints the player from saved state before the library has loaded, so it
// carries a fresh id that matches nothing in the queue. Every queue-position
// lookup was `queue.findIndex(s => s.id === currentSong.id)`, so all of them
// returned -1 — and peekNextSong returning null means nothing is got ready
// behind the current track. Next then had to open the file cold: the second
// of silence, on every return from another app.
describe('the stand-in player does not disable the preload', () => {
  function scope(extra) {
    return new Function(`
      const audio = { nativeEngine: false };   // the web engine, as this test assumes
      let currentSong = null, queue = [], isShuffled = false, repeatMode = 'all';
      let preloadedUrl = '', preloadedSong = null;
      const audioPreload = { src: '', loads: 0, load() { this.loads++; } };
      ${block('_queueIndexOf')}
      ${block('peekNextSong')}
      ${block('maybePreloadNext')}
      const q = [];
      for (let i = 0; i < 600; i++) q.push({ id: 'real' + i, fn: 's' + i + '.mp3', url: 'u' + i });
      queue = q;
      ${extra}
    `)();
  }

  it('finds a stand-in by its filename, so Next is still ready', () => {
    const r = scope(`
      currentSong = { id: 'fresh-id-matching-nothing', fn: 's10.mp3', url: 'u10', _provisional: true };
      maybePreloadNext();
      return { idx: _queueIndexOf(currentSong), peeked: peekNextSong(), loads: audioPreload.loads };
    `);
    expect(r.idx, 'the stand-in could not be placed in the queue').toBe(10);
    expect(r.peeked && r.peeked.id).toBe('real11');
    expect(r.loads, 'nothing was got ready behind the stand-in').toBe(1);
  });

  it('still prefers the id, so a reused filename cannot mislead it', () => {
    // Two files can share a name across folders; the id is exact and wins.
    const r = scope(`
      queue[500] = { id: 'real500', fn: 's10.mp3', url: 'u500' };
      currentSong = { id: 'real500', fn: 's10.mp3' };
      return _queueIndexOf(currentSong);
    `);
    expect(r).toBe(500);
  });

  it('reports -1 rather than guessing when the song is absent', () => {
    const r = scope(`
      currentSong = { id: 'nope', fn: 'not-in-the-queue.mp3' };
      return { idx: _queueIndexOf(currentSong), peeked: peekNextSong() };
    `);
    expect(r.idx).toBe(-1);
    expect(r.peeked).toBe(null);
  });

  it('arms the preload once the real song replaces the stand-in', () => {
    const prime = block('primeRestoredSong');
    expect(prime).toMatch(/if \(standIn\) maybePreloadNext\(\);/);
  });

  it('gives the stand-in a queue to have a next song at all', () => {
    const prime = block('primeRestoredSong');
    const provisional = prime.slice(prime.indexOf('_provisional = true'));
    expect(provisional.slice(0, 600)).toMatch(/ensureQueue\(\)/);
  });

  it('leaves no id-only queue lookups behind', () => {
    expect(app).not.toMatch(/queue\.findIndex\(function\(s\) \{ return s\.id ===/);
  });
});
