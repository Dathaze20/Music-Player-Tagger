# Case Study: My Music

*Facts below describe **v1.9.38** (December 2026). Test counts and release numbers will change as the app does; the [README](README.md) and [CHANGELOG](CHANGELOG.md) are always current.*

## The problem

I have a personal music collection of more than 15,000 songs, much of it ripped from YouTube, Spotify and SoundCloud. Rips like that arrive with the artist, album, year and genre missing or wrong, and a library full of them cannot be browsed. The players I tried would play the files but left the mess alone. The tag editors fixed tags but were not players I wanted to live in.

## The solution

A local-first Android music player that helps repair its own library while you use it. It plays what is already on the phone, with background playback, lock-screen controls, playlists, an equalizer and synced lyrics. It uses MusicBrainz (free, no key) and optionally Google Gemini to help identify and correct missing metadata. You can run a lookup on a song or album with AI Fill, or one pass over every untagged album. Some releases cannot be found, and the app leaves a field empty rather than guess. Corrected tags are written back into the files themselves. Nothing is uploaded and there is no account.

The interface is plain HTML, CSS and JavaScript. Android features come from a hand-written Capacitor plugin in Java (about 2,900 lines) that handles media scanning, tag writing, artwork decoding, deletion, sharing and the background playback service.

## The engineering challenges

- **Scale.** A 15,000-song library on a phone needs virtual scrolling, a three-level artwork cache and a startup that shows something immediately instead of waiting for the whole library.
- **Files that will not play.** Android's WebView served songs with no Content-Type, so some valid files failed. The fix retries by real file path and reports the actual reason when a file is damaged.
- **Resuming after a phone call** without fighting the WebView for audio focus. The solution watches the phone's audio state instead of claiming it.
- **Metadata that is wrong in many different ways.** Genre spelling, album names with uploader labels, artists split across joint credits, and the 1970 dates corrupt tags produce.
- **A security flaw found in review.** A song's own tags could run code inside the app. The class of problem was removed rather than patched, and six tests pin it.
- **Keeping edits safe.** Manual edits survive rescans and app updates. Uninstalling removes the app's private data, so carrying edits across a reinstall means exporting a backup first and importing it afterward. Imports merge and never wipe.

## The development process

I direct the development with AI tools, mainly Claude Code, from my Samsung Galaxy A17. I define what the app should do, judge the proposed solutions, test every release on my own phone against my real library, and decide what ships. The commit history shows the AI involvement openly.

Decisions that came from daily use rather than from the code:

