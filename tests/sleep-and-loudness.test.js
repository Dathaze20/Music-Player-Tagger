// The sleep timer and the volume boost.
//
// Both are things you set once and then stop thinking about, which is exactly
// why they have to be right: nobody checks a sleep timer at 2am, and nobody
// listens for distortion they have already got used to.
//
// The boost is the unusual one. The ordinary way to even out a library is to
// measure every track and turn the loud ones DOWN to a reference level. That
// is not what was wanted — "as high as possible" — and on a 15,000-song
// library it means decoding every file. So it lifts everything and caps the
// output instead: quiet tracks climb the full amount, loud tracks hit the
// ceiling and stop, and they meet near the top. Levelling falls out of it
// without a single file being read in advance.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'www', 'app.js'),
  'utf8'
);

function extract(name) {
  const start = SRC.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`app.js no longer defines ${name}()`);
  let depth = 0;
  for (let i = SRC.indexOf('{', start); i < SRC.length; i++) {
    if (SRC[i] === '{') depth++;
    else if (SRC[i] === '}' && --depth === 0) return SRC.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

const api = new Function(`
  ${SRC.match(/var LOUD_LEVELS = \[[\s\S]*?\];/)[0]}
  var loudLevel = 'off';
  ${extract('loudInfo')}
  ${extract('loudGainValue')}
  return { LOUD_LEVELS, loudInfo, loudGainValue,
           setLevel: function (k) { loudLevel = k; },
           current: function () { return loudInfo(); } };
`)();

describe('the boost levels', () => {
  it('starts at off, and off means untouched', () => {
    expect(api.loudInfo('off').db).toBe(0);
    expect(api.loudGainValue(0)).toBe(1);
  });

  it('climbs, and never drops below untouched', () => {
    const dbs = api.LOUD_LEVELS.map((l) => l.db);
    expect(dbs).toEqual([...dbs].sort((a, b) => a - b));
    for (const db of dbs) expect(db).toBeGreaterThanOrEqual(0);
  });

  it('turns decibels into the multiplier the graph wants', () => {
    // +6dB is a doubling; the levels chosen should land where the ear expects.
    expect(api.loudGainValue(6)).toBeCloseTo(2, 2);
    expect(api.loudGainValue(12)).toBeCloseTo(3.98, 2);
    expect(api.loudGainValue(4)).toBeCloseTo(1.585, 2);
  });

  it('stays inside what a limiter can hold', () => {
    // Measured: +12dB into a -4dB ceiling peaks at 0.938 on a full-scale
    // square wave. Past about +18 the limiter is doing so much work that
    // sustained material starts to pump.
    const top = Math.max(...api.LOUD_LEVELS.map((l) => l.db));
    expect(top).toBeLessThanOrEqual(15);
    expect(top).toBeGreaterThanOrEqual(8);
  });

  it('falls back to off when asked for something that is not a level', () => {
    expect(api.loudInfo('enormous').key).toBe('off');
    expect(api.loudInfo(null).key).toBe('off');
  });

  it('reads back whatever is currently set', () => {
    api.setLevel('medium');
    expect(api.current().key).toBe('medium');
    expect(api.current().db).toBe(8);
  });
});

describe('the boost is wired so it cannot distort', () => {
  const init = () => extract('initAudioCtx');

  it('lifts before the ceiling, never after', () => {
    // After the ceiling the lift would simply clip, which is the one thing
    // this is supposed to prevent.
    const fn = init();
    const lift  = fn.indexOf('_loudGain.connect(_loudCap)');
    const shape = fn.indexOf('_loudCap.connect(_loudShape)');
    const outp  = fn.indexOf('_loudShape.connect(_audioCtx.destination)');
    expect(lift).toBeGreaterThan(-1);
    expect(shape).toBeGreaterThan(lift);
    expect(outp).toBeGreaterThan(shape);
  });

  it('sits after the equaliser, which has gain of its own', () => {
    expect(init()).toMatch(/_eqNodes\[_eqNodes\.length - 1\]\.connect\(_loudGain\)/);
  });

  it('no longer runs the equaliser straight to the speakers', () => {
    expect(init()).not.toMatch(/_eqNodes\[_eqNodes\.length - 1\]\.connect\(_audioCtx\.destination\)/);
  });

  it('does not send the limiter straight out, bypassing the ceiling', () => {
    expect(init()).not.toMatch(/_loudCap\.connect\(_audioCtx\.destination\)/);
  });

  it('keeps the limiter below full scale', () => {
    const t = Number(extract('_loudSetChain').match(/threshold\.value\s*=\s*on \? (-?\d+)/)[1]);
    expect(t).toBeLessThanOrEqual(-3);   // -2 was measured overshooting to 1.015
  });

  it('limits rather than compresses — hard knee, steep ratio', () => {
    expect(Number(init().match(/_loudCap\.knee\.value\s*=\s*(\d+)/)[1])).toBe(0);
    const r = Number(extract('_loudSetChain').match(/ratio\.value\s*=\s*on \? (\d+)/)[1]);
    expect(r).toBeGreaterThanOrEqual(12);
  });

  it('catches a transient but does not breathe', () => {
    const fn = init();
    const attack = Number(fn.match(/_loudCap\.attack\.value\s*=\s*([\d.]+)/)[1]);
    const release = Number(fn.match(/_loudCap\.release\.value\s*=\s*([\d.]+)/)[1]);
    expect(attack).toBeLessThanOrEqual(0.005);
    expect(release).toBeGreaterThan(attack);
    expect(release).toBeLessThanOrEqual(0.5);
  });

  it('ramps the lift instead of stepping it, which would click', () => {
    expect(extract('applyLoudness')).toMatch(/setTargetAtTime/);
  });

  it('leaves the crossfade gain alone', () => {
    // _gainMain is the crossfade's. Two things writing it would fight at
    // exactly the moment a track changes.
    expect(extract('applyLoudness')).not.toMatch(/_gainMain/);
  });

  it('is remembered, without dropping the equaliser settings', () => {
    expect(extract('setLoudness')).toMatch(/gains: eqGains/);
    expect(extract('setLoudness')).toMatch(/xfade: crossfadeDur/);
    expect(extract('setLoudness')).toMatch(/loud: loudLevel/);
    // And every other writer of that key carries it too, or saving the
    // equaliser would quietly switch the boost off.
    const writes = SRC.match(/setItem\('eqSettings',[^;]+;/g) || [];
    expect(writes.length).toBeGreaterThanOrEqual(2);
    for (const w of writes) expect(w).toMatch(/loud:/);
  });
});

describe('the ceiling that catches what the limiter cannot', () => {
  // The limiter alone was measured letting a full-scale click out at 1.531
  // with the boost on High — past full scale, so the device clips it. No
  // attack time fixes that: at half a millisecond the same click still
  // measured 1.297, because a node that reacts to the signal cannot catch a
  // transient it has not heard yet. A curve is instantaneous, so the curve
  // holds the ceiling and the limiter does the rest.
  const shaper = new Function(`
    ${SRC.match(/var LOUD_KNEE = [\d.]+, LOUD_CEIL = [\d.]+;/)[0]}
    ${extract('loudCurve')}
    return { curve: loudCurve(), KNEE: LOUD_KNEE, CEIL: LOUD_CEIL };
  `)();

  const at = (x) => {
    // what a WaveShaper does: map -1..1 onto the table and read it
    const n = shaper.curve.length;
    const i = Math.round(((x + 1) / 2) * (n - 1));
    return shaper.curve[Math.max(0, Math.min(n - 1, i))];
  };

  it('leaves everything below the knee exactly as it was', () => {
    // This is the whole reason for a piecewise curve. A plain tanh across the
    // range measured 5-6% distortion with the boost switched OFF.
    for (const x of [0, 0.05, 0.1, 0.25, 0.4, 0.5, 0.6, 0.7, 0.74]) {
      expect(Math.abs(at(x) - x)).toBeLessThan(1e-3);
      expect(Math.abs(at(-x) + x)).toBeLessThan(1e-3);
    }
  });

  it('never passes the ceiling, however hard it is hit', () => {
    for (const x of [0.8, 0.9, 0.95, 0.99, 1.0]) {
      expect(at(x)).toBeLessThanOrEqual(shaper.CEIL);
      expect(at(-x)).toBeGreaterThanOrEqual(-shaper.CEIL);
    }
  });

  it('keeps the ceiling under full scale, with room for the 4x filter', () => {
    // The oversampling filters ring slightly past the curve's own limit;
    // measured, a full-scale click came out at 0.979 with the ceiling here.
    expect(shaper.CEIL).toBeLessThanOrEqual(0.97);
    expect(shaper.CEIL).toBeGreaterThan(shaper.KNEE);
  });

  it('rises all the way — no fold-back, which would invert a loud peak', () => {
    let prev = -Infinity;
    for (let x = 0; x <= 1; x += 0.01) {
      const y = at(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = y;
    }
  });

  it('is odd-symmetric, so it adds no DC offset', () => {
    for (const x of [0.3, 0.8, 1.0]) expect(Math.abs(at(x) + at(-x))).toBeLessThan(2e-3);
  });

  it('oversamples, because a hard bend aliases', () => {
    expect(extract('initAudioCtx')).toMatch(/_loudShape\.oversample\s*=\s*'4x'/);
  });
});

describe('off means off', () => {
  // The first version left the limiter at -4dB whatever the setting, so with
  // the boost switched off anything above -4dB was still being squashed.
  const fn = () => extract('_loudSetChain');

  it('unity-gains the limiter rather than leaving it clamping', () => {
    expect(fn()).toMatch(/ratio\.value\s*=\s*on \? \d+ : 1/);
    expect(fn()).toMatch(/threshold\.value\s*=\s*on \? -?\d+ : 0/);
  });

  it('clears the curve, which is what makes a waveshaper transparent', () => {
    expect(fn()).toMatch(/curve\s*=\s*on \? loudCurve\(\) : null/);
  });

  it('is applied when a level is chosen and when the graph is built', () => {
    expect(extract('applyLoudness')).toMatch(/_loudSetChain\(db > 0\)/);
    expect(extract('initAudioCtx')).toMatch(/_loudSetChain\(loudInfo\(\)\.db > 0\)/);
  });

  it('survives a node that refuses a value instead of taking the chain down', () => {
    expect(fn()).toMatch(/try \{/);
    expect(fn()).toMatch(/catch/);
  });
});

describe('choosing a boost level', () => {
  it('shows all four at once instead of cycling through them', () => {
    const sheet = extract('openLoudnessSheet');
    expect(sheet).toMatch(/LOUD_LEVELS\.map/);
    expect(sheet).toMatch(/openBottomSheet\('Volume boost'/);
  });

  it('no longer has a cycle at all, so nothing can call it by mistake', () => {
    expect(SRC).not.toMatch(/function cycleLoudness/);
    expect(SRC).not.toMatch(/cycleLoudness\(\)/);
  });

  it('marks the one in use', () => {
    expect(extract('openLoudnessSheet')).toMatch(/here \? '&#10003;'/);
  });

  it('does nothing at all when the current level is tapped', () => {
    expect(extract('openLoudnessSheet')).toMatch(/if \(lvl\.key === loudLevel\) return;/);
  });

  it('is what the Now Playing menu opens', () => {
    const menu = extract('openNowPlayingMenu');
    expect(menu).toMatch(/Volume boost[\s\S]{0,120}openLoudnessSheet\(\)/);
  });
});

describe('the sleep timer', () => {
  it('fades out rather than cutting off', () => {
    const fade = Number(SRC.match(/var SLEEP_FADE_MS = (\d+)/)[1]);
    expect(fade).toBeGreaterThanOrEqual(3000);
    expect(extract('_sleepStop')).toMatch(/audio\.volume/);
  });

  it('fades the element, not the crossfade gain', () => {
    // Borrowing _gainMain would have the fade and a track change writing the
    // same value at the same moment.
    expect(extract('_sleepStop')).not.toMatch(/_gainMain|_loudGain/);
  });

  it('puts the volume back where it found it', () => {
    const fn = extract('_sleepStop');
    expect(fn).toMatch(/audio\.volume = volume/);
  });

  it('works to a deadline, so a sleeping phone cannot stretch it', () => {
    const fn = extract('setSleepTimer');
    expect(fn).toMatch(/_sleepAt = Date\.now\(\) \+ minutes \* 60000/);
    expect(extract('sleepRemainingMs')).toMatch(/_sleepAt - Date\.now\(\)/);
  });

  it('never reports a negative amount of time left', () => {
    expect(extract('sleepRemainingMs')).toMatch(/Math\.max\(0,/);
  });

  it('replaces a running timer instead of stacking another on top', () => {
    const fn = extract('setSleepTimer');
    expect(fn.indexOf('cancelSleepTimer')).toBeLessThan(fn.indexOf('_sleepAt = Date.now()'));
  });

  it('stops at the end of the track before repeat can restart it', () => {
    const fn = extract('handleNext');
    expect(fn.indexOf('sleepCheckTrackEnd')).toBeLessThan(fn.indexOf("repeatMode === 'one'"));
  });

  it('end-of-track fires once, not on every track after it', () => {
    const fn = extract('sleepCheckTrackEnd');
    expect(fn).toMatch(/_sleepEndOfTrack = false;/);
    expect(fn).toMatch(/return true;/);
  });

  it('clears its interval when cancelled, so nothing keeps ticking', () => {
    expect(extract('cancelSleepTimer')).toMatch(/clearInterval\(_sleepTick\)/);
  });

  it('says nothing when there was nothing to cancel', () => {
    expect(extract('cancelSleepTimer')).toMatch(/if \(had && !quiet\)/);
  });

  it('offers the lengths people actually use, and a way out', () => {
    const fn = extract('openSleepTimerSheet');
    expect(fn).toMatch(/\[15, 30, 45, 60\]/);
    expect(fn).toMatch(/End of this track/);
    expect(fn).toMatch(/Turn off/);
  });
});

describe('both are reachable from Now Playing', () => {
  const menu = () => extract('openNowPlayingMenu');

  it('the sleep timer is in the menu, with its state on it', () => {
    expect(menu()).toMatch(/label: 'Sleep timer'/);
    expect(menu()).toMatch(/sleepLabel\(\)/);
  });

  it('the boost is in the menu, showing which level is on', () => {
    expect(menu()).toMatch(/Volume boost \\u2014 ' \+ loudInfo\(\)\.label/);
  });
});
