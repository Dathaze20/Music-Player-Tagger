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
      expect(sheet).toMatch(new RegExp(`resetRingtoneKind\\('${k}'\\)`));
    }
  });

  it('falls through to the picker only when nothing was remembered', () => {
    const fn = jsFn(APP, 'resetRingtoneKind');
    expect(fn.indexOf('res.restored')).toBeLessThan(fn.indexOf('pickRingtone'));
  });

  it('does not claim to have done something when it has not', () => {
    const fn = jsFn(APP, 'resetRingtoneKind');
    // every success toast is inside a branch that checked a result first
    expect(fn).toMatch(/if \(res && res\.restored\)/);
    expect(fn).toMatch(/r && r\.picked/);
  });

  it('says so when the permission switch is off, both times it can be', () => {
    const fn = jsFn(APP, 'resetRingtoneKind');
    expect((fn.match(/needsPermission/g) || []).length).toBe(2);
  });

  it('copes with an older build of the app that has no picker', () => {
    expect(jsFn(APP, 'resetRingtoneKind')).toMatch(/if \(!NativeBridge\.pickRingtone\)/);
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
