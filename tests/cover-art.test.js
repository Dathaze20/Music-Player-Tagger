// Cover art lookup, the Chrome search, and the batch write consent.
//
// Three separate asks that share one rule: none of them may change how the
// existing save works. The consent call in particular sits in front of code
// that has always worked, so these pin down that it can only ever reduce the
// number of Android prompts — never add one, and never stop a save that would
// have gone through.
//
// app.js is a single browser script with no exports, so each function under
// test is lifted out by name and evaluated, as the other suites do it.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(join(ROOT, 'www', 'app.js'), 'utf8');
const BRIDGE = readFileSync(join(ROOT, 'www', 'native-bridge.js'), 'utf8');
const JAVA = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'java',
  'io', 'github', 'dathaze20', 'mymusic', 'MediaStorePlugin.java'), 'utf8');
const MANIFEST = readFileSync(join(ROOT, 'android', 'app', 'src', 'main',
  'AndroidManifest.xml'), 'utf8');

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

// The listener behind the phone picker, which turns a chosen photo into the
// art that gets written. Sliced out by its input id so the assertions cannot
// drift onto some other canvas pass elsewhere in the file.
function pickerBlock() {
  const start = SRC.indexOf("var artInput = document.getElementById('albumArtPickerInput')");
  if (start < 0) throw new Error('app.js no longer wires up the album art picker');
  const end = SRC.indexOf('function _pickArt', start);
  if (end < 0) throw new Error('could not find the end of the picker block');
  return SRC.slice(start, end);
}

function load(names, scope) {
  const keys = Object.keys(scope);
  const body = names.map(extract).join('\n');
  const fn = new Function(...keys, `${body}; return {${names.join(',')}};`);
  return fn(...keys.map(k => scope[k]));
}

describe('asking for write consent once instead of once per song', () => {
  const songs = n => Array.from({ length: n }, (_, i) => ({
    contentUri: 'content://media/external/audio/media/' + (100 + i),
  }));

  function setup(bridge) {
    return load(['requestBatchWriteConsent'], { NativeBridge: bridge });
  }

  it('asks once for a whole album', async () => {
    const requestWriteAccess = vi.fn(() => Promise.resolve({ granted: true }));
    const { requestBatchWriteConsent } =
      setup({ isNative: () => true, requestWriteAccess });
    await requestBatchWriteConsent(songs(22));
    expect(requestWriteAccess).toHaveBeenCalledTimes(1);
    expect(requestWriteAccess.mock.calls[0][0]).toHaveLength(22);
  });

  it('does not bother for a single song, whose own prompt names it', async () => {
    const requestWriteAccess = vi.fn(() => Promise.resolve({ granted: true }));
    const { requestBatchWriteConsent } =
      setup({ isNative: () => true, requestWriteAccess });
    await requestBatchWriteConsent(songs(1));
    expect(requestWriteAccess).not.toHaveBeenCalled();
  });

  it('sends each file once even if a song is listed twice', async () => {
    const requestWriteAccess = vi.fn(() => Promise.resolve({ granted: true }));
    const { requestBatchWriteConsent } =
      setup({ isNative: () => true, requestWriteAccess });
    const dupes = songs(3).concat(songs(3));
    await requestBatchWriteConsent(dupes);
    expect(requestWriteAccess.mock.calls[0][0]).toHaveLength(3);
  });

  it('skips songs with no file behind them', async () => {
    const requestWriteAccess = vi.fn(() => Promise.resolve({ granted: true }));
    const { requestBatchWriteConsent } =
      setup({ isNative: () => true, requestWriteAccess });
    await requestBatchWriteConsent(songs(2).concat([{ contentUri: '' }, {}]));
    expect(requestWriteAccess.mock.calls[0][0]).toHaveLength(2);
  });

  it('resolves rather than rejecting when consent is refused', async () => {
    const { requestBatchWriteConsent } = setup({
      isNative: () => true,
      requestWriteAccess: () => Promise.reject(new Error('user said no')),
    });
    // The writes must still be attempted: each falls back to its own prompt,
    // which is exactly what happened before any of this existed.
    await expect(requestBatchWriteConsent(songs(5))).resolves.toBeDefined();
  });

  it('is a no-op off-device, where there is no such dialog', async () => {
    const { requestBatchWriteConsent } = setup({ isNative: () => false });
    await expect(requestBatchWriteConsent(songs(5))).resolves.toBeUndefined();
  });

  it('is a no-op on a plugin build without the method', async () => {
    const { requestBatchWriteConsent } = setup({ isNative: () => true });
    await expect(requestBatchWriteConsent(songs(5))).resolves.toBeUndefined();
  });
});

