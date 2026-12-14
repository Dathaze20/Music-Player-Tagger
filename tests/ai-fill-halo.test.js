// The halo on the AI Fill buttons.
//
// The ring exists to point at songs that still have something to fill. That
// only works if it stays quiet the rest of the time: a glow that is always on
// stops being read within a week, and pressing AI Fill on a song whose tags are
// already right spends a lookup and risks trading a correct tag for a
// database's guess. So the interesting assertions here are the ones about when
// the halo is OFF.
//
// app.js is a single browser script with no exports, so the function under test
// is lifted out by name and evaluated, as the other suites do it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(join(ROOT, 'www', 'app.js'), 'utf8');
const CSS = readFileSync(join(ROOT, 'www', 'style.css'), 'utf8');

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

// A stand-in for the one DOM API the function touches.
function fakeBtn(disabled) {
  const set = new Set();
  return {
    disabled: !!disabled,
    classList: {
      toggle: (c, on) => (on ? set.add(c) : set.delete(c)),
      remove: c => set.delete(c),
      contains: c => set.has(c),
    },
    get halo() { return set.has('is-suggesting'); },
  };
}

function load() {
  const list = SRC.match(/var _AI_FILLABLE = \[[^\]]*\];/);
  if (!list) throw new Error('app.js no longer defines _AI_FILLABLE');
  const fn = new Function(
    `${list[0]}\n${extract('_aiBtnSuggest')}; return _aiBtnSuggest;`);
  return fn();
}

const full = {
  title: 'Dead Presidents II', artist: 'Jay-Z', album: 'Reasonable Doubt',
  albumArtist: 'Jay-Z', year: 1996, genre: 'Hip-Hop',
};

describe('when the AI Fill halo lights up', () => {
  const suggest = load();

  it('stays off for a song that is already fully tagged', () => {
    const btn = fakeBtn();
    suggest(btn, { ...full });
    expect(btn.halo).toBe(false);
  });

  for (const field of ['artist', 'album', 'albumArtist', 'year', 'genre']) {
    it(`comes on when ${field} is empty`, () => {
      const btn = fakeBtn();
      suggest(btn, { ...full, [field]: '' });
      expect(btn.halo).toBe(true);
    });

    it(`comes on when ${field} is missing entirely`, () => {
      const btn = fakeBtn();
      const song = { ...full };
      delete song[field];
      suggest(btn, song);
      expect(btn.halo).toBe(true);
    });
  }

  it('treats whitespace as empty', () => {
    const btn = fakeBtn();
    suggest(btn, { ...full, genre: '   ' });
    expect(btn.halo).toBe(true);
  });

  // MediaStore writes these in itself when a file carries no tag. They look
  // like answers in the editor but they are gaps, and AI Fill is exactly what
  // they are waiting for.
  for (const placeholder of ['Unknown', 'unknown', 'Unknown Artist',
    'unknown artist', 'Unknown Album', 'UNKNOWN ALBUM']) {
    it(`counts "${placeholder}" as a gap, not an answer`, () => {
      const btn = fakeBtn();
      suggest(btn, { ...full, artist: placeholder, album: placeholder });
      expect(btn.halo).toBe(true);
    });
  }

  it('does not mistake a real tag that merely contains the word', () => {
    const btn = fakeBtn();
    suggest(btn, { ...full, album: 'Unknown Pleasures' });
    expect(btn.halo).toBe(false);
  });

  it('ignores fields AI Fill does not supply', () => {
    const btn = fakeBtn();
    suggest(btn, { ...full, title: '', lyrics: '', trackNo: '' });
    expect(btn.halo).toBe(false);
  });

  it('is off while the button is working, gaps or not', () => {
    const btn = fakeBtn(true);
    suggest(btn, { ...full, artist: '' });
    expect(btn.halo).toBe(false);
  });

  it('turns itself off once the gaps are filled', () => {
    const btn = fakeBtn();
    suggest(btn, { ...full, year: '' });
    expect(btn.halo).toBe(true);
    suggest(btn, { ...full });
    expect(btn.halo).toBe(false);
  });

  it('survives being handed no song and no button', () => {
    const btn = fakeBtn();
    expect(() => suggest(btn, null)).not.toThrow();
    expect(btn.halo).toBe(false);
    expect(() => suggest(null, { ...full })).not.toThrow();
  });
});

describe('both AI Fill buttons are wired to it', () => {
  // The cover-art menu shipped into one editor out of three because the tests
  // only asked whether the handler existed. These ask whether each button
  // reaches it.
  for (const btn of ['teAiBtn', 'editAiBtn']) {
    it(`${btn} is re-evaluated when its editor opens`, () => {
      expect(SRC).toMatch(new RegExp(`_aiBtnSuggest\\(${btn},`));
    });

    it(`${btn} drops the halo the moment it is pressed`, () => {
      expect(SRC).toContain(`${btn}.classList.remove('is-suggesting')`);
    });
  }

  it('is re-evaluated after a fill, so a failed one keeps the ring', () => {
    const calls = [...SRC.matchAll(/_aiBtnSuggest\((\w+),/g)].map(m => m[1]);
    // Once on open and once after the fill settles, for each of the two.
    expect(calls.filter(c => c === 'teAiBtn')).toHaveLength(2);
    expect(calls.filter(c => c === 'editAiBtn')).toHaveLength(2);
  });
});

describe('the ring itself', () => {
  it('is a rim, not a fill over the button face', () => {
    // A layer at a negative z-index paints above its parent's own background,
    // so without the mask the gradient floods the whole pill and the button
    // loses the violet it is known by.
    const rule = CSS.match(/\.te-ai-btn\.is-suggesting::before \{[^}]*\}/);
    expect(rule, 'style.css no longer defines the halo ring').toBeTruthy();
    expect(rule[0]).toMatch(/mask-composite:\s*(xor|exclude)/);
    expect(rule[0]).toContain('conic-gradient');
  });

  it('turns by animating the gradient, not the element', () => {
    // Rotating the pill-shaped element swept its corners outside the button.
    expect(CSS).toContain('@property --halo-angle');
    expect(CSS).toMatch(/@keyframes te-ai-halo \{\s*to \{ --halo-angle: 360deg; \} \}/);
    const rule = CSS.match(/\.te-ai-btn\.is-suggesting::before \{[^}]*\}/)[0];
    expect(rule).not.toMatch(/transform:\s*rotate/);
  });

  it('stops moving for anyone who asked their phone to stop animating', () => {
    const block = CSS.slice(CSS.indexOf('prefers-reduced-motion'));
    expect(block.slice(0, 400)).toContain('te-ai-btn.is-suggesting::before');
    expect(block.slice(0, 400)).toMatch(/animation:\s*none/);
  });
});
