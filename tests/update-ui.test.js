// The update used to hold the phone hostage while an APK came down: the
// dialog said "Keep this open until it finishes", and tap-to-dismiss was
// switched off so you could not leave even by accident. For a 20 MB file on
// a slow connection that is a minute of standing still, unable to play the
// music the app is for.
//
// Nothing about the download needed the dialog — it runs on a native thread
// and finishes whether anything is on screen or not. So the dialog closes and
// a banner carries the progress, the same shape as the "update available"
// nudge. The download engine itself is untouched: it is already the same code
// the other apps run.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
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

const prompt = block('_promptUpdate');

describe('a download no longer holds the screen', () => {
  it('does not tell the user to stand still', () => {
    expect(prompt).not.toMatch(/Keep this open until it finishes/);
    expect(prompt).toMatch(/keeps downloading/);
  });

  it('a tap on the backdrop hides instead of being ignored', () => {
    // It used to be `overlay.onclick = null` so a stray tap could not cancel.
    expect(prompt).not.toMatch(/overlay\.onclick = null/);
    expect(prompt).toMatch(/overlay\.onclick = hideButKeepDownloading/);
  });

  it('offers a way out that does not stop the download', () => {
    expect(prompt).toMatch(/Keep using the app/);
    expect(prompt).toMatch(/hideButKeepDownloading/);
  });

  it('replaces the Download button rather than leaving it tappable', () => {
    // Two taps would start a second download over the first.
    const at = prompt.indexOf('buttons.innerHTML');
    expect(at).toBeGreaterThan(-1);
    expect(prompt.slice(at, at + 220)).toMatch(/updHide/);
  });

  it('feeds the banner on every progress tick, not just the card', () => {
    expect(prompt).toMatch(/_updShowDownloadBanner\(pct/);
  });

  it('says so by toast when it fails after the dialog was closed', () => {
    expect(prompt).toMatch(/!card\.parentNode/);
    expect(prompt).toMatch(/Update failed — /);
  });

  it('offers Retry when it fails with the dialog still open', () => {
    expect(prompt).toMatch(/updRetry/);
    expect(prompt).toMatch(/onclick = startDownload/);
  });

  it('clears the banner on both success and failure', () => {
    expect(prompt).toMatch(/_updFinishDownloadBanner\(/);
    expect(prompt).toMatch(/_updFailDownloadBanner\(\)/);
  });
});

describe('the download banner', () => {
  const show = block('_updShowDownloadBanner');

  it('reuses the nudge’s look, so it reads as the same conversation', () => {
    expect(show).toMatch(/upd-nudge upd-dl/);
    expect(css).toMatch(/\.upd-dl\b/);
  });

  it('sits below the tabs rather than over the song counts', () => {
    // The nudge may overlap them — it goes on its own. This one is up for as
    // long as the download takes.
    expect(show).toMatch(/querySelector\('\.tabs'\)/);
    expect(show).toMatch(/getBoundingClientRect\(\)\.bottom/);
  });

  it('does not spin its arrow the way the refresh icon does', () => {
    expect(css).toMatch(/\.upd-dl \.upd-nudge-icon \{ animation: none; \}/);
  });

  it('also puts the percentage on the menu row', () => {
    expect(show).toMatch(/checkUpdateLabel/);
    expect(show).toMatch(/Downloading/);
  });

  it('puts the menu row back when it is over', () => {
    for (const fn of ['_updFinishDownloadBanner', '_updFailDownloadBanner']) {
      expect(block(fn), fn + ' leaves the menu row saying "Downloading…"')
        .toMatch(/Check for Updates/);
    }
  });
});

describe('what was deliberately NOT changed', () => {
  it('still asks for 30 releases, not just the latest', () => {
    // That is what powers "3 releases newer than yours", and the fallback to
    // an older release when the newest has no APK attached yet.
    expect(app).toMatch(/per_page=' \+ \(perPage \|\| 30\)/);
    expect(app).toMatch(/releases newer than yours/);
  });
});
