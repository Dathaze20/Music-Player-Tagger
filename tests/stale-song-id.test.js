// "That song is no longer in the library", said about the song that is playing
// at that moment.
//
// Song ids are minted fresh every session and are never written to storage, so
// an id is only ever a handle on the object graph as it stands right now. A
// rescan rebuilds `songs` from what MediaStore reports: a file it matches by
// contentUri or filename keeps its existing object, and therefore its id, but
// one it cannot match becomes a brand new object with a brand new id, and the
// old object is dropped from the array. Nothing re-points `currentSong` at the
// replacement, so the playing song can hold an id that no longer resolves
// while the audio element — already open on the file — plays happily on.
//
// songFromRow() exists for exactly this and takes a second argument, a stable
// key (contentUri, falling back to the filename), to recover from it. Every
// caller passes one except the Now Playing menu, which passed the id alone and
// so turned a recoverable miss into a dead end.
//
// app.js is a single browser script with no exports, so the function under test
// is lifted out of it by name and evaluated, the same way the other suites do
// it: the shipped code is what runs, not a copy of it.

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

// The body of a named function, so the menu's wiring can be read on its own.
function bodyOf(name) {
  return extract(name);
}

function loadSongFromRow(songs) {
  const map = Object.create(null);
  songs.forEach(s => { map[s.id] = s; });
  const factory = new Function(
    'songs', 'songMap',
    `${extract('songFromRow')}; return songFromRow;`
  );
  return factory(songs, map);
}

describe('songFromRow recovers a song whose id went stale', () => {
  // The song as it was when it started playing, and the same file as the
  // rescan re-created it: same filename, new object, new id.
  const playing = {
    id: 'abc-1x9k', fn: 'all-my-love.mp3', title: 'All My Love',
    contentUri: 'content://media/external/audio/media/771',
  };
  const rescanned = {
    id: 'zzz-7q2m', fn: 'all-my-love.mp3', title: 'All My Love',
    contentUri: 'content://media/external/audio/media/908',
  };

  it('returns the song when the id is still good', () => {
    const songFromRow = loadSongFromRow([playing]);
    expect(songFromRow(playing.id, playing.contentUri)).toBe(playing);
  });

  it('cannot resolve a stale id on its own — this is the reported bug', () => {
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow(playing.id)).toBe(null);
  });

  it('recovers the song by filename when the id is stale', () => {
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow(playing.id, playing.fn)).toBe(rescanned);
  });

  it('recovers the song by contentUri when the id is stale', () => {
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow(playing.id, rescanned.contentUri)).toBe(rescanned);
  });

  it('given the song itself, falls through a stale contentUri to the filename', () => {
    // The case a browser run caught in the first version of this fix. Passing
    // "contentUri or else filename" picks the content URI, and when the content
    // URI is the thing that went stale that is the one value guaranteed not to
    // match — the filename that would have found it is never tried.
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow(playing.id, playing.contentUri)).toBe(null);
    expect(songFromRow(playing.id, playing)).toBe(rescanned);
  });

  it('still takes a plain string key, as the row markup supplies', () => {
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow('nope', rescanned.fn)).toBe(rescanned);
    expect(songFromRow('nope', rescanned.contentUri)).toBe(rescanned);
  });

  it('still returns null when the file really is not there', () => {
    const songFromRow = loadSongFromRow([rescanned]);
    expect(songFromRow('gone-id', 'something-else.mp3')).toBe(null);
  });
});

describe('the Now Playing menu passes a recovery key', () => {
  const menu = bodyOf('openNowPlayingMenu');

  it('gives openSongEditModal a key to fall back on', () => {
    const call = menu.match(/openSongEditModal\(([^)]*)\)/);
    expect(call, 'openNowPlayingMenu no longer opens the tag editor').toBeTruthy();
    // Two arguments: the id, and the song itself, so songFromRow can try both
    // of its stable identifiers rather than only the first that is set.
    const args = call[1].split(',').map(a => a.trim());
    expect(args.length).toBe(2);
    expect(args[1]).toBe('menuSong');
  });

  it('acts on the song the menu was opened on, not whatever is playing later', () => {
    // The function captures `menuSong` for precisely this reason and says so in
    // a comment above it; the ringtone entries used it and the two entries above
    // them did not, which is the same track-changed hazard the comment names.
    const actions = menu.match(/action: function\(\) \{[^}]*\}/g) || [];
    const usesLiveCurrentSong = actions.filter(a => /currentSong/.test(a));
    expect(usesLiveCurrentSong).toEqual([]);
  });
});

