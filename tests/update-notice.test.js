// The automatic update notice decides three things: which release to offer,
// whether the installed build is behind it, and whether the user has already
// said "later". Getting any of them wrong either nags someone who is up to
// date or stays silent when there is something to install, and neither shows
// up until it is in somebody's hands — so they are pinned down here.
//
// app.js is a single browser script with no exports, so the functions under
// test are lifted out of it by name and evaluated together, the same way the
// other suites do it: the shipped code is what runs, not a copy of it.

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

const api = new Function(`
  ${SRC.match(/var UPD_NOTES_MARKER = .*;/)[0]}
  ${SRC.match(/var UPD_NOTES_MAX = .*?;/)[0]}
  ${extract('_versionCodeFromTag')}
  ${extract('pickRelease')}
  ${extract('updSnoozeActive')}
  ${extract('_updNotes')}
  return { _versionCodeFromTag, pickRelease, updSnoozeActive, _updNotes,
           UPD_NOTES_MARKER, UPD_NOTES_MAX };
`)();

// What _promptUpdate() does with a body, copied from app.js so a change there
// that breaks what the cache feeds it shows up as a failure here.
function notesAsDialogWouldRender(body) {
  const section = String(body || '').split('## In this version')[1] || '';
  return section.split('##')[0].trim().slice(0, 400);
}

const DAY = 24 * 60 * 60 * 1000;
const apk = (tag) => ({
  name: `MyMusic-${tag}.apk`, size: 3989141,
  browser_download_url: `https://example.invalid/${tag}.apk`
});
const rel = (tag, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: false, body: '',
  assets: [apk(tag)], ...extra
});

describe('version codes', () => {
  it('matches the integer the release workflow builds', () => {
    expect(api._versionCodeFromTag('v1.9.12')).toBe(10912);
    expect(api._versionCodeFromTag('1.9.12')).toBe(10912);
    expect(api._versionCodeFromTag('v2.0.0')).toBe(20000);
  });

  it('refuses anything that is not a three-part version', () => {
    ['', 'latest', 'v1.9', 'v1.9.12-beta', 'nightly'].forEach(t => {
      expect(api._versionCodeFromTag(t)).toBeNull();
    });
  });
});

describe('choosing the release to offer', () => {
  it('finds an update when one is newer', () => {
    const r = api.pickRelease([rel('v1.9.14'), rel('v1.9.13'), rel('v1.9.12')], 10912);
    expect(r.best.rel.tag_name).toBe('v1.9.14');
    expect(r.best.code).toBeGreaterThan(r.mineCode);
    expect(r.ahead).toBe(2);
  });

  it('offers nothing when the installed build is the newest', () => {
    const r = api.pickRelease([rel('v1.9.12'), rel('v1.9.11')], 10912);
    expect(r.newest.code).toBe(10912);
    expect(r.best.code <= r.mineCode).toBe(true);
    expect(r.ahead).toBe(0);
  });

  it('is not fooled by the order GitHub returns them in', () => {
    // created_at order, which an edited or re-published release changes.
    const r = api.pickRelease([rel('v1.9.13'), rel('v1.9.15'), rel('v1.9.14')], 10912);
    expect(r.best.rel.tag_name).toBe('v1.9.15');
  });

  it('skips a newer release that has no APK, and offers the newest that has one', () => {
    const r = api.pickRelease([
      rel('v1.9.15', { assets: [] }),
      rel('v1.9.14'),
      rel('v1.9.12'),
    ], 10912);
    expect(r.newest.rel.tag_name).toBe('v1.9.15');   // it exists
    expect(r.best.rel.tag_name).toBe('v1.9.14');     // but this is installable
  });

  it('offers nothing installable when the only newer release has no APK', () => {
    const r = api.pickRelease([rel('v1.9.15', { assets: [] }), rel('v1.9.12')], 10912);
    expect(r.best.code <= r.mineCode).toBe(true);
  });

  it('ignores drafts and prereleases', () => {
    const r = api.pickRelease([
      rel('v2.0.0', { prerelease: true }),
      rel('v1.9.20', { draft: true }),
      rel('v1.9.14'),
    ], 10912);
    expect(r.best.rel.tag_name).toBe('v1.9.14');
    expect(r.ahead).toBe(1);
  });

  it('ignores a release whose tag is not a version', () => {
    const r = api.pickRelease([rel('nightly'), rel('v1.9.14')], 10912);
    expect(r.best.rel.tag_name).toBe('v1.9.14');
  });

  it('survives an empty or junk list without throwing', () => {
    expect(api.pickRelease([], 10912).best).toBeNull();
    expect(api.pickRelease(null, 10912).best).toBeNull();
    expect(api.pickRelease([null, {}, rel('v1.9.14')], 10912).best.rel.tag_name).toBe('v1.9.14');
  });

  it('only counts an asset ending in .apk', () => {
    const r = api.pickRelease([rel('v1.9.14', {
      assets: [{ name: 'MyMusic-v1.9.14.aab', size: 1, browser_download_url: 'x' }]
    }), rel('v1.9.12')], 10912);
    expect(r.best.code <= r.mineCode).toBe(true);
  });

  it('reports nothing comparable when the installed version is unknown', () => {
    const r = api.pickRelease([rel('v1.9.14')], null);
    expect(r.mineCode).toBeNull();
    expect(r.ahead).toBe(0);
  });
});

