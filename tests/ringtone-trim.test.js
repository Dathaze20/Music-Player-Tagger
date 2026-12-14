// Cutting a ringtone out of a song.
//
// The cut happens in the page rather than natively, because the file is
// already decoded there to draw the waveform being dragged over — decoding it
// a second time in Java to cut the same clip would be the same work twice.
// So the WAV writer below is the thing that actually produces the ringtone,
// and these run it for real rather than reading it.
//
// The one rule that matters more than the rest: this writes a NEW file. The
// existing setAsRingtone deliberately does not flag the user's own song,
// because the library scan excludes ringtone-flagged files and the song would
// disappear from My Music. A clip is not the song, so it can be flagged — and
// a test holds that distinction in place.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(join(ROOT, 'www', 'app.js'), 'utf8');
const JAVA = readFileSync(
  join(ROOT, 'android/app/src/main/java/io/github/dathaze20/mymusic/MediaStorePlugin.java'),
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

function javaMethod(name) {
  const at = JAVA.indexOf(`public void ${name}(`);
  if (at < 0) throw new Error(`the plugin no longer defines ${name}()`);
  let depth = 0;
  for (let i = JAVA.indexOf('{', at); i < JAVA.length; i++) {
    if (JAVA[i] === '{') depth++;
    else if (JAVA[i] === '}' && --depth === 0) return JAVA.slice(at, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

const api = new Function(`
  ${extract('rtFormatTime')}
  ${extract('rtEncodeWav')}
  ${extract('rtPeaks')}
  return { rtFormatTime, rtEncodeWav, rtPeaks };
`)();

// A stand-in for a decoded song: amplitude steps once per second, so a clip
// can be checked against the seconds it claims to contain.
function fakeBuffer({ seconds = 60, rate = 8000, channels = 1 } = {}) {
  const data = [];
  for (let c = 0; c < channels; c++) {
    const ch = new Float32Array(seconds * rate);
    for (let i = 0; i < ch.length; i++) {
      const sec = Math.floor(i / rate);
      ch[i] = (0.1 + sec / 100) * (i % 2 ? 1 : -1);   // alternating, so peak = amplitude
    }
    data.push(ch);
  }
  return {
    sampleRate: rate, numberOfChannels: channels,
    length: seconds * rate, duration: seconds,
    getChannelData: (c) => data[c]
  };
}

function readWav(buf) {
  const v = new DataView(buf);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  const channels = v.getUint16(22, true);
  const dataBytes = v.getUint32(40, true);
  return {
    riff: tag(0), wave: tag(8), fmt: tag(12), data: tag(36),
    audioFormat: v.getUint16(20, true),
    channels, rate: v.getUint32(24, true),
    bits: v.getUint16(34, true),
    byteRate: v.getUint32(28, true),
    blockAlign: v.getUint16(32, true),
    riffSize: v.getUint32(4, true),
    dataBytes, totalBytes: buf.byteLength,
    frames: dataBytes / (channels * 2),
    sample: (i, c = 0) => v.getInt16(44 + (i * channels + c) * 2, true)
  };
}

describe('the clip that gets written', () => {
  it('is a WAV any Android can play', () => {
    const w = readWav(api.rtEncodeWav(fakeBuffer(), 10, 20));
    expect(w.riff).toBe('RIFF');
    expect(w.wave).toBe('WAVE');
    expect(w.fmt).toBe('fmt ');
    expect(w.data).toBe('data');
    expect(w.audioFormat).toBe(1);   // uncompressed PCM
    expect(w.bits).toBe(16);
  });

  it('has a header that agrees with the body', () => {
    // A mismatch here is the classic "plays as a half-second of static".
    const w = readWav(api.rtEncodeWav(fakeBuffer(), 5, 17));
    expect(w.dataBytes).toBe(w.totalBytes - 44);
    expect(w.riffSize).toBe(w.totalBytes - 8);
    expect(w.byteRate).toBe(w.rate * w.channels * 2);
    expect(w.blockAlign).toBe(w.channels * 2);
  });

  it('is exactly as long as the piece that was chosen', () => {
    for (const [from, to] of [[0, 30], [10, 20], [45.5, 52.25], [59, 60]]) {
      const w = readWav(api.rtEncodeWav(fakeBuffer(), from, to));
      expect(w.frames / w.rate).toBeCloseTo(to - from, 2);
    }
  });

  it('is the RIGHT piece, not just the right length', () => {
    // 10s..20s of a source whose amplitude is 0.10 + second/100: the middle
    // of that clip is second 15, so about 0.25.
    const w = readWav(api.rtEncodeWav(fakeBuffer(), 10, 20));
    const mid = Math.floor(w.frames / 2);
    expect(Math.abs(w.sample(mid) / 0x7FFF)).toBeCloseTo(0.25, 2);

    // A different window gives a different answer, or the test proves nothing.
    const later = readWav(api.rtEncodeWav(fakeBuffer(), 40, 50));
    const lmid = Math.floor(later.frames / 2);
    expect(Math.abs(later.sample(lmid) / 0x7FFF)).toBeCloseTo(0.55, 2);
  });

  it('fades both ends, because a hard cut clicks', () => {
    const w = readWav(api.rtEncodeWav(fakeBuffer(), 10, 20));
    expect(Math.abs(w.sample(0))).toBeLessThan(40);
    expect(Math.abs(w.sample(w.frames - 1))).toBeLessThan(40);
    // ...and does not fade the whole thing into a swell.
    expect(Math.abs(w.sample(Math.floor(w.frames / 2)))).toBeGreaterThan(1000);
  });

  it('keeps stereo in stereo', () => {
    const w = readWav(api.rtEncodeWav(fakeBuffer({ channels: 2 }), 1, 4));
    expect(w.channels).toBe(2);
    expect(w.frames / w.rate).toBeCloseTo(3, 2);
  });

  it('does not run off the end of the song', () => {
    const w = readWav(api.rtEncodeWav(fakeBuffer({ seconds: 20 }), 15, 60));
    expect(w.frames / w.rate).toBeCloseTo(5, 2);   // clamped to what exists
  });

  it('produces an empty clip rather than a corrupt one for a zero range', () => {
    const w = readWav(api.rtEncodeWav(fakeBuffer(), 10, 10));
    expect(w.frames).toBe(0);
    expect(w.dataBytes).toBe(w.totalBytes - 44);
  });

  it('never writes a sample outside 16-bit range', () => {
    const hot = fakeBuffer();
    const ch = hot.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = i % 2 ? 4 : -4;   // far past full scale
    const w = readWav(api.rtEncodeWav(hot, 1, 3));
    for (let i = 0; i < w.frames; i += 97) {
      expect(w.sample(i)).toBeGreaterThanOrEqual(-32768);
      expect(w.sample(i)).toBeLessThanOrEqual(32767);
    }
  });
});

describe('the waveform you drag over', () => {
  it('gives one column per pixel asked for', () => {
    expect(api.rtPeaks(fakeBuffer(), 320).length).toBe(320);
    expect(api.rtPeaks(fakeBuffer(), 40).length).toBe(40);
  });

  it('follows the shape of the song', () => {
    // The source gets steadily louder, so the columns should too.
    const p = api.rtPeaks(fakeBuffer(), 60);
    expect(p[50]).toBeGreaterThan(p[10]);
    expect(Math.max(...p)).toBeLessThanOrEqual(1);
  });

  it('survives a song shorter than the picture is wide', () => {
    const p = api.rtPeaks(fakeBuffer({ seconds: 1, rate: 100 }), 320);
    expect(p.length).toBe(320);
    expect(p.every((v) => v >= 0 && v <= 1)).toBe(true);
  });
});

describe('the times under the waveform', () => {
  it('read as minutes and seconds', () => {
    expect(api.rtFormatTime(0)).toBe('0:00.0');
    expect(api.rtFormatTime(9.5)).toBe('0:09.5');
    expect(api.rtFormatTime(65.25)).toBe('1:05.3');
    expect(api.rtFormatTime(600)).toBe('10:00.0');
  });

  it('never show a negative time', () => {
    expect(api.rtFormatTime(-5)).toBe('0:00.0');
  });
});

describe('the sheet behaves', () => {
  const fn = () => extract('openRingtoneTrimmer');

  it('opens on a sane default rather than the whole song', () => {
    expect(SRC).toMatch(/var RT_DEFAULT_CLIP_S = (\d+)/);
    const d = Number(SRC.match(/var RT_DEFAULT_CLIP_S = (\d+)/)[1]);
    const max = Number(SRC.match(/var RT_MAX_CLIP_S = (\d+)/)[1]);
    expect(d).toBeGreaterThanOrEqual(10);
    expect(d).toBeLessThanOrEqual(max);
  });

  it('will not let the handles cross', () => {
    const f = extract('openRingtoneTrimmer');
    expect(f).toMatch(/to = Math\.min\(dur, Math\.max\(seconds, from \+ 1\)\)/);
  });

  it('falls back to the whole song when the file will not decode', () => {
    // Losing the ability to set a ringtone at all would be worse than not
    // being able to trim one.
    const f = fn();
    const katch = f.slice(f.lastIndexOf('.catch('));
    expect(katch).toMatch(/setSongAs\(song, kind\)/);
  });

  it('offers the whole song on purpose too', () => {
    expect(fn()).toMatch(/rtWhole/);
  });

  it('stops the preview before it saves or closes', () => {
    expect(fn()).toMatch(/rtStopPreview\(\)/);
  });

  it('is reachable from all three menu rows', () => {
    const menu = extract('openNowPlayingMenu');
    for (const kind of ['ringtone', 'notification', 'alarm']) {
      expect(menu).toContain(`openRingtoneTrimmer(menuSong, '${kind}')`);
    }
  });
});

describe('the native side writes a clip, not a flag on the song', () => {
  const m = () => javaMethod('saveRingtoneClip');

  it('exists and is callable from the page', () => {
    expect(JAVA).toMatch(/@PluginMethod\s+public void saveRingtoneClip/);
    expect(readFileSync(join(ROOT, 'www', 'native-bridge.js'), 'utf8'))
      .toMatch(/saveRingtoneClip: saveRingtoneClip/);
  });

  it('writes into the ringtone folders, not the music library', () => {
    const fn = m();
    expect(fn).toMatch(/DIRECTORY_RINGTONES/);
    expect(fn).toMatch(/DIRECTORY_NOTIFICATIONS/);
    expect(fn).toMatch(/DIRECTORY_ALARMS/);
    expect(fn).toMatch(/IS_MUSIC, 0/);
  });

  it('flags the clip so Android lists it by name', () => {
    const fn = m();
    expect(fn).toMatch(/IS_RINGTONE/);
    expect(fn).toMatch(/IS_NOTIFICATION/);
    expect(fn).toMatch(/IS_ALARM/);
  });

  it('still does NOT flag the song itself', () => {
    // The whole reason the clip is a separate file. If this ever starts
    // flagging the original, the song vanishes from the library on next scan.
    const old = javaMethod('setAsRingtone');
    expect(old).not.toMatch(/put\((?:MediaStore\.Audio\.Media\.)?IS_RINGTONE/);
    expect(old).not.toMatch(/cv\.put|ContentValues/);
  });

  it('hides the file until the bytes are in it', () => {
    const fn = m();
    expect(fn).toMatch(/IS_PENDING, 1/);
    expect(fn).toMatch(/IS_PENDING, 0/);
    expect(fn.indexOf('IS_PENDING, 1')).toBeLessThan(fn.indexOf('out.write(bytes)'));
    expect(fn.indexOf('out.write(bytes)')).toBeLessThan(fn.indexOf('IS_PENDING, 0'));
  });

  it('replaces the previous clip for the same song', () => {
    expect(m()).toMatch(/resolver\.delete\(/);
  });

  it('has a path for Android versions without scoped storage', () => {
    const fn = m();
    expect(fn).toMatch(/SDK_INT >= 29/);
    expect(fn).toMatch(/getExternalStoragePublicDirectory/);
  });

  it('asks for the settings permission rather than failing silently', () => {
    expect(m()).toMatch(/needsPermission/);
  });

  it('closes the stream even when the write throws', () => {
    expect(m()).toMatch(/try \{ out\.write\(bytes\); \} finally \{ out\.close\(\); \}/);
  });

  it('cleans the name instead of trusting a song title as a filename', () => {
    expect(m()).toMatch(/replaceAll\("\[\^A-Za-z0-9 _-\]", ""\)/);
  });
});
