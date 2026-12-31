// "I wish I could skip through the songs even faster."
//
// The app loads the next song into a second <audio> element ahead of time.
// The handoff then took the *address* out of that element and assigned it to
// the element already playing — and assigning src always starts a fresh load,
// so everything the preload had fetched was thrown away and the same file was
// opened again from the beginning.
//
// It measured as no difference on a desktop, where reopening a local file
// costs nothing. That is the one environment where the saved work cannot
// show up. On a phone a song arrives through Capacitor's local server from
// storage, which is where the whole delay lives.
//
// These drive the REAL _promotePreload / _retireElement against stand-in
// elements, so what is pinned is that the loaded element becomes the one that
// plays, with its audio graph and its listeners following it across.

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
    let _preloadArmTimer = null;
    function _armPreloadNow() {}
    function elem(name) {
      return {
        name, bound: [], paused: false, currentTime: 0, src: '',
        addEventListener(t) { this.bound.push(t); },
        removeEventListener(t) {
          const i = this.bound.indexOf(t);
          if (i >= 0) this.bound.splice(i, 1);
        },
        pause() { this.paused = true; }
      };
    }
    let audio = elem('playing'), audioPreload = elem('loaded');
    let _srcMain = 'src:playing', _srcPre = 'src:loaded';
    let _gainMain = 'gain:playing', _gainPre = 'gain:loaded';
    const _AUDIO_EVENTS = [
      ['timeupdate', function(){}], ['loadedmetadata', function(){}],
      ['ended', function(){}], ['play', function(){}],
      ['pause', function(){}], ['error', function(){}]
    ];
    ${block('_bindAudioEvents')}
    ${block('_unbindAudioEvents')}
    ${block('_promotePreload')}
    ${block('_retireElement')}
    _bindAudioEvents(audio);
    ${body}
  `)();
}

describe('handing over to the element that is already loaded', () => {

  it('the loaded element becomes the one that plays', () => {
    const r = run(`_promotePreload(); return { playing: audio.name, spare: audioPreload.name };`);
    // Not "the playing element gets told to load the same file again".
    expect(r.playing).toBe('loaded');
    expect(r.spare).toBe('playing');
  });

  it('the audio graph follows the element across', () => {
    // _gainMain and _srcMain have to keep meaning "the one you hear", or the
    // equaliser and the fade would be driving the element that just stopped.
    const r = run(`_promotePreload(); return { src: _srcMain, gain: _gainMain, preSrc: _srcPre, preGain: _gainPre };`);
    expect(r.src).toBe('src:loaded');
    expect(r.gain).toBe('gain:loaded');
    expect(r.preSrc).toBe('src:playing');
    expect(r.preGain).toBe('gain:playing');
  });

  it('the listeners move with the role', () => {
    const r = run(`_promotePreload(); return { now: audio.bound.length, before: audioPreload.bound.length };`);
    expect(r.now).toBe(6);      // timeupdate, loadedmetadata, ended, play, pause, error
    expect(r.before).toBe(0);   // the retired element must not still be driving the UI
  });

  it('a pending arm-on-canplay does not follow the wrong element', () => {
    const r = run(`
      audio.addEventListener('canplay', _armPreloadNow);
      _promotePreload();
      return audioPreload.bound.indexOf('canplay');
    `);
    expect(r).toBe(-1);
  });

  it('swapping twice returns to where it started', () => {
    const r = run(`_promotePreload(); _promotePreload(); return { playing: audio.name, gain: _gainMain };`);
    expect(r.playing).toBe('playing');
    expect(r.gain).toBe('gain:playing');
  });

  it('retiring with no fade stops the element at once', () => {
    const r = run(`const el = audio; _retireElement(el, 0); return el.paused;`);
    expect(r).toBe(true);
  });

  it('retiring with a fade lets it keep playing until the fade is done', () => {
    const r = run(`const el = audio; _retireElement(el, 2); return el.paused;`);
    expect(r).toBe(false);
  });

  it('retires the element it was handed, not whichever is current', () => {
    // Flicking can swap again before the timer fires. Stopping "the current
    // preload element" then would silence the song that just started.
    const r = run(`
      const outgoing = audio;
      _retireElement(outgoing, 0);
      _promotePreload();
      return { outgoing: outgoing.paused, playingNow: audio.paused };
    `);
    expect(r.outgoing).toBe(true);
    expect(r.playingNow).toBe(false);
  });
});

describe('a press is not a crossfade', () => {

  const handoff = (() => {
    const next = block('handleNext');
    return next.slice(0, next.indexOf('\n  } else {\n    playSong'));
  })();

  it('the handoff no longer reloads the file it already has', () => {
    // The whole bug in one assertion: assigning src restarts the load.
    expect(handoff, 'the handoff is assigning src again').not.toMatch(/audio\.src\s*=/);
    expect(handoff).toMatch(/_promotePreload\(\)/);
  });

  it('a deliberate skip gets the short fade, a track ending gets the crossfade', () => {
    expect(handoff).toMatch(/natural\s*\?\s*crossfadeDur\s*:\s*MANUAL_FADE/);
  });

  it('only the ended listener counts as natural', () => {
    expect(block('_onAudioEnded')).toMatch(/natural:\s*true/);
    // An Event arriving as opts must read as a press, not as a track ending.
    expect(block('handleNext')).toMatch(/opts\.natural\s*===\s*true/);
  });

  it('the short fade is audible-instant but not a click', () => {
    const m = app.match(/var MANUAL_FADE = ([\d.]+);/);
    expect(m, 'MANUAL_FADE is gone').toBeTruthy();
    const secs = parseFloat(m[1]);
    expect(secs).toBeGreaterThan(0);     // 0 would click at the splice
    expect(secs).toBeLessThan(0.15);     // beyond this it reads as lag
  });

  it('tapping a song is treated as a press too', () => {
    expect(block('playSong')).toMatch(/MANUAL_FADE/);
    expect(block('playSong')).not.toMatch(/crossfadeDur/);
  });

  it('the outgoing track is faded out, not cut off', () => {
    expect(handoff).toMatch(/outGain\.gain\.linearRampToValueAtTime\(0/);
  });

  it('the fade is set up after the swap, not before', () => {
    // _gainPre rests at 0, so preparing the fade before the swap would leave
    // the incoming element silent for the whole track.
    expect(handoff.indexOf('_promotePreload()')).toBeLessThan(handoff.indexOf('prepareAudioOutput'));
  });

  it('the next song is not armed while the retiring element is still fading', () => {
    expect(handoff).toMatch(/setTimeout\(maybePreloadNext/);
  });
});