describe('"Later" means later, not never', () => {
  const now = 1_700_000_000_000;

  it('holds a dismissal for a day', () => {
    const sn = { tag: 'v1.9.14', at: now - 60_000 };
    expect(api.updSnoozeActive(sn, 'v1.9.14', now, DAY)).toBe(true);
  });

  it('lets it lapse after a day', () => {
    const sn = { tag: 'v1.9.14', at: now - DAY - 1 };
    expect(api.updSnoozeActive(sn, 'v1.9.14', now, DAY)).toBe(false);
  });

  it('does not carry a dismissal across to a different version', () => {
    const sn = { tag: 'v1.9.14', at: now };
    expect(api.updSnoozeActive(sn, 'v1.9.15', now, DAY)).toBe(false);
  });

  it('treats a missing or malformed record as not dismissed', () => {
    expect(api.updSnoozeActive(null, 'v1.9.14', now, DAY)).toBe(false);
    expect(api.updSnoozeActive({}, 'v1.9.14', now, DAY)).toBe(false);
    expect(api.updSnoozeActive({ tag: 'v1.9.14' }, 'v1.9.14', now, DAY)).toBe(false);
  });
});

describe('cached release notes survive the trip', () => {
  // The real shape: an install preamble, then the notes the dialog reads.
  const PREAMBLE = 'A local music player for Android.\n\n## Install\n\n'
    + 'Download the APK below and open it.\n'.repeat(12);
  const build = (notes) => PREAMBLE + '## In this version\n\n' + notes + '\n';

  it('keeps the notes the dialog shows, identical to the live body', () => {
    const notes = 'Something was fixed, and something else was improved.';
    const full = build(notes);
    expect(api._updNotes(full)).toContain(notes);
    expect(notesAsDialogWouldRender(api._updNotes(full)))
      .toBe(notesAsDialogWouldRender(full));
  });

  it('keeps them even when the preamble is longer than the old 1200 cap', () => {
    // The case the old blind slice got wrong: the marker pushed past the cut,
    // so the dialog found no section at all and showed nothing.
    const long = 'A local music player.\n\n## Install\n\n'
      + 'Install instructions that go on and on.\n'.repeat(60)
      + '## In this version\n\nThe thing you wanted was fixed.\n';
    expect(long.indexOf('## In this version')).toBeGreaterThan(1200);
    expect(String(long).slice(0, 1200)).not.toContain('## In this version'); // old way: lost
    expect(api._updNotes(long)).toContain('The thing you wanted was fixed.');
    expect(notesAsDialogWouldRender(api._updNotes(long)))
      .toBe(notesAsDialogWouldRender(long));
  });

  it('starts the cached body at the marker so the dialog can find it', () => {
    expect(api._updNotes(build('x')).startsWith(api.UPD_NOTES_MARKER)).toBe(true);
  });

  it('says so when notes are long enough to need shortening', () => {
    const huge = build('x'.repeat(api.UPD_NOTES_MAX + 500));
    const out = api._updNotes(huge);
    expect(out.length).toBeLessThanOrEqual(api.UPD_NOTES_MAX + 80);
    expect(out).toContain('notes shortened');
  });

  it('passes a body with no marker through rather than inventing one', () => {
    expect(api._updNotes('just some text')).toBe('just some text');
    expect(api._updNotes('')).toBe('');
    expect(api._updNotes(null)).toBe('');
  });
});

