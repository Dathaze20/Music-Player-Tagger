// Saying which song a sound is actually using.
//
// This took four releases to get right on a real phone, so the tests are
// written against the two things that were wrong rather than against the
// feature in the abstract.
//
// 1. The plugin recorded the URI it HANDED to Android and later compared that
//    string against the URI Android HANDED BACK. Those are not the same
//    string. A trimmed clip is inserted on VOLUME_EXTERNAL_PRIMARY, so we pass
//      content://media/external_primary/audio/media/123
//    while setActualDefaultRingtoneUri stores it through maybeAddUserId and a
//    device can report
//      content://0@media/external_primary/audio/media/123
//    or the same row spelled .../external/... . The comparison said "not
//    ours", the note was dropped as stale on the very next read, and the mark
//    never appeared. The fix records Android's own answer.
//
// 2. app.js replaced the whole status object with whatever came back, so one
//    empty or failed answer wiped a mark that was true. And the Now Playing
//    menu asks for a refresh as it opens — which is the only route to the
//    trimmer. So the correct note written a moment earlier was always erased
//    on the way to the screen that needed it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP   = readFileSync(join(root, 'www', 'app.js'), 'utf8');
const CSS   = readFileSync(join(root, 'www', 'style.css'), 'utf8');
const JAVA  = readFileSync(join(root, 'android', 'app', 'src', 'main', 'java',
  'io', 'github', 'dathaze20', 'mymusic', 'MediaStorePlugin.java'), 'utf8');

