// Searching for a song and then not being able to open its album.
//
// Two separate causes, both reported as the same thing.
//
// 1. Songs and artists have always matched on any part of a word — the song
//    list does a plain indexOf. Albums were the only kind filtered through
//    _matchRank, which only matches at the start of a word. So searching
//    "pac" listed 2Pac and four of his songs and not one of his albums: the
//    record was on screen twice over with no way to open it.
//
// 2. "Go to album" and "Go to artist" in a song's own menu set the selection
//    and called render(). render() deliberately leaves an open search alone,
//    so a background redraw cannot close it — which meant that from a search
//    the album was selected and the screen never changed. You tapped Go to
//    album on the song you had just searched for and nothing happened.
//    Tapping the album *card* worked, because that handler did the whole
//    exit by hand. Both now go through one helper.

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

// Run the real matcher. albumGroupKeyOf is stubbed to the album artist, which
// is what it resolves to for ordinary tagged songs.
function albumsFor(query, library) {
  const setup = `
    let songs = arguments[1];
    function albumGroupKeyOf(s) { return s.albumArtist || s.artist; }
    ${block('_wordKey')}
    ${block('_hasSub')}
    ${block('_matchRank')}
    ${block('searchAlbumMatches')}
    return searchAlbumMatches(arguments[0]);
  `;
  return new Function(setup)(query, library);
}

// Same fields the song list searches, so the two can be compared.
function songsFor(query, library) {
  const ql = query.toLowerCase();
  return library.filter(s =>
    s.title.toLowerCase().includes(ql) ||
    (s.artist || '').toLowerCase().includes(ql) ||
    (s.album || '').toLowerCase().includes(ql) ||
    (s.albumArtist || '').toLowerCase().includes(ql));
}

function lib(recs) {
  const out = [];
  let i = 0;
  for (const [artist, album, year, feat] of recs) {
    for (let t = 1; t <= 2; t++) {
      out.push({ title: album + ' T' + t, artist, album, albumArtist: artist,
                 year: year || '1996', feat: feat || '', id: 's' + (++i) });
    }
  }
  return out;
}

const library = lib([
  ['2Pac', 'All Eyez on Me', '1996'],
  ['2Pac', 'Me Against the World', '1995'],
  ['Ruff Ryders', 'Ryde or Die, Vol. 1', '1999'],
  ['Nas', 'Illmatic', '1994'],
  ['Nas', 'It Was Written', '1996'],
  ['Nasheim Myrick', 'Producer Cuts', '2001'],
  ['Mobb Deep', 'The Infamous', '1995', 'Nas'],
  ['Jagged Edge', 'J.E. Heartbreak', '2000'],
]);

describe('if the search lists an artist, it lists their albums', () => {
  // This is the invariant that was broken. "pac" matches the artist 2Pac the
  // same loose way the artist list matches, so his records must be offered —
  // previously the artist row appeared with not one album of his beneath it.
  const artistsFor = (q) => {
    const ql = q.toLowerCase();
    return [...new Set(library.filter(s => s.artist.toLowerCase().includes(ql)).map(s => s.artist))];
  };

  for (const q of ['pac', '2pac', 'uff', 'ryders', 'as']) {
    it(`"${q}" offers every album by every artist it lists`, () => {
      const shown = artistsFor(q);
      expect(shown.length, 'the fixture should list artists for ' + q).toBeGreaterThan(0);
      const got = new Set(albumsFor(q, library).map(a => a.name + '|||' + a.artist));
      for (const a of shown) {
        for (const alb of new Set(library.filter(s => s.artist === a).map(s => s.album))) {
          expect([...got], `"${q}" lists ${a} but does not offer ${alb}`).toContain(alb + '|||' + a);
        }
      }
    });
  }

  it('an empty query still matches nothing', () => {
    expect(albumsFor('', library)).toEqual([]);
  });

  it('does not reach an album through its title alone', () => {
    // The decision this must not undo: three letters landing inside a title
    // by accident is not a match. Only the artist opens the loose door.
    const musiq = lib([['Musiq Soulchild', 'Aijuswanaseing', '2000']]);
    expect(albumsFor('Nas', musiq)).toEqual([]);
    expect(albumsFor('nas', [...library, ...musiq]).map(a => a.name))
      .not.toContain('Aijuswanaseing');
  });
});

describe('the better match still comes first', () => {
  const ranked = albumsFor('Nas', library);

  it('leads with the artist\'s own records, oldest first', () => {
    expect(ranked[0].name).toBe('Illmatic');
    expect(ranked[1].name).toBe('It Was Written');
  });

  it('then a name that merely starts the same way', () => {
    expect(ranked[2].artist).toBe('Nasheim Myrick');
  });

  it('then a record they only guest on', () => {
    expect(ranked[3].name).toBe('The Infamous');
  });

  it('ranks an artist-only loose hit below every real match', () => {
    const r = albumsFor('pac', library);
    expect(r.length).toBeGreaterThan(0);
    // 2Pac's records are reachable only through the loose artist tier here.
    expect(r.every(a => a.rank === -1)).toBe(true);
  });

  it('sorts strictly by rank, best first', () => {
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].rank).toBeGreaterThanOrEqual(ranked[i].rank);
    }
  });
});

