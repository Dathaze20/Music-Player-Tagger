// "When I press shuffle I noticed he was shuffling through the same songs."
//
// Two separate faults, and they compound.
//
// 1. Six buttons shuffled with `.sort(function() { return Math.random() - 0.5; })`.
//    A comparator must give a consistent answer about any two items; a random
//    one does not, so the outcome falls out of the sort's internals instead of
//    out of chance. Measured over 200,000 runs on 20 songs, the first song
//    landed in the first three slots 28% of the time against 15% for an even
//    shuffle. The bias is worst on short lists — which is precisely where
//    those buttons live: a playlist, an album, one artist.
//
// 2. Reaching the end of the queue with repeat on wrapped to queue[0] of the
//    SAME shuffled array, so every pass replayed the first pass's order.
//    Shuffle that repeats a fixed order is the complaint, exactly.
//
// Neither is a playback problem. Both are decided in this file, so native
// Android playback would have fixed neither of them.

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

const shuffleList = new Function(block('shuffleList') + '; return shuffleList;')();

describe('shuffleList', () => {

  it('keeps every song, exactly once', () => {
    const src = Array.from({ length: 200 }, (_, i) => i);
    const out = shuffleList(src);
    expect(out).toHaveLength(200);
    expect([...out].sort((a, b) => a - b)).toEqual(src);
  });

  it('does not disturb the list it was given', () => {
    const src = [1, 2, 3, 4, 5];
    shuffleList(src);
    expect(src).toEqual([1, 2, 3, 4, 5]);
  });

  it('copes with nothing, and with one song', () => {
    expect(shuffleList([])).toEqual([]);
    expect(shuffleList(['only'])).toEqual(['only']);
  });

  it('gives every position an even chance — the actual bug', () => {
    // The old sort put the first song in the first three slots of twenty 28%
    // of the time. An even shuffle gives 15%. This is that measurement, with
    // enough room that it does not fail on ordinary luck.
    const N = 20, RUNS = 30000;
    const landed = new Array(N).fill(0);
    const src = Array.from({ length: N }, (_, i) => i);
    for (let r = 0; r < RUNS; r++) landed[shuffleList(src).indexOf(0)]++;

    const firstThree = (landed[0] + landed[1] + landed[2]) / RUNS;
    expect(firstThree).toBeGreaterThan(0.12);
    expect(firstThree).toBeLessThan(0.18);      // the old code sat at 0.28

    // and no single slot is wildly favoured
    for (const c of landed) {
      expect(c / RUNS).toBeGreaterThan(0.03);   // even would be 0.05
      expect(c / RUNS).toBeLessThan(0.07);
    }
  });

  it('actually changes the order', () => {
    const src = Array.from({ length: 50 }, (_, i) => i);
    const same = Array.from({ length: 20 }, () => shuffleList(src))
      .filter(o => o.every((v, i) => v === src[i])).length;
    expect(same).toBe(0);
  });
});

describe('the end of the queue', () => {
  // handleNext's wrap, lifted out so the branch can be driven directly.
  const wrap = (queue, idx, repeatMode, isShuffled) => {
    const atEnd = idx >= queue.length - 1;
    if (atEnd && repeatMode === 'off') return { stopped: true, queue };
    if (atEnd && isShuffled && queue.length > 1) queue = shuffleList(queue);
    return { stopped: false, queue, nextIdx: atEnd ? 0 : idx + 1 };
  };

  it('still stops at the end when repeat is off', () => {
    expect(wrap([1, 2, 3], 2, 'off', true).stopped).toBe(true);
  });

  it('gives a different order each time round, with shuffle on', () => {
    // The whole complaint: pass two used to be identical to pass one.
    const base = Array.from({ length: 40 }, (_, i) => i);
    let differed = 0;
    for (let t = 0; t < 20; t++) {
      const r = wrap(base.slice(), base.length - 1, 'all', true);
      expect(r.nextIdx).toBe(0);
      expect([...r.queue].sort((a, b) => a - b)).toEqual(base);   // nothing lost
      if (r.queue.some((v, i) => v !== base[i])) differed++;
    }
    expect(differed).toBe(20);
  });

  it('leaves a deliberate order alone when shuffle is off', () => {
    // Repeating an album in its own order must stay exactly that.
    const base = [10, 20, 30, 40];
    const r = wrap(base.slice(), 3, 'all', false);
    expect(r.queue).toEqual(base);
    expect(r.nextIdx).toBe(0);
  });

  it('moves along normally when not at the end', () => {
    const base = [1, 2, 3, 4];
    const r = wrap(base.slice(), 1, 'all', true);
    expect(r.nextIdx).toBe(2);
    expect(r.queue).toEqual(base);     // no reshuffle mid-queue
  });

  it('does not trip over a single-song queue', () => {
    const r = wrap(['one'], 0, 'all', true);
    expect(r.queue).toEqual(['one']);
    expect(r.nextIdx).toBe(0);
  });
});

describe('every shuffle in the app goes through the one function', () => {

  it('no random comparator is left in the code', () => {
    // The comment explaining the fix names the old pattern, so count code only.
    const code = app.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
    expect(code).not.toMatch(/Math\.random\(\) - 0\.5/);
  });

  it('all six buttons call it', () => {
    // playlist, artist (x2), album (x2), shuffle-all — plus the wrap.
    const calls = app.match(/shuffleList\(/g) || [];
    expect(calls.length).toBeGreaterThanOrEqual(8);   // 1 definition + 7 uses
  });

  it('the wrap reshuffles only when shuffle is on', () => {
    expect(app).toMatch(/if \(atEnd && isShuffled && queue\.length > 1\) queue = shuffleList\(queue\)/);
  });
});
