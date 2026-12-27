// Two reports from a phone, one root cause each.
//
// 1. "Sometimes I just play the album from number one and I'm expecting the
//    second song and it doesn't play it, it scrambles it up."
//
//    Every Shuffle action in the app sets isShuffled = true and NOTHING ever
//    set it back. isShuffled is also restored from saved UI state, so one tap
//    of the shuffle button — or the shuffle FAB on the Songs tab, which is
//    easy to catch by accident — left it on for good, across every later
//    session. playSong reshuffles whatever follows the chosen song while it is
//    on, so Play on an album gave track 1 and then a scramble. Impossible to
//    connect to a button pressed days earlier.
//
// 2. "When I open the app I click a song right away and it jumps to another
//    song, and I have to go to a tab and press another song to restart it."
//
//    primeRestoredSong overwrote currentSong unconditionally once the library
//    finished loading. Tapping a song during startup set currentSong and
//    started the audio; the restore's second pass then replaced currentSong
//    with last session's song and returned early without touching audio.src —
//    so the file you picked played on while the player, the mini player and
//    Next all showed a different song.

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

describe('Play means in order; Shuffle is something you ask for', () => {
  it('playInOrder turns shuffle off before playing', () => {
    const f = block('playInOrder');
    expect(f).toMatch(/isShuffled = false/);
    expect(f).toMatch(/playSong\(list\[0\], list\)/);
    // Order matters: shuffle must be off BEFORE playSong, which reshuffles
    // the tail of the queue whenever it is on.
    expect(f.indexOf('isShuffled = false')).toBeLessThan(f.indexOf('playSong('));
  });

  it('every play-from-the-top button goes through it', () => {
    // Six: the definition plus five buttons (artist page, album page, artist
    // sheet, album sheet, and the playlist/genre card).
    expect([...app.matchAll(/playInOrder\(/g)].length).toBeGreaterThanOrEqual(6);
  });

  it('leaves no Play button calling playSong directly', () => {
    // Any `playSong(x[0], x)` left must be a deliberate shuffle or a queue
    // fallback — never something labelled Play.
    const direct = [...app.matchAll(/playSong\((\w+)\[0\], \1\)/g)].map(m => m[1]);
    const shuffleOrFallback = ['sh', 'shuffled', 'pool', 'allSongs', 'songList', 'list'];
    direct.forEach(name => {
      expect(shuffleOrFallback, 'a Play button still calls playSong directly: ' + name)
        .toContain(name);
    });
  });

  it('does not touch the shuffle button itself', () => {
    // That is how you say you DO want it.
    expect(app).toMatch(/isShuffled = !isShuffled/);
  });
});

describe('a song tapped during startup is not overwritten', () => {
  const prime = block('primeRestoredSong');

  it('gives up restoring once you have picked something else', () => {
    expect(prime).toMatch(/currentSong\.fn !== match\.fn/);
    // It must bail BEFORE the assignment, not after.
    const guard = prime.indexOf('currentSong.fn !== match.fn');
    const assign = prime.indexOf('currentSong = match;');
    expect(guard).toBeGreaterThan(-1);
    expect(guard, 'the guard runs after the overwrite it is meant to prevent')
      .toBeLessThan(assign);
  });

  it('clears the pending restore so it cannot come back later', () => {
    const guard = prime.slice(prime.indexOf('currentSong.fn !== match.fn'));
    expect(guard.slice(0, 200)).toMatch(/_restoreSongFn = null/);
  });

  it('still adopts the real song when it is the stand-in being replaced', () => {
    // The stand-in is the same file, so the guard must not catch it.
    expect(prime).toMatch(/!standIn &&/);
  });
});

// "When I close the app and open it, it repeats some of the recent songs I've
// been playing — I want complete randomness."
//
// Shuffling the Songs tab builds a queue of the entire library. saveUIState
// only stored queueFns when queue.length <= QUEUE_SAVE_MAX (600), so a
// 15,504-song shuffle was saved as null and thrown away on every restart.
// rebuildQueue then fell back to `songs` — the library in date-added order —
// and Next walked the tracks either side of the current one by date added.
// Those are the recently added songs, which is exactly what kept coming back.
//
// "I used to be able to go back three to five songs and it would remember."
//
// _playHistory held song IDS, and genId() hands out fresh ones on every load,
// so the trail was meaningless after a restart — and Android restarts this app
// constantly. It also was not saved at all.
describe('the shuffle and the way back survive the app restarting', () => {
  it('keeps the back-trail by filename, which outlives a reload', () => {
    expect(app).toMatch(/_playHistory\.push\(currentSong\.fn\)/);
    expect(app, 'still pushing ids, which are regenerated each load')
      .not.toMatch(/_playHistory\.push\(currentSong\.id\)/);
  });

  it('looks the previous song up by filename', () => {
    const prev = block('handlePrev');
    expect(prev).toMatch(/prevFn/);
    expect(prev).toMatch(/s\.fn === prevFn/);
  });

  it('saves the trail and reads it back', () => {
    expect(block('saveUIState')).toMatch(/history: _playHistory\.slice\(-60\)/);
    expect(app).toMatch(/_playHistory = state\.history\.slice\(-60\)/);
  });

  it('drops deleted songs from the trail by filename too', () => {
    // Otherwise Back could reach a song that is no longer there.
    expect(app).toMatch(/_playHistory\.filter\(function\(fn\) \{ return !goneFns\.has\(fn\); \}\)/);
    expect(app).toMatch(/var goneFns = new Set/);
  });

  it('puts an over-cap queue in IndexedDB instead of dropping it', () => {
    expect(block('saveUIState')).toMatch(/bigQueue: \(queue\.length > QUEUE_SAVE_MAX\)/);
    const save = block('saveBigQueueLater');
    expect(save).toMatch(/queue\.length <= QUEUE_SAVE_MAX/);   // small ones stay in localStorage
    expect(save).toMatch(/BIG_QUEUE_KEY/);
  });

  it('saves the order AFTER the shuffle, not the list as it arrived', () => {
    // Saving first stored the pre-shuffle order, so the restored queue
    // diverged from the one actually being listened to.
    const ps = block('playSong');
    expect(ps.indexOf('saveBigQueueLater()'),
      'the queue is saved before playSong reshuffles its tail')
      .toBeGreaterThan(ps.indexOf('queue = queue.slice(0, _ci + 1).concat(_remaining)'));
  });

  it('only takes the stored order if it really contains the playing song', () => {
    // rebuildQueue falls back to `songs` when it does not — which is the very
    // state being fixed, so adopting it would be a no-op dressed as a fix.
    const prime = block('primeRestoredSong');
    expect(prime).toMatch(/rebuilt !== songs/);
  });
});
