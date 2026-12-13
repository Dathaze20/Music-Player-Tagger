// "X is not on the phone any more. The file is gone" is the strongest thing the
// app says about a song, and people act on it — it is what sends someone off to
// re-download a track. It used to be said whenever a file failed to open and
// pathExists was false, which on a phone means very little: pathExists is false
// when there was no path to look at, and false again under scoped storage for a
// file sitting right there. A card that hiccuped, or a permission Android
// declined, was enough to have a song declared deleted.
//
// These pin the claim to evidence that actually supports it.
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

const SONG = {
  fn: 'cory-01.mp3', title: '1 Train Cypher',
  contentUri: 'content://media/external/audio/media/201',
  nativePath: 'file:///storage/ABCD-1234/Music/cory-01.mp3',
};

// Runs the real explainUnplayable() against one inspectAudioFile reply.
function explain(reply) {
  const run = new Function('reply', `
    var NativeBridge = {
      isNative: function() { return true; },
      inspectAudioFile: function() { return Promise.resolve(reply); }
    };
    ${SRC.match(/var _WEBVIEW_CANNOT_PLAY = .*;/)[0]}
    ${extract('explainUnplayable')}
    return explainUnplayable;
  `)(reply);
  return run(SONG);
}

const GONE = 'is not on the phone any more';
const saysGone = (msg) => String(msg || '').includes(GONE);

describe('it only says a file is gone when it knows that', () => {
  it('says so when MediaStore lists the song and the file is not there', async () => {
    // FileNotFoundException is exactly this case and nothing else.
    expect(saysGone(await explain({
      opens: false, openErrorType: 'FileNotFoundException',
      openError: 'No such file or directory', pathChecked: false, pathExists: false,
    }))).toBe(true);
  });

  it('says so when a path really was checked and really was absent', async () => {
    expect(saysGone(await explain({
      opens: false, openErrorType: 'IOException',
      pathChecked: true, pathExists: false, pathSize: -1,
    }))).toBe(true);
  });

  it('does NOT say so when Android refused the read', async () => {
    const msg = await explain({
      opens: false, openErrorType: 'SecurityException',
      openError: 'Permission Denial', pathChecked: false, pathExists: false,
    });
    expect(saysGone(msg)).toBe(false);
    expect(msg).toContain('will not let the app read');
  });

  it('does NOT say so when the read simply failed this once', async () => {
    // An unmounted card, a passing I/O error. The file is very likely fine.
    const msg = await explain({
      opens: false, openErrorType: 'IOException', openError: 'I/O error',
      pathChecked: false, pathExists: false,
    });
    expect(saysGone(msg)).toBe(false);
    expect(msg).toContain('may still be there');
  });

  it('does NOT say so when nothing at all is known about why', async () => {
    expect(saysGone(await explain({
      opens: false, openError: 'MediaStore returned nothing for this song',
      pathChecked: false, pathExists: false,
    }))).toBe(false);
  });

  it('does not confuse "no path to check" with "checked, and absent"', async () => {
    // The two differ only by pathChecked, and that must be what decides it.
    const nothingChecked = await explain({ opens: false, pathChecked: false, pathExists: false });
    const checkedMissing  = await explain({ opens: false, pathChecked: true,  pathExists: false });
    expect(saysGone(nothingChecked)).toBe(false);
    expect(saysGone(checkedMissing)).toBe(true);
  });

  it('points at the tool that actually clears these out', async () => {
    const msg = await explain({
      opens: false, openErrorType: 'FileNotFoundException', pathChecked: false, pathExists: false,
    });
    expect(msg).toContain('Find dead files');
  });

  it('still explains the other faults it could always explain', async () => {
    expect(await explain({ opens: true, pathExists: true, pathSize: 0 }))
      .toContain('empty file');
    expect(await explain({ opens: true, headBytes: 16, signature: 'HTML, not audio' }))
      .toContain('not really a song');
    expect(await explain({ opens: true, headBytes: 16, signature: 'WMA', androidDuration: '178000' }))
      .toContain('Android plays it, this app cannot');
  });

  it('says nothing rather than guessing when the inspector gives nothing back', async () => {
    expect(await explain(null)).toBe('');
  });
});

describe('the native side reports enough to tell those apart', () => {
  const JAVA = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'android', 'app', 'src',
         'main', 'java', 'io', 'github', 'dathaze20', 'mymusic', 'MediaStorePlugin.java'),
    'utf8'
  );

  it('inspectAudioFile says whether the path check meant anything', () => {
    expect(JAVA).toContain('"pathChecked"');
  });

  it('inspectAudioFile keeps the class of the open failure', () => {
    expect(JAVA).toContain('"openErrorType"');
    expect(JAVA).toContain('e.getClass().getSimpleName()');
  });

  it('the dead-file sweep only condemns a file it could not find', () => {
    // It offers to delete whatever it calls dead, and deleting takes the song's
    // saved tag edits with it — so only FileNotFoundException may say "missing".
    expect(JAVA).toContain('catch (java.io.FileNotFoundException e)');
  });
});
