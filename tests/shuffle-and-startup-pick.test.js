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