describe('both batch saves ask before writing', () => {
  it('the album editor asks, then runs its unchanged write loop', () => {
    expect(SRC).toMatch(
      /requestBatchWriteConsent\(toWrite\)\.then\(function\(\) \{ writeNext\(0\); \}\)/);
  });

  it('both batch write loops are gated, not just one', () => {
    const gates = SRC.match(/requestBatchWriteConsent\(toWrite\)/g) || [];
    expect(gates).toHaveLength(2);
  });

  it('nothing calls writeNext(0) directly any more', () => {
    // A loop started without the consent call is the old 22-dialog behaviour.
    const bare = SRC.match(/(?<!\{ )writeNext\(0\);/g) || [];
    expect(bare).toEqual([]);
  });
});

describe('the web search opens in Chrome', () => {
  function setup(bridge, win) {
    return load(['searchCoverArtOnWeb'], {
      NativeBridge: bridge, showToast: () => {}, window: win || {},
    });
  }

  it('asks for Chrome by name', () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const { searchCoverArtOnWeb } = setup({
      isNative: () => true, openExternal, CHROME: 'com.android.chrome',
    });
    searchCoverArtOnWeb({ artist: 'Jadakiss', album: 'Kiss of Death' });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal.mock.calls[0][1]).toBe('com.android.chrome');
  });

  it('searches the images tab for the cover', () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const { searchCoverArtOnWeb } = setup({
      isNative: () => true, openExternal, CHROME: 'com.android.chrome',
    });
    searchCoverArtOnWeb({ artist: 'Jadakiss', album: 'Kiss of Death' });
    const url = openExternal.mock.calls[0][0];
    expect(url).toContain('tbm=isch');
    expect(decodeURIComponent(url)).toContain('Jadakiss Kiss of Death album cover');
  });

  it('prefers the album artist, which is what the cover belongs to', () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const { searchCoverArtOnWeb } = setup({
      isNative: () => true, openExternal, CHROME: 'com.android.chrome',
    });
    searchCoverArtOnWeb({
      artist: 'Freeway', albumArtist: 'Jadakiss, Styles P',
      album: 'The Predator & The Ghost',
    });
    expect(decodeURIComponent(openExternal.mock.calls[0][0]))
      .toContain('Jadakiss, Styles P The Predator & The Ghost');
  });

  it('ignores placeholder tags rather than searching for "unknown artist"', () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const { searchCoverArtOnWeb } = setup({
      isNative: () => true, openExternal, CHROME: 'com.android.chrome',
    });
    searchCoverArtOnWeb({ artist: 'Unknown Artist', album: 'Illmatic' });
    const q = decodeURIComponent(openExternal.mock.calls[0][0]);
    expect(q).not.toMatch(/unknown/i);
    expect(q).toContain('Illmatic');
  });

  it('says so instead of searching for nothing', () => {
    const openExternal = vi.fn();
    const showToast = vi.fn();
    const { searchCoverArtOnWeb } = load(['searchCoverArtOnWeb'], {
      NativeBridge: { isNative: () => true, openExternal, CHROME: 'x' },
      showToast, window: {},
    });
    searchCoverArtOnWeb({ artist: '', album: '', title: '' });
    expect(openExternal).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalled();
  });
});

