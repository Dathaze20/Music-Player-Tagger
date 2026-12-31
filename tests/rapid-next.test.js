// "I go through songs pretty quick" — and only the first press was quick.
//
// The gapless handoff in handleNext CONSUMES the preload (preloadedSong and
// preloadedUrl are cleared) and then nothing re-armed it. The only thing that
// ever called maybePreloadNext was the timeupdate handler, behind
//
//   if (duration > 0 && (currentTime > 4 || (duration - currentTime) < 8))
//
// A track that has just started is at 0 seconds, so flicking through songs
// never reached either arm of that condition. The result: press Next once and
// it is instant, press it again within four seconds and the file is opened
// cold. Which, if you are moving quickly, is every press but the first.
//
// Reconstructed with the REAL peekNextSong/maybePreloadNext, and the real
// handoff condition lifted out of handleNext.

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

// Press Next `presses` times with no gap, counting how many were served from
// the preload. `arm` reproduces whether the handoff re-arms afterwards.
function flick(presses, arm) {
  return new Function(`
    let queue = [], currentSong = null, isShuffled = false, repeatMode = 'all';
    let preloadedUrl = '', preloadedSong = null;
    const audioPreload = { src: '', load() {} };
    ${block('_queueIndexOf')}
    ${block('peekNextSong')}
    ${block('maybePreloadNext')}
    for (let i = 0; i < 60; i++) {
      queue.push({ id: 's' + i, fn: 's' + i + '.mp3', url: 'u' + i, dur: 200 });
    }
    currentSong = queue[0];
    maybePreloadNext();            // as if the first track had been playing
    let instant = 0, cold = 0;
    for (let n = 0; n < ${presses}; n++) {
      const idx = _queueIndexOf(currentSong);
      const song = queue[idx >= queue.length - 1 ? 0 : idx + 1];
      // The real handoff condition, lifted from handleNext.
      if (preloadedSong && preloadedSong.id === song.id && preloadedUrl) {
        preloadedUrl = ''; preloadedSong = null;
        currentSong = song; instant++;
      } else {
        currentSong = song; cold++;
      }
      if (${arm}) maybePreloadNext();
    }
    return { instant, cold };
  `)();
}

describe('flicking through songs stays instant', () => {
  it('without re-arming, only the very first press is served', () => {
    // The shipped v1.9.37 behaviour, kept here so the regression is legible.
    const r = flick(12, false);
    expect(r.instant).toBe(1);
    expect(r.cold).toBe(11);
  });

  it('re-arming after each change serves every press', () => {
    const r = flick(12, true);
    expect(r.instant, 'a press still opened a file cold').toBe(12);
    expect(r.cold).toBe(0);
  });

  it('holds over a long run of presses', () => {
    const r = flick(50, true);
    expect(r.cold).toBe(0);
  });

  it('the real handoff re-arms before returning', () => {
    // The slice now runs to the end of the gapless branch: the retire step
    // added its own `} else {`, and stopping at the first one cut the re-arm
    // out of the text being checked. The intent is unchanged — consuming the
    // preload without replacing it is what made every press after the first
    // open a file cold.
    const next = block('handleNext');
    const handoff = next.slice(0, next.indexOf('\n  } else {\n    playSong'));
    expect(handoff, 'handleNext consumes the preload without replacing it')
      .toMatch(/maybePreloadNext/);
  });

  it('playSong waits for the current file before fetching the next', () => {
    // Arming immediately there would have the two competing, and that path
    // opened its file cold — the song being waited on has to win.
    expect(block('playSong')).toMatch(/_armPreloadWhenReady\(\)/);
    const arm = block('_armPreloadWhenReady');
    expect(arm).toMatch(/canplay/);
    expect(arm).toMatch(/readyState >= 3/);
  });

  it('an unreadable file cannot strand the next song for good', () => {
    expect(block('_armPreloadWhenReady')).toMatch(/setTimeout\(_armPreloadNow, 1500\)/);
  });

  it('keeps one arming listener at a time', () => {
    // Flicking calls this repeatedly; each new track supersedes the last.
    expect(block('_armPreloadWhenReady')).toMatch(/removeEventListener\('canplay'/);
  });
});
