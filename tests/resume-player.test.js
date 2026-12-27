// Coming back to the app after Android has killed the WebView.
//
// The page reloads, and only the localStorage preview is there at first — the
// first couple of thousand songs. primeRestoredSong looked the playing song up
// in that, so for a big library a song from deeper in it was simply not found:
// currentSong stayed null, the mini player could not appear, and nothing
// changed until IndexedDB had handed over all 15,000. Reproduced exactly that
// way — song 9000 of 15,504, nothing on screen.
//
// The fix is not to load faster. It is to stop needing the library at all for
// this: the few fields the player draws are saved beside the filename, so it
// paints at once, and the real song replaces the stand-in when it arrives.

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

describe('the player comes back before the library does', () => {
  const save = block('saveUIState');
  const prime = block('primeRestoredSong');

  it('saves what the player needs to draw itself', () => {
    // Without these the stand-in has nothing to show.
    for (const field of ['title', 'artist', 'album', 'dur']) {
      expect(save, 'the saved snapshot has no ' + field).toMatch(
        new RegExp(field + ': currentSong\\.' + field));
    }
  });

  it('saves the content URI, so the stand-in can actually play', () => {
    // Otherwise the player is a picture: it shows the song and will not start
    // it, which is worse than showing nothing.
    expect(save).toMatch(/contentUri: currentSong\.contentUri/);
    expect(prime).toMatch(/ensureSongUrl\(prov\)/);
  });

  it('shows the stand-in only when the library has not got there yet', () => {
    expect(prime).toMatch(/if \(_restoreSongSnap && !currentSong\)/);
  });

  it('refuses a snapshot that is not the song being restored', () => {
    const restore = block('restoreUIState');
    expect(restore).toMatch(/state\.song\.fn === state\.songFn/);
  });

  it('marks the stand-in, so nothing takes it for a library song', () => {
    expect(prime).toMatch(/_provisional = true/);
  });

  it('keeps the stand-in out of the library', () => {
    // It must never be pushed into songs: it would be counted, listed, and
    // saved back as a duplicate of a song that is already there.
    expect(prime).not.toMatch(/songs\.push/);
  });

  it('replaces the stand-in with the real song when it arrives', () => {
    expect(prime).toMatch(/var standIn = currentSong && currentSong\._provisional/);
    expect(prime).toMatch(/currentSong = match/);
  });

  it('does not jump the track backwards on that swap', () => {
    // The stand-in may have been playing for a minute by then. Resetting to
    // the saved time would drag the song back under the user.
    expect(prime).toMatch(
      /currentTime = \(standIn && \(isPlaying \|\| audio\.src\)\) \? liveTime : _restoreSongTime/);
  });

  it('paints the player as soon as the stand-in is in place', () => {
    expect(prime).toMatch(/updateMiniPlayer\(\)/);
  });
});
