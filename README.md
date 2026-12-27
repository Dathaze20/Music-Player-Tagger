<img src="icon-512.png" width="110" alt="My Music app icon — a neon music note with a city skyline and the Brooklyn Bridge inside it">

# My Music — Smart Music Player

**A music player for Android that fixes your library while you listen.**

Rips from YouTube, Spotify and SoundCloud arrive with half their metadata missing, no cover and a filename for a title — and a few thousand of those is a library you cannot browse. My Music plays the audio already on your phone and fills in the artist, album, year, genre, release type and **the real album cover** as you go, from MusicBrainz and the Cover Art Archive. No account, no upload, no subscription.

### [⬇ Download the APK](https://github.com/Dathaze20/Music-Player-Tagger/releases/latest)

<sub>or [scan a QR code](#install) · [How it was built](CASE_STUDY.md) · [Features](#features)</sub>

| | |
|:---:|:---:|
| <img src="screenshots/01-artists-library.jpg" alt="Artists tab showing 2,417 artists and 15,231 songs, each artist row carrying a four-cover mosaic" width="340"> | <img src="screenshots/02-now-playing.jpg" alt="Now Playing: Seduction by Eminem, synced lyrics scrolling over the album art, Repeat and Shuffle shown as labelled capsules" width="340"> |
| **A real library** — 2,417 artists, 15,231 songs, 3,475 albums, scrolling smoothly | **Now Playing** — synced lyrics over the cover, labelled transport controls |

### What you probably can't get elsewhere

- **Real album covers, found from inside the app.** One tap looks the record up and pulls the official artwork from the Cover Art Archive at 1200px — no browser, no saving files by hand, no cropping. Non-square art is squared for you, and it tells you how big what it found is before you keep it.
- **One tap fixes a whole album.** Artist, album artist, year, genre and release type, from MusicBrainz (free, no key) and optionally Google Gemini. It says what it found and leaves a field blank rather than guessing.
- **Built for a big messy library, not a demo.** Developed against a real **15,000-song** collection on a physical phone: virtual-scrolled lists, artwork decoded natively, ~70 rows in the DOM no matter how many songs you own.
- **Cut any song into a ringtone** on a waveform, right in the app — no second app, no file manager.
- **It keeps itself up to date.** Checks GitHub and installs the new version in-app. No store, no account.
- **Nothing leaves your phone** except the metadata lookups you ask for.

### In plain words

You already have music on your phone — downloaded, ripped, moved over from an
old device. This plays it. It never streams, never asks you to sign in, and
never uploads your files anywhere.

The difference from any other player is what it does about the mess. Music that
comes from a downloader usually arrives with the artist missing, no year, no
genre and no cover, so your library is thousands of grey squares you cannot
browse. My Music looks each record up and fills that in — **including the real
album cover** — without you leaving the app or touching a file manager.

- **What it costs:** nothing, and there is nothing to buy inside it.
- **What you need:** an Android phone and your own music files. That is all.
  Looking up tags needs internet; playing does not.
- **Where your music goes:** nowhere. Files stay where they are and are never
  copied or uploaded. The only thing that leaves your phone is a song's
  artist and title, sent to a free music database when you ask it to look
  something up.
- **Do you need a Gemini key?** No. The free music database does most of the
  work on its own. A key only adds a second opinion when that database has
  never heard of a record, and it is free to get.
- **It is not on the Play Store** — you download the file below and install it
  directly, and the app updates itself from then on.

---

⭐ **If My Music is useful to you, please star the repo** — it is how other people find it. Want to support development? [Buy me a coffee](https://buymeacoffee.com/dathaze20j).

---

### AI-assisted metadata repair — before and after

A single-track rip of *Street Cinema* with no album artist, no year and no genre. One tap of **AI Fill** resolves all three automatically, and the button turns to Done.

| Before | After |
|:---:|:---:|
| <img src="screenshots/03-ai-fill-before.jpg" alt="Edit Album dialog before AI Fill: Album Artist, Year and Genre fields are all empty, showing only their grey placeholder text" width="340"> | <img src="screenshots/04-ai-fill-after.jpg" alt="The same dialog after AI Fill: Album Artist reads Sporty Thievz, Year reads 1998, Genre reads Hip-Hop, and the AI Fill button now reads Done" width="340"> |
| Album artist blank, year **Not set**, genre blank — the grey text is placeholder, not a value | Album artist **Sporty Thievz**, year **1998**, genre **Hip-Hop** — then Save All writes it to every track |

---

**A player first.** Browse by artist, album, genre or playlist; queue and shuffle; background playback with lock-screen controls; a home-screen widget; a 5-band equalizer; volume boost; a sleep timer; synced lyrics that follow the song; favorites; search; and artwork throughout.

Built as **pure HTML/CSS/JavaScript with zero build tools** for the web layer, wrapped with **Capacitor 8 and a hand-written native Java plugin** (~2,900 lines) for Android. 662 unit tests, lint and a signed build run on every push.

**How it was built:** the problem, the hardest engineering, the decisions behind it and what is still unfinished are written up in the [case study](CASE_STUDY.md).

**Contents:** [Download](#install) · [Features](#features) · [Android integration](#android-integration) · [Architecture notes](#architecture-notes) · [Gemini key](#getting-a-free-gemini-api-key) · [Building](#building-the-android-apk) · [Tests](#tests-and-linting) · [Known limitations](#known-limitations)

---

## Features

### Playback
- Play/pause, previous/next, seek, and playback speed (0.75× / 1× / 1.25× / 1.5× / 2×)
- Shuffle with Fisher–Yates reshuffling of the remaining queue; repeat off / one / all. **Play means in order** — every Play button turns shuffle off, so an album started from track 1 runs 1, 2, 3. Shuffle is something you ask for, and the shuffle button is how you ask
- **A shuffle of the whole library survives the app being killed.** The running order was only saved when it was under 600 songs, so a 15,000-song shuffle was discarded on every restart and playback fell back to the library in date-added order — which quietly served up the same recently added tracks again. Orders past that size are stored beside the library in IndexedDB and picked back up where they left off
- The next track is preloaded for a seamless handoff, with an optional crossfade up to 8 seconds. The preload re-arms **the moment a track changes** rather than four seconds in, so flicking quickly through songs is as fast on the tenth press as the first — measured at 12 of 12 served from the preload, against 1 of 12 before
- **Previous retraces what you actually played**, by filename rather than by an id the app regenerates at every launch, and the trail is saved — so skipping past something you wanted is still a couple of presses to recover after Android has reloaded the app
- Queue panel — see what's next, add to queue, clear
- 5-band equalizer with presets, in plain words: the bands are named for what they do (Deep bass, Bass, Vocals, Clarity, Sparkle) and each setting reads Normal / A little more / More / Much more / Max rather than a decibel figure, on nine notches you can see and feel. Presets sit on the same notches, so one can be nudged into another
- **Volume boost** for quiet rips — Off / Low / Medium / High (up to +12 dB), picked from a list rather than cycled through. A limiter and a soft ceiling ride the lift down so a loud transient cannot clip: measured at +12 dB the worst peak is 0.98 of full scale, and with the boost off the chain is a true bypass — bit-identical to no processing at all, verified rather than assumed
- **Sleep timer** — 15, 30, 45 or 60 minutes, or the end of the current track. It fades out rather than cutting off, and the menu row shows how long is left so you can check without opening anything
- **Home-screen widget** — cover, title, artist and previous / play-pause / next, updated from the playback service, so the phone can be controlled without unlocking into the app
- Background playback via a foreground service; keeps going with the screen off
- **The battery-optimisation exemption is re-checked, not asked once.** Whether Android may keep playing in the background hangs on that one setting, and phones revoke it on their own — after an update, or when "put unused apps to sleep" sweeps it up. The prompt used to be a one-shot: shown once, dismissed or granted, then never asked again, so a later revocation went unmentioned for good. It is checked at every launch and every return to the app, a dismissal lasts a fortnight rather than forever, and finding it on clears the snooze so losing it later is caught at once
- Survives Android killing the web view to reclaim memory, which another app opening a camera or a video does readily. The address a song plays from does not outlive that, so it is rebuilt from the song's own file reference on demand rather than waiting for a scan — otherwise the song sits in the mini player and the play button does nothing.
- Picks itself back up after a phone call or another app borrowing the speaker, without needing the app reopened. Handing over to another music app stays handed over, and disconnecting headphones or Bluetooth pauses rather than switching to the phone's loudspeaker
- Swipe a song row right to queue it, left to favorite it
- Synced lyrics and playback position restore correctly when you return to the app

### Library
- **Artists** — virtual-scrolled list with a circular album-art mosaic, an A–Z jump strip, and list / 2-column / 3-column views. Sort A–Z, Z–A, or by song count
- **Songs** — virtual-scrolled list built for libraries in the tens of thousands. Sort by title, artist, album (disc then track), year, duration, date added, or most played. Date added comes from when Android first saw the file, and is backfilled for music already in the library; most played counts plays, not recency. Every sort breaks ties on the title, so the order is stable between visits
- **Albums** — 2-column virtual-scroll grid with filter chips (All / Albums / Mixtapes / EPs & Singles) and an A–Z strip. Sort A–Z, by year, or by song count
- **Playlists** — manual playlists, plus four that build themselves: Top Tracks, Last Added (by the date Android recorded for the file, not the order the library happens to hold it in), Recently Played, Favorites
- **Genres** — browse by genre with per-genre counts
- **New downloads appear by themselves** — a mixtape saved since you last opened the app is picked up on launch, tagged and sorted to the top of Last Added, with no rescan to run. Adding only, never removing: a memory card that has not mounted yet, or a scan that comes back short, would otherwise read as thousands of deletions and take their tag edits with them
- **Favorites** — heart any song; available as its own view
- **Search** — across title, artist, album, album artist, genre, and featured artists. Artists first, then albums as cover cards, then songs, with All / Artists / Albums / Songs filters carrying their counts. Albums match on the artist as well as the title, so searching a name finds their records rather than only the one album whose title contains it, and on a guest credit or featured-artist field too, so a verse can be followed to the record it lives on. Album results run in three tiers — records filed under that exact name, then names that merely start the same way, then records they only guest on — and oldest first within each, the same order the artist's own page uses. A name has to match a whole word or the start of one, so searching "Nas" leads with *Illmatic* rather than *Aijuswanaseing*, while a half-typed "Illm" still finds it. Covers come ten to a view, five to a row, and the Albums tab spreads out to three across with the artist and song count under each. The mixed list shows a handful of each kind with a See all beneath, so an artist with 47 albums does not bury the songs. Enter dismisses the keyboard rather than leaving it over the results

### Now Playing
- Full-screen album art with ambient colour sampled from the artwork
- Blurred background matched to the current cover
- Tap the album or artist name to jump straight to that page
- Synced lyrics (LRC) with live line highlighting, in portrait and landscape
- Repeat and shuffle are labelled capsules rather than bare glyphs — they say what they are, fill in solid when active, and are a fixed width so the transport does not shift as the label changes. Speed, add-to-playlist, the queue, the equalizer and the tag editor sit behind the ⋮ menu in the header
- **Cut a ringtone out of the song, on a waveform.** The ⋮ menu offers ringtone, notification sound and alarm; each opens a trimmer with the waveform drawn, two handles, and Preview, so you can take the 30 seconds you actually want rather than the first 30 the file happens to start with. Up to 40 seconds, or **Whole song** in one tap. The clip is written as its own file, deliberately — flagging your song as a ringtone would hide it from the library scan and it would vanish from the app
- **It tells you which song is in use, and takes it back off.** A pill on the trim screen reads **✓ In use — tap to remove** or **○ Not in use — tap to set**, and the menu rows carry the same check, so you never have to guess which song is your ringtone. Setting one does not close the screen; the pill lights up where you are already looking
- **Ringtone & Alerts** in the side drawer handles all three: put back what you had before My Music changed it, pick any sound on the phone, or set it to **Silent**. The app records what was there the first time it changes each one, because Android has no way to ask what a phone originally shipped with
- The first time on a phone Android has to be told to allow this; the app completes the job on the way back from that screen rather than making you press the same button a second time, which reads as the first press having failed. It also reads the setting back afterwards and says so if Android declined, rather than reporting a ringtone that is not set
- Swipe the artwork left or right to change track. Swiping up and down still scrolls the lyrics, and a tap still shows and hides them

### Tagging

#### Filling in what's missing

- **MusicBrainz lookup** — free, no key; year, genre, release type, and artist credit. Results take priority over AI guesses. The release group is looked up in full, so the year is the record's original release date rather than the date of whichever pressing a search happened to return, and the genre is the album's own. Five releases are requested and the earliest date any of them carries is used when the release group cannot be reached — they all arrive in the same response, so the extra candidates cost nothing and rescue the common case where the best match has no date but an older pressing beside it does. Falls back to the artist's genre when a release is too obscure to be in the database
- **Requests are queued a second apart**, which is the rate MusicBrainz asks for, and a refusal is waited out and asked again. One fill needs two or three requests, and firing them together meant the one carrying the year was routinely turned away — which is why the year used to take several taps while the album name came back immediately. Answers are kept for the session, so a second song off the same record fills instantly
- **Both lookups run at once**, and both are given the tidied album name, so a file called `Album_-_II` is searched for as `II`
- **Genres are spelled one way** wherever they come from — the file's own tag, MusicBrainz's lowercase free text, or the model. "RB", "rnb", "R&b" and "Rhythm and Blues" all resolve to `R&B`, and acronyms survive (`EDM`, not `Edm`). Matching is done on a flattened key so punctuation cannot invent a new genre, and phrases are matched longest-first so `east coast hip hop` stays `East Coast Hip-Hop`. Anything unrecognised is title-cased and otherwise left alone. Genres already in the library are corrected once, silently, on upgrade
- **Google Gemini** (optional) — fills whatever MusicBrainz didn't, including subgenre and featured artists
- **The artist is filled from whoever the record is by** when a song has none of its own. MusicBrainz credits a release rather than a track, so it only ever returns an album artist; without this an album that arrived completely untagged came back with a year and a genre but no artist, which is the one case where there is nothing in the library to copy from either
- **AI Fill says what it found**, and says "no year found" when it could not find one, so an empty field always means something definite
- **AI Fill glows when there is something to fill** — a slowly turning colour ring around the button whenever the record is missing an artist, album, album artist, year or genre, counting the "Unknown Artist" MediaStore writes in for an untagged file as a gap rather than an answer. It is off on a fully tagged song by design: a ring that is always lit stops being read within a week, and pressing AI Fill on tags that are already right spends a lookup and risks trading a correct tag for a database's guess. Reduced-motion settings keep the ring and stop the spin
- **Select several songs** — inside an album, an artist, a genre or a playlist, hold one to start, then tap each, or **All** to take the whole list you are in (every song on the Songs tab, not only the rows on screen); tapping All again clears it. The bar then offers **Edit Tags** and **Delete** for what you picked — deleting from the bar asks first, since it sits next to Edit Tags and a mis-tap would take the whole album. The Artists and Songs tabs deliberately have no such mode: holding a row there triggered it by accident far more than it was ever wanted
- **Album batch editor** — retag every song in an album at once, including the one currently playing and any track carrying a guest credit. The album-artist field starts blank when songs are untagged, so saving never overwrites correct tags with "Unknown Artist", and a guest's name is never overwritten with the lead artist's
- **Per-song editor** — full metadata, album art picker, AI fill, and a lyrics field (plain or LRC)

#### Cover art, found from inside the app

The pencil on the artwork offers three routes, and the first is the one most players make you leave the app for.

- **Find cover art** — looks the record up on MusicBrainz and fetches the official cover from the **Cover Art Archive at 1200px**. It tells you how big what it found is, and offers the web search instead when that is too small to be worth keeping. The archive only generates 250, 500 and 1200, and asking it for any other size gets you the raw upload — often smaller and the wrong shape — so it never asks for anything else and never enlarges past what the archive actually holds
- **A cover that is not square is squared for you**, without asking. Within 15% of square it is stretched closed, which is invisible and keeps every corner — the sides are where a parental advisory mark sits. Beyond that, where the frame holds something other than the cover, it is cropped from the middle. The same rule applies to art embedded by other taggers on its way to the screen, and a file you pick yourself goes through the same size and quality, so found art and chosen art cannot look out of place beside each other
- **Search the web for it** — opens a picture search for that album in Chrome by name, because the results are opened and saved from there afterwards and an in-app browser is a dead end
- **Choose from phone** — the picker it has always been

Coverage is good for released records and poor for mixtapes that were never catalogued, so a miss offers the search rather than giving up. Artwork already on a song is never replaced without asking, and none of this is wired into AI Fill, which still leaves covers alone.

#### Everything else

- **Get lyrics / Resynchronize** — one button on the Release Type line, labelled for whichever job it is about to do: **Get lyrics** when the lyrics box is empty, **Resynchronize** when it already holds something, changing as you type. Lyrics only move with the music when each line carries a `[mm:ss.xx]` stamp. Lyrics taken from a file's own tags, or fetched when only a plain copy existed, sit still while the song plays, and the automatic lookup gives up on a song the moment it holds any lyrics at all — so one untimed copy used to be permanent. The button on the Release Type line asks again on purpose, using the title and artist as they stand in the form, so correcting a misspelled title and then pressing it finds the right song. It fills an empty lyrics box with whatever exists, but will not replace lyrics you already have with another untimed copy, and it says plainly when there is no connection rather than sending you off to check tags that were never the problem
- **Filename parsing** for untagged files — strips track numbers, `(prod. by …)`, and `(Official Audio)`-style noise, splits `Artist_-_Title` into its parts, converts underscores back to spaces, and pulls featured artists out into their own field
- **Album name cleaning** — strips an uploader's `Album -` or `Mixtape -` label and tags like `[320kbps]`, so `Album_-_The_Blixky_Tape` becomes `The Blixky Tape`. Real names such as `The Album`, `LP1` and `Aquemini (Deluxe Edition)` are left alone
- **Look up every untagged album at once** — one pass over every album with no artist, paced to MusicBrainz's roughly one request a second, with a progress bar and a Stop that keeps whatever has been found so far. Each album is saved as it completes, and only empty fields are filled — including the artist, since an album can be filed under no album artist while its tracks are correctly credited, and an album is only counted as untagged when a song on it genuinely has no artist
- **The artist is read out of the album title** when nothing else knows it. A bootleg compilation like "Best of Nas - Anniversary Edition" is in no database and has no tagged track to copy from, but names its artist in the title. Matched whole-word against artists already in the library, longest name first, so "Nashville" is never read as Nas and "Lil Wayne" beats "Lil"
- **Unfinished downloads are marked in the song list** — Android reports the file as empty or a few KB, which is knowable from the scan rather than by tapping it and waiting for the error. Albums made up entirely of them are skipped by the bulk lookup
- **Fix unknown artists from their albums** — a file with an empty artist tag lands under "Unknown Artist" even when the rest of its album is tagged, splitting one record between a real artist and the unknown pile. The overflow menu offers to give those songs the name the rest of their album agrees on, reporting the count and the albums first. Only where there is one clear answer: a vague album title, two artists sharing a title, or an album with nobody named on it are all left alone, and a guest credit does not count as a disagreement
- **Junk value filters** — the 1970 Unix-epoch year that corrupt ID3 tags produce, and genre fields holding `Genre:` or `Unknown`, are treated as empty rather than shown as values
- Custom album art applies everywhere it should: song rows, album grid, artist mosaic, and artist avatars — in an avatar it takes its own album's place among the four rather than replacing them

### Sharing
- **Android share sheet** — send a song, an album, or a selection to any app that handles audio, including Bluetooth and Quick Share
- **WiFi sharing** — an on-device HTTP server plus a natively generated QR code, so any phone on the same network can download the actual audio files. Multiple songs are streamed as a ZIP
- **Share This App** — a QR code anyone can scan to install it, or a link to copy. No account, no store, no server: the code points at the latest release
- **Rate This App** — for people who are not developers and have no GitHub account, which is most of them. It offers the star as one option among several rather than assuming it, and explains what GitHub is first instead of dropping someone on a sign-in page

### Backup and Restore
- **Export** writes a JSON backup to your Downloads folder containing every manual edit, your playlists, favorites, play counts and play history, profile name, and profile photo. Play history lives on the song records rather than in the edits store, so a backup without it restored every tag you had fixed and still came back with "Most played" empty
- **Import** merges a backup back in — safe to run repeatedly, and it never wipes what's already there. Play counts merge upward, so importing an older backup never lowers a count. Playlists merge by identity and then by name: one the backup does not know about is left alone, one you both have gains any songs it is missing, and one you have since deleted comes back. Nothing is ever removed from a playlist, since a song taken out on purpose should stay out. Backups written before play history was included still import
- Designed so your tagging work survives reinstalling the app

### Staying Current
- **The app says when an update is out.** On launch, well after the library has loaded, it quietly asks GitHub whether a newer release exists and, if one does, shows a strip at the bottom of its own screen — **Update Now** or dismiss. Update Now opens the same dialog the button has always opened; nothing downloads without a press. Dismissing holds it for a day, and the drawer keeps a dot on the update row so the news does not disappear with the strip. No Android notification, no permission, no push, no backend. At most one request a day: the result is remembered, so a launch inside that window needs no network at all, and a failure of any kind is silent
- **Check for Updates** in the side drawer goes straight to the newest version, however many releases have come out since yours, then **downloads and installs it in the app** — no browser, and no download left sitting at 100% waiting on a scan that never finishes. It reads the whole release list and picks the highest version number that has an APK attached, rather than trusting GitHub's "latest" pointer, which means most recently *created* and reorders if a release is edited or re-published. If you are several behind it says so, so it is clear one jump covers all of them
- The first update asks for Android's permission to install apps. That is a one-time switch; after that updating is two taps
- **The update downloads in the background.** The dialog used to hold the screen and ask to be left open; it can be dismissed now and a slim bar below the tabs keeps you posted, with the installer opening when it is ready
- **Download is always on screen.** The dialog is a column with one scrolling part: a release with several lines of notes used to push the button below the fold, so the first thing an update asked of you was to go looking for how to take it. Only the notes scroll; the title and buttons are pinned
- **The update row in the menu is hard to miss** — a tinted row with a lit edge, the label in the app's colour and a dot that pulses, rather than a single 8px dot. The pulse is dropped under `prefers-reduced-motion`
- **The pre-1.9.0 copy of the app is detected and can be removed in one tap.** The applicationId changed in 1.9.0, so Android treats the old install as a separate app: same name, same icon, unreachable by any update released since, pinned at v1.8.4. Opening it by mistake shows an old version whose update prompt never clears, because updating it installs *this* app instead. A banner offers to uninstall it; cancelling Android's confirmation brings the banner back next launch, and it stops once the package is gone. The manifest declares that one package in `<queries>` and nothing else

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

**Why a native plugin instead of a plain WebView wrapper**

The web layer uses the File System Access API on desktop, which Android does not support. Rather than ship a weaker mobile experience, the repo includes a plugin that owns scanning, permissions, artwork, tag writing, deletion, sharing and background audio. The same UI JavaScript runs unchanged in a desktop browser tab and in the installed app.

**Virtual scroll**

Song, artist, and album lists render only the visible window plus a buffer — about 70 rows exist in the DOM at any moment regardless of library size. The album grid renders rows of two cards inside a single offset container rather than positioning each card.

**Album art pipeline**

Art is decoded natively, scaled, and JPEG-compressed before crossing the bridge. A three-level cache — in-memory LRU, then IndexedDB, then native decode — means each cover is decoded at most once per session, and `IntersectionObserver` ensures only visible cards trigger a decode.

**Edit persistence**

Manual edits live in their own IndexedDB store (`manual_edits`), keyed by content URI with a filename fallback, and are re-applied on top of every fresh MediaStore scan. Edits therefore survive a full rescan and are never clobbered by Android's stale metadata. Deleting a song also deletes its saved edits, so a file later downloaded under the same name does not silently inherit them.

**Song ids last one session**

`genId()` mints ids at scan time and nothing writes them to storage, so an id is a handle on the object graph as it currently stands — not a name for a song. A scan reuses the entry it can match by content URI and then by filename, so those ids survive it; one it cannot match becomes a new object with a new id and the entry it replaced is dropped. `repointAfterScan` therefore moves the queue, the playing song and any preloaded track onto the surviving entries, and a song the scan did not return is kept rather than dropped, since playback is running off it and one missed card is not evidence a file is gone. Anything resolving a song by id passes `songFromRow` a key as well — the song itself where it has it, so that a content URI which has itself gone stale falls through to the filename instead of being the one value that cannot match.

**How songs are grouped into albums**

An album is keyed by its name plus its album artist, with a featured artist stripped. A track credited to two people — "Sheek Louch/Dave East" on an otherwise solo EP — used to key differently from the rest of the record and became a one-song album sitting beside it, which is where most stray one-song albums in a large library come from.

A joint credit is now folded into the lead name, but only where the same album already exists under that lead. That guard is what makes splitting on `/` safe: "Back in Black" by "AC/DC" would need an album of that name by "AC" to fold into, so real names containing a separator — AC/DC, "Earth, Wind & Fire", "Tyler, The Creator" — are never touched. The fold is computed once per library into a lookup table, and every album view reads its key from the same function, because two callers deriving it differently is exactly how an album splits in half.

An artist's album card carries the album's own key rather than that artist's name, so a guest verse on somebody else's record opens that record. Handing back the wrong key was what produced a card reading "1 song" that opened onto "0 songs". The album view also re-resolves a key that finds nothing, so no route can reach an empty album page.

**What happens when the app opens**

Only part of a large library fits in `localStorage`, so that part goes on screen immediately and IndexedDB corrects it a moment later. The visible cost is that the song and artist counts climb for a fraction of a second on a big library, and **four releases have now tried to remove that**. Two held the first paint back until everything had loaded — on fifteen thousand songs that is about a second of blank screen, a worse trade than the correction it avoids. A third filled that second with an opening on the app icon; it measured perfectly in a desktop browser and was worse on a real phone, because the app showed through before the cover did and it read as an extra transition. A fourth touched only the launch theme's background colours, which should have been strictly smoother and instead made the launch blink noticeably more.

All four were reverted. Whatever is wrong is in how this particular WebView paints a launch, and a desktop browser does not reproduce it, so there is a comment in `www/app.js` saying not to try a fifth time without a way to watch what the device actually does. Opening fast wins.

What did need fixing was the redrawing. Every stage of startup — the restored view, the library arriving, the stored artwork, the native bridge check — asked for the whole list to be torn down and rebuilt, and the bridge check was registered on `deviceready` plus three timers and ran its full body every time, re-converting every playback address and re-querying MediaStore on each pass. Six visible rebuilds, measured with a `MutationObserver` on the list container against a 4,000-song library. The bridge check now runs once per launch, and a redraw that would draw the identical screen is dropped — compared by a signature of everything the view depends on, so a redraw that *would* change something still happens.

That bridge check also used to run before the library had finished loading, which meant comparing the `localStorage` preview against the phone, concluding the library had been truncated, and rebuilding it from Android's copy with most songs' metadata missing from the comparison. It waits now.

**Resuming after an interruption**

Playback happens in the WebView, and Chromium requests audio focus for the element it plays. A second request from the playback service revoked Chromium's, Chromium paused on the loss, and a press of play started and stopped the song in one go — so the service must not request focus, and cannot use an `OnAudioFocusChangeListener`.

Resuming was therefore tied to the app becoming visible again, which never happens: nobody reopens their music app after hanging up the phone. The service now watches instead of claiming, polling two readings that need neither a permission nor a focus request — `getMode()` returns to `MODE_NORMAL` once a call ends, and `isMusicActive()` goes false once nothing else holds the speaker. When both clear it broadcasts a resume into the WebView. If another music app took over for good, `isMusicActive()` stays true and playback is never taken back.

`ACTION_AUDIO_BECOMING_NOISY` is watched alongside it. That broadcast is only an announcement — Android sends it a moment before moving the sound to the loudspeaker so an app can pause itself, and pauses nothing on the app's behalf — so the service forwards it to the WebView as a pause, where the audio actually lives. It is recorded as a deliberate pause, not an interruption: a disconnect does not end, so nothing should pick it back up. It also cancels the resume watch and blocks a new one briefly, because a disconnect looks identical to the end of a call from these two readings and would otherwise start the track on the speaker it was just taken off. If that receiver cannot be registered the watch does not run at all.

**Where an artist's four covers come from**

The circle beside an artist and the mosaic on their page are built from the same albums, sorted by year, because they were once built from different things and disagreed. `artistCollageHTML` took the first four of `getArtistAlbums`; `getArtists` took the first four distinct covers in raw `songs` order, which is no order at all — so tagging a 24-track compilation to an artist put its cover at the front of their circle.

A cover the user picked by hand was worse: it was handled by a branch that ran *before* the mosaic and drew that one cover alone at full size, so one custom cover anywhere in a catalogue became the whole avatar and no amount of ordering the data behind it made any difference. There is now a single path — `avatarUris` prefers an album's hand-picked cover over its MediaStore URI and returns four in album order — and `fetchThumbnail` resolves a `data:` URI straight through so a hand-picked cover renders inside the mosaic rather than being sent round a cache that would lose it.

**Why a song is asked for twice**

Playback goes through Capacitor's local HTTP server, which derives the Content-Type of what it serves from the URL path alone. `convertFileSrc` turns a content:// URI into `/_capacitor_content_/media/external/audio/media/1234` — no file extension — so `URLConnection.guessContentTypeFromName` returns null and the stream sniffer behind it recognises neither MP3, M4A, FLAC, OGG nor WMA. Every song is therefore served with no Content-Type at all, leaving Chromium to identify the file from its bytes. It manages for most and gives up on the rest with `MEDIA_ERR_SRC_NOT_SUPPORTED`, which is why a file that plays in every other player on the phone could fail here: a native player decodes it directly and no Content-Type is ever involved.

A song whose element errors is retried against `convertFileSrc(nativePath)`, whose path ends in `.mp3` or `.m4a` and so gets a real type. The content URI stays the primary route because it is the one Android guarantees, while path access depends on the media permission reaching that file; the fallback only ever runs after a failure, so nothing that already works changes. `_nextPlaybackUrl` tracks which URLs a song has been through, so each is tried once and "can't play" means every route failed.

**Writing tags to a file that is playing**

Android will not let the app rewrite a file the media player currently has open, so retagging an album used to write every file in it except the one being listened to — and the failure was discarded, so the only sign was that one song staying behind. A write that fails on the playing file is now held and retried once playback moves on, which is when the file is released. The queue is keyed by content URI, gives up after three attempts, and lives in memory: the edit itself is already in the edits store, so the worst case is a file whose tag catches up on the next run rather than immediately.

**Activity results**

Capacitor routes an Android activity result to a plugin only if the request code is declared in the `requestCodes` element of `@CapacitorPlugin`, which defaults to empty. Every flow that needs a system dialog — delete, tag-write consent, storage access — declares its code there. Without it those calls hang forever with no error, since neither the success nor the failure path is ever reached.

**Surviving Google's API changes**

The Gemini integration is built to absorb changes rather than break on them, after Google changed both the key format and the endpoint mid-2026:

- Keys are sent in the `x-goog-api-key` header, which carries both the newer `AQ.` auth keys and the older `AIza` standard keys. The query parameter remains only as a fallback
- The model is discovered from the API and ranked rather than hardcoded, with a built-in list as backup so a failed listing call cannot end the check
- A model that refuses `:generateContent` and names the Interactions API is retried there. The endpoint that answered is remembered, but treated as a shortcut — if another model will not answer there, the other endpoint is tried and relearned
- The Interactions request shape is negotiated: Google names the field it rejects, so the plausible shapes are tried in order and the accepted one is kept
- The key's state is shown permanently in the menu with the reason in plain words, not in a tooltip a phone cannot display

**Release automation**

Tagging a version, or dispatching the release workflow, decrypts the signing keystore from a repository secret, builds a signed APK and AAB, verifies the signature with `apksigner`, and publishes a GitHub Release. Release notes come from the matching `CHANGELOG.md` section, falling back to commit subjects if none exists. The workflow is re-runnable against an existing tag. It refuses to publish anything unsigned.

---

## Getting a Free Gemini API Key

1. Visit **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)**
2. Sign in and create a free key — use the copy button rather than selecting it by hand
3. In the app: side drawer → **Set Gemini API Key** → paste

The setup screen reads your clipboard, says whether what it found looks like a key, and tests it against Google before saving. The menu then shows whether the key is working and, if not, why.

MusicBrainz needs no key at all.

---

## Install

Download the latest signed APK from the [**Releases**](https://github.com/dathaze20/music-player-tagger/releases) page and open it. Android will warn that your browser is not allowed to install apps — tap Settings, allow it, go back, and install.

Or point your phone's camera at this:

<img src="docs/qr-download.png" width="180" alt="QR code linking to the latest My Music release">


After that first install the app updates itself: **Check for Updates** in the side drawer fetches and installs new versions without leaving the app. Updates install straight over the top; nothing is lost.

Requires **Android 7.0 (API 24)** or newer.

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

## Tests and Linting

```bash
npm install
npm test     # vitest — filename/LRC parsing, time formatting, HTML escaping, album grouping
npm run lint # eslint over the shipped app in www/
```

**662 tests across 25 files**, and both run in CI on every push alongside a signed build.

Six of the tests pin a security fix: a song's own tags could once run code inside the app. A failed cover fell back to a coloured placeholder built by writing the song's title into JavaScript inside the markup — apostrophes were escaped, backslashes were not, so the right pair of characters in a title stopped being text and started being instructions, with access to the app's data including the saved API key. Files downloaded from anywhere can be tagged with anything. There is no JavaScript in that markup any more, so the class of problem is gone rather than patched; restoring the old version fails four of the six tests.

---

## Known Limitations

- **SD card tag writing** is implemented natively but no UI triggers the permission request, so it cannot currently be used.
- **Damaged audio files** cannot be played. The WebView uses Chromium's decoders, which reject some truncated or malformed downloads. The app reports the reason and the file's extension, including the file size when a download is incomplete, so a broken file is easy to tell apart from an unsupported format. A file that fails is retried by its real path first — see the architecture note on Content-Type above — so only files Chromium genuinely cannot decode reach this state.
- **Crossfade and the equalizer** rely on the Web Audio API and are unavailable on files the WebView cannot decode.
- **Automated tests cover logic, not the device.** Filename, LRC and time parsing, album grouping, artist-page navigation, and — since the playback bugs of v1.9.36–38 — queue position, the gapless preload, shuffle, the back-trail and session restore. They are lifted out of `app.js` by name, since it has no exports, and driven in a real browser where behaviour rather than wording is the point. Scanning, tag writing and the native layer are still verified by hand on a device, and so is anything whose cause is the phone's own storage speed.
- **AI Fill cannot always find a year.** A release missing from MusicBrainz, or one whose title is too short or generic to search on, may come back with a genre but no year. The app leaves the field empty and says "no year found" rather than estimating, since a confident wrong year is worse than a blank one — type it in yourself in that case.
- **A tag write deferred while a song is playing is lost if the app closes first.** The change is still saved in the app and the library stays correct; only the tag inside the file waits for the next edit. The pending queue is deliberately in memory rather than persisted.
- **Music can still stop when Android reclaims memory.** Audio plays through an `<audio>` element inside the WebView, so the playback service owns the MediaSession and the notification but not the sound itself. When Android destroys the WebView — which it will, under memory pressure, when another app opens a camera or a video — the audio goes with it, and the lock-screen controls are left pointing at a player that no longer exists. Keeping the battery exemption alive makes it far less frequent and the player now repaints instantly on return, but neither is a cure. The cure is moving playback to ExoPlayer in the foreground service, which also means rebuilding the equaliser, volume boost and crossfade on Android's own audio effects rather than Web Audio. Not yet done.
- **Android only.** The web layer runs in any Chromium browser, but every native capability is Android-specific.

---

## License

MIT — see [LICENSE](LICENSE).
