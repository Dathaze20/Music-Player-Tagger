// The home-screen widget.
//
// None of this can be run here — it is Android code and there is no SDK on
// the build machine, so CI's APK build is what compiles it. What these do is
// hold the wiring together: the resource names the layout and the provider
// have to agree on, the manifest entry without which the widget simply never
// appears, and the one design decision that is easy to undo by accident.
//
// That decision: the transport actions are broadcasts picked up by a receiver
// the plugin registers at RUNTIME, not one in the manifest. It exists only
// while the app's WebView is alive — which is as long as anything can play,
// since playback is an <audio> element inside it. So the widget's buttons
// work while there is something to control and would do nothing once the app
// is gone. A widget whose buttons silently do nothing is worse than one with
// none, so it has two faces, and the tests below keep both of them wired.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AND = join(ROOT, 'android/app/src/main');
const read = (p) => readFileSync(join(AND, p), 'utf8');

const PROVIDER = read('java/io/github/dathaze20/mymusic/MusicWidget.java');
const SERVICE  = read('java/io/github/dathaze20/mymusic/PlaybackService.java');
const PLUGIN   = read('java/io/github/dathaze20/mymusic/MediaStorePlugin.java');
const MANIFEST = read('AndroidManifest.xml');
const LAYOUT   = read('res/layout/widget_player.xml');
const INFO     = read('res/xml/widget_player_info.xml');
const STRINGS  = read('res/values/strings.xml');

describe('the widget is actually declared to Android', () => {
  it('has a receiver in the manifest', () => {
    // Without this the class exists and the widget never appears in the
    // launcher's list, with no error anywhere.
    expect(MANIFEST).toMatch(/android:name="\.MusicWidget"/);
    expect(MANIFEST).toMatch(/android\.appwidget\.action\.APPWIDGET_UPDATE/);
    expect(MANIFEST).toMatch(/android:name="android\.appwidget\.provider"/);
    expect(MANIFEST).toMatch(/android:resource="@xml\/widget_player_info"/);
  });

  it('is exported, because the launcher is another app', () => {
    const at = MANIFEST.indexOf('android:name=".MusicWidget"');
    expect(MANIFEST.slice(at, at + 200)).toMatch(/android:exported="true"/);
  });

  it('points at a layout and a preview that exist', () => {
    expect(INFO).toMatch(/android:initialLayout="@layout\/widget_player"/);
    expect(existsSync(join(AND, 'res/layout/widget_player.xml'))).toBe(true);
    const preview = INFO.match(/android:previewImage="@(\w+)\/(\w+)"/);
    expect(preview).toBeTruthy();
    expect(existsSync(join(AND, `res/${preview[1]}-xxhdpi/${preview[2]}.png`))).toBe(true);
  });

  it('names itself with strings that exist', () => {
    for (const s of ['widget_name', 'widget_description']) {
      expect(INFO + MANIFEST).toContain(`@string/${s}`);
      expect(STRINGS).toContain(`name="${s}"`);
    }
  });

  it('draws on backgrounds that exist', () => {
    for (const d of LAYOUT.match(/@drawable\/(\w+)/g) || []) {
      const name = d.split('/')[1];
      expect(existsSync(join(AND, `res/drawable/${name}.xml`))).toBe(true);
    }
  });
});

describe('the layout and the code agree on every id', () => {
  const ids = (LAYOUT.match(/android:id="@\+id\/(\w+)"/g) || [])
    .map((s) => s.match(/@\+id\/(\w+)/)[1]);

  it('defines the views the widget needs', () => {
    expect(ids.sort()).toEqual(
      ['widgetArt', 'widgetArtist', 'widgetNext', 'widgetPlay', 'widgetPrev', 'widgetTitle']
    );
  });

  it('and the provider touches only those', () => {
    const used = new Set((PROVIDER.match(/R\.id\.(\w+)/g) || []).map((s) => s.slice(5)));
    for (const u of used) expect(ids).toContain(u);
  });

  it('uses only view types RemoteViews can inflate', () => {
    // A ConstraintLayout or a custom view here fails to inflate at runtime on
    // the home screen, with nothing in the app's own logs to say why.
    const allowed = /^(LinearLayout|TextView|ImageView|FrameLayout|RelativeLayout|Button|ImageButton|ProgressBar)$/;
    for (const tag of LAYOUT.match(/<([A-Za-z.]+)[\s>]/g) || []) {
      const name = tag.slice(1).trim().replace('>', '');
      if (name === 'xml' || name.startsWith('?')) continue;
      expect(name).toMatch(allowed);
    }
  });
});

describe('the buttons send the actions that already exist', () => {
  const actions = ['ACTION_PREV', 'ACTION_PLAY_PAUSE', 'ACTION_NEXT'];

  it('uses the very same action strings as the notification', () => {
    for (const a of actions) {
      const mine = PROVIDER.match(new RegExp(`${a}\\s*=\\s*"([^"]+)"`));
      const theirs = SERVICE.match(new RegExp(`${a}\\s*=\\s*"([^"]+)"`));
      expect(mine, `${a} missing from the widget`).toBeTruthy();
      expect(theirs, `${a} missing from the service`).toBeTruthy();
      expect(mine[1]).toBe(theirs[1]);
    }
  });

  it('and the plugin really listens for them', () => {
    for (const a of actions) {
      const s = PROVIDER.match(new RegExp(`${a}\\s*=\\s*"([^"]+)"`))[1];
      expect(PLUGIN).toContain(s);
    }
  });

  it('scopes the broadcasts to this app', () => {
    expect(PROVIDER).toMatch(/setPackage\(ctx\.getPackageName\(\)\)/);
  });

  it('uses immutable pending intents where Android demands them', () => {
    expect(PROVIDER).toMatch(/FLAG_IMMUTABLE/);
  });
});

