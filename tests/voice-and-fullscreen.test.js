import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const java = (f) => readFileSync(new URL(
  '../android/app/src/main/java/io/github/dathaze20/mymusic/' + f, import.meta.url), 'utf8');
const web  = (f) => readFileSync(new URL('../www/' + f, import.meta.url), 'utf8');
const manifest = readFileSync(new URL(
  '../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');

describe('full screen when the phone is turned', () => {
  const main = java('MainActivity.java');

  it('hides the bars in landscape and restores them upright', () => {
    const i = main.indexOf('private void applyFullScreen');
    const body = main.slice(i, main.indexOf('@Override', i));
    expect(body).toMatch(/ORIENTATION_LANDSCAPE/);
    expect(body).toMatch(/bars\.hide\(WindowInsetsCompat\.Type\.systemBars\(\)\)/);
    expect(body).toMatch(/bars\.show\(WindowInsetsCompat\.Type\.systemBars\(\)\)/);
  });

  it('lets a swipe bring them back', () => {
    // Taking the bars away with no way to get them back traps people.
    expect(main).toMatch(/BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE/);
  });

  it('runs on rotation, not only at launch', () => {
    expect(main).toMatch(/public void onConfigurationChanged\(Configuration newConfig\)/);
    expect(main).toMatch(/applyFullScreen\(newConfig\)/);
    expect(main).toMatch(/applyFullScreen\(getResources\(\)\.getConfiguration\(\)\)/);
  });

  it('is reached at all, given the activity handles rotation itself', () => {
    // With configChanges listing orientation the activity is not recreated,
    // so onConfigurationChanged is the only callback that fires.
    expect(manifest).toMatch(/android:configChanges="[^"]*orientation[^"]*"/);
  });

  it('never takes the app down if the window refuses', () => {
    const i = main.indexOf('private void applyFullScreen');
    expect(main.slice(i, main.indexOf('@Override', i))).toMatch(/catch \(Exception/);
  });
});

describe('the microphone in the search box', () => {
  const plugin = java('MediaStorePlugin.java');
  const app = web('app.js');

  it('uses Android\'s recogniser, not the browser\'s', () => {
    // Web Speech in a WebView depends on which Chrome is installed and does
    // nothing where it is not -- the worst way for a mic button to fail.
    expect(plugin).toMatch(/RecognizerIntent\.ACTION_RECOGNIZE_SPEECH/);
    expect(app).not.toMatch(/webkitSpeechRecognition/);
  });

  it('is declared so Android 11 and up can see the recogniser', () => {
    // Package visibility hides it otherwise and resolveActivity reports none.
    expect(manifest).toMatch(/<action android:name="android\.speech\.RecognitionService" \/>/);
  });

  it('answers rather than throws when the phone has no recogniser', () => {
    const i = plugin.indexOf('public void listen(PluginCall call)');
    const body = plugin.slice(i, i + 1400);
    expect(body).toMatch(/resolveActivity\(getContext\(\)\.getPackageManager\(\)\) == null/);
    expect(body).toMatch(/r\.put\("unavailable", true\)/);
    expect(body).not.toMatch(/call\.reject/);
  });

  it('routes its result back, which needs the request code registered', () => {
    // The ringtone picker's 9006 was missing from this list, so its promise
    // never settled. Both are registered now.
    expect(plugin).toMatch(/requestCodes = \{ 9001, 9002, 9003, 9005, 9006, 9007 \}/);
    expect(plugin).toMatch(/if \(requestCode == SPEECH_REQUEST_CODE\)/);
  });

  it('treats cancelling as nothing happening, not an error', () => {
    const i = plugin.indexOf('if (requestCode == SPEECH_REQUEST_CODE)');
    const body = plugin.slice(i, i + 900);
    expect(body).toMatch(/r\.put\("heard", heard != null/);
    expect(body).not.toMatch(/reject/);
  });

  it('hides the button where it could not work', () => {
    // A button that sometimes does nothing is worse than no button.
    expect(app).toMatch(/if \(_micUsable === false\) \{ btn\.classList\.add\('hidden'\); return; \}/);
    expect(app).toMatch(/_micUsable = false;/);
  });

  it('types what it heard instead of searching blind', () => {
    // So a misheard word can be corrected rather than said again.
    const i = app.indexOf('function _wireSearchMic');
    const body = app.slice(i, i + 1800);
    expect(body).toMatch(/input\.value = r\.text;/);
    expect(body).toMatch(/doSearch\(r\.text\)/);
    expect(body).toMatch(/input\.focus\(\)/);
  });

  it('does not fire twice while already listening', () => {
    expect(app).toMatch(/if \(btn\.classList\.contains\('listening'\)\) return;/);
  });

  it('is a full 48x48 target', () => {
    const css = web('style.css');
    const rule = css.slice(css.indexOf('.search-mic {'), css.indexOf('.search-mic:active'));
    expect(rule).toMatch(/width: 48px/);
    expect(rule).toMatch(/height: 48px/);
  });

  it('leaves room in the input so the text never runs under it', () => {
    expect(web('index.html')).toMatch(/padding:10px 52px 10px 40px/);
  });
});