describe('finding the cover', () => {
  const RG = 'release-group/28298e2c-4d70-3eed-a0f5-a3280c662b3d';

  function setup({ mb, fetchImage }) {
    return load(['_coverArtIds', 'lookupCoverArt'], {
      NativeBridge: { isNative: () => true, fetchImage },
      _mbFetch: mb,
      COVER_ART_SIZE: 1200,
      showToast: () => {},
    });
  }

  const hit = {
    releases: [{
      id: 'rel-1', title: 'Illmatic', score: 100,
      'release-group': { id: '28298e2c-4d70-3eed-a0f5-a3280c662b3d' },
    }],
  };

  it('asks the archive for the release group first', async () => {
    const fetchImage = vi.fn(() => Promise.resolve({ found: true, data: 'data:image/jpeg;base64,AAA' }));
    const { lookupCoverArt } = setup({ mb: () => Promise.resolve(hit), fetchImage });
    const got = await lookupCoverArt({ artist: 'Nas', album: 'Illmatic' });
    expect(got.data).toBe('data:image/jpeg;base64,AAA');
    expect(fetchImage.mock.calls[0][0]).toContain(RG);
    expect(fetchImage.mock.calls[0][0]).toContain('/front-1200');
  });

  // The archive knows three sizes: 250, 500 and 1200. Any other number is not
  // an error — it quietly serves the raw upload instead, which is routinely
  // smaller, softer and the wrong shape. This asked for 600 for two releases.
  it('only ever asks for a size the archive actually generates', async () => {
    const fetchImage = vi.fn(() => Promise.resolve({ found: false }));
    const { lookupCoverArt } = setup({ mb: () => Promise.resolve(hit), fetchImage });
    await lookupCoverArt({ artist: 'Nas', album: 'Illmatic' });
    expect(fetchImage.mock.calls.length).toBeGreaterThan(0);
    for (const [url] of fetchImage.mock.calls) {
      const sized = url.match(/\/front-(\d+)$/);
      if (sized) expect([250, 500, 1200]).toContain(Number(sized[1]));
    }
  });

  // The test above injects COVER_ART_SIZE, so it would pass with any value
  // baked into app.js. This one reads the real one.
  it('the size app.js is actually built around is one of those three', () => {
    const m = SRC.match(/var COVER_ART_SIZE = (\d+);/);
    expect(m, 'app.js no longer defines COVER_ART_SIZE').toBeTruthy();
    expect([250, 500, 1200]).toContain(Number(m[1]));
  });

  // A cover chosen from the phone and a cover found on the archive sit side by
  // side in the same grid. If they are stored at different sizes one of them
  // looks out of place, so they are deliberately the same number — not two
  // numbers that happen to match today and drift apart at the next change.
  it('a picked cover is stored at exactly the size a found one is', () => {
    const block = pickerBlock();
    const pick = block.match(/var sz = (\w+);/);
    expect(pick, 'the picker no longer sets a size').toBeTruthy();
    expect(pick[1]).toBe('COVER_ART_SIZE');
  });

  it('and at the same quality', () => {
    const q = pickerBlock().match(/toDataURL\('image\/jpeg', (0\.\d+)\)/);
    expect(q, 'the picker no longer encodes to JPEG').toBeTruthy();
    // 0.92 here against JPEG quality 92 on the native side.
    expect(Math.round(Number(q[1]) * 100)).toBe(92);
  });

  it('asks for a real size before falling back to the raw upload', async () => {
    const fetchImage = vi.fn(() => Promise.resolve({ found: false }));
    const { lookupCoverArt } = setup({ mb: () => Promise.resolve(hit), fetchImage });
    await lookupCoverArt({ artist: 'Nas', album: 'Illmatic' });
    const urls = fetchImage.mock.calls.map(c => c[0]);
    const lastSized = urls.map(u => /\/front-\d+$/.test(u)).lastIndexOf(true);
    const firstRaw = urls.map(u => /\/front$/.test(u)).indexOf(true);
    expect(firstRaw, 'the original is never tried at all').toBeGreaterThan(-1);
    expect(firstRaw).toBeGreaterThan(lastSized);
  });

  it('asks for the full 1200 to be kept, not a smaller copy of it', async () => {
    const fetchImage = vi.fn(() => Promise.resolve({ found: true, data: 'data:image/jpeg;base64,AAA' }));
    const { lookupCoverArt } = setup({ mb: () => Promise.resolve(hit), fetchImage });
    await lookupCoverArt({ artist: 'Nas', album: 'Illmatic' });
    // Second argument is the size the plugin squares and scales to. Asking the
    // archive for 1200 and then storing 600 would throw the half of it away
    // that was the point of asking.
    expect(fetchImage.mock.calls[0][1]).toBe(1200);
  });

  it('falls back to the individual release when the group has none', async () => {
    const fetchImage = vi.fn()
      .mockResolvedValueOnce({ found: false })
      .mockResolvedValueOnce({ found: true, data: 'data:image/jpeg;base64,BBB' });
    const { lookupCoverArt } = setup({ mb: () => Promise.resolve(hit), fetchImage });
    const got = await lookupCoverArt({ artist: 'Nas', album: 'Illmatic' });
    expect(got.data).toBe('data:image/jpeg;base64,BBB');
    expect(fetchImage.mock.calls[1][0]).toContain('release/rel-1');
  });

  it('returns null when the archive has nothing — a miss, not an error', async () => {
    const { lookupCoverArt } = setup({
      mb: () => Promise.resolve(hit),
      fetchImage: () => Promise.resolve({ found: false }),
    });
    await expect(lookupCoverArt({ artist: 'Nas', album: 'Illmatic' }))
      .resolves.toBe(null);
  });

  it('returns null when the record is not in MusicBrainz', async () => {
    const { lookupCoverArt } = setup({
      mb: () => Promise.resolve({ releases: [] }),
      fetchImage: vi.fn(),
    });
    await expect(lookupCoverArt({
      artist: 'Jadakiss', album: 'The Predator & The Ghost',
    })).resolves.toBe(null);
  });

  it('refuses a low-confidence match rather than fetching the wrong cover', async () => {
    const fetchImage = vi.fn();
    const { lookupCoverArt } = setup({
      mb: () => Promise.resolve({ releases: [{ id: 'r', score: 80, 'release-group': { id: 'g' } }] }),
      fetchImage,
    });
    // A wrong year is a nuisance; the wrong picture on a record is obvious.
    await expect(lookupCoverArt({ artist: 'X', album: 'Y' })).resolves.toBe(null);
    expect(fetchImage).not.toHaveBeenCalled();
  });

  it('does not look up a song with no album to go on', async () => {
    const mb = vi.fn();
    const { lookupCoverArt } = setup({ mb, fetchImage: vi.fn() });
    await expect(lookupCoverArt({ artist: 'Nas', album: '' })).resolves.toBe(null);
    expect(mb).not.toHaveBeenCalled();
  });

  it('never rejects, whatever the network does', async () => {
    const { lookupCoverArt } = setup({
      mb: () => Promise.reject(new Error('offline')),
      fetchImage: vi.fn(),
    });
    await expect(lookupCoverArt({ artist: 'Nas', album: 'Illmatic' }))
      .resolves.toBe(null);
  });

  it('survives the fetch itself throwing', async () => {
    const { lookupCoverArt } = setup({
      mb: () => Promise.resolve(hit),
      fetchImage: () => Promise.reject(new Error('no route')),
    });
    await expect(lookupCoverArt({ artist: 'Nas', album: 'Illmatic' }))
      .resolves.toBe(null);
  });
});

