// The opening.
//
// On a large library the first paint can only show what fits in localStorage —
// about two thousand songs — and IndexedDB corrects it a moment later, so the
// counts visibly climb from 2,000 to 15,504. That reads as the app losing the
// library and finding it again.
//
// Two earlier releases tried holding the first paint until the full library was
// in. Both were reverted, because the right counts cost about a second of EMPTY
// screen and an app that shows nothing for a second looks broken. The fix is
// not to stop holding; it is to fill the second being held.
//
// Everything below guards the three rules that keep the cure from becoming the
// disease: only hold when there is something cached to wait for, never hold so
// briefly that it flickers, and never hold so long that a failure downstream
// can strand the launch.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP    = readFileSync(join(root, 'www', 'app.js'), 'utf8');
const HTML   = readFileSync(join(root, 'www', 'index.html'), 'utf8');
const STYLES = readFileSync(join(root, 'android', 'app', 'src', 'main', 'res',
  'values', 'styles.xml'), 'utf8');
const COLORS = readFileSync(join(root, 'android', 'app', 'src', 'main', 'res',
  'values', 'colors.xml'), 'utf8');

function jsFn(name) {
  const start = APP.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no ${name}() any more`);
  let depth = 0;
  for (let i = APP.indexOf('{', start); i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) return APP.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

describe('it is on screen from the very first frame', () => {
  it('is in the page itself, not built by script', () => {
    // Anything created by app.js arrives after the first paint, which is the
    // one frame where the wrong counts would otherwise be visible.
    expect(HTML).toMatch(/<div id="intro">/);
    expect(HTML).toMatch(/class="intro-icon"[^>]*src="icon-512\.png"/);
    expect(HTML).toMatch(/id="introBar"/);
    expect(HTML.indexOf('<div id="intro">')).toBeLessThan(HTML.indexOf('<div class="app" id="app">'));
  });

  it('carries its own styles inline, ahead of the stylesheet', () => {
    const head = HTML.slice(0, HTML.indexOf('</head>'));
    expect(head).toMatch(/#intro \{[\s\S]*position: fixed/);
    expect(head).toMatch(/background: #1a1f2e/);
  });

  it('sits over everything', () => {
    expect(HTML).toMatch(/#intro \{[^}]*z-index: 9000/);
  });

  it('has an animation rather than being a frozen picture', () => {
    expect(HTML).toMatch(/@keyframes introRise/);
    expect(HTML).toMatch(/@keyframes introBreathe/);
    expect(HTML).toMatch(/animation: introRise/);
  });

  it('stops moving for anyone who asked it to', () => {
    expect(HTML).toMatch(/prefers-reduced-motion: reduce[\s\S]{0,220}animation: none/);
  });
});

describe('it only holds when there is something to wait for', () => {
  const begin = APP.slice(APP.indexOf('function introBegin('),
                          APP.indexOf('// ─── First paint ───'));

  it('waits only when a library is already cached', () => {
    expect(begin).toMatch(/muzio_library_count/);
    expect(begin).toMatch(/if \(!\(expected > 0\)\) \{ introSkip\(\); return; \}/);
  });

  it('arms the ceiling as it starts', () => {
    expect(begin).toMatch(/setTimeout\(function\(\) \{ _introTimer = null; introDone\(\); \}, INTRO_MAX_MS\)/);
  });

  it('a first run is let straight through with no fade', () => {
    const skip = jsFn('introSkip');
    expect(skip).toMatch(/removeChild\(_introEl\)/);
    expect(skip).not.toMatch(/intro-going/);     // no transition to sit through
  });
});

describe('it lets go, on every path', () => {
  it('when the library is whole', () => {
    const after = APP.slice(APP.indexOf('scheduleStartupRender(); // the library is whole'));
    expect(after.slice(0, 400)).toMatch(/introDone\(\);/);
  });

  it('when IndexedDB fails outright', () => {
    const c = APP.slice(APP.indexOf('}).catch(function() {\n  _idbLoading = false;'));
    expect(c.slice(0, 500)).toMatch(/introDone\(\);/);
  });

  it('when IndexedDB simply never answers', () => {
    const net = APP.slice(APP.indexOf('  if (!_idbLoading) return;'));
    expect(net.slice(0, 200)).toMatch(/introDone\(\);/);
  });

  it('and cannot be asked to let go twice', () => {
    const done = jsFn('introDone');
    expect(done).toMatch(/if \(_introOver \|\| !_introEl\) return;/);
    expect(done).toMatch(/_introOver = true;/);
  });

  it('takes itself out of the page so it cannot swallow a tap', () => {
    expect(jsFn('introDone')).toMatch(/removeChild\(_introEl\)/);
  });
});

describe('the floor and the ceiling', () => {
  it('is long enough to be an intro and short enough to be an opening', () => {
    expect(APP).toMatch(/var INTRO_MIN_MS = (\d+);/);
    expect(APP).toMatch(/var INTRO_MAX_MS = (\d+);/);
    const min = Number(APP.match(/var INTRO_MIN_MS = (\d+);/)[1]);
    const max = Number(APP.match(/var INTRO_MAX_MS = (\d+);/)[1]);
    expect(min).toBeGreaterThanOrEqual(400);
    expect(min).toBeLessThanOrEqual(1200);
    expect(max).toBeGreaterThan(min);
    expect(max).toBeLessThanOrEqual(6000);
  });

  it('serves out the floor before fading', () => {
    expect(jsFn('introDone')).toMatch(/INTRO_MIN_MS - \(Date\.now\(\) - _introFrom\)/);
  });

  it('waits for the corrected counts to be painted first', () => {
    // One frame schedules the render; the second is the frame it lands in.
    // Fading onto a half-drawn list would show the flicker this prevents.
    const done = jsFn('introDone');
    expect(done).toMatch(/requestAnimationFrame\(function\(\) \{ requestAnimationFrame\(/);
  });
});

describe('the bar means something', () => {
  it('moves on the steps the opening is actually waiting for', () => {
    expect(APP).toMatch(/introStep\(0\.08\)/);   // begun
    expect(APP).toMatch(/introStep\(0\.4\)/);    // edits in
    expect(jsFn('introDone')).toMatch(/introStep\(1\)/);
  });

  it('is clamped, so a bad number cannot draw outside the track', () => {
    expect(jsFn('introStep')).toMatch(/Math\.max\(0, Math\.min\(1, frac\)\)/);
  });
});

describe('the handover from Android is not meant to be visible', () => {
  it('the splash uses the app background, not the system default', () => {
    expect(COLORS).toMatch(/name="splashBackground">#1a1f2e</);
    expect(STYLES).toMatch(/windowSplashScreenBackground">@color\/splashBackground/);
    expect(STYLES).not.toMatch(/@drawable\/splash/);
  });

  it('and the page opens on that same colour', () => {
    expect(HTML).toMatch(/#intro \{[^}]*background: #1a1f2e/);
  });
});
