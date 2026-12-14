// The first window a virtual list draws.
//
// Songs, Artists and Albums are all virtualised: a tall empty box, and a
// handful of real rows positioned inside it to match where you are looking.
// Each of them used to draw that first handful at row 0 whatever the container
// was doing — and switching tabs does not move the container. So a list
// rendered into a container still carrying the offset of the tab before it put
// its rows thousands of pixels above the view, and nothing redrew until
// something scrolled, because only a scroll event asks for a new window.
//
// On a library big enough for the offset to be real the screen sat blank, and
// the way out was to switch away and come back. Reported from a phone with
// 15,504 songs, reproduced in a browser at 20,000px of scroll: 70 rows drawn,
// none of them on screen.
//
// These pin the sum so the three lists cannot drift back to assuming the top.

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

// The real helper, run against a stand-in page.
function firstStart({ scrollTop, outerTop, rowH, buffer = 25 }) {
  const main = { scrollTop };
  const outer = { offsetTop: outerTop };
  const document = {
    getElementById: (id) => (id === 'mainContent' ? main : outer)
  };
  return new Function('document', 'VS_BUFFER', `
    ${extract('_vsFirstStart')}
    return _vsFirstStart('anything', ${rowH});
  `)(document, buffer);
}

describe('the window a list opens on', () => {
  it('is the top when the container is at the top', () => {
    expect(firstStart({ scrollTop: 0, outerTop: 0, rowH: 73 })).toBe(0);
  });

  it('follows the container down the page', () => {
    // 20,000px down a 73px row list is row 273; a buffer of 25 above it.
    expect(firstStart({ scrollTop: 20000, outerTop: 0, rowH: 73 }))
      .toBe(Math.max(0, Math.floor(20000 / 73) - 25));
  });

  it('counts from the list, not from the top of the page', () => {
    // A sort bar above the list means the rows do not start at y=0, so the
    // offset is measured from the list's own top.
    expect(firstStart({ scrollTop: 20000, outerTop: 56, rowH: 73 }))
      .toBe(Math.floor((20000 - 56) / 73) - 25);
    // Pushed down by more than a row, it lands on an earlier row than it
    // would if the bar were ignored.
    expect(firstStart({ scrollTop: 20000, outerTop: 300, rowH: 73 }))
      .toBeLessThan(firstStart({ scrollTop: 20000, outerTop: 0, rowH: 73 }));
  });

  it('never asks for a row before the first one', () => {
    // Scrolled less far than the buffer, or above the list entirely.
    expect(firstStart({ scrollTop: 100, outerTop: 0, rowH: 73 })).toBe(0);
    expect(firstStart({ scrollTop: 0, outerTop: 400, rowH: 73 })).toBe(0);
  });

  it('uses each list\'s own row height', () => {
    const song   = firstStart({ scrollTop: 20000, outerTop: 0, rowH: 73 });
    const artist = firstStart({ scrollTop: 20000, outerTop: 0, rowH: 80 });
    expect(song).toBeGreaterThan(artist);   // shorter rows, more of them passed
  });

  it('gives up safely when the page is not there', () => {
    const noOuter = new Function('document', 'VS_BUFFER', `
      ${extract('_vsFirstStart')}
      return _vsFirstStart('gone', 73);
    `)({ getElementById: () => null }, 25);
    expect(noOuter).toBe(0);
  });

  it('does not divide by a row height of zero', () => {
    // The album grid measures its row height; before it has, it is 0.
    expect(firstStart({ scrollTop: 20000, outerTop: 0, rowH: 0 })).toBe(0);
  });
});

describe('all three lists ask where they are before drawing', () => {
  const cases = [
    ['initVirtualScroll', 'renderVsWindow',       '_vsRenderedStart'],
    ['initArtistVS',      'renderArtistVsWindow', '_vsArtistStart'],
    ['initAlbumGrid',     'renderAgWindow',       '_agRenderedStart'],
  ];

  for (const [init, draw, state] of cases) {
    it(`${init} draws the window the container is on`, () => {
      const fn = extract(init);
      expect(fn).toMatch(new RegExp(`${state}\\s*=\\s*_vsFirstStart\\(`));
      expect(fn).toMatch(new RegExp(`${draw}\\(${state}\\)`));
    });

    it(`${init} no longer hard-codes the top`, () => {
      expect(extract(init)).not.toMatch(new RegExp(`${draw}\\(0\\)`));
    });

    it(`${init} remembers what it drew, so a nudge of a scroll is not wasted`, () => {
      // Leaving the "rendered start" at its sentinel would make the very next
      // scroll redraw the same window it is already showing.
      const fn = extract(init);
      const assigned = fn.lastIndexOf(`${state} =`);
      expect(fn.slice(assigned, assigned + 60)).toMatch(/_vsFirstStart/);
    });
  }
});

describe('switching tabs starts the new list at its own top', () => {
  it('resets the scroll before the render, not after', () => {
    // After the render would be too late: the list would already have drawn
    // the window for the old offset.
    const at = SRC.indexOf("currentTab = btn.dataset.tab;");
    expect(at).toBeGreaterThan(-1);
    const block = SRC.slice(at, at + 900);
    const reset = block.indexOf('scrollTop = 0');
    const render = block.indexOf('render();');
    expect(reset).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(render);
  });
});