describe('a scan re-points what still holds the old objects', () => {
  // The scan's own merge reuses an entry it can match, so ids survive for those.
  // These cover the one it cannot match, where the entry is replaced wholesale.
  function run(state) {
    const scope = {
      songs: state.songs,
      queue: state.queue,
      currentSong: state.currentSong,
      preloadedSong: state.preloadedSong,
    };
    const fn = new Function(
      'state',
      `var songs = state.songs, queue = state.queue,
           currentSong = state.currentSong, preloadedSong = state.preloadedSong;
       ${extract('repointAfterScan')}
       repointAfterScan();
       return { queue: queue, currentSong: currentSong, preloadedSong: preloadedSong };`
    );
    return fn(scope);
  }

  const old = {
    id: 'old-1', fn: 'all-my-love.mp3', title: 'All My Love',
    contentUri: 'content://media/external/audio/media/771',
  };
  const fresh = {
    id: 'new-1', fn: 'all-my-love.mp3', title: 'All My Love',
    contentUri: 'content://media/external/audio/media/908',
  };

  it('moves the playing song onto the entry the library now has', () => {
    const out = run({ songs: [fresh], queue: [old], currentSong: old });
    expect(out.currentSong).toBe(fresh);
  });

  it('moves the queue onto the new entries too', () => {
    const out = run({ songs: [fresh], queue: [old], currentSong: old });
    expect(out.queue[0]).toBe(fresh);
  });

  it('moves a preloaded next track as well', () => {
    const out = run({
      songs: [fresh], queue: [], currentSong: null, preloadedSong: old,
    });
    expect(out.preloadedSong).toBe(fresh);
  });

  it('keeps a song the scan did not return rather than dropping it', () => {
    // A card the scan missed is not evidence the file is gone, and playback is
    // running off this object.
    const other = { id: 'z', fn: 'other.mp3', contentUri: 'content://x/2' };
    const out = run({ songs: [other], queue: [old], currentSong: old });
    expect(out.currentSong).toBe(old);
    expect(out.queue[0]).toBe(old);
  });

  it('leaves everything alone when nothing changed', () => {
    const out = run({ songs: [fresh], queue: [fresh], currentSong: fresh });
    expect(out.currentSong).toBe(fresh);
    expect(out.queue[0]).toBe(fresh);
  });

  it('copes with no song playing', () => {
    const out = run({ songs: [fresh], queue: [], currentSong: null });
    expect(out.currentSong).toBe(null);
  });

  it('is called by the scan once the merge has rebuilt the list', () => {
    const scan = SRC.slice(SRC.indexOf('var newSongs = files.map('));
    const merge = scan.indexOf('songs = newSongs.map(');
    const call = scan.indexOf('repointAfterScan()');
    const edits = scan.indexOf('applyEditsToSongs()');
    expect(merge, 'the scan no longer rebuilds songs').toBeGreaterThan(-1);
    expect(call, 'the scan does not re-point anything').toBeGreaterThan(merge);
    expect(call).toBeLessThan(edits);
  });
});

describe('the favourite heart survives a stale id', () => {
  const fav = SRC.slice(SRC.indexOf("document.getElementById('npFav').onclick"));
  const block = fav.slice(0, fav.indexOf('\n  };'));

  it('resolves through songFromRow rather than songMap alone', () => {
    // songMap[currentSong.id] is undefined for a song whose id went stale, and
    // the handler returns silently — the heart simply stops working, with
    // nothing on screen to say why.
    expect(block).not.toMatch(/songMap\[currentSong\.id\]/);
    expect(block).toMatch(/songFromRow\(currentSong\.id,\s*currentSong\)/);
  });
});
