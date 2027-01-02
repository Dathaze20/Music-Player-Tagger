// The native engine stands in for the <audio> element so that the rest of the
// app never learns anything changed. That only holds if the stand-in is
// faithful, and a missing property does not announce itself — it quietly
// becomes undefined and the seek bar stops, or a track never advances.
//
// So this pins the surface the app actually uses on `audio`, which is nine
// properties, four methods and seven events, against the real shim.

import { describe, it, expect, vi } from 'vitest';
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

/** The real createNativeAudio, over a stand-in plugin we can drive. */
function makeAudio() {
  const calls = [];
  const handlers = {};
  const ok = name => (...a) => { calls.push([name, ...a]); return Promise.resolve(); };

  const NativeAudio = {
    open: ok('open'), play: ok('play'), pause: ok('pause'), seek: ok('seek'),
    setVolume: ok('setVolume'), setRate: ok('setRate'),
    setEq: ok('setEq'), setBoost: ok('setBoost'),
    getState: () => { calls.push(['getState']); return Promise.resolve(state); },
    addListener: (ev, fn) => { handlers[ev] = fn; },
  };
  let state = { currentTime: 0, duration: 0, playing: false };

  const audio = new Function('window', 'Promise', `
    const NATIVE_ENGINE = true;
    const crossfadeDur = 2;
    const eqGains = [0, 0, 0, 0, 0];
    const loudInfo = () => ({ db: 0 });
    ${block('_rawNativeUri')}
    ${block('_nativeAudioPlugin')}
    ${block('_nativeSendEq')}
    ${block('_nativeSendBoost')}
    ${block('createNativeAudio')}
    return createNativeAudio();
  `)({ Capacitor: { Plugins: { NativeAudio } } }, Promise);

  return {
    audio, calls, handlers,
    emit: (ev, data) => handlers[ev] && handlers[ev](data),
    setState: s => { state = s; },
    called: name => calls.filter(c => c[0] === name),
  };
}

describe('it answers to everything the app asks of `audio`', () => {

  it('exposes all nine properties the app reads', () => {
    const { audio } = makeAudio();
    for (const p of ['src', 'currentSrc', 'currentTime', 'duration', 'paused',
                     'readyState', 'error', 'volume', 'playbackRate']) {
      expect(audio[p], `${p} is missing`).not.toBe(undefined);
    }
  });

  it('exposes all four methods', () => {
    const { audio } = makeAudio();
    for (const m of ['play', 'pause', 'removeAttribute', 'addEventListener']) {
      expect(typeof audio[m], `${m} is missing`).toBe('function');
    }
    expect(typeof audio.removeEventListener).toBe('function');
  });
});

describe('setting a source', () => {

  it('hands the file to the player and clears the last track', () => {
    const h = makeAudio();
    h.emit('na_duration', { duration: 180 });
    h.emit('na_ready');

    h.audio.src = 'content://media/audio/42';
    expect(h.called('open')[0][1]).toEqual({
      uri: 'content://media/audio/42',
      fadeIn: 2,                      // the crossfade setting, which only ever faded in
    });
    expect(h.audio.currentTime).toBe(0);
    expect(h.audio.duration).toBe(0);
    expect(h.audio.readyState).toBe(0);   // nothing loaded for the new file yet
    expect(h.audio.error).toBe(null);
  });

  it('reports the source back, as currentSrc too', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    expect(h.audio.src).toBe('content://x');
    expect(h.audio.currentSrc).toBe('content://x');
  });

  it('does not ask the player to open nothing', () => {
    const h = makeAudio();
    h.audio.src = '';
    expect(h.called('open')).toHaveLength(0);
  });
});

