# Building My Music

Everything a developer needs to run, build and test the app. For what the app
*is*, see the [README](README.md); for how it was built and why, see the
[case study](CASE_STUDY.md).

---

## Running in a Browser

No build step. The web layer runs unmodified in any Chromium browser — you just won't get the native features (MediaStore scanning, tag writing, delete, sharing).

```bash
git clone https://github.com/dathaze20/music-player-tagger.git
cd music-player-tagger/www
python3 -m http.server 8080
```

Open `http://localhost:8080` and use **Pick Files** to import.

---

## Building the Android APK

Every push builds debug and release artifacts — grab them from the **Actions** tab → latest run → **Artifacts**.

### Local build

```bash
npm install
mkdir -p android/app/src/main/assets/public
cp -r www/. android/app/src/main/assets/public/
cp capacitor.config.json android/app/src/main/assets/capacitor.config.json
cd android
./gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

### Signed release

Signing is read entirely from the environment. Without these, release builds fall back to unsigned rather than failing the build.

| Variable | Description |
|---|---|
| `KEYSTORE_PATH` | Path to the keystore file |
| `STORE_PASSWORD` | Keystore password |
| `KEY_ALIAS` | Key alias |
| `KEY_PASSWORD` | Key password |
| `APP_VERSION_NAME` | Version name, e.g. `1.5.4` |
| `APP_VERSION_CODE` | Integer version code — Android decides upgrades on this alone |

Then `./gradlew assembleRelease bundleRelease`.

### Release automation

Tagging a version, or dispatching the release workflow, decrypts the signing keystore from a repository secret, builds a signed APK and AAB, verifies the signature with `apksigner`, and publishes a GitHub Release. Release notes come from the matching `CHANGELOG.md` section, falling back to commit subjects if none exists. The workflow is re-runnable against an existing tag. It refuses to publish anything unsigned.

---

## Tests and Linting

```bash
npm install
npm test     # vitest — filename/LRC parsing, time formatting, HTML escaping, album grouping
npm run lint # eslint over the shipped app in www/
```

**662 tests across 25 files**, and both run in CI on every push alongside a signed build.

Six of the tests pin a security fix: a song's own tags could once run code inside the app. A failed cover fell back to a coloured placeholder built by writing the song's title into JavaScript inside the markup — apostrophes were escaped, backslashes were not, so the right pair of characters in a title stopped being text and started being instructions, with access to the app's data including the saved API key. Files downloaded from anywhere can be tagged with anything. There is no JavaScript in that markup any more, so the class of problem is gone rather than patched; restoring the old version fails four of the six tests.

`www/app.js` has no exports, so the tests lift functions out of it by name and run them in a real browser — behaviour is what is pinned, not wording.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla HTML/CSS/JavaScript — no framework, no bundler |
| Storage | IndexedDB (`muzio_library_idb` for the library and manual edits, `muzio_art` for the art cache); localStorage for settings and a fast-start library preview |
| Tagging | MusicBrainz API (free) + Google Gemini API (optional) |
| Tag writing | jaudiotagger — MP3, FLAC, M4A/AAC, OGG, OPUS, WAV, WMA |
| Lyrics | LRC parsing with time-aligned highlighting |
| QR codes | ZXing, generated natively |
| Mobile shell | Capacitor 8 (min SDK 24, target SDK 36) |
| Application ID | `io.github.dathaze20.mymusic` |
| Native Android | `MediaStorePlugin.java` — scanning, permissions, art decoding, tag writing, delete, file save, clipboard, sharing, WiFi server, cover fetching, ringtone writing |
| Background audio | `PlaybackService.java` — foreground service with `MediaSession` |
| Home screen | `MusicWidget.java` — `RemoteViews` widget with cover and transport controls |
| CI | GitHub Actions — lint and unit tests on every push; debug/release APK + AAB builds; signed GitHub Releases |

---

## Repository layout

| Path | What's in it |
|---|---|
| `www/` | The entire web layer — `app.js`, `style.css`, `index.html`. No build step; what is here is what ships |
| `android/app/src/main/java/io/github/dathaze20/mymusic/` | The hand-written plugin, playback service, widget and activity |
| `tests/` | vitest suites |
| `.github/workflows/` | Lint, test, build and release |
| `CHANGELOG.md` | Every release, with the notes the in-app updater shows |