describe('it never shows a button that does nothing', () => {
  it('falls back to opening the app when nothing is playing', () => {
    // The whole point. If this inverts, the idle widget shows three
    // transport buttons wired to a receiver that is not registered.
    const build = PROVIDER.slice(PROVIDER.indexOf('private static RemoteViews build'));
    const live = build.indexOf('if (live) {');
    const els = build.indexOf('} else {', live);
    expect(live).toBeGreaterThan(-1);
    expect(els).toBeGreaterThan(live);
    const idle = build.slice(els, build.indexOf('return v;'));
    for (const id of ['widgetPrev', 'widgetPlay', 'widgetNext']) {
      expect(idle).toContain(`R.id.${id}, openApp(ctx)`);
    }
  });

  it('opens the app from the art and the words whatever the state', () => {
    const build = PROVIDER.slice(PROVIDER.indexOf('private static RemoteViews build'));
    const before = build.slice(0, build.indexOf('if (live) {'));
    for (const id of ['widgetArt', 'widgetTitle', 'widgetArtist']) {
      expect(before).toContain(`R.id.${id}, openApp(ctx)`);
    }
  });
});

describe('the service keeps it honest', () => {
  it('pushes the same state that drives the notification', () => {
    expect(SERVICE).toMatch(/MusicWidget\.publish\(getApplicationContext\(\)/);
    // Inside updateForeground, so it cannot drift out of step with it.
    const at = SERVICE.indexOf('private void updateForeground(');
    let depth = 0, end = at;
    for (let i = SERVICE.indexOf('{', at); i < SERVICE.length; i++) {
      if (SERVICE[i] === '{') depth++;
      else if (SERVICE[i] === '}' && --depth === 0) { end = i; break; }
    }
    expect(SERVICE.slice(at, end)).toContain('MusicWidget.publish(');
  });

  it('drops the widget to idle when playback is torn down', () => {
    const at = SERVICE.indexOf('public void onDestroy()');
    expect(SERVICE.slice(at, at + 700)).toContain('MusicWidget.publishIdle');
  });

  it('cannot take playback down if a launcher refuses the update', () => {
    // Both of these run inside the service's own update path, so each one
    // has to swallow its own failures — guarding only the draw would leave
    // the SharedPreferences write able to throw into the notification.
    expect(SERVICE).toMatch(/try \{ MusicWidget\.publishIdle\(.*?\); \} catch/);
    for (const m of ['publish', 'publishIdle', 'renderAll']) {
      const at = PROVIDER.indexOf(`static void ${m}(`) >= 0
        ? PROVIDER.indexOf(`static void ${m}(`)
        : PROVIDER.indexOf(`static void ${m} (`);
      expect(at, `${m} missing`).toBeGreaterThan(-1);
      const body = PROVIDER.slice(at, PROVIDER.indexOf('\n    }', at));
      expect(body, `${m} is not guarded`).toMatch(/catch \(Exception/);
    }
  });

  it('does not draw when nobody has added a widget', () => {
    expect(PROVIDER).toMatch(/if \(ids == null \|\| ids\.length == 0\) return;/);
  });
});

describe('what it remembers across a restart', () => {
  it('keeps the words, so a reboot does not show an empty card', () => {
    expect(PROVIDER).toMatch(/getSharedPreferences\(PREFS/);
    for (const k of ['K_TITLE', 'K_SUB', 'K_PLAY', 'K_LIVE']) {
      expect(PROVIDER).toContain(k);
    }
  });

  it('comes back idle after a restart rather than offering dead controls', () => {
    // Nothing calls publish() until the service runs again, so the remembered
    // "live" must not be trusted from a previous process.
    expect(PROVIDER).toMatch(/public void onEnabled[\s\S]{0,300}putBoolean\(K_LIVE, false\)/);
    expect(PROVIDER).toMatch(/boolean live\s*=\s*p\.getBoolean\(K_LIVE, false\)/);
  });

  it('does not try to put a bitmap in SharedPreferences', () => {
    const pub = PROVIDER.slice(PROVIDER.indexOf('static void publish('), PROVIDER.indexOf('static void publishIdle('));
    expect(pub).not.toMatch(/putString\(\s*\w*ART|putString\([^)]*art/i);
    expect(PROVIDER).toMatch(/private static Bitmap lastArt/);
  });

  it('shows the app icon rather than the last song\'s art when idle', () => {
    expect(PROVIDER).toMatch(/lastArt != null && live/);
    expect(PROVIDER).toMatch(/setImageViewResource\(R\.id\.widgetArt, R\.mipmap\.ic_launcher\)/);
  });
});