describe('the seek bar', () => {

  it('answers a seek at once rather than waiting for the player', () => {
    // A bar that does not move under the thumb reads as a frozen app, which
    // is one of the complaints this engine is for.
    const h = makeAudio();
    h.audio.currentTime = 64;
    expect(h.audio.currentTime).toBe(64);
    expect(h.called('seek')[0][1]).toEqual({ seconds: 64 });
  });

  it('follows the player while it plays', () => {
    const h = makeAudio();
    const seen = [];
    h.audio.addEventListener('timeupdate', () => seen.push(h.audio.currentTime));
    h.emit('na_time', { currentTime: 1.25 });
    h.emit('na_time', { currentTime: 1.5 });
    expect(seen).toEqual([1.25, 1.5]);
  });

  it('learns the length, which is when the bar becomes usable', () => {
    const h = makeAudio();
    const fired = vi.fn();
    h.audio.addEventListener('loadedmetadata', fired);
    h.emit('na_duration', { duration: 243.5 });
    expect(h.audio.duration).toBe(243.5);
    expect(fired).toHaveBeenCalledOnce();
  });
});

describe('starting and stopping', () => {

  it('play() gives back a promise, because the app catches on it', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    const r = h.audio.play();
    expect(typeof r.then).toBe('function');
    expect(typeof r.catch).toBe('function');
  });

  it('play() with no source rejects instead of throwing', async () => {
    const h = makeAudio();
    await expect(h.audio.play()).rejects.toThrow();
  });

  it('reports paused from the player, not from being asked', () => {
    // What the app shows should follow what is actually happening.
    const h = makeAudio();
    expect(h.audio.paused).toBe(true);
    h.emit('na_playing', { playing: true });
    expect(h.audio.paused).toBe(false);
    h.emit('na_playing', { playing: false });
    expect(h.audio.paused).toBe(true);
  });

  it('fires play and pause to match', () => {
    const h = makeAudio();
    const onPlay = vi.fn(), onPause = vi.fn();
    h.audio.addEventListener('play', onPlay);
    h.audio.addEventListener('pause', onPause);
    h.emit('na_playing', { playing: true });
    h.emit('na_playing', { playing: false });
    expect(onPlay).toHaveBeenCalledOnce();
    expect(onPause).toHaveBeenCalledOnce();
  });

  it('fires ended when a track finishes on its own', () => {
    const h = makeAudio();
    const fired = vi.fn();
    h.audio.addEventListener('ended', fired);
    h.emit('na_ended');
    expect(fired).toHaveBeenCalledOnce();
    expect(h.audio.paused).toBe(true);
  });

  it('lets a finished track go when the app drops the source', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    h.audio.removeAttribute('src');
    expect(h.audio.src).toBe('');
    expect(h.called('pause').length).toBeGreaterThan(0);
  });

  it('ignores removeAttribute for anything but src', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    h.audio.removeAttribute('loop');
    expect(h.audio.src).toBe('content://x');
  });
});

describe('volume and speed', () => {

  it('keeps volume inside 0 and 1, as the element does', () => {
    const h = makeAudio();
    h.audio.volume = 5;    expect(h.audio.volume).toBe(1);
    h.audio.volume = -3;   expect(h.audio.volume).toBe(0);
    h.audio.volume = 0.4;  expect(h.audio.volume).toBeCloseTo(0.4);
  });

  it('passes playback speed through', () => {
    const h = makeAudio();
    h.audio.playbackRate = 1.25;
    expect(h.audio.playbackRate).toBe(1.25);
    expect(h.called('setRate')[0][1]).toEqual({ value: 1.25 });
  });

  it('refuses a speed that would stop or reverse playback', () => {
    const h = makeAudio();
    h.audio.playbackRate = 1.5;
    h.audio.playbackRate = 0;
    h.audio.playbackRate = -1;
    expect(h.audio.playbackRate).toBe(1.5);
  });
});