// ─── The once-a-day window ───
//
// The quiet check asks GitHub at most once a day, and that window is the one
// thing standing between "there is an update" and the user being told. It was
// keyed on time alone, which reads as "I already looked today" — but what it
// actually means is "nothing was newer than THIS build when I looked", and
// installing an update throws the build it was measured against away.
//
// The symptom was a silent app on exactly the launches that matter: someone
// who installs a release and opens the app again gets nothing until the day is
// up, while the Check for Updates button, which has no window, finds it every
// time. These pin the window to the build it was taken on.
function windowHarness() {
  const store = new Map();
  const ctx = new Function(`
    var localStorage = arguments[0];
    var _appVersion = null;
    ${SRC.match(/var UPD_CHECK_EVERY_MS\s*=.*?;/)[0]}
    ${SRC.match(/var UPD_K_CHECKED = .*;/)[0]}
    ${extract('_updRead')}
    ${extract('_updWrite')}
    ${extract('_updStamp')}
    ${extract('_updCheckedRecently')}
    return {
      stamp: _updStamp,
      fresh: _updCheckedRecently,
      setVersion: function (c) { _appVersion = c === null ? null : { versionCode: c }; },
      raw: function () { return _updRead(UPD_K_CHECKED); },
      key: UPD_K_CHECKED,
      WINDOW: UPD_CHECK_EVERY_MS
    };
  `)({
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  });
  ctx.store = store;
  return ctx;
}

describe('the once-a-day window belongs to one build', () => {
  it('is a full day long, not something shorter by accident', () => {
    expect(windowHarness().WINDOW).toBe(DAY);
  });

  it('holds for the rest of the day on the build it was taken on', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.stamp();
    expect(h.fresh()).toBe(true);
  });

  it('lapses once the day is up', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.store.set(h.key, JSON.stringify({ at: Date.now() - DAY - 1000, code: 10922 }));
    expect(h.fresh()).toBe(false);
  });

  it('is void after an update, however recently it was taken', () => {
    const h = windowHarness();
    h.setVersion(10921);
    h.stamp();                 // checked a moment ago, on the old build
    expect(h.fresh()).toBe(true);
    h.setVersion(10922);       // the update is now installed
    expect(h.fresh()).toBe(false);
  });

  it('is void on a downgrade too, not only on a newer build', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.stamp();
    h.setVersion(10921);
    expect(h.fresh()).toBe(false);
  });

  it('records which build it was taken on, not just when', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.stamp();
    const rec = h.raw();
    expect(rec.code).toBe(10922);
    expect(typeof rec.at).toBe('number');
  });

  it('treats a stamp left by an older build of the app as stale', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.store.set(h.key, JSON.stringify(Date.now()));   // the old bare-timestamp form
    expect(h.fresh()).toBe(false);
  });

  it('does not go blind forever when the clock is pushed backwards', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.store.set(h.key, JSON.stringify({ at: Date.now() + 5 * DAY, code: 10922 }));
    expect(h.fresh()).toBe(false);
  });

  it('checks when nothing has ever been recorded', () => {
    const h = windowHarness();
    h.setVersion(10922);
    expect(h.fresh()).toBe(false);
  });

  it('survives junk in storage rather than throwing on launch', () => {
    const h = windowHarness();
    h.setVersion(10922);
    for (const junk of ['not json', '[]', 'null', '{"at":"soon","code":10922}']) {
      h.store.set(h.key, junk);
      expect(h.fresh()).toBe(false);
    }
  });

  it('does not claim freshness before the installed version is known', () => {
    const h = windowHarness();
    h.setVersion(10922);
    h.stamp();
    h.setVersion(null);        // bridge has not answered yet
    expect(h.fresh()).toBe(false);
  });
});

describe('every site that records a check records the build with it', () => {
  it('leaves no bare Date.now() stamp behind in app.js', () => {
    expect(SRC).not.toMatch(/_updWrite\(\s*UPD_K_CHECKED\s*,\s*Date\.now\(\)\s*\)/);
  });

  it('writes the stamp through the one helper, from the button and the quiet check', () => {
    const calls = SRC.match(/(?<!function )_updStamp\(\)/g) || [];
    expect(calls.length).toBe(3);   // "latest", "update found", quiet check
  });

  it('reads the window through the helper, not by comparing the raw value', () => {
    expect(extract('autoCheckForUpdates')).toContain('_updCheckedRecently()');
  });
});

// ─── The nudge, and the dot that outlives it ───
//
// What the notice looks like is a product decision, but two parts of it are
// load-bearing and easy to break by accident: the nudge has to take itself
// away, and the dot on the menu button has to stay after it does. Lose the
// first and it is a strip again; lose the second and the news leaves with the
// nudge, which is the whole reason the strip used to sit there.
const CSS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'www', 'style.css'),
  'utf8'
);

