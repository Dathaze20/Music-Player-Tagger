// A backup brought back playlists, favourites, every fixed tag, play counts
// and the profile — everything except how the music actually sounded. The
// equaliser, the crossfade length and the volume boost were the one thing you
// had to set up again by hand, which bites hardest in the case a backup exists
// for: the app installed fresh, everything else restored, and the sound wrong.
//
// Version 3 adds them. Older files still import; what they predate is absent.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

// The real restore branch, lifted out and run against stubs.
function restore(eq, { gains = [0, 0, 0, 0, 0], xfade = 2, loud = 'off' } = {}) {
  const start = app.indexOf('      if (data.eq && typeof data.eq === \'object\') {');
  if (start < 0) throw new Error('the eq restore branch is gone');
  let d = 0, started = false, end = start;
  for (let j = start; j < app.length; j++) {
    if (app[j] === '{') { d++; started = true; }
    else if (app[j] === '}') { d--; if (started && d === 0) { end = j + 1; break; } }
  }
  return new Function('data', `
    let eqGains = ${JSON.stringify(gains)};
    let crossfadeDur = ${xfade};
    let loudLevel = ${JSON.stringify(loud)};
    let applied = { eq: 0, loud: 0 };
    const stored = {};
    const localStorage = { setItem: (k, v) => { stored[k] = v; } };
    const eqSnap = v => Math.max(-12, Math.min(12, Math.round(v)));
    const applyEqGains = () => { applied.eq++; };
    const applyLoudness = () => { applied.loud++; };
    const KNOWN = ['off', 'low', 'medium', 'high'];   // as LOUD_LEVELS has them
    const loudInfo = k => ({ key: KNOWN.indexOf(k) >= 0 ? k : 'off' });
    ${app.slice(start, end)}
    return { eqGains, crossfadeDur, loudLevel, applied, stored };
  `)({ eq });
}

describe('what a backup now carries', () => {

  it('writes the equaliser, crossfade and boost', () => {
    expect(app).toMatch(/eq: \{ gains: eqGains\.slice\(\), xfade: crossfadeDur, loud: loudLevel \}/);
  });

  it('copies the gains rather than handing over the live array', () => {
    // Without .slice() the exported object aliases the running settings.
    expect(app).toMatch(/gains: eqGains\.slice\(\)/);
  });

  it('is version 3', () => {
    expect(app).toMatch(/version: 3,/);
  });

  it('still opens older backups', () => {
    expect(app).toMatch(/\[1, 2, 3\]\.indexOf\(data\.version\) < 0/);
  });
});

describe('restoring the sound', () => {

  it('brings back all three and applies them live', () => {
    const r = restore({ gains: [3, -2, 0, 4, 1], xfade: 5, loud: 'medium' });
    expect(r.eqGains).toEqual([3, -2, 0, 4, 1]);
    expect(r.crossfadeDur).toBe(5);
    expect(r.loudLevel).toBe('medium');
    expect(r.applied.eq).toBe(1);        // the graph is updated, not just the value
    expect(r.applied.loud).toBe(1);
  });

  it('writes them back to storage so they survive a restart', () => {
    const r = restore({ gains: [1, 1, 1, 1, 1], xfade: 3, loud: 'low' });
    expect(JSON.parse(r.stored.eqSettings)).toEqual({
      gains: [1, 1, 1, 1, 1], xfade: 3, loud: 'low',
    });
  });

  it('ignores a gains array of the wrong length', () => {
    const r = restore({ gains: [1, 2, 3] }, { gains: [0, 0, 0, 0, 0] });
    expect(r.eqGains).toEqual([0, 0, 0, 0, 0]);
    expect(r.applied.eq).toBe(0);
  });

  it('clamps gains the same way the sliders do', () => {
    const r = restore({ gains: [99, -99, 0, 0, 0] });
    expect(r.eqGains[0]).toBeLessThanOrEqual(12);
    expect(r.eqGains[1]).toBeGreaterThanOrEqual(-12);
  });

  it('refuses a crossfade outside what the slider allows', () => {
    expect(restore({ xfade: 999 }, { xfade: 2 }).crossfadeDur).toBe(2);
    expect(restore({ xfade: -1 },  { xfade: 2 }).crossfadeDur).toBe(2);
    expect(restore({ xfade: 0 },   { xfade: 2 }).crossfadeDur).toBe(0);   // 0 is valid
  });

  it('refuses a boost level it does not recognise', () => {
    const r = restore({ loud: 'deafening' }, { loud: 'off' });
    expect(r.loudLevel).toBe('off');
    expect(r.applied.loud).toBe(0);
  });

  it('leaves everything alone when a backup has no eq section', () => {
    const r = restore(undefined, { gains: [2, 2, 2, 2, 2], xfade: 4, loud: 'high' });
    expect(r.eqGains).toEqual([2, 2, 2, 2, 2]);
    expect(r.crossfadeDur).toBe(4);
    expect(r.loudLevel).toBe('high');
    expect(r.stored.eqSettings).toBeUndefined();
  });

  it('survives a half-written eq section', () => {
    // Only the crossfade present: take it, leave the rest.
    const r = restore({ xfade: 6 }, { gains: [1, 1, 1, 1, 1], loud: 'low' });
    expect(r.crossfadeDur).toBe(6);
    expect(r.eqGains).toEqual([1, 1, 1, 1, 1]);
    expect(r.loudLevel).toBe('low');
  });
});
