import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

// Capacitor 8's convertFileSrc, as shipped. The app's reverse has to undo
// exactly this and nothing else.
function convertFileSrc(filePath, scheme = 'https') {
  if (!filePath) return filePath;
  if (filePath.startsWith('/')) return `${scheme}://localhost/_capacitor_file_${filePath}`;
  if (filePath.startsWith('file://')) return filePath.replace('file://', `${scheme}://localhost/_capacitor_file_`);
  if (filePath.startsWith('content://')) return filePath.replace('content:/', `${scheme}://localhost/_capacitor_content_`);
  return filePath;
}

const _rawNativeUri = (() => {
  const body = SRC.slice(SRC.indexOf('function _rawNativeUri'),
                         SRC.indexOf('function createNativeAudio'));
  // eslint-disable-next-line no-eval
  return eval(`(${body.slice(0, body.lastIndexOf('}') + 1)})`);
})();

describe('the Android player reads the real file', () => {
  it('undoes what Capacitor did, for a content URI', () => {
    const orig = 'content://media/external/audio/media/1234';
    expect(_rawNativeUri(convertFileSrc(orig))).toBe(orig);
  });

  it('undoes it for a file path, whichever scheme is configured', () => {
    for (const scheme of ['https', 'http']) {
      expect(_rawNativeUri(convertFileSrc('/storage/emulated/0/Music/Reality.mp3', scheme)))
        .toBe('file:///storage/emulated/0/Music/Reality.mp3');
    }
  });

  it('keeps encoded characters and spaces intact', () => {
    // A path mangled here is a song that will not open.
    const a = 'content://com.android.providers.media.documents/document/audio%3A99';
    expect(_rawNativeUri(convertFileSrc(a))).toBe(a);
    const b = '/storage/emulated/0/Music/Stack Bundles/Reality.mp3';
    expect(_rawNativeUri(convertFileSrc(b))).toBe('file://' + b);
  });

  it('passes a raw URI through untouched', () => {
    // The media browser service already hands over content:// directly.
    const raw = 'content://media/external/audio/media/7';
    expect(_rawNativeUri(raw)).toBe(raw);
    expect(_rawNativeUri('file:///x/y.mp3')).toBe('file:///x/y.mp3');
  });

  it('survives nothing at all rather than throwing', () => {
    expect(_rawNativeUri('')).toBe('');
    expect(_rawNativeUri(null)).toBe('');
    expect(_rawNativeUri(undefined)).toBe('');
  });

  it('is used everywhere a track is opened, not just one of them', () => {
    // There are two: the src setter and load(). One converted and the other
    // not would make a song playable or not depending on how it was reached.
    const opens = SRC.match(/NA\.open\(\{ uri: [^,]+,/g) || [];
    expect(opens.length).toBeGreaterThanOrEqual(2);
    for (const o of opens) expect(o).toMatch(/_rawNativeUri\(_src\)/);
  });

  it('leaves the web engine alone', () => {
    // The page's <audio> still needs the address it can fetch; only the
    // Android player is handed the raw file.
    expect(SRC).toMatch(/audio\.src = song\.url;/);
  });
});