describe('the nudge says it once and goes', () => {
  const nudge = () => extract('maybeShowUpdateBanner');

  it('takes itself away without being asked', () => {
    expect(nudge()).toMatch(/setTimeout\(function\(\)\s*\{\s*_updHideNudge\(n\);\s*\},\s*UPD_NUDGE_MS\)/);
  });

  it('stays long enough to read and not long enough to annoy', () => {
    const ms = Number(SRC.match(/var UPD_NUDGE_MS\s*=\s*(\d+)/)[1]);
    expect(ms).toBeGreaterThanOrEqual(3000);
    expect(ms).toBeLessThanOrEqual(6000);
  });

  it('opens the update dialog when tapped, and only then', () => {
    const fn = nudge();
    expect(fn).toMatch(/n\.onclick = open/);
    expect(fn).toMatch(/_promptUpdate\(/);
    // Nothing may start a download on its own; the dialog's own button does.
    expect(fn).not.toMatch(/downloadApk|startDownload/);
  });

  it('cancels the fade when it is tapped, so it cannot vanish mid-press', () => {
    expect(nudge()).toMatch(/clearTimeout\(hide\)/);
  });

  it('can be reached from a keyboard as well as a thumb', () => {
    const fn = nudge();
    expect(fn).toMatch(/tabindex/);
    expect(fn).toMatch(/onkeydown/);
  });

  it('does not put a second one up over the first', () => {
    expect(nudge()).toMatch(/getElementById\('updNudge'\)/);
  });

  it('still honours a "Later" left by an earlier build', () => {
    expect(nudge()).toMatch(/_updSnoozedFor\(info\.tag\)/);
  });

  it('escapes the version it prints rather than trusting the tag', () => {
    expect(nudge()).toMatch(/escHtml\(info\.tag\)/);
  });

  it('no longer builds the wide bottom strip', () => {
    expect(nudge()).not.toMatch(/battery-banner/);
  });
});

describe('the dot on the menu button carries the news', () => {
  it('goes up and comes down with the drawer row', () => {
    const fn = extract('_updMarkDrawer');
    expect(fn).toMatch(/_updMarkMenu\(!!info\)/);
  });

  it('is set before the drawer row is given up on', () => {
    // The drawer's row can be absent; the menu button is always there, and the
    // dot is the part that has to be right.
    const fn = extract('_updMarkDrawer');
    expect(fn.indexOf('_updMarkMenu')).toBeLessThan(fn.indexOf('if (!btn || !label) return;'));
  });

  it('marks the real menu button', () => {
    expect(extract('_updMarkMenu')).toMatch(/getElementById\('menuBtn'\)/);
  });

  it('is drawn, and is a dot rather than a word', () => {
    expect(CSS).toMatch(/#menuBtn\.has-update::after/);
    const dot = CSS.slice(CSS.indexOf('#menuBtn.has-update::after'));
    expect(dot.slice(0, dot.indexOf('\n}'))).toMatch(/border-radius: 50%/);
  });

  it('is still shown while the nudge is gone, because nothing removes it', () => {
    expect(extract('_updHideNudge')).not.toMatch(/has-update|_updMarkMenu/);
  });
});

describe('the nudge holds still for reduced motion', () => {
  it('has a block of its own that turns the animation off', () => {
    const blocks = CSS.split('prefers-reduced-motion').slice(1);
    const mine = blocks.filter((b) => b.slice(0, b.indexOf('\n}')).includes('.upd-nudge'));
    expect(mine.length).toBe(1);
    expect(mine[0]).toMatch(/animation: none/);
  });
});

// ─── One update, not two ───
//
// A launch shows the remembered answer first so the app works offline, then
// asks GitHub. If the remembered answer has been overtaken, the notice that is
// already on screen names the old version and holds it in its own closure —
// so tapping it installs that one, and you update a second time to come
// current. "One is already up" is the wrong reason to leave it alone.
describe('the notice catches up to the newest release', () => {
  const nudge = () => extract('maybeShowUpdateBanner');

  it('replaces a notice that names a version other than the one on offer', () => {
    const fn = nudge();
    expect(fn).toMatch(/getAttribute\('data-tag'\) === info\.tag/);
    expect(fn).toMatch(/up\.remove\(\)/);
  });

  it('records which version each notice is for', () => {
    expect(nudge()).toMatch(/setAttribute\('data-tag', info\.tag\)/);
  });

  it('does not rebuild one that is already correct', () => {
    // The early return has to survive, or the notice is torn down and put back
    // on every pass and the five seconds never run out.
    const fn = nudge();
    const at = fn.indexOf("getAttribute('data-tag') === info.tag");
    expect(fn.slice(at, at + 90)).toMatch(/return;/);
  });

  it('takes the notice down when the live answer offers nothing', () => {
    const fn = extract('_updApply');
    expect(fn).toMatch(/_updHideNudge\(document\.getElementById\('updNudge'\)\)/);
    // Only in the "nothing to offer" branch, not after one has just gone up.
    expect(fn.indexOf('_updHideNudge')).toBeLessThan(fn.indexOf('_updAvailable = info'));
  });

  it('survives being handed nothing', () => {
    expect(extract('_updHideNudge')).toMatch(/if \(!n \|\|/);
  });
});