// What the archive holds for a record is whatever somebody uploaded, and for
// some records that is a small soft scan. The size is the only thing that says
// whether it is worth keeping, and a 120px preview tile cannot show it.
describe('saying how good the cover actually is', () => {
  const found = {
    releases: [{
      id: 'rel-1', title: 'Illmatic', score: 100,
      'release-group': { id: '28298e2c-4d70-3eed-a0f5-a3280c662b3d' },
    }],
  };
  const lookup = fetchImage => load(['_coverArtIds', 'lookupCoverArt'], {
    NativeBridge: { isNative: () => true, fetchImage },
    _mbFetch: () => Promise.resolve(found),
    COVER_ART_SIZE: 1200,
    showToast: () => {},
  }).lookupCoverArt;

  it('carries the size back from the plugin', async () => {
    const got = await lookup(() => Promise.resolve({
      found: true, data: 'data:image/jpeg;base64,AAA', width: 1200, height: 1200,
    }))({ artist: 'Nas', album: 'Illmatic' });
    expect(got.width).toBe(1200);
  });

  it('does not invent a size when the plugin reports none', async () => {
    const got = await lookup(() => Promise.resolve({
      found: true, data: 'data:image/jpeg;base64,AAA',
    }))({ artist: 'Nas', album: 'Illmatic' });
    expect(got.width).toBe(0);
  });

  it('offers the web search when what it found is too small to be worth it', () => {
    const menu = extract('openCoverArtMenu');
    expect(menu).toMatch(/found\.width < 500/);
    // Applied first, then the offer: a soft cover still beats none, so the
    // offer must not be a gate on keeping it.
    const apply = menu.indexOf('opts.apply(found.data)');
    const warn = menu.indexOf('found.width < 500');
    expect(apply).toBeGreaterThan(-1);
    expect(warn).toBeGreaterThan(apply);
    expect(menu.slice(warn)).toMatch(/searchCoverArtOnWeb\(song\)/);
  });

  // A cover is square. One that is not is somebody's scan with extra around
  // it, and squaring it takes a slice off each side — exactly where a parental
  // advisory mark sits. Nothing may be cut without asking first.
  it('carries the shape it arrived in, before anything was cut off', async () => {
    const got = await lookup(() => Promise.resolve({
      found: true, data: 'data:image/jpeg;base64,AAA',
      width: 676, height: 676, srcWidth: 1200, srcHeight: 676,
    }))({ artist: 'Nas', album: 'Illmatic' });
    expect(got.srcWidth).toBe(1200);
    expect(got.srcHeight).toBe(676);
  });

  it('asks before cutting the sides off a cover that is not square', () => {
    const menu = extract('openCoverArtMenu');
    expect(menu).toMatch(/srcWidth && found\.srcHeight/);
    expect(menu).toMatch(/parental advisory/i);
    // The question has to come before the art is applied, not after.
    const ask = menu.indexOf('not square');
    const apply = menu.indexOf('opts.apply(found.data)');
    expect(ask).toBeGreaterThan(-1);
    expect(apply).toBeGreaterThan(ask);
    // Declining must stop it being used, not merely add a second prompt.
    expect(menu.slice(ask, apply)).toMatch(/searchCoverArtOnWeb\(song\);\s*return;/);
  });

  it('does not nag about a percent or two of scanning slop', () => {
    const menu = extract('openCoverArtMenu');
    const tol = menu.match(/longest \* (0?\.\d+)/);
    expect(tol, 'the squareness check has no tolerance').toBeTruthy();
    const t = Number(tol[1]);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThanOrEqual(0.05);
  });

  it('puts the size in front of the replace decision too', () => {
    const menu = extract('openCoverArtMenu');
    const confirmAt = menu.indexOf('Replace it with the one just found?');
    expect(menu.slice(0, confirmAt)).toMatch(/px/);
  });
});