function block(src, head) {
  const start = src.indexOf(head);
  if (start < 0) throw new Error(`gone: ${head}`);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${head}`);
}

// Run the page's own URI comparison rather than describe it.
function loadJs(names) {
  const src = names.map(n => block(APP, `function ${n}(`)).join('\n');
  return new Function(src + '\nreturn {' + names.join(',') + '};')();
}

describe('the plugin records what Android says, not what it was asked', () => {
  const note = block(JAVA, 'private boolean noteRingtoneSet(');

  it('reads the setting back before writing the note down', () => {
    expect(note).toMatch(/getActualDefaultRingtoneUri\(ctx, type\)/);
    // and the thing written is Android's answer where it agrees
    expect(note).toMatch(/asStored = \(took && now != null\) \? now\.toString\(\)/);
  });

  it('reports whether the change actually took', () => {
    // setActualDefaultRingtoneUri logs and returns when it declines. A caller
    // that cannot tell the difference announces a ringtone that is not set.
    expect(note).toMatch(/return took;/);
    for (const m of ['saveRingtoneClip', 'setAsRingtone']) {
      const body = block(JAVA, `public void ${m}(`);
      expect(body).toMatch(/boolean took = noteRingtoneSet\(/);
      expect(body).toMatch(/res\.put\("verified", took\);/);
    }
  });

  it('keeps the row id and the file name as fallbacks', () => {
    expect(note).toMatch(/putLong\(setIdKey\(type\), id\)/);
    expect(note).toMatch(/putString\(setNameKey\(type\), /);
  });
});

describe('one sound, several spellings', () => {
  const key = block(JAVA, 'private static String ringtoneKey(');
  const same = block(JAVA, 'private boolean ringtoneSameSound(');

  it('drops the user from the authority', () => {
    expect(key).toMatch(/indexOf\('@'\)/);
    expect(key).toMatch(/auth\.substring\(at \+ 1\)/);
  });

  it('treats external_primary and external as one volume', () => {
    expect(key).toMatch(/"external_primary"\.equals\(s\)\) s = "external"/);
  });

  it('has three independent ways to say yes', () => {
    expect(same).toMatch(/ringtoneId\(set\)/);        // the row id
    expect(same).toMatch(/ringtoneKey\(set\)/);       // the reduced URI
    expect(same).toMatch(/displayNameOf\(ctx, now\)/); // the file on disk
  });

  it('never says yes about nothing', () => {
    expect(same).toMatch(/if \(set == null \|\| now == null\) return false;/);
  });
});

describe('a failed read is not an answer', () => {
  const status = block(JAVA, 'public void getRingtoneStatus(');

  it('names what it found for each sound', () => {
    for (const s of ['"none"', '"ours"', '"replaced"', '"unreadable"']) {
      expect(status).toContain(s);
    }
    expect(status).toMatch(/res\.put\(names\[i\] \+ "State", state\)/);
  });

  it('only forgets the note when a different sound was positively identified', () => {
    const forgets = status.split('forgetRingtoneSet').length - 1;
    expect(forgets).toBe(1);
    // and that one is in the branch that set state to "replaced"
    const replaced = status.slice(status.indexOf('state = "replaced"'));
    expect(replaced.slice(0, 200)).toMatch(/forgetRingtoneSet/);
  });

  it('hands back both sides of the comparison', () => {
    expect(status).toMatch(/res\.put\(names\[i\] \+ "Set", setStr\)/);
    expect(status).toMatch(/res\.put\(names\[i\] \+ "Now", nowStr\)/);
  });
});

describe('the page keeps a mark it cannot confirm', () => {
  const refresh = block(APP, 'function refreshRingtoneStatus(');

  it('no longer replaces the whole object with the answer', () => {
    // The one line that erased true marks on every menu open.
    expect(refresh).not.toMatch(/_ringtoneStatus = st;/);
  });

  it('clears only on "replaced" or "none"', () => {
    expect(refresh).toMatch(/state === 'ours'/);
    expect(refresh).toMatch(/state === 'replaced'/);
    expect(refresh).toMatch(/state === 'none'/);
    // anything else, including an older plugin that sends no state at all,
    // leaves what we already believe alone
    expect(refresh).toMatch(/next = _ringtoneStatus\[k\]/);
  });

  it('survives a restart', () => {
    expect(APP).toMatch(/var RT_STATUS_LS = 'mymusic_ringtone_status'/);
    expect(block(APP, 'function noteRingtoneLocally(')).toMatch(/_saveRingtoneStatus\(\)/);
    expect(block(APP, 'function clearRingtoneLocally(')).toMatch(/_saveRingtoneStatus\(\)/);
    expect(APP).toMatch(/_loadRingtoneStatus\(\);\s*\nsetTimeout\(refreshRingtoneStatus/);
  });

  it('writes nothing straight into the status object any more', () => {
    // Every clear has to go through the helper, or it is lost on restart.
    expect(APP.match(/_ringtoneStatus\[kind\] = '';/g) || []).toHaveLength(1);
  });
});

describe('matching a song to a sound, in the page', () => {
  const fns = loadJs(['_rtUriKey']);
  const SONG = { contentUri: 'content://media/external/audio/media/42' };

  it('reduces the three spellings of one row to one key', () => {
    const want = fns._rtUriKey('content://media/external/audio/media/42');
    expect(fns._rtUriKey('content://media/external_primary/audio/media/42')).toBe(want);
    expect(fns._rtUriKey('content://0@media/external/audio/media/42')).toBe(want);
    expect(fns._rtUriKey('content://0@media/external_primary/audio/media/42')).toBe(want);
  });

  it('keeps different rows apart', () => {
    expect(fns._rtUriKey('content://media/external/audio/media/43'))
      .not.toBe(fns._rtUriKey('content://media/external/audio/media/42'));
  });

  it('leaves anything that is not a media URI alone', () => {
    expect(fns._rtUriKey('content://settings/system/ringtone'))
      .toBe('content://settings/system/ringtone');
    expect(fns._rtUriKey('')).toBe('');
    expect(fns._rtUriKey(null)).toBe('');
  });

  it('matches a song against any of those spellings', () => {
    const run = (stored) => {
      const src = block(APP, 'function _rtUriKey(') + '\n'
                + block(APP, 'function songIsRingtone(');
      return new Function('stored', 'song',
        src + '\nvar _ringtoneStatus = { ringtone: stored };'
            + '\nreturn songIsRingtone(song, "ringtone");')(stored, SONG);
    };
    expect(run('content://media/external/audio/media/42')).toBe(true);
    expect(run('content://media/external_primary/audio/media/42')).toBe(true);
    expect(run('content://0@media/external_primary/audio/media/42')).toBe(true);
    expect(run('content://media/external/audio/media/43')).toBe(false);
    expect(run('')).toBe(false);
  });
});

describe('the pill', () => {
  const trimmer = block(APP, 'function openRingtoneTrimmer(');

  it('is always on screen, in both states', () => {
    expect(trimmer).toMatch(/<button class="rt-pill" id="rtPill"/);
    // the old conditional button is gone: a control that only exists when the
    // answer is yes cannot be told apart from one that never works
    expect(trimmer).not.toMatch(/rtRemove/);
    expect(CSS).not.toMatch(/\.rt-remove/);
  });

  it('says which state it is in and what a tap will do', () => {
    const render = block(trimmer, 'function renderPill(');
    expect(render).toMatch(/>In use</);
    expect(render).toMatch(/>Not in use</);
    expect(render).toMatch(/tap to remove/);
    expect(render).toMatch(/tap to set/);
    expect(render).toMatch(/classList\.toggle\('on', on\)/);
  });

  it('keeps the wording short enough for one line on a small screen', () => {
    // "In use as your notification sound" broke across three lines on a
    // 300px-wide screen at a large system font. The card's title already
    // names the kind, so the pill must not repeat it.
    const render = block(trimmer, 'function renderPill(');
    expect(render).not.toMatch(/In use as your/);
    expect(render).not.toMatch(/rt-pill-state[^<]*<\/span>' \+ escHtml\(what\)/);
    // and neither half may break mid-phrase
    expect(CSS).toMatch(/\.rt-pill-state \{ white-space: nowrap; \}/);
    expect(CSS).toMatch(/\.rt-pill\s*\{[^}]*flex-wrap: wrap/);
  });

  it('lets a badged sheet row wrap rather than cut itself off', () => {
    // "Use as ringto…" was an ellipsis winning an argument with a badge.
    expect(CSS).not.toMatch(/\.bs-item\.has-badge \.bs-label \{[^}]*text-overflow: ellipsis/);
    expect(CSS).toMatch(/\.bs-item\.has-badge \.bs-label \{[^}]*overflow-wrap: break-word/);
  });

  it('turns it off when on and on when off', () => {
    expect(trimmer).toMatch(/pill\.onclick/);
    const click = trimmer.slice(trimmer.indexOf('pill.onclick'));
    expect(click).toMatch(/if \(songIsRingtone\(song, kind\)\)/);
    expect(click).toMatch(/resetRingtoneKind\(kind\)/);
    expect(click).toMatch(/doSet\(\)/);
  });

  it('needs the audio to switch on but not to switch off', () => {
    expect(block(trimmer, 'function renderPill(')).toMatch(/pill\.disabled = !on && !_rtBuffer/);
  });

  it('stays open after setting, so the change is visible where it was made', () => {
    const doSet = block(trimmer, 'function doSet(');
    expect(doSet).toMatch(/noteRingtoneLocally\(song, kind\)/);
    expect(doSet).toMatch(/renderPill\(\)/);
    // the success path must not close the dialog any more
    const success = doSet.slice(doSet.indexOf('noteRingtoneLocally'));
    expect(success).not.toMatch(/close\(\)/);
  });

  it('says so when Android refuses the change', () => {
    const doSet = block(trimmer, 'function doSet(');
    expect(doSet).toMatch(/res\.verified === false/);
    expect(doSet).toMatch(/would not take that clip/);
    // and does not claim the song in that case
    const refused = doSet.slice(doSet.indexOf('res.verified === false'),
                                doSet.indexOf('noteRingtoneLocally'));
    expect(refused).not.toMatch(/noteRingtoneLocally/);
  });

  it('has an on state that looks different, not just worded differently', () => {
    expect(CSS).toMatch(/\.rt-pill\.on\s*\{[^}]*border-color:\s*var\(--accent\)/);
    expect(CSS).toMatch(/\.rt-pill\s*\{[^}]*border-radius:\s*999px/);
  });
});

describe('the same mark everywhere it matters', () => {
  it('the Now Playing rows carry a badge rather than a longer label', () => {
    const menu = block(APP, 'function openNowPlayingMenu(');
    expect(menu).toMatch(/badge: songIsRingtone\(menuSong, 'ringtone'\)/);
    expect(menu).toMatch(/badge: songIsRingtone\(menuSong, 'notification'\)/);
    expect(menu).toMatch(/badge: songIsRingtone\(menuSong, 'alarm'\)/);
    expect(block(APP, 'function openBottomSheet(')).toMatch(/bs-badge/);
    expect(CSS).toMatch(/\.bs-badge\s*\{/);
  });

  it('Ringtone & alerts names the song each sound is using', () => {
    const sheet = block(APP, 'function openRingtoneResetSheet(');
    expect(sheet).toMatch(/_ringtoneSongName\(kind\)/);
    expect(sheet).toMatch(/badge: name \? /);
    expect(sheet).toMatch(/refreshRingtoneStatus\(\)/);
  });

  it('offers the two values Android holds, for when it still looks wrong', () => {
    const details = block(APP, 'function showRingtoneDetails(');
    expect(details).toMatch(/My Music set:/);
    expect(details).toMatch(/Android has:/);
    expect(details).toMatch(/_ringtoneDebug\[kind\]/);
  });
});