- **Rejecting a fix that passed its tests.** Versions 1.9.4 and 1.9.5 held the first screen back until the library had fully loaded, so the song count would be right first time. On my library that meant about a second of empty screen. I had it reverted ([#100](https://github.com/Dathaze20/Music-Player-Tagger/pull/100)), keeping the parts that genuinely helped. Opening fast mattered more than a count settling a moment later.
- **Lyrics that did not follow the music.** I noticed songs whose lyrics sat still. Once a song held any plain lyrics, it could never get a timed version. That became the Resynchronize button ([#102](https://github.com/Dathaze20/Music-Player-Tagger/pull/102)).
- **Startup problems on a large library.** The screen rebuilt itself six times on launch, and the app sometimes compared a partial preview against the phone and decided songs were missing. Both were traced and fixed ([#98](https://github.com/Dathaze20/Music-Player-Tagger/pull/98), [#99](https://github.com/Dathaze20/Music-Player-Tagger/pull/99)).

## The results

- 95 tagged releases, each one signed and built by CI.
- Running daily on my own phone with a library of 15,231 songs, 2,417 artists and 3,475 albums, as shown in the README screenshots.
- 662 automated tests across 25 files, run in CI on every push with linting.
- Signed releases built by GitHub Actions, which refuses to publish anything unsigned. The app finds, downloads and installs its own updates.

## The lessons

- Passing tests is not the same as a better experience. Some decisions can only be made by using the software.
- A large real dataset finds problems a small test library never will.
- Writing down *why* something was built a certain way, in the README and the commits, is what makes it maintainable later.

## The next steps

- **Moving playback to ExoPlayer.** Audio currently plays through an `<audio>` element inside the WebView, so Android reclaiming memory takes the sound with it. This is the single largest remaining flaw, and the fix means rebuilding the equaliser, volume boost and crossfade on Android's own audio effects rather than Web Audio.
- Writing tags to an SD card is implemented but has no button to grant permission yet.
- Startup time has been improved by observation, not measured with repeatable benchmarks.
- A reported 3-4 second delay before the seek bar becomes usable after a skip is documented but unsolved: it could not be reproduced off-device, and I would rather leave it recorded than guess at a fix.

---

# The engineering, in detail

The rest of this page is the technical record — what the native layer does, and
why each piece is built the way it is. The [README](README.md) covers what the
app does; [BUILDING.md](BUILDING.md) covers how to build it.

---

## Android Integration

Everything below is implemented in the hand-written plugin (`MediaStorePlugin.java`, ~2,900 lines) and its playback service — not through an off-the-shelf wrapper.

- **MediaStore scanning** — reads every audio file on the device without copying anything, pulling name, path, duration, disc, album artist, genre, size, and date added in a single cursor pass. Requests the correct runtime permission per API level (`READ_MEDIA_AUDIO` on API 33+, `READ_EXTERNAL_STORAGE` below). Includes files Android does not flag as music, which is where most downloaded tracks land
- **Media notification** — lock-screen and shade controls via `MediaSession` and a foreground service
- **Hardware and Bluetooth buttons** routed through `MediaSession.Callback` into the web player
- **Native artwork decoding** — `BitmapFactory` decodes and scales covers off the UI thread before handing JavaScript a base64 JPEG
- **Tag writing** — metadata written directly into files with jaudiotagger (MP3, FLAC, M4A/AAC, OGG, OPUS, WAV, WMA), then pushed back into MediaStore so other apps stay in sync
- **Permanent delete** — removes the file through MediaStore with Android's own confirmation dialog, frees the space, and clears every trace from the library. Android can refuse some files and remove others in one batch, so the plugin reports *which* URIs went rather than just how many; only those are forgotten. A song still on the phone keeps its tag edits, and on Android 11+ each row is checked afterwards, with an error counted as still-present — a stale row costs one scan, a wrong removal costs the tags
- **File save** — backups are written to Downloads through MediaStore, because a WebView has no download handler and `<a download>` silently does nothing
- **QR generation** and a **local HTTP file server** for WiFi sharing
- **Update download and install** — fetches the APK itself, following GitHub's redirect to its asset host by hand, checks the length, and hands it to Android's installer through a `FileProvider`
- **Dead-file sweep** — `findDeadFiles` checks a batch of songs for files nothing can open and reports a reason for each. Conservative by design, because the caller offers to delete what it returns — and deleting a song takes its saved tag edits with it: a file is condemned only when it has no bytes, starts with HTML/JSON/a script, when nothing including `MediaMetadataRetriever` can find a duration in it, or when opening it raises `FileNotFoundException`, which is the only error that actually means the row outlived the file. A `SecurityException`, an unmounted card or a passing I/O error says nothing about whether a file is there, so those are reported healthy and cost one more scan rather than a wrong deletion. An unrecognised signature is never proof — plenty of real containers are missing from the list, so those are handed to the extractor to decide
- **File inspection** — `inspectAudioFile` opens a song the player refused and reports what it actually is: whether the content URI opens and, when it does not, the exception's class, whether the path exists and its real size — plus whether looking at that path meant anything, since under scoped storage a file sitting right there often cannot be reached by raw path — the first bytes' signature, and what `MediaMetadataRetriever` makes of it. The WebView returns one error code for every failure to start, so "format not supported" was a guess that read as nonsense on an `.mp3`; this replaces it with the real reason. Read-only, and it never touches playback
- **Batch write consent** — `requestWriteAccess` hands a whole list of URIs to `MediaStore.createWriteRequest`, so Android asks once for an album instead of raising a `RecoverableSecurityException` per file and showing a dialog each time. A single song is left to its own prompt, which names it; a refusal or an Android 10 device falls back to exactly the per-file path that ran before, so this can only remove prompts, never add one
- **Image fetch** — `fetchImage` downloads a cover and returns it as a JPEG data URL. Done natively because the Cover Art Archive redirects to archive.org and on again to whichever numbered node holds the file, so the bytes arrive from a host that cannot be known in advance and a WebView `fetch` would need CORS to hold at every hop. Follows redirects across hosts like the APK downloader, stays on https throughout, caps the download before decoding, checks the bytes really are an image rather than trusting the content type, and reports a 404 as "no cover" rather than an error
- **Open a link in a named browser** — `openExternal` takes an optional package so the cover search lands in Chrome, where the results are actually opened and saved; it falls back to the normal handler when Chrome is absent, and the manifest declares both so Android 11+ can resolve either
- **Clipboard read** — an Android WebView does not implement `navigator.clipboard.readText()`, so the API-key screen asks Android directly and can tell you what you actually copied
- **Ringtone, notification and alarm** — `RingtoneManager.setActualDefaultRingtoneUri` against the song's MediaStore URI, behind the `WRITE_SETTINGS` special permission (explained in-app before the system screen is opened). The file's own `IS_RINGTONE`/`IS_NOTIFICATION`/`IS_ALARM` flags are deliberately left alone: the library scan filters those out to keep system sounds off the shelves, so flagging a song would delete it from the library on the next scan
- **Writing the trimmed clip** — a cut made on the waveform is written as its own WAV into `Ringtones/My Music` through MediaStore, flagged as a ringtone there, and set as the default. The original song file is never modified, and the clip is a separate row so the library scan keeps ignoring it
- **Knowing what is actually set** — Android does not hand back the URI you gave it. The setter stores it through `maybeAddUserId`, and a clip written to `VOLUME_EXTERNAL_PRIMARY` comes back under a different volume name than the one the library scan uses, so the same sound has three spellings and comparing the strings never matches. The plugin reads the setting straight back after writing it and records *Android's own answer*, matching on the media id first, then on a normalised URI, then on the display name. `setActualDefaultRingtoneUri` also declines a URI silently — it logs and returns, it does not throw — so reading the value back is the only way to know whether it took, and the app says so instead of claiming a ringtone that is not set
- **Home-screen widget** — `MusicWidget` draws the current cover, title and artist with previous / play-pause / next, updated from the playback service through `RemoteViews`
- **Battery optimisation prompt** — offers the exemption once, since Android otherwise kills background playback
- **Notification permission** requested on Android 13+, plus haptics and an external-link handler

---

## Architecture Notes

### Why a native plugin instead of a plain WebView wrapper

The web layer uses the File System Access API on desktop, which Android does not support. Rather than ship a weaker mobile experience, the repo includes a plugin that owns scanning, permissions, artwork, tag writing, deletion, sharing and background audio. The same UI JavaScript runs unchanged in a desktop browser tab and in the installed app.

### Virtual scroll

Song, artist, and album lists render only the visible window plus a buffer — about 70 rows exist in the DOM at any moment regardless of library size. The album grid renders rows of two cards inside a single offset container rather than positioning each card.

### Album art pipeline

Art is decoded natively, scaled, and JPEG-compressed before crossing the bridge. A three-level cache — in-memory LRU, then IndexedDB, then native decode — means each cover is decoded at most once per session, and `IntersectionObserver` ensures only visible cards trigger a decode.

### Edit persistence

Manual edits live in their own IndexedDB store (`manual_edits`), keyed by content URI with a filename fallback, and are re-applied on top of every fresh MediaStore scan. Edits therefore survive a full rescan and are never clobbered by Android's stale metadata. Deleting a song also deletes its saved edits, so a file later downloaded under the same name does not silently inherit them.

### Song ids last one session

`genId()` mints ids at scan time and nothing writes them to storage, so an id is a handle on the object graph as it currently stands — not a name for a song. A scan reuses the entry it can match by content URI and then by filename, so those ids survive it; one it cannot match becomes a new object with a new id and the entry it replaced is dropped. `repointAfterScan` therefore moves the queue, the playing song and any preloaded track onto the surviving entries, and a song the scan did not return is kept rather than dropped, since playback is running off it and one missed card is not evidence a file is gone. Anything resolving a song by id passes `songFromRow` a key as well — the song itself where it has it, so that a content URI which has itself gone stale falls through to the filename instead of being the one value that cannot match.

### How songs are grouped into albums

An album is keyed by its name plus its album artist, with a featured artist stripped. A track credited to two people — "Sheek Louch/Dave East" on an otherwise solo EP — used to key differently from the rest of the record and became a one-song album sitting beside it, which is where most stray one-song albums in a large library come from.

A joint credit is now folded into the lead name, but only where the same album already exists under that lead. That guard is what makes splitting on `/` safe: "Back in Black" by "AC/DC" would need an album of that name by "AC" to fold into, so real names containing a separator — AC/DC, "Earth, Wind & Fire", "Tyler, The Creator" — are never touched. The fold is computed once per library into a lookup table, and every album view reads its key from the same function, because two callers deriving it differently is exactly how an album splits in half.

An artist's album card carries the album's own key rather than that artist's name, so a guest verse on somebody else's record opens that record. Handing back the wrong key was what produced a card reading "1 song" that opened onto "0 songs". The album view also re-resolves a key that finds nothing, so no route can reach an empty album page.

### What happens when the app opens

Only part of a large library fits in `localStorage`, so that part goes on screen immediately and IndexedDB corrects it a moment later. The visible cost is that the song and artist counts climb for a fraction of a second on a big library, and **four releases have now tried to remove that**. Two held the first paint back until everything had loaded — on fifteen thousand songs that is about a second of blank screen, a worse trade than the correction it avoids. A third filled that second with an opening on the app icon; it measured perfectly in a desktop browser and was worse on a real phone, because the app showed through before the cover did and it read as an extra transition. A fourth touched only the launch theme's background colours, which should have been strictly smoother and instead made the launch blink noticeably more.

All four were reverted. Whatever is wrong is in how this particular WebView paints a launch, and a desktop browser does not reproduce it, so there is a comment in `www/app.js` saying not to try a fifth time without a way to watch what the device actually does. Opening fast wins.

What did need fixing was the redrawing. Every stage of startup — the restored view, the library arriving, the stored artwork, the native bridge check — asked for the whole list to be torn down and rebuilt, and the bridge check was registered on `deviceready` plus three timers and ran its full body every time, re-converting every playback address and re-querying MediaStore on each pass. Six visible rebuilds, measured with a `MutationObserver` on the list container against a 4,000-song library. The bridge check now runs once per launch, and a redraw that would draw the identical screen is dropped — compared by a signature of everything the view depends on, so a redraw that *would* change something still happens.

That bridge check also used to run before the library had finished loading, which meant comparing the `localStorage` preview against the phone, concluding the library had been truncated, and rebuilding it from Android's copy with most songs' metadata missing from the comparison. It waits now.

### Resuming after an interruption

Playback happens in the WebView, and Chromium requests audio focus for the element it plays. A second request from the playback service revoked Chromium's, Chromium paused on the loss, and a press of play started and stopped the song in one go — so the service must not request focus, and cannot use an `OnAudioFocusChangeListener`.

Resuming was therefore tied to the app becoming visible again, which never happens: nobody reopens their music app after hanging up the phone. The service now watches instead of claiming, polling two readings that need neither a permission nor a focus request — `getMode()` returns to `MODE_NORMAL` once a call ends, and `isMusicActive()` goes false once nothing else holds the speaker. When both clear it broadcasts a resume into the WebView. If another music app took over for good, `isMusicActive()` stays true and playback is never taken back.

`ACTION_AUDIO_BECOMING_NOISY` is watched alongside it. That broadcast is only an announcement — Android sends it a moment before moving the sound to the loudspeaker so an app can pause itself, and pauses nothing on the app's behalf — so the service forwards it to the WebView as a pause, where the audio actually lives. It is recorded as a deliberate pause, not an interruption: a disconnect does not end, so nothing should pick it back up. It also cancels the resume watch and blocks a new one briefly, because a disconnect looks identical to the end of a call from these two readings and would otherwise start the track on the speaker it was just taken off. If that receiver cannot be registered the watch does not run at all.

### Where an artist's four covers come from

The circle beside an artist and the mosaic on their page are built from the same albums, sorted by year, because they were once built from different things and disagreed. `artistCollageHTML` took the first four of `getArtistAlbums`; `getArtists` took the first four distinct covers in raw `songs` order, which is no order at all — so tagging a 24-track compilation to an artist put its cover at the front of their circle.

A cover the user picked by hand was worse: it was handled by a branch that ran *before* the mosaic and drew that one cover alone at full size, so one custom cover anywhere in a catalogue became the whole avatar and no amount of ordering the data behind it made any difference. There is now a single path — `avatarUris` prefers an album's hand-picked cover over its MediaStore URI and returns four in album order — and `fetchThumbnail` resolves a `data:` URI straight through so a hand-picked cover renders inside the mosaic rather than being sent round a cache that would lose it.

### Why a song is asked for twice

Playback goes through Capacitor's local HTTP server, which derives the Content-Type of what it serves from the URL path alone. `convertFileSrc` turns a content:// URI into `/_capacitor_content_/media/external/audio/media/1234` — no file extension — so `URLConnection.guessContentTypeFromName` returns null and the stream sniffer behind it recognises neither MP3, M4A, FLAC, OGG nor WMA. Every song is therefore served with no Content-Type at all, leaving Chromium to identify the file from its bytes. It manages for most and gives up on the rest with `MEDIA_ERR_SRC_NOT_SUPPORTED`, which is why a file that plays in every other player on the phone could fail here: a native player decodes it directly and no Content-Type is ever involved.

A song whose element errors is retried against `convertFileSrc(nativePath)`, whose path ends in `.mp3` or `.m4a` and so gets a real type. The content URI stays the primary route because it is the one Android guarantees, while path access depends on the media permission reaching that file; the fallback only ever runs after a failure, so nothing that already works changes. `_nextPlaybackUrl` tracks which URLs a song has been through, so each is tried once and "can't play" means every route failed.

### Writing tags to a file that is playing

Android will not let the app rewrite a file the media player currently has open, so retagging an album used to write every file in it except the one being listened to — and the failure was discarded, so the only sign was that one song staying behind. A write that fails on the playing file is now held and retried once playback moves on, which is when the file is released. The queue is keyed by content URI, gives up after three attempts, and lives in memory: the edit itself is already in the edits store, so the worst case is a file whose tag catches up on the next run rather than immediately.

### Activity results

Capacitor routes an Android activity result to a plugin only if the request code is declared in the `requestCodes` element of `@CapacitorPlugin`, which defaults to empty. Every flow that needs a system dialog — delete, tag-write consent, storage access — declares its code there. Without it those calls hang forever with no error, since neither the success nor the failure path is ever reached.

### Surviving Google's API changes

The Gemini integration is built to absorb changes rather than break on them, after Google changed both the key format and the endpoint mid-2026:

- Keys are sent in the `x-goog-api-key` header, which carries both the newer `AQ.` auth keys and the older `AIza` standard keys. The query parameter remains only as a fallback
- The model is discovered from the API and ranked rather than hardcoded, with a built-in list as backup so a failed listing call cannot end the check
- A model that refuses `:generateContent` and names the Interactions API is retried there. The endpoint that answered is remembered, but treated as a shortcut — if another model will not answer there, the other endpoint is tried and relearned
- The Interactions request shape is negotiated: Google names the field it rejects, so the plausible shapes are tried in order and the accepted one is kept
- The key's state is shown permanently in the menu with the reason in plain words, not in a tooltip a phone cannot display