describe('when a file will not play', () => {

  it('reports it shaped like MediaError, which the app already reads', () => {
    const h = makeAudio();
    const fired = vi.fn();
    h.audio.addEventListener('error', fired);
    h.emit('na_error', { message: 'ERROR_CODE_IO_FILE_NOT_FOUND' });
    expect(fired).toHaveBeenCalledOnce();
    // 2 is MEDIA_ERR_NETWORK: a file that could not be read, which is what
    // not finding it is. This asserted 4 while every failure was reported as
    // a format problem -- see the error-code mapping below.
    expect(h.audio.error.code).toBe(2);
    expect(h.audio.error.message).toMatch(/FILE_NOT_FOUND/);
  });

  it('says canplay only once enough has arrived', () => {
    const h = makeAudio();
    expect(h.audio.readyState).toBe(0);
    const fired = vi.fn();
    h.audio.addEventListener('canplay', fired);
    h.emit('na_ready');
    expect(h.audio.readyState).toBe(4);
    expect(fired).toHaveBeenCalledOnce();
  });
});

describe('listeners behave like the DOM', () => {

  it('removeEventListener actually removes', () => {
    const h = makeAudio();
    const fn = vi.fn();
    h.audio.addEventListener('timeupdate', fn);
    h.audio.removeEventListener('timeupdate', fn);
    h.emit('na_time', { currentTime: 1 });
    expect(fn).not.toHaveBeenCalled();
  });

  it('a listener that removes itself does not skip the next one', () => {
    // Walking the live array would shorten it mid-dispatch. The app does
    // register one-shot listeners, so this is a real shape.
    const h = makeAudio();
    const second = vi.fn();
    const first = vi.fn(() => h.audio.removeEventListener('canplay', first));
    h.audio.addEventListener('canplay', first);
    h.audio.addEventListener('canplay', second);
    h.emit('na_ready');
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });

  it('one throwing listener does not stop the others, as the DOM does not', () => {
    const h = makeAudio();
    const after = vi.fn();
    h.audio.addEventListener('timeupdate', () => { throw new Error('boom'); });
    h.audio.addEventListener('timeupdate', after);
    expect(() => h.emit('na_time', { currentTime: 2 })).not.toThrow();
    expect(after).toHaveBeenCalledOnce();
  });
});

describe('coming back after Android reclaimed the WebView', () => {

  it('asks the player where it got to instead of assuming it stopped', async () => {
    const h = makeAudio();
    h.setState({ currentTime: 97.5, duration: 210, playing: true });
    await h.audio.resync();
    expect(h.audio.currentTime).toBe(97.5);
    expect(h.audio.duration).toBe(210);
    expect(h.audio.paused).toBe(false);
  });
});

