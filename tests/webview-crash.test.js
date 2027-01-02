import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const java = (f) => readFileSync(new URL(
  '../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');
const web = (f) => readFileSync(new URL('../www/' + f, import.meta.url), 'utf8');

describe('surviving a WebView crash', () => {
  const main = java('MainActivity.java');

  it('answers Android that the crash was handled', () => {
    // Capacitor asks its listeners and passes the answer on. The default is
    // false, which is why the process was being killed.
    const i = main.indexOf('onRenderProcessGone');
    const body = main.slice(i, main.indexOf('});', i));
    expect(body).toMatch(/return true;/);
  });

  it('registers through Capacitor rather than replacing its WebViewClient', () => {
    // Replacing the client would take Capacitor's URL handling and local
    // server with it.
    expect(main).toMatch(/getBridge\(\)\.addWebViewListener\(new WebViewListener\(\)/);
    expect(main).not.toMatch(/setWebViewClient/);
  });

  it('destroys the dead WebView before starting again', () => {
    // It can never be used after this; touching it throws.
    const i = main.indexOf('onRenderProcessGone');
    const body = main.slice(i, main.indexOf('});', i));
    expect(body).toMatch(/removeView\(webView\)/);
    expect(body).toMatch(/webView\.destroy\(\)/);
    expect(body.indexOf('webView.destroy()')).toBeLessThan(body.indexOf('startActivity'));
  });

  it('comes back with a fresh activity', () => {
    const i = main.indexOf('onRenderProcessGone');
    const body = main.slice(i, main.indexOf('});', i));
    expect(body).toMatch(/new Intent\(MainActivity\.this, MainActivity\.class\)/);
    expect(body).toMatch(/FLAG_ACTIVITY_CLEAR_TOP/);
    expect(body).toMatch(/finish\(\);/);
  });

  it('does not call didCrash on versions that lack it', () => {
    // RenderProcessGoneDetail arrived in API 26; this app supports 24.
    expect(main).toMatch(/Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.O && detail != null/);
  });

  it('survives anything thrown on the way out', () => {
    // A failure while tidying up must not become the crash it is preventing.
    const i = main.indexOf('onRenderProcessGone');
    const body = main.slice(i, main.indexOf('});', i));
    expect((body.match(/catch \(/g) || []).length).toBeGreaterThanOrEqual(3);
  });

  it('leaves a note for the page to read', () => {
    expect(main).toMatch(/noteWebViewCrash\(MainActivity\.this, crashed\)/);
    expect(main).toMatch(/putLong\("webview_crash_at"/);
    expect(main).toMatch(/CRASH_PREFS = "muzio_prefs"/);
  });
});

describe('telling the user it happened', () => {

  it('reads the note once and forgets it', () => {
    // Reporting a return, not nagging forever.
    const plugin = java('MediaStorePlugin.java');
    const i = plugin.indexOf('public void getLastWebViewCrash');
    const body = plugin.slice(i, i + 1200);
    expect(body).toMatch(/prefs\.edit\(\)\.remove\("webview_crash_at"\)/);
    expect(body).toMatch(/if \(at > 0\)/);
  });

  it('reads from the same store the activity writes to', () => {
    expect(java('MediaStorePlugin.java')).toMatch(/MainActivity\.CRASH_PREFS/);
  });

  it('says it was the WebView, not their music', () => {
    // The point is that they know a Play Store update is the likely cause and
    // that nothing of theirs was lost -- last time this cost months of tags.
    const app = web('app.js');
    expect(app).toMatch(/My Music restarted itself/);
    expect(app).toMatch(/Nothing was lost/);
    expect(app).toMatch(/Android System WebView, not your music/);
  });

  it('asks nothing of a browser, where there is no bridge', () => {
    const app = web('app.js');
    const guard = "if (typeof NativeBridge === 'undefined' || !NativeBridge.getLastWebViewCrash) return;";
    expect(app).toContain(guard);
    // and the guard comes before the call that needs it
    expect(app.indexOf(guard))
      .toBeLessThan(app.indexOf('NativeBridge.getLastWebViewCrash().then'));
  });

  it('is exposed on the bridge', () => {
    expect(web('native-bridge.js')).toMatch(/getLastWebViewCrash: getLastWebViewCrash/);
    expect(web('native-bridge.js')).toMatch(/if \(!plugin \|\| !plugin\.getLastWebViewCrash\) return Promise\.resolve\(null\)/);
  });
});

describe('saying which of the two things happened', () => {
  const SRC = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

  it('reads didCrash instead of throwing it away', () => {
    // Android records whether the renderer fell over or was simply taken
    // for its memory. The app stored that from the first version and then
    // ignored it, reporting both as a bad WebView update -- which sends
    // someone to check a thing that was not the cause.
    expect(SRC).toMatch(/if \(r\.didCrash\) \{/);
  });

  it('blames a WebView update only when it actually crashed', () => {
    const i = SRC.indexOf('if (r.didCrash) {');
    const j = SRC.indexOf('} else {', i);
    expect(SRC.slice(i, j)).toMatch(/Play Store/);
    expect(SRC.slice(i, j)).toMatch(/crashed/);
  });

  it('calls a memory reclaim what it is, and normal', () => {
    const i = SRC.indexOf('if (r.didCrash) {');
    const other = SRC.slice(SRC.indexOf('} else {', i), SRC.indexOf('} else {', i) + 500);
    expect(other).toMatch(/took its memory back/);
    expect(other).not.toMatch(/Play Store/);
    expect(other).toMatch(/normal/);
  });

  it('still says nothing was lost either way', () => {
    const i = SRC.indexOf('if (r.didCrash) {');
    const both = SRC.slice(i, i + 1200);
    expect(both.match(/Nothing was lost/g) || []).toHaveLength(2);
  });
});
