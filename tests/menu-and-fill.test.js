// The menu, and the two AI Fill bugs reported alongside it.
//
// AI Fill was handed the song object the editor was OPENED with, so it always
// searched the stored tags. Correcting a misspelt album in the box and
// pressing AI Fill again looked up the misspelling again — reported as the
// button being "stubborn": you had typed the record's exact name and it still
// came back with nothing. "Find cover art" had the same fault, which is why a
// record as well known as Born Again could not be found.
//
// And when the lookups found nothing, the app said "Already complete —
// nothing to fill", which is not what happened and sent people hunting for a
// fault in their own tags.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../www/style.css', import.meta.url), 'utf8');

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

describe('AI Fill searches what you typed', () => {
  const fromEditor = block('_songFromEditor');

  it('reads the editor boxes, not the stored song', () => {
    for (const id of ['teTitle', 'teArtist', 'teAlbum', 'teAlbumArtist', 'teYear', 'teGenre']) {
      expect(fromEditor, id + ' is not read back from the editor').toContain(id);
    }
  });

  it('falls back to the stored value for an empty box', () => {
    expect(fromEditor).toMatch(/return v \|\| fallback \|\| ''/);
  });

  it('does not mutate the song it was given', () => {
    // It must copy — writing the boxes onto the real song would save edits
    // the user never confirmed.
    expect(fromEditor).toMatch(/Object\.keys\(song\)\.forEach/);
    expect(fromEditor).toMatch(/edited\[k\] = song\[k\]/);
  });

  it('the AI Fill button goes through it', () => {
    expect(app).toMatch(/aiFill\(_songFromEditor\(song\)\)/);
  });

  it('so does Find cover art', () => {
    expect(app).toMatch(/openCoverArtMenu\(_songFromEditor\(song\)/);
  });
});

describe('what AI Fill says when it finds nothing', () => {
  it('no longer claims the record is already complete', () => {
    // The old code said this whenever nothing was written, for any reason.
    // It may only be said now when the fields really are all filled.
    // Anchor on the call, not the word — the word also appears in the
    // comment that explains why this guard exists.
    const at = app.indexOf("showToast('Already complete");
    expect(at).toBeGreaterThan(-1);
    const around = app.slice(at - 900, at);
    expect(around, 'the completeness claim is not guarded by a check for empty fields')
      .toMatch(/stillEmpty/);
  });

  it('says the AI half never ran when there is no key', () => {
    const at = app.indexOf("showToast('Already complete");
    const after = app.slice(at, at + 700);
    expect(after).toMatch(/!apiKey/);
    expect(after).toMatch(/Gemini key/);
  });

  it('otherwise points at the spelling, which is what the user can fix', () => {
    const at = app.indexOf("showToast('Already complete");
    expect(app.slice(at, at + 900)).toMatch(/spelling/);
  });
});

describe('the menu', () => {
  it('shows the edit hint only until something has been set', () => {
    const profile = block('_renderProfile');
    expect(profile).toMatch(/profile-sub/);
    expect(profile).toMatch(/classList\.toggle\('hidden', !!\(_profileName \|\| _profilePhoto\)\)/);
  });

  it('names the app, not the user\u2019s songs', () => {
    // "Share My Music" read as sharing your own songs — which is a real and
    // separate feature, with its own QR. Both items say "This App" now.
    expect(html).toContain('Rate This App');
    expect(html).toContain('Share This App');
    expect(html).not.toContain('Share My Music');
    expect(html).not.toContain('Rate My Music');
  });

  it('leads the share sheet with the QR, for somebody standing next to you', () => {
    const sheet = block('showShareAppSheet');
    const qrAt = sheet.indexOf('QR code');
    const linkAt = sheet.indexOf('Copy the download link');
    expect(qrAt).toBeGreaterThan(-1);
    expect(qrAt).toBeLessThan(linkAt);
  });

  it('has a way to rate and a way to share', () => {
    expect(html).toContain('id="rateAppBtn"');
    expect(html).toContain('id="shareAppBtn"');
    expect(app).toMatch(/rateAppBtn'\)\.onclick = showRateSheet/);
    expect(app).toMatch(/shareAppBtn'\)\.onclick = showShareAppSheet/);
  });

  it('warns that a star needs an account before sending anyone to GitHub', () => {
    const sheet = block('showRateSheet');
    expect(sheet).toMatch(/free GitHub account/);
    // And an option for someone who will not make one.
    expect(sheet).toMatch(/say thanks/i);
  });

  it('shares a link that needs no account', () => {
    const sheet = block('showShareAppSheet');
    expect(sheet).toMatch(/releases\/latest/);
    expect(sheet).toMatch(/no account/);
  });

  it('the app QR starts no Wi-Fi server, unlike the song QR', () => {
    const qr = block('showAppQrModal');
    expect(qr).toMatch(/generateQrCode/);
    expect(qr, 'an app link needs no file server').not.toMatch(/startShareServer/);
  });

  it('marks Clear Library as the destructive one', () => {
    expect(html).toMatch(/class="drawer-item drawer-item-danger" id="clearLibBtn"/);
    expect(css).toMatch(/\.drawer-item-danger/);
  });

  it('warns about what is actually lost, and says the files are safe', () => {
    const at = app.indexOf('Clear your library list?');
    expect(at, 'the clear-library warning was not found').toBeGreaterThan(-1);
    const msg = app.slice(at, at + 900);
    expect(msg).toMatch(/NOT deleted/);
    expect(msg).toMatch(/play counts/);
    expect(msg).toMatch(/playlists/);
    expect(msg).toMatch(/Export Backup/);
  });

  it('makes the version readable', () => {
    // It was 10px at 18% white, which is the first thing anyone is asked for
    // when something goes wrong.
    const dark = css.match(/\.drawer-footer \{ color: rgba\(255,255,255,([\d.]+)\)/);
    expect(dark, 'the dark-theme footer rule is gone').toBeTruthy();
    expect(Number(dark[1])).toBeGreaterThanOrEqual(0.5);
    const base = css.slice(css.indexOf('.drawer-footer {'), css.indexOf('.drawer-footer {') + 260);
    expect(Number(base.match(/font-size: (\d+)px/)[1])).toBeGreaterThanOrEqual(12);
  });
});