describe('the equaliser and boost', () => {
  // They hang off an audio session, and a session starts flat. If the app
  // never sends them, it looks set up while sounding flat — which would read
  // as "the native engine ruined my sound".

  it('sends the saved settings before anything plays', () => {
    const h = makeAudio();
    expect(h.called('setEq').length).toBeGreaterThan(0);
    expect(h.called('setBoost').length).toBeGreaterThan(0);
  });

  it('re-sends them for each track, in case the session changed', () => {
    const h = makeAudio();
    const before = h.called('setEq').length;
    h.emit('na_ready');
    expect(h.called('setEq').length).toBe(before + 1);
  });

  it('sends one gain per band, as decibels', () => {
    const h = makeAudio();
    expect(h.called('setEq')[0][1].gains).toHaveLength(5);
  });

  it('is applied by the same function the sliders already call', () => {
    // So a slider move reaches Android without a second code path.
    expect(app).toMatch(/function applyEqGains\(\) \{\n  _nativeSendEq\(\);/);
    expect(app).toMatch(/function applyLoudness\(\) \{\n  _nativeSendBoost\(\);/);
  });

  it('does nothing at all when the engine is off', () => {
    const plugin = new Function('window', `
      const NATIVE_ENGINE = false;
      ${block('_rawNativeUri')}
      ${block('_nativeAudioPlugin')}
      return _nativeAudioPlugin();
    `)({ Capacitor: { Plugins: { NativeAudio: {} } } });
    expect(plugin).toBe(null);
  });
});

describe('choosing the engine', () => {

  it('is what runs unless the original was chosen on purpose', () => {
    // Android's own player is the default now. Only an explicit "web" opts
    // out, so someone who chose the original keeps it and everyone who has
    // chosen nothing is moved across.
    expect(app).toMatch(/localStorage\.getItem\('mymusic_engine'\) !== 'web'/);
  });

  it('falls back to the new engine if localStorage cannot be read', () => {
    const i = app.indexOf('var NATIVE_ENGINE');
    expect(app.slice(i, i + 260)).toMatch(/catch \(e\) \{ return true; \}/);
  });

  it('puts the way back in the menu, not behind five taps', () => {
    // A default that cannot be undone by the person it goes wrong for is not
    // a safe default.
    const html = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<button class="drawer-item" id="engineBtn">/);
    expect(html).not.toMatch(/<button class="drawer-item hidden" id="engineBtn">/);
    // and the unlock no longer claims to add it
    expect(app).not.toMatch(/Playback Diagnostics and Playback Engine added/);
  });

  it('falls back to the real element with no plugin, so a browser still works', () => {
    expect(app).toMatch(/\(NATIVE_ENGINE && createNativeAudio\(\)\) \|\| document\.getElementById\('audioEl'\)/);
  });

  it('returns null when the plugin is absent rather than half a player', () => {
    const audio = new Function('window', `
      const NATIVE_ENGINE = true;
      const crossfadeDur = 2;
      const eqGains = [0, 0, 0, 0, 0];
      const loudInfo = () => ({ db: 0 });
      ${block('_rawNativeUri')}
      ${block('_nativeAudioPlugin')}
      ${block('_nativeSendEq')}
      ${block('_nativeSendBoost')}
      ${block('createNativeAudio')}
      return createNativeAudio();
    `)({});
    expect(audio).toBe(null);
  });

  it('does not build a Web Audio graph around something that is not an element', () => {
    expect(block('initAudioCtx')).toMatch(/audio\.nativeEngine/);
  });
});

describe('the fade-in the crossfade setting actually asks for', () => {
  // Worth being precise: this setting has only ever faded the INCOMING track
  // in. The outgoing one was replaced, not faded out. An earlier attempt at a
  // true crossfade kept both playing and made skipping worse, so what is
  // reproduced here is what the setting has always done and nothing more.

  it('sends the fade length with the file', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    expect(h.called('open')[0][1].fadeIn).toBe(2);
  });

  it('is built from the app\'s own crossfade setting, not a second one', () => {
    expect(app).toMatch(/fadeIn: crossfadeDur \|\| 0/);
  });
});

describe('the preload is not left running against the native engine', () => {

  it('skips it, because there is nothing to preload into', () => {
    // audioPreload is a browser element the native player never reads. Left
    // alone it would pull a whole file through the internal HTTP server this
    // engine exists to stop using, competing with the song actually playing.
    const touched = new Function(`
      const audio = { nativeEngine: true };
      let preloadedUrl = '', preloadedSong = null;
      let loaded = false;
      const audioPreload = { set src(v) { loaded = true; }, load() { loaded = true; } };
      const peekNextSong = () => ({ id: 'n', url: 'u1' });
      ${block('maybePreloadNext')}
      maybePreloadNext();
      return loaded;
    `)();
    expect(touched).toBe(false);
  });

  it('still preloads normally on the web engine', () => {
    const touched = new Function(`
      const audio = { nativeEngine: false };
      let preloadedUrl = '', preloadedSong = null;
      let loaded = false;
      const audioPreload = { set src(v) { loaded = true; }, load() {} };
      const peekNextSong = () => ({ id: 'n', url: 'u1' });
      ${block('maybePreloadNext')}
      maybePreloadNext();
      return loaded;
    `)();
    expect(touched).toBe(true);
  });
});