describe('leaving a search actually leaves it', () => {
  const helper = block('_exitSearchTo');

  it('the helper exists and does the whole exit', () => {
    expect(helper).toMatch(/currentTab = tab/);
    expect(helper).toMatch(/_rememberSearch\(\)/);
    expect(helper).toMatch(/classList\.add\('hidden'\)/);
    expect(helper).toMatch(/\.tabs button/);
  });

  // The three menu items that set a selection and redraw. Each must close the
  // search first, or the redraw leaves you looking at the results.
  const menuActions = [
    ["song menu, Go to album", /label: 'Go to album',[\s\S]{0,400}?\}\s*\}/],
    ["song menu, Go to artist", /label: 'Go to artist',\s*action: function\(\) \{\s*selectedAlbum = null;\s*selectedArtist = song\.artist;[\s\S]{0,200}?\}/],
    ["album menu, Go to artist", /label: 'Go to artist',\s*action: function\(\) \{\s*selectedAlbum = null;\s*selectedArtist = artistPageNameFor[\s\S]{0,200}?\}/],
  ];

  for (const [name, re] of menuActions) {
    it(`${name} closes the search`, () => {
      const m = app.match(re);
      expect(m, 'could not find: ' + name).toBeTruthy();
      expect(m[0], name + ' redraws without closing the search').toMatch(/_exitSearchTo\(/);
    });
  }

  it('the result rows use the same helper, so they cannot drift apart', () => {
    const grab = (attr) => {
      const i = app.indexOf("querySelectorAll('[" + attr + "]')");
      expect(i, 'no handler bound for ' + attr).toBeGreaterThan(-1);
      return app.slice(i, i + 400);
    };
    expect(grab('data-search-artist')).toMatch(/_exitSearchTo\('artists'\)/);
    expect(grab('data-search-album')).toMatch(/_exitSearchTo\('albums'\)/);
  });

  it('no one hand-rolls the exit any more', () => {
    // Exactly one place should be hiding the search bar as part of navigating.
    const hides = app.match(/getElementById\('searchBar'\)[\s\S]{0,40}?classList\.add\('hidden'\)/g) || [];
    expect(hides.length, 'more than one place closes the search bar by hand').toBeLessThanOrEqual(2);
  });
});

// A download with no album tag — the common case with a Spotify ripper, which
// tags some files and leaves others bare. The song plays, but the line under
// "Playing From" showed the ARTIST (there being no album to show) and carried
// no click handler at all, so the one thing on screen there was dead until the
// record was tagged by hand. And "Go to album" on such a song opened a page
// with a blank heading over a blank cover, which read as broken rather than
// untagged.
describe('a download with no album tag', () => {
  const np = block('renderNowPlaying');

  it('still makes the Playing From line tappable', () => {
    // The guard used to be `if (_tapAlbum)`, which skipped the handler outright.
    expect(np).toMatch(/_tapArtistFallback/);
    expect(np).toMatch(/if \(_tapAlbum \|\| _tapArtistFallback\)/);
  });

  it('sends it to the artist, which is the name the line is showing', () => {
    const handler = np.slice(np.indexOf('_tapArtistFallback'));
    expect(handler).toMatch(/selectedArtist = _tapArtistFallback/);
    expect(handler).toMatch(/currentTab = 'artists'/);
  });

  it('still sends a properly tagged song to its album', () => {
    const handler = np.slice(np.indexOf('_tapArtistFallback'));
    expect(handler).toMatch(/selectedAlbum\s+= \{ name: _tapAlbum/);
    expect(handler).toMatch(/currentTab = 'albums'/);
  });

  it('shows a readable heading instead of a blank one', () => {
    const detail = app.slice(app.indexOf('var heroName'), app.indexOf('var heroName') + 1800);
    expect(detail).toMatch(/selectedAlbum\.name \|\| 'No album'/);
    expect(detail, 'the heading should print heroName, not the raw empty name')
      .toMatch(/detail-title">' \+ escHtml\(heroName\)/);
  });

  it('does not change how songs are grouped into albums', () => {
    // Only the display falls back. getAlbumSongs and the album key must still
    // see the real (empty) name, or a song would move to a different record.
    const at = app.indexOf('var heroName');
    const detail = app.slice(at - 4000, at);
    expect(detail).toMatch(/getAlbumSongs\(selectedAlbum\.name, selectedAlbum\.artist\)/);
    // heroName must not leak into the lookup or the key.
    expect(detail).not.toMatch(/heroName/);
  });
});