describe('existing art is never replaced silently', () => {
  it('the menu confirms before overwriting a cover it found', () => {
    const menu = extract('openCoverArtMenu');
    expect(menu).toMatch(/opts\.hasArt && opts\.hasArt\(\)/);
    expect(menu).toMatch(/Replace it with the one just found\?/);
    // The confirm has to gate the apply, not merely appear near it.
    expect(menu).toMatch(/!confirm\([\s\S]*?\)\) return;\s*opts\.apply/);
  });

  it('the per-song editor counts embedded art and a picked file', () => {
    const fn = SRC.slice(SRC.indexOf('function hasArtAlready()'));
    const body = fn.slice(0, fn.indexOf('\n  }') + 4);
    expect(body).toMatch(/pendingArt/);
    expect(body).toMatch(/song\.art/);
    expect(body).toMatch(/albumArtUri/);
  });

  it('every editor tells the menu whether art is already there', () => {
    // Three callers, each passing an options object with hasArt in it.
    const calls = [...SRC.matchAll(/openCoverArtMenu\((\w+), \{/g)];
    expect(calls.length).toBe(3);
    calls.forEach(m => {
      const opts = SRC.slice(m.index, m.index + 600);
      expect(opts, `caller at ${m[1]} passes no hasArt`).toMatch(/hasArt:/);
      expect(opts).toMatch(/apply:/);
      expect(opts).toMatch(/choosePhoto:/);
    });
  });
});

describe('all three editors offer the menu', () => {
  // The first version of this wired only the per-song editor, so the album
  // editor — the likeliest place to want an album cover — still went straight
  // to the photo picker and the feature looked missing.
  const pencils = ['teArtPencil', 'editArtPenBtn', 'bEditArtPenBtn'];

  pencils.forEach(id => {
    it(`${id} opens the cover art menu`, () => {
      const at = SRC.indexOf(`document.getElementById('${id}').onclick`);
      expect(at, `${id} has no click handler`).toBeGreaterThan(-1);
      const handler = SRC.slice(at, at + 700);
      expect(handler).toMatch(/openCoverArtMenu\(/);
    });
  });

  it('no pencil goes straight to the file picker any more', () => {
    pencils.forEach(id => {
      const at = SRC.indexOf(`document.getElementById('${id}').onclick`);
      const handler = SRC.slice(at, at + 200);
      // _pickArt still exists and is reached through "Choose from phone";
      // what must not happen is the pencil calling it as its whole body.
      expect(handler).not.toMatch(/onclick = function\(\) \{\s*_pickArt\(/);
    });
  });

  it('a found cover is applied the same way a picked file is', () => {
    expect(SRC).toMatch(/function _applyPickedArt\(dataUrl, previewEl\)/);
    const fn = extract('_applyPickedArt');
    expect(fn).toMatch(/_pendingArtBase64 = dataUrl/);
    expect(fn).toMatch(/editArtPreview|bEditArtPreview/);
  });

  it('cover art is kept out of AI Fill', () => {
    // Folding it in would change what AI Fill does to artwork, which is
    // nothing, and a batch run would then touch covers chosen by hand.
    const fill = SRC.slice(SRC.indexOf('function aiFill('));
    const body = fill.slice(0, fill.indexOf('\n}\n'));
    expect(body).not.toMatch(/lookupCoverArt|coverartarchive/);
  });
});

// The body of fetchImage(), brace-matched, so the assertions below cannot be
// satisfied by something written in a neighbouring method.
function javaBody(name) {
  const start = JAVA.indexOf(`public void ${name}(PluginCall call)`);
  if (start < 0) throw new Error(`MediaStorePlugin no longer defines ${name}`);
  let depth = 0;
  for (let i = JAVA.indexOf('{', start); i < JAVA.length; i++) {
    if (JAVA[i] === '{') depth++;
    else if (JAVA[i] === '}' && --depth === 0) return JAVA.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}
const fetchImageBody = () => javaBody('fetchImage');

describe('the native side', () => {
  it('fetches the image natively, where no CORS policy applies', () => {
    expect(JAVA).toMatch(/public void fetchImage\(PluginCall call\)/);
    expect(BRIDGE).toMatch(/fetchImage: fetchImage/);
  });

  it('follows redirects across hosts, as the archive requires', () => {
    const m = JAVA.slice(JAVA.indexOf('public void fetchImage'));
    const body = m.slice(0, m.indexOf('\n    }\n') + 7);
    expect(body).toMatch(/setInstanceFollowRedirects\(false\)/);
    expect(body).toMatch(/code == 307/);
    expect(body).toMatch(/too many redirects/);
  });

  it('reports "no cover" plainly rather than as a failure', () => {
    const m = JAVA.slice(JAVA.indexOf('public void fetchImage'));
    expect(m.slice(0, 4000)).toMatch(/code == 404/);
  });

  it('refuses anything that is not actually an image', () => {
    expect(JAVA).toMatch(/private static boolean looksLikeImage/);
    expect(JAVA).toMatch(/that was not an image/);
  });

  it('caps the download so a huge file cannot be decoded blind', () => {
    expect(JAVA).toMatch(/MAX_BYTES/);
    expect(JAVA).toMatch(/that image is too large/);
  });

  // The shipped v1.9.18 squared the picture only when it was bigger than the
  // size asked for. Anything smaller — which, asking the archive for a size it
  // does not generate, was most of them — was stored at whatever shape it
  // arrived in, and a cover wider than it is tall then gets cropped by the
  // layout at display time, with its own title sliced off the edge.
  it('squares every picture, not only the oversized ones', () => {
    const body = fetchImageBody();
    expect(body).toMatch(/if \(w != h\)/);
    expect(body).not.toMatch(/if \(w > reqSize \|\| h > reqSize\)/);
    // The crop must not sit inside any size test.
    const crop = body.indexOf('createBitmap(');
    const guard = body.lastIndexOf('if (', crop);
    expect(body.slice(guard, crop)).not.toMatch(/reqSize/);
  });

  it('never enlarges a small scan', () => {
    const body = fetchImageBody();
    const scale = body.indexOf('createScaledBitmap(');
    expect(scale).toBeGreaterThan(-1);
    const guard = body.lastIndexOf('if (', scale);
    expect(body.slice(guard, scale)).toMatch(/min > reqSize/);
  });

  it('decodes big originals down rather than whole', () => {
    const body = fetchImageBody();
    expect(body).toMatch(/inJustDecodeBounds/);
    expect(body).toMatch(/inSampleSize/);
  });

  it('keeps enough quality to be worth the download', () => {
    const body = fetchImageBody();
    const q = body.match(/CompressFormat\.JPEG, (\d+)/);
    expect(q, 'fetchImage no longer compresses to JPEG').toBeTruthy();
    expect(Number(q[1])).toBeGreaterThanOrEqual(92);
  });

  it('accepts the full 1200 the lookup asks for', () => {
    const body = fetchImageBody();
    const clamp = body.match(/Math\.min\((\d+), call\.getInt\("size"/);
    expect(clamp, 'fetchImage no longer clamps the requested size').toBeTruthy();
    expect(Number(clamp[1])).toBeGreaterThanOrEqual(1200);
  });

  // Reading art back for display scaled straight to a square, which stretches
  // anything that is not already one — so a cover wider than it was tall came
  // out squeezed upwards and soft rather than simply cropped. This is the path
  // every piece of embedded art takes, including art other taggers wrote.
  it('crops embedded art to square rather than stretching it', () => {
    const body = javaBody('readAlbumArt');
    expect(body).toMatch(/if \(bw != bh\)/);
    const crop = body.indexOf('createBitmap(');
    const scale = body.indexOf('createScaledBitmap(');
    expect(crop, 'readAlbumArt never crops').toBeGreaterThan(-1);
    expect(scale).toBeGreaterThan(crop);
  });

  it('stays on https through every hop', () => {
    const m = JAVA.slice(JAVA.indexOf('public void fetchImage'));
    expect(m.slice(0, 4000)).toMatch(/redirected off https/);
  });

  it('lets a caller pin a link to one browser, with a fallback', () => {
    const m = JAVA.slice(JAVA.indexOf('public void openExternal'));
    const body = m.slice(0, m.indexOf('\n    }\n') + 7);
    expect(body).toMatch(/setPackage\(prefer\)/);
    expect(body).toMatch(/ActivityNotFoundException/);
  });

  it('declares Chrome so Android 11+ can see it', () => {
    expect(MANIFEST).toMatch(/<package android:name="com\.android\.chrome" \/>/);
    // Without a browser intent the fallback chooser cannot resolve either.
    expect(MANIFEST).toMatch(/android\.intent\.action\.VIEW/);
  });
});