describe('the native side, where a bug would only show on a phone', () => {
  const java = (f) => readFileSync(
    new URL('../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');

  it('never touches the player off the main thread', () => {
    // Capacitor hands plugin calls to a background thread and ExoPlayer throws
    // if touched from one. That compiles perfectly and fails on the device, so
    // nothing here would have caught it but reading the code.
    const p = java('NativePlayer.java');
    expect(p).toMatch(/private void onMain\(Runnable r\)/);
    expect(p).toMatch(/Looper\.myLooper\(\) == Looper\.getMainLooper\(\)/);
    for (const m of ['load', 'play', 'pause', 'seek', 'setVolume', 'setRate']) {
      const i = p.indexOf('public void ' + m + '(');
      expect(i, `${m} is missing`).toBeGreaterThan(-1);
      expect(p.slice(i, i + 420), `${m} does not go through onMain`).toMatch(/onMain\(/);
    }
  });

  it('reads position and length from a cache, not from the player', () => {
    // Reading ExoPlayer off the main thread throws just as writing does, and
    // getState is asked from Capacitor's thread. Blocking instead could
    // deadlock, since the main thread is sometimes the caller.
    const p = java('NativePlayer.java');
    expect(p).toMatch(/public double getPosition\(\) \{ return cachedPosition; \}/);
    expect(p).toMatch(/public double getDuration\(\) \{ return cachedDuration; \}/);
    expect(p).toMatch(/public boolean isPlaying\(\) \{ return cachedPlaying; \}/);
    expect(p).toMatch(/private volatile double cachedPosition/);
  });

  it('keeps the app\'s volume and the fade apart, so neither clobbers the other', () => {
    // The sleep timer animates the app's volume over half a minute. One shared
    // number would mean a fade at a track change snapped it back to full.
    const p = java('NativePlayer.java');
    expect(p).toMatch(/private volatile double userVolume/);
    expect(p).toMatch(/private volatile double fadeFactor/);
    expect(p).toMatch(/userVolume \* fadeFactor/);
  });

  it('does not call removeCallbacks(null), which does not mean "nothing"', () => {
    const p = java('NativePlayer.java');
    // Every call must be guarded, so count rather than pattern-match around it.
    const all = (p.match(/main\.removeCallbacks\(fadeStep\)/g) || []).length;
    const guarded = (p.match(/if \(fadeStep != null\) main\.removeCallbacks\(fadeStep\)/g) || []).length;
    expect(all).toBeGreaterThan(0);
    expect(guarded).toBe(all);
  });

  it('does not let the last track\'s intent start the next one', () => {
    // ExoPlayer would begin the new file the moment it is ready if the old one
    // was playing; assigning to audio.src waits to be told.
    expect(java('NativePlayer.java')).toMatch(/p\.setPlayWhenReady\(false\);\n\s*p\.setMediaItem/);
  });

  it('looks bands up by frequency instead of trusting their order', () => {
    // The layout belongs to the device. Assuming band i would have the bass
    // slider moving the treble on a phone that chose differently.
    expect(java('NativeEq.java')).toMatch(/eq\.getBand\(FREQS\[i\] \* 1000\)/);
  });

  it('lets every audio effect fail without stopping the music', () => {
    const e = java('NativeEq.java');
    expect(e.match(/catch \(Exception/g).length).toBeGreaterThanOrEqual(5);
  });
});

describe('bugs that only a careful read would find', () => {

  it('reports paused the instant it is asked, as the element does', () => {
    // Code that pauses and then immediately checks would otherwise be told the
    // opposite, because Android's report arrives a moment later.
    const h = makeAudio();
    h.audio.src = 'content://x';
    h.audio.play();
    expect(h.audio.paused).toBe(false);
    h.audio.pause();
    expect(h.audio.paused).toBe(true);
  });

  it('lets Android correct it afterwards', () => {
    const h = makeAudio();
    h.audio.src = 'content://x';
    h.audio.play();
    h.emit('na_playing', { playing: false });   // it did not actually start
    expect(h.audio.paused).toBe(true);
  });

  it('starts the fade when the sound starts, not when the file opens', () => {
    // Opening is followed by however long the file takes to buffer. A fade
    // timed from the open would run through all of it, and on a slow read the
    // whole fade could finish before a note was heard.
    const java = readFileSync(new URL(
      '../android/app/src/main/java/io/github/dathaze20/mymusic/NativePlayer.java',
      import.meta.url), 'utf8');
    expect(java).toMatch(/private boolean fadeArmed/);
    expect(java).toMatch(/if \(isPlaying && fadeArmed\) \{/);
    // and the fade must not be kicked off from load()
    const load = java.slice(java.indexOf('public void load(final String uri'));
    expect(load.slice(0, 900)).not.toMatch(/startFadeIn\(/);
  });

  it('holds the new track silent until the fade takes hold', () => {
    const java = readFileSync(new URL(
      '../android/app/src/main/java/io/github/dathaze20/mymusic/NativePlayer.java',
      import.meta.url), 'utf8');
    expect(java).toMatch(/fadeFactor = fadeArmed \? 0\.0 : 1\.0;/);
  });
});

describe('bugs hunted in the equaliser and the plugin', () => {
  const java = (f) => readFileSync(new URL(
    '../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');

  it('a plugin going away does not unhook a newer one\'s listener', () => {
    // Rotating the phone destroys one activity and builds another, and the
    // order is not guaranteed. Clearing blindly would throw away the live
    // listener: the music would play on while the app heard nothing about it,
    // which is a frozen seek bar and a track that never advances.
    const src = java('NativeAudioPlugin.java');
    expect(src).toMatch(/p\.clearEventsIf\(mine\)/);
    // Scoped to the teardown: releaseShared clears unconditionally and should,
    // because there the app is being dismissed outright rather than rebuilt.
    const i = src.indexOf('protected void handleOnDestroy');
    expect(src.slice(i, i + 400)).not.toMatch(/setEvents\(null\)/);
    expect(java('NativePlayer.java')).toMatch(/clearEventsIf\(Events e\) \{\s*\n\s*if \(events == e\) events = null;/);
  });

  it('shares a band between two controls instead of letting one win', () => {
    // Five bands is the usual layout and where these frequencies come from,
    // but a phone may offer three — and then 60Hz and 230Hz resolve to the
    // same one. Setting each in turn would leave whichever came last, so Deep
    // bass would quietly lose to Bass and moving it would appear to do nothing.
    const e = java('NativeEq.java');
    expect(e).toMatch(/sum\[band\] \+= clampDb\(gains\[i\]\)/);
    expect(e).toMatch(/double db = sum\[band\] \/ count\[band\]/);
    expect(e).toMatch(/if \(count\[band\] == 0\) continue/);
  });

  it('refuses to hand the hardware a boost outside what the app offers', () => {
    expect(java('NativeEq.java')).toMatch(/Math\.max\(0, Math\.min\(APP_MAX_DB, boostDb\)\)/);
  });

  it('copes with a device reporting no bands at all', () => {
    expect(java('NativeEq.java')).toMatch(/if \(bandCount <= 0\) return/);
  });

  it('keeps each band level inside what the device accepts', () => {
    const e = java('NativeEq.java');
    expect(e).toMatch(/if \(millibels < devMin\) millibels = devMin/);
    expect(e).toMatch(/if \(millibels > devMax\) millibels = devMax/);
  });
});

describe('bugs hunted in the web-side stand-in', () => {

  it('tells damaged, unreadable and unsupported apart', () => {
    // reportUnplayable says which of the three it is, and its own comment
    // notes the WebView could never tell -- so the message was a guess.
    // Android knows. Reporting 4 for everything would call a half-downloaded
    // file a format problem, which is the wrong advice about the track.
    const h = makeAudio();
    const code = () => h.audio.error && h.audio.error.code;

    h.emit('na_error', { message: 'ERROR_CODE_IO_FILE_NOT_FOUND' });
    expect(code()).toBe(2);                       // could not be read

    h.emit('na_error', { message: 'ERROR_CODE_PARSING_CONTAINER_MALFORMED' });
    expect(code()).toBe(3);                       // damaged

    h.emit('na_error', { message: 'ERROR_CODE_DECODING_FORMAT_UNSUPPORTED' });
    expect(code()).toBe(4);                       // format not supported

    h.emit('na_error', { message: 'ERROR_CODE_DECODING_FAILED' });
    expect(code()).toBe(3);                       // damaged, not unsupported
  });

  it('calls an unsupported container a format problem, not damage', () => {
    // Both say PARSING; only one means the bytes are bad.
    const h = makeAudio();
    h.emit('na_error', { message: 'ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED' });
    expect(h.audio.error.code).toBe(4);
  });

  it('falls back to unsupported for a reason it does not know', () => {
    const h = makeAudio();
    h.emit('na_error', { message: 'something new' });
    expect(h.audio.error.code).toBe(4);
    h.emit('na_error', {});
    expect(h.audio.error.code).toBe(4);
  });

  it('keeps asking for a length it has not been given', () => {
    // Some files do not report one at the moment they become ready. Asking
    // once would leave those playing with a seek bar that has no end.
    const java = readFileSync(new URL(
      '../android/app/src/main/java/io/github/dathaze20/mymusic/NativePlayer.java',
      import.meta.url), 'utf8');
    expect(java).toMatch(/if \(!durationSent\) reportDuration\(\);/);
  });
});

describe('bugs hunted in the activity, the service and the widget', () => {
  const java = (f) => readFileSync(new URL(
    '../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');

  it('does not resume what already resumes itself', () => {
    // The resume watch exists because Chromium paused on an interruption and
    // only came back when the app was reopened. The Android player handles
    // focus itself. Watching as well means two things resuming one song, and
    // a two-second poll can look between the call ending and the focus
    // returning -- see nothing playing, call the speaker free, and send a
    // resume into a player already resuming.
    expect(java('PlaybackService.java'))
      .toMatch(/if \(NativeAudioPlugin\.isNativeEngaged\(\)\) \{[\s\S]{0,200}?return;/);
  });

  it('knows whether the Android player is in charge without new state', () => {
    expect(java('NativeAudioPlugin.java'))
      .toMatch(/return shared != null && shared\.hasSource\(\)/);
    expect(java('NativePlayer.java')).toMatch(/hasSource = true;/);
  });

  it('stops the music when the app is swiped away', () => {
    // It used to stop by itself: it lived in the WebView and died with the
    // task. The Android player does not, so stopping the service alone would
    // take the notification away and leave the music playing with nothing to
    // stop it by.
    const s = java('PlaybackService.java');
    const i = s.indexOf('public void onTaskRemoved');
    expect(s.slice(i, i + 1200)).toMatch(/NativeAudioPlugin\.releaseShared\(\)/);
  });

  it('tells the two widgets apart in the picker', () => {
    const flavour = readFileSync(new URL(
      '../android/app/src/nativeaudio/res/values/strings.xml', import.meta.url), 'utf8');
    // Without this both installs offer a widget called "My Music", with
    // nothing to say which app each belongs to.
    expect(flavour).toMatch(/name="widget_name">My Music Native</);
    expect(flavour).toMatch(/name="app_name">My Music Native</);
  });

  it('installs beside the real app rather than over it', () => {
    const manifest = readFileSync(new URL(
      '../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
    // A provider authority that collided with an installed app would refuse to
    // install at all. This one is built from the application id, which the
    // flavour suffixes.
    expect(manifest).toMatch(/android:authorities="\$\{applicationId\}\.fileprovider"/);
    const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
    expect(gradle).toMatch(/applicationIdSuffix ['"]\.nativeaudio['"]/);
  });
});

describe('the volume boost, carried across as it sounds', () => {
  const java = (f) => readFileSync(new URL(
    '../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');

  it('is a lift, a limiter and a ceiling, not just a lift', () => {
    // LoudnessEnhancer is the lift alone. On its own it would raise a loud
    // track into the top of the scale with nothing holding it back and clip,
    // on exactly the music the boost is for.
    const l = java('NativeLoudness.java');
    expect(l).toMatch(/KNEE = 0\.75f/);
    expect(l).toMatch(/CEIL = 0\.96f/);
    expect(l).toMatch(/THRESHOLD_DB = -4\.0f/);
    expect(l).toMatch(/RATIO\s+= 20\.0f/);
    expect(l).toMatch(/ATTACK_S\s+= 0\.002f/);
    expect(l).toMatch(/RELEASE_S\s+= 0\.12f/);
  });

  it('uses the same numbers the web chain uses', () => {
    // Read them out of app.js rather than trusting the copy.
    const web = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
    const m = web.match(/var LOUD_KNEE = ([\d.]+), LOUD_CEIL = ([\d.]+);/);
    expect(m).toBeTruthy();
    const l = java('NativeLoudness.java');
    expect(l).toContain('KNEE = ' + m[1] + 'f');
    expect(l).toContain('CEIL = ' + m[2] + 'f');
    expect(web).toMatch(/_loudCap\.threshold\.value = on \? -4 : 0/);
    expect(web).toMatch(/_loudCap\.ratio\.value\s+= on \? 20 : 1/);
  });

  it('shapes with tanh above the knee, as the web curve does', () => {
    const l = java('NativeLoudness.java');
    expect(l).toMatch(/KNEE \+ SPAN \* \(float\) Math\.tanh\(\(a - KNEE\) \/ SPAN\)/);
    const web = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
    expect(web).toMatch(/LOUD_KNEE \+ span \* Math\.tanh\(\(a - LOUD_KNEE\) \/ span\)/);
  });

  it('drops out of the chain when the boost is off', () => {
    // The web version was careful about this: a limiter left in circuit would
    // go on squashing peaks with the feature apparently switched off.
    expect(java('NativeLoudness.java'))
      .toMatch(/public boolean isActive\(\) \{\s*\n\s*return boostDb > 0/);
  });

  it('no longer leans on the device offering a booster', () => {
    expect(java('NativePlayer.java')).toMatch(/setBoost\(double db\) \{ loudness\.setBoostDb\(db\); \}/);
    expect(java('NativePlayer.java')).toMatch(/hasBooster\(\) \{ return true; \}/);
  });

  it('refuses a format it cannot work on instead of mangling it', () => {
    const l = java('NativeLoudness.java');
    expect(l).toMatch(/encoding != C\.ENCODING_PCM_16BIT/);
    expect(l).toMatch(/throw new UnhandledAudioFormatException/);
  });
});

describe('the test build must not offer updates', () => {
  const web = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

  function scope(versionName) {
    const src = web.slice(web.indexOf('function _isTestBuild()'));
    const body = src.slice(0, src.indexOf('\n}') + 2);
    const fn = new Function('_appVersion', body + '\nreturn _isTestBuild();');
    return fn(versionName === null ? null : { versionName });
  }

  it('knows the test build from its version name', () => {
    expect(scope('0.2.0-native')).toBe(true);
    expect(scope('1.9.45')).toBe(false);
    expect(scope('')).toBe(false);
    expect(scope(null)).toBe(false);
  });

  it('does not treat a name merely containing native as the test build', () => {
    expect(scope('1.9.45-native-ish')).toBe(false);
  });

  it('stops both the automatic and the manual check', () => {
    // The test build carries a low version of its own, so the real app's
    // latest always looks newer. Taking that offer would download the real
    // app's APK, which has a different application id -- so it would land on
    // the real app rather than this one, or refuse outright.
    expect(web).toMatch(/if \(_isTestBuild\(\)\) \{ _updRan = true; return; \}/);
    expect(web).toMatch(/This is the test build \\u2014 it does not update/);
  });

  it('says so on the version line, so the two are never confused', () => {
    expect(web).toMatch(/\(_isTestBuild\(\) \? ' — test build' : ''\)/);
  });
});
