import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

/**
 * Pull a brace-matched block out of app.js, starting at a marker line.
 *
 * Skips strings and comments. The export writes literal JSON punctuation --
 * `return '}}'` among it -- and a counter that does not know a string from
 * code stops in the middle of the function.
 */
function block(marker) {
  const at = SRC.indexOf(marker);
  if (at < 0) throw new Error('not found: ' + marker);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  let i = open;
  while (i < SRC.length) {
    const c = SRC[i];
    const n = SRC[i + 1];
    if (c === '/' && n === '/') { i = SRC.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && n === '*') { i = SRC.indexOf('*/', i) + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i++;
      while (i < SRC.length) {
        if (SRC[i] === '\\') { i += 2; continue; }
        if (SRC[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return SRC.slice(at, i + 1);
    }
    i++;
  }
  throw new Error('unbalanced: ' + marker);
}

/**
 * Run the real backup writer with stubs and collect the pieces it would have
 * written, without touching a file.
 */
function runExport({ songs, edits, playlists, profileName, profilePhoto, eq }) {
  const src = block('function _doWriteBackup');
  let captured = null;

  const stats = Object.create(null);
  songs.forEach((s) => {
    if (!s.playCount && !s.lastPlayed) return;
    const key = s.contentUri || s.fn;
    if (key) stats[key] = { playCount: s.playCount || 0, lastPlayed: s.lastPlayed || 0 };
  });
  const favList = songs.filter((s) => s.fav)
    .map((s) => ({ fn: s.fn, title: s.title, artist: s.artist || '' }));

  const fn = new Function(
    'loadPlaylists', '_profileName', '_profilePhoto',
    'eqGains', 'crossfadeDur', 'loudLevel',
    'saveTextFileStreamed', 'showToast', '_exportStage', '_exportStageClear',
    '_backupRecord', '_backupNoteRefresh',
    src + '\nreturn _doWriteBackup;'
  )(
    () => playlists, profileName, profilePhoto,
    eq.gains, eq.xfade, eq.loud,
    (name, mime, parts, done) => { captured = { name, mime, parts }; done(true, 'Downloads'); },
    () => {}, () => {}, () => {},
    // The success path now also notes the date for the backup reminder.
    () => {}, () => {}
  );

  fn(edits, Object.keys(edits), stats, Object.keys(stats), favList);
  if (!captured) throw new Error('the export never reached the writer');
  return Promise.resolve(captured);
}

const FIXTURE = (n) => {
  const songs = [];
  const edits = Object.create(null);
  for (let i = 0; i < n; i++) {
    songs.push({
      fn: 'song' + i + '.mp3',
      contentUri: 'content://media/external/audio/media/' + i,
      title: 'Title ' + i,
      artist: 'Artist ' + (i % 40),
      fav: i % 9 === 0,
      playCount: i % 5,
      lastPlayed: i % 5 ? 1700000000000 + i : 0,
    });
    edits['content://media/external/audio/media/' + i] = {
      title: 'Fixed "' + i + '"',
      artist: 'Artist \u2014 ' + (i % 40),
      album: 'Album \\ ' + (i % 12),
      genre: 'Genre/' + (i % 7),
      year: 1990 + (i % 30),
    };
  }
  return {
    songs,
    edits,
    playlists: [{ name: 'Morning', songs: ['song1.mp3', 'song2.mp3'] }],
    profileName: 'Abel',
    profilePhoto: 'data:image/jpeg;base64,' + 'A'.repeat(4096),
    eq: { gains: [6, 3, 0, -3, 9], xfade: 4.5, loud: 'high' },
  };
};

describe('Export Backup writes the same file, in pieces', () => {

  it('produces valid JSON when joined', async () => {
    const out = await runExport(FIXTURE(450));
    const text = out.parts.map((p) => p()).join('');
    expect(() => JSON.parse(text)).not.toThrow();
  });

  it('carries every field the old single-string export carried', async () => {
    const f = FIXTURE(450);
    const out = await runExport(f);
    const got = JSON.parse(out.parts.map((p) => p()).join(''));

    expect(got.version).toBe(3);
    expect(typeof got.exported).toBe('string');
    expect(got.profileName).toBe('Abel');
    expect(got.profilePhoto).toBe(f.profilePhoto);
    expect(got.playlists).toEqual(f.playlists);
    expect(got.eq).toEqual({ gains: [6, 3, 0, -3, 9], xfade: 4.5, loud: 'high' });
  });

  it('carries every edit, unchanged, including awkward characters', async () => {
    const f = FIXTURE(450);
    const got = JSON.parse((await runExport(f)).parts.map((p) => p()).join(''));
    expect(Object.keys(got.edits).length).toBe(450);
    // Quotes, em dashes, backslashes and slashes all survive the batching.
    expect(got.edits).toEqual(f.edits);
  });

  it('carries every play count', async () => {
    const f = FIXTURE(450);
    const got = JSON.parse((await runExport(f)).parts.map((p) => p()).join(''));
    const expected = f.songs.filter((s) => s.playCount || s.lastPlayed).length;
    expect(Object.keys(got.stats).length).toBe(expected);
    const one = f.songs.find((s) => s.playCount);
    expect(got.stats[one.contentUri]).toEqual({
      playCount: one.playCount, lastPlayed: one.lastPlayed,
    });
  });

  it('carries the favourites', async () => {
    const f = FIXTURE(450);
    const got = JSON.parse((await runExport(f)).parts.map((p) => p()).join(''));
    expect(got.favorites.length).toBe(f.songs.filter((s) => s.fav).length);
    expect(got.favorites[0]).toHaveProperty('fn');
    expect(got.favorites[0]).toHaveProperty('title');
  });

  it('matches what one JSON.stringify of the same data would give', async () => {
    // The real check: parse both and compare. Key order differs, because
    // edits and stats are written last rather than in the middle, and that is
    // the one thing a reader cannot notice.
    const f = FIXTURE(300);
    const got = JSON.parse((await runExport(f)).parts.map((p) => p()).join(''));
    const stats = Object.create(null);
    f.songs.forEach((s) => {
      if (!s.playCount && !s.lastPlayed) return;
      stats[s.contentUri] = { playCount: s.playCount || 0, lastPlayed: s.lastPlayed || 0 };
    });
    const whole = JSON.parse(JSON.stringify({
      version: 3,
      exported: got.exported,
      profileName: f.profileName,
      profilePhoto: f.profilePhoto,
      playlists: f.playlists,
      favorites: f.songs.filter((s) => s.fav)
        .map((s) => ({ fn: s.fn, title: s.title, artist: s.artist || '' })),
      edits: f.edits,
      stats: stats,
      eq: { gains: f.eq.gains, xfade: f.eq.xfade, loud: f.eq.loud },
    }));
    expect(got).toEqual(whole);
  });

  it('never builds a piece anywhere near the size of the file', async () => {
    // The whole point: the largest thing in memory is one piece.
    const out = await runExport(FIXTURE(4000));
    const sizes = out.parts.map((p) => p().length);
    const total = sizes.reduce((a, b) => a + b, 0);
    const largest = Math.max(...sizes);
    expect(total).toBeGreaterThan(300000);
    // The head carries the profile photo, so it is the big one; every other
    // piece is a batch of entries.
    expect(largest).toBeLessThan(total / 2);
    expect(out.parts.length).toBeGreaterThan(20);
  });

  it('still works for a library with nothing in it', async () => {
    const out = await runExport({
      songs: [], edits: Object.create(null), playlists: [],
      profileName: '', profilePhoto: '',
      eq: { gains: [0, 0, 0, 0, 0], xfade: 0, loud: 'off' },
    });
    const got = JSON.parse(out.parts.map((p) => p()).join(''));
    expect(got.edits).toEqual({});
    expect(got.stats).toEqual({});
    expect(got.favorites).toEqual([]);
    expect(got.version).toBe(3);
  });

  it('is saved as json, under a dated name', async () => {
    const out = await runExport(FIXTURE(10));
    expect(out.mime).toBe('application/json');
    expect(out.name).toMatch(/^my-music-backup-\d{4}-\d{2}-\d{2}\.json$/);
  });
});

describe('the streaming writer', () => {

  function makeWriter(opts = {}) {
    const src = block('function saveTextFileStreamed');
    const writes = [];
    const bridge = {
      isNative: () => true,
      fileBegin: () => opts.failBegin
        ? Promise.reject(new Error('no room'))
        : Promise.resolve({ token: 't1' }),
      fileChunk: (t, text) => {
        if (opts.failAt != null && writes.length === opts.failAt) {
          return Promise.reject(new Error('disk full'));
        }
        writes.push(text);
        return Promise.resolve();
      },
      fileEnd: () => Promise.resolve({ path: 'Downloads/x.json' }),
      fileAbort: () => { opts.aborted && opts.aborted(); return Promise.resolve(); },
    };
    const fn = new Function('NativeBridge', 'saveTextFile', '_FILE_CHUNK_CHARS',
      src + '\nreturn saveTextFileStreamed;')(bridge, () => {}, 1000);
    return { run: fn, writes };
  }

  it('batches small pieces into larger writes', async () => {
    const { run, writes } = makeWriter();
    const parts = [];
    for (let i = 0; i < 50; i++) parts.push(() => 'x'.repeat(100));
    const done = await new Promise((res) => run('f.json', 'application/json', parts, (ok, w) => res({ ok, w })));
    expect(done.ok).toBe(true);
    expect(writes.join('').length).toBe(5000);
    // 50 pieces of 100 chars, batched at 1000 — far fewer trips than pieces.
    expect(writes.length).toBeLessThan(10);
  });

  it('writes everything, in order', async () => {
    const { run, writes } = makeWriter();
    const parts = ['{"a":1', ',"b":2', ',"c":3}'].map((t) => () => t);
    await new Promise((res) => run('f.json', 'application/json', parts, res));
    expect(writes.join('')).toBe('{"a":1,"b":2,"c":3}');
    expect(JSON.parse(writes.join(''))).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('throws away a backup that stopped halfway', async () => {
    // Worse than no backup: it would restore quietly and leave out everything
    // after the point it failed.
    let aborted = false;
    const { run } = makeWriter({ failAt: 1, aborted: () => { aborted = true; } });
    const parts = [];
    for (let i = 0; i < 20; i++) parts.push(() => 'y'.repeat(600));
    const r = await new Promise((res) => run('f.json', 'application/json', parts, (ok, w) => res({ ok, w })));
    expect(r.ok).toBe(false);
    expect(r.w).toMatch(/disk full/);
    expect(aborted).toBe(true);
  });

  it('reports a failure to start rather than pretending it saved', async () => {
    const { run } = makeWriter({ failBegin: true });
    const r = await new Promise((res) => run('f.json', 'application/json', [() => 'x'], (ok, w) => res({ ok, w })));
    expect(r.ok).toBe(false);
    expect(r.w).toMatch(/no room/);
  });
});

describe('the export no longer re-reads what it already has', () => {

  /** Code with the comments taken out, so a comment cannot satisfy a test. */
  function code(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  }

  it('does not walk the edits store again', () => {
    // _editsMap is a live mirror of the same records, kept up to date as
    // edits are saved and removed. Walking the store again deserialised
    // thousands of records one at a time on the main thread and built a
    // second complete copy -- the freeze and the memory, both before a single
    // byte was written.
    const handler = code(block("document.getElementById('exportBackupBtn').onclick"));
    expect(handler).not.toMatch(/loadAllEdits\(/);
    expect(handler).toMatch(/var editsMap = _editsMap;/);
  });

  it('still loads the store once at startup, which is where it belongs', () => {
    expect(SRC).toMatch(/loadAllEdits\(\)\.then\(function\(edits\) \{\s*\n\s*_editsMap = edits;/);
  });

  it('lets the screen breathe between stages', () => {
    // Each stage walks the whole library; back to back they hold the main
    // thread long enough for Android to decide the app has stopped.
    const handler = block("document.getElementById('exportBackupBtn').onclick");
    expect((handler.match(/setTimeout\(function\(\) \{/g) || []).length).toBeGreaterThanOrEqual(3);
  });

  it('records each stage, with numbers', () => {
    const handler = block("document.getElementById('exportBackupBtn').onclick");
    expect(handler).toMatch(/_exportStage\('starting'\)/);
    expect(handler).toMatch(/_exportStage\('edits read', editKeys\.length/);
    expect(handler).toMatch(/_exportStage\('favourites built', favList\.length/);
    expect(handler).toMatch(/_exportStage\('play counts built', statKeys\.length/);
    const writer = block('function _doWriteBackup');
    expect(writer).toMatch(/_exportStage\('writing', parts\.length/);
  });

  it('clears the trail only on success', () => {
    const writer = block('function _doWriteBackup');
    const ok = writer.slice(writer.indexOf('if (ok)'), writer.indexOf('} else {'));
    expect(ok).toMatch(/_exportStageClear\(\)/);
    const bad = writer.slice(writer.indexOf('} else {'));
    expect(bad).not.toMatch(/_exportStageClear\(\)/);
    expect(bad).toMatch(/_exportStage\('failed writing'/);
  });
});

describe('the trail that survives being killed', () => {

  function breadcrumbs() {
    const store = {};
    const ls = {
      setItem: (k, v) => { store[k] = String(v); },
      getItem: (k) => (k in store ? store[k] : null),
      removeItem: (k) => { delete store[k]; },
    };
    const src = block('function _exportStage') + '\n'
      + block('function _exportStageClear') + '\n'
      + block('function _exportStageLast');
    const fns = new Function('localStorage', '_EXPORT_STAGE_KEY',
      src + '\nreturn { set: _exportStage, clear: _exportStageClear, last: _exportStageLast };'
    )(ls, 'k');
    return { ...fns, store };
  }

  it('remembers the stage and the detail', () => {
    const b = breadcrumbs();
    b.set('play counts built', '9312 counts');
    expect(b.last().stage).toBe('play counts built');
    expect(b.last().detail).toBe('9312 counts');
    expect(typeof b.last().at).toBe('number');
  });

  it('is gone once a backup succeeds', () => {
    const b = breadcrumbs();
    b.set('writing', '80 pieces');
    b.clear();
    expect(b.last()).toBe(null);
  });

  it('reads as nothing when there is nothing, and survives rubbish', () => {
    const b = breadcrumbs();
    expect(b.last()).toBe(null);
    b.store.k = 'not json';
    expect(b.last()).toBe(null);
  });

  it('is shown at the next launch, then says what it got to', () => {
    expect(SRC).toMatch(/Last backup did not finish \\u2014 it stopped at: ' \+ last\.stage/);
  });
});
