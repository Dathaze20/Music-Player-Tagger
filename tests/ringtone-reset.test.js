// Putting a ringtone back.
//
// Setting one is a single tap, and in the trimmer the "whole song" button sits
// right next to save — so it gets done by accident. Before this there was no
// way back out from inside the app at all.
//
// The hard part is that Android has no public API for "the ringtone this
// phone shipped with". RingtoneManager can tell you what is set now and set a
// new one; there is nothing to ask for the factory sound. So the only honest
// undo is to write down what was there before changing it, and where nothing
// was written down, hand over to Android's own picker rather than guess.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP    = readFileSync(join(root, 'www', 'app.js'), 'utf8');
const BRIDGE = readFileSync(join(root, 'www', 'native-bridge.js'), 'utf8');
const HTML   = readFileSync(join(root, 'www', 'index.html'), 'utf8');
const JAVA   = readFileSync(join(root, 'android', 'app', 'src', 'main', 'java',
  'io', 'github', 'dathaze20', 'mymusic', 'MediaStorePlugin.java'), 'utf8');

function jsFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`no ${name}() any more`);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

function javaMethod(name) {
  const start = JAVA.indexOf(`public void ${name}(`);
  if (start < 0) throw new Error(`the plugin no longer has ${name}()`);
  let depth = 0;
  for (let i = JAVA.indexOf('{', start); i < JAVA.length; i++) {
    if (JAVA[i] === '{') depth++;
    else if (JAVA[i] === '}' && --depth === 0) return JAVA.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

describe('what was there before is written down', () => {
  it('remembers only the first change, so the undo reaches the original', () => {
    // Set song A, then song B, then ask for it back: the answer has to be
    // what was there before My Music touched anything, not song A.
    const fn = JAVA.slice(JAVA.indexOf('private void rememberRingtone'));
    expect(fn).toMatch(/if \(prefs\.contains\(key\)\) return;/);
  });

  it('writes it before each of the two ways a ringtone gets set', () => {
    expect(javaMethod('saveRingtoneClip')).toMatch(/rememberRingtone\(ctx, type\);/);
    expect(javaMethod('setAsRingtone')).toMatch(/rememberRingtone\(ctx, type\);/);
    // and in each case before the change, not after it
    for (const m of ['saveRingtoneClip', 'setAsRingtone']) {
      const body = javaMethod(m);
      expect(body.indexOf('rememberRingtone(ctx, type)'))
        .toBeLessThan(body.indexOf('setActualDefaultRingtoneUri'));
    }
  });

  it('keeps a separate note per kind', () => {
    // Resetting the alarm must not hand back the ringtone.
    expect(JAVA).toMatch(/prevRingtoneKey\(int type\)[\s\S]{0,120}"prev_ringtone_" \+ type/);
  });

  it('records silence as silence rather than as nothing', () => {
    // getActualDefaultRingtoneUri returns null for Silent. Stored as null it
    // would be indistinguishable from "never written", and the undo would do
    // nothing for someone whose phone was silent to begin with.
    const fn = JAVA.slice(JAVA.indexOf('private void rememberRingtone'));
    expect(fn).toMatch(/now == null \? "" : now\.toString\(\)/);
  });

  it('cannot break setting a ringtone if the note fails to write', () => {
    const fn = JAVA.slice(JAVA.indexOf('private void rememberRingtone'),
                          JAVA.indexOf('private static int ringtoneType'));
    expect(fn).toMatch(/catch \(Exception ignored\) \{\}/);
  });
});

describe('giving it back', () => {
  const reset = () => javaMethod('resetRingtone');

  it('says plainly when there is nothing to give back', () => {
    expect(reset()).toMatch(/if \(!prefs\.contains\(key\)\)[\s\S]{0,160}restored", false/);
  });

  it('restores silence when silence is what was there', () => {
    expect(reset()).toMatch(/prev\.isEmpty\(\)\) \? null : Uri\.parse\(prev\)/);
  });

  it('forgets the note once it has been used', () => {
    // Otherwise the same old ringtone would be handed back for ever, and a
    // song set afterwards could never be undone.
    expect(reset()).toMatch(/prefs\.edit\(\)\.remove\(key\)\.apply\(\)/);
    expect(reset().indexOf('setActualDefaultRingtoneUri'))
      .toBeLessThan(reset().indexOf('.remove(key)'));
  });

  it('checks the system-settings permission before trying', () => {
    expect(reset()).toMatch(/Settings\.System\.canWrite\(ctx\)/);
    expect(reset()).toMatch(/needsPermission", true/);
  });
});

describe('the fallback is Android, not a guess', () => {
  const pick = () => javaMethod('pickRingtone');

  it('opens the system picker with Default and Silent on it', () => {
    expect(pick()).toMatch(/ACTION_RINGTONE_PICKER/);
    expect(pick()).toMatch(/EXTRA_RINGTONE_SHOW_DEFAULT, true/);
    expect(pick()).toMatch(/EXTRA_RINGTONE_SHOW_SILENT, true/);
  });

  it('shows the picker what is set now, so it opens on it', () => {
    expect(pick()).toMatch(/EXTRA_RINGTONE_EXISTING_URI/);
  });

  it('keeps the call alive across the activity, or the page never hears back', () => {
    expect(pick()).toMatch(/call\.setKeepAlive\(true\)/);
    expect(pick()).toMatch(/savedRingtonePickCall = call/);
  });

  it('does not strand the saved call when the intent will not start', () => {
    expect(pick()).toMatch(/catch \(Exception e\) \{[\s\S]{0,120}savedRingtonePickCall = null/);
  });

  it('has a result branch that clears the saved call before anything else', () => {
    const branch = JAVA.slice(JAVA.indexOf('if (requestCode == RINGTONE_PICK_REQUEST_CODE)'));
    const end = branch.indexOf('if (requestCode == WRITE_ACCESS_REQUEST_CODE)');
    const body = branch.slice(0, end);
    expect(body).toMatch(/savedRingtonePickCall = null;/);
    expect(body.indexOf('savedRingtonePickCall = null'))
      .toBeLessThan(body.indexOf('call.setKeepAlive(false)'));
  });

  it('treats a cancel as a cancel rather than an error', () => {
    const branch = JAVA.slice(JAVA.indexOf('if (requestCode == RINGTONE_PICK_REQUEST_CODE)'));
    expect(branch.slice(0, 1200)).toMatch(/resultCode != Activity\.RESULT_OK[\s\S]{0,120}picked", false/);
  });

  it('treats the Silent row as a choice, not a failed pick', () => {
    const branch = JAVA.slice(JAVA.indexOf('if (requestCode == RINGTONE_PICK_REQUEST_CODE)'));
    expect(branch.slice(0, 1600)).toMatch(/silent", picked == null/);
  });

  it('writes down what was there before applying the pick', () => {
    const branch = JAVA.slice(JAVA.indexOf('if (requestCode == RINGTONE_PICK_REQUEST_CODE)'),
                              JAVA.indexOf('if (requestCode == WRITE_ACCESS_REQUEST_CODE)'));
    expect(branch.indexOf('rememberRingtone(getContext(), type)'))
      .toBeLessThan(branch.indexOf('setActualDefaultRingtoneUri'));
  });

  it('uses a request code no other flow uses', () => {
    const codes = [...JAVA.matchAll(/REQUEST_CODE\s*=\s*(\d+)/g)].map(m => m[1]);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('reaching it', () => {
  it('is a row in the drawer', () => {
    expect(HTML).toMatch(/id="ringtoneResetBtn"/);
    expect(APP).toMatch(/_ringtoneResetBtn\.onclick/);
  });

  it('closes the drawer on the way to the sheet', () => {
    expect(APP).toMatch(/_ringtoneResetBtn\.onclick = function\(\) \{[\s\S]{0,120}toggleDrawer\(false\)/);
  });

  it('is hidden in a browser tab, where ringtones mean nothing', () => {
    expect(jsFn(APP, 'updateDrawerForPlatform')).toMatch(/ringtoneResetBtn[\s\S]{0,80}!isNat/);
  });

  it('offers all three kinds', () => {
    const sheet = jsFn(APP, 'openRingtoneResetSheet');
    for (const k of ['ringtone', 'notification', 'alarm']) {
      expect(sheet).toMatch(new RegExp(`openRingtoneKindSheet\\('${k}'\\)`));
    }
  });

  it('gives each kind all three ways out', () => {
    const sheet = jsFn(APP, 'openRingtoneKindSheet');
    expect(sheet).toMatch(/resetRingtoneKind\(kind\)/);     // put back what I had
    expect(sheet).toMatch(/pickRingtoneKind\(kind\)/);      // choose another
    expect(sheet).toMatch(/silenceRingtoneKind\(kind\)/);   // no sound at all
  });

  it('can silence a sound outright, which no picker detour is needed for', () => {
    // "No ringtone" was reachable only by finding Silent inside Android's
    // picker, which is not a way out that anyone finds.
    expect(jsFn(APP, 'silenceRingtoneKind')).toMatch(/NativeBridge\.setRingtoneSilent\(kind\)/);
    const java = javaMethod('setRingtoneSilent');
    expect(java).toMatch(/setActualDefaultRingtoneUri\(ctx, type, null\)/);
    // and silence is still undoable, so it writes the note first
    expect(java.indexOf('rememberRingtone')).toBeLessThan(java.indexOf('setActualDefaultRingtoneUri'));
  });

  it('falls through to the picker only when nothing was remembered', () => {
    const fn = jsFn(APP, 'resetRingtoneKind');
    expect(fn.indexOf('res.restored')).toBeLessThan(fn.indexOf('pickRingtone'));
  });

  it('does not claim to have done something when it has not', () => {
    expect(jsFn(APP, 'resetRingtoneKind')).toMatch(/if \(res && res\.restored\)/);
    expect(jsFn(APP, 'pickRingtoneKind')).toMatch(/if \(r && r\.picked\)/);
  });

  it('says so when the permission switch is off, on every path that can hit it', () => {
    for (const f of ['resetRingtoneKind', 'pickRingtoneKind', 'silenceRingtoneKind']) {
      expect(jsFn(APP, f)).toMatch(/needsPermission.*_ringtonePermissionToast\(\)/);
    }
  });

  it('copes with an older build of the app that lacks the newer methods', () => {
    expect(jsFn(APP, 'pickRingtoneKind')).toMatch(/!NativeBridge\.pickRingtone/);
    expect(jsFn(APP, 'silenceRingtoneKind')).toMatch(/!NativeBridge\.setRingtoneSilent/);
    expect(jsFn(APP, 'resetRingtoneKind')).toMatch(/!NativeBridge\.resetRingtone/);
  });

  it('is exposed by the bridge under both names', () => {
    expect(BRIDGE).toMatch(/resetRingtone: resetRingtone/);
    expect(BRIDGE).toMatch(/pickRingtone: pickRingtone/);
    expect(BRIDGE).toMatch(/plugin\.resetRingtone\(\{ type: type \}\)/);
    expect(BRIDGE).toMatch(/plugin\.pickRingtone\(\{ type: type \}\)/);
  });

  it('rejects rather than throwing when the plugin predates the method', () => {
    for (const m of ['resetRingtone', 'pickRingtone']) {
      expect(jsFn(BRIDGE, m)).toMatch(new RegExp(`Promise\\.reject\\(new Error\\('${m} not available'\\)\\)`));
    }
  });
});

describe('seeing which song is in use', () => {
  it('asks Android rather than trusting a note of its own', () => {
    // A ringtone can be changed in Android's own settings. A note kept here
    // would go stale and then claim a song that is no longer playing.
    const java = javaMethod('getRingtoneStatus');
    expect(java).toMatch(/getActualDefaultRingtoneUri/);
    expect(java).toMatch(/weSet\.equals\(nowStr\)/);
  });

  it('forgets the note the moment it stops being true', () => {
    const java = javaMethod('getRingtoneStatus');
    expect(java).toMatch(/else \{\s*forgetRingtoneSet/);
  });

  it('answers for all three sounds in one call', () => {
    const java = javaMethod('getRingtoneStatus');
    for (const n of ['ringtone', 'notification', 'alarm']) {
      expect(java).toMatch(new RegExp(`"${n}"`));
    }
  });

  it('tracks the song a clip came from, not just the clip', () => {
    // The trimmer writes its own file, so the ringtone's URI is never the
    // song's. Comparing them directly would always say no.
    expect(JAVA).toMatch(/noteRingtoneSet\(ctx, type, item, call\.getString\("sourceUri", ""\)\)/);
    expect(APP).toMatch(/saveRingtoneClip\(rtToBase64\(wav\), name, kind,[\s\S]{0,60}song\.contentUri/);
  });

  it('marks the row in the menu, for each of the three', () => {
    const menu = jsFn(APP, 'openNowPlayingMenu');
    for (const k of ['ringtone', 'notification', 'alarm']) {
      expect(menu).toMatch(new RegExp(`songIsRingtone\\(menuSong, '${k}'\\)`));
    }
    expect(menu).toMatch(/in use/);
  });

  it('refreshes when the menu opens and when the app comes back', () => {
    expect(jsFn(APP, 'openNowPlayingMenu')).toMatch(/refreshRingtoneStatus\(\)/);
    const resume = APP.slice(APP.indexOf("document.addEventListener('resume'"));
    expect(resume.slice(0, 400)).toMatch(/refreshRingtoneStatus\(\)/);
  });

  it('says no for a song with no file behind it', () => {
    expect(jsFn(APP, 'songIsRingtone')).toMatch(/if \(!song \|\| !song\.contentUri\) return false;/);
  });

  it('does not mark every song when nothing is set', () => {
    // An empty status against an empty contentUri must not read as a match.
    const fn = new Function(`
      var _ringtoneStatus = { ringtone: '', notification: '', alarm: '' };
      ${jsFn(APP, 'songIsRingtone')}
      return songIsRingtone;
    `)();
    expect(fn({ contentUri: '' }, 'ringtone')).toBe(false);
    expect(fn({ contentUri: 'content://x/1' }, 'ringtone')).toBe(false);
    expect(fn({}, 'ringtone')).toBe(false);
    expect(fn(null, 'ringtone')).toBe(false);
  });

  it('marks exactly the song that is set', () => {
    const fn = new Function(`
      var _ringtoneStatus = { ringtone: 'content://x/7', notification: '', alarm: '' };
      ${jsFn(APP, 'songIsRingtone')}
      return songIsRingtone;
    `)();
    expect(fn({ contentUri: 'content://x/7' }, 'ringtone')).toBe(true);
    expect(fn({ contentUri: 'content://x/8' }, 'ringtone')).toBe(false);
    expect(fn({ contentUri: 'content://x/7' }, 'alarm')).toBe(false);
  });
});

describe('the mark is there the first time, not the second', () => {
  // The first version asked Android for the status and built the menu in the
  // same breath. The answer always arrived after the menu was already on
  // screen, so setting a ringtone and looking straight away showed nothing —
  // which reads exactly like the feature not working.
  it('records the answer at the one moment it is known for free', () => {
    expect(APP).toMatch(/function noteRingtoneLocally/);
    // at every place a ringtone is actually set
    const trimmer = jsFn(APP, 'openRingtoneTrimmer');
    expect(trimmer).toMatch(/noteRingtoneLocally\(song, kind\)/);
    expect(jsFn(APP, 'setSongAs')).toMatch(/noteRingtoneLocally\(song, kind\)/);
    expect(jsFn(APP, 'retryPendingRingtone')).toMatch(/noteRingtoneLocally\(p\.song, p\.kind\)/);
  });

  it('clears it again at every place a ringtone is taken away', () => {
    expect(jsFn(APP, 'resetRingtoneKind')).toMatch(/_ringtoneStatus\[kind\] = ''/);
    expect(jsFn(APP, 'silenceRingtoneKind')).toMatch(/_ringtoneStatus\[kind\] = ''/);
    expect(jsFn(APP, 'pickRingtoneKind')).toMatch(/_ringtoneStatus\[kind\] = ''/);
  });

  it('is read once at startup, so the first menu of a session knows', () => {
    expect(APP).toMatch(/setTimeout\(refreshRingtoneStatus/);
  });

  it('redraws an open menu when a late answer disagrees', () => {
    const fn = jsFn(APP, 'refreshRingtoneStatus');
    expect(fn).toMatch(/var changed =/);
    expect(fn).toMatch(/if \(changed && _bsIsNowPlayingMenu\(\)\) openNowPlayingMenu\(\)/);
  });

  it('only redraws when something actually changed, or it would loop', () => {
    // openNowPlayingMenu asks for a refresh, so an unconditional redraw
    // would ask again, redraw again, for ever.
    const fn = jsFn(APP, 'refreshRingtoneStatus');
    expect(fn.indexOf('_ringtoneStatus = st')).toBeLessThan(fn.indexOf('if (changed'));
  });

  it('does not redraw somebody else\'s sheet into the menu', () => {
    // The bottom sheet is shared by half the app — the playlist picker, the
    // sleep timer, the boost levels.
    const fn = jsFn(APP, '_bsIsNowPlayingMenu');
    expect(fn).toMatch(/#bsHeader \.bs-name/);
    expect(fn).toMatch(/classList\.contains\('hidden'\)/);
  });

  it('notes nothing for a kind that is not one of the three', () => {
    const fn = new Function(`
      var RINGTONE_KINDS = { ringtone: 'ringtone', notification: 'notification sound', alarm: 'alarm sound' };
      var _ringtoneStatus = { ringtone: '', notification: '', alarm: '' };
      ${jsFn(APP, 'noteRingtoneLocally')}
      return function (song, kind) { noteRingtoneLocally(song, kind); return _ringtoneStatus; };
    `)();
    expect(fn({ contentUri: 'content://x/1' }, 'nonsense').ringtone).toBe('');
    expect(fn(null, 'ringtone').ringtone).toBe('');
    expect(fn({ contentUri: 'content://x/1' }, 'ringtone').ringtone).toBe('content://x/1');
  });
});

describe('the way out is where the way in was', () => {
  // Being told the undo is three taps away in another menu is the same as
  // not having one. The trim sheet is where a ringtone gets set, so it is
  // where it gets unset.
  const trimmer = () => jsFn(APP, 'openRingtoneTrimmer');

  it('offers Remove only when this song is the one in use', () => {
    expect(trimmer()).toMatch(/songIsRingtone\(song, kind\)[\s\S]{0,200}rtRemove/);
    // a plain ternary with an empty alternative: no button otherwise
    expect(trimmer()).toMatch(/\? '<button[^']*rtRemove[\s\S]{0,160}: ''/);
  });

  it('words it for the kind, not always "ringtone"', () => {
    expect(trimmer()).toMatch(/Remove as ' \+ escHtml\(what\)/);
  });

  it('escapes that word, like every other one on the card', () => {
    const m = trimmer().match(/Remove as ' \+ ([a-zA-Z(]+)/);
    expect(m[1]).toMatch(/escHtml/);
  });

  it('puts back what was there rather than silencing', () => {
    // "Remove" means stop using this song, not kill the ringtone. Where
    // there is nothing to put back, resetRingtoneKind opens Android's picker.
    expect(trimmer()).toMatch(/rtRemove[\s\S]{0,600}resetRingtoneKind\(kind\)/);
  });

  it('closes the trimmer before acting, so the sheet is not left behind it', () => {
    const i = trimmer().indexOf("removeBtn.onclick");
    const body = trimmer().slice(i, i + 600);
    expect(body.indexOf('close()')).toBeLessThan(body.indexOf('resetRingtoneKind'));
  });

  it('does not bind the handler when the button is absent', () => {
    expect(trimmer()).toMatch(/if \(removeBtn\) removeBtn\.onclick/);
  });

  it('is styled apart from the main pair, so it cannot be hit while reaching for Save', () => {
    const css = readFileSync(join(root, 'www', 'style.css'), 'utf8');
    expect(css).toMatch(/\.rt-remove \{[^}]*width: 100%/);
    expect(css).toMatch(/\.rt-remove \{[^}]*margin-top/);
    // quiet, not alarming: it is an undo, not a delete
    expect(css).toMatch(/\.rt-remove \{[^}]*background: transparent/);
  });
});
