<img src="icon-512.png" width="110" alt="My Music app icon — a neon music note with a city skyline and the Brooklyn Bridge inside it">

# My Music — Smart Music Player

[![Latest release](https://img.shields.io/github/v/release/Dathaze20/Music-Player-Tagger?label=download&color=00bfa5)](https://github.com/Dathaze20/Music-Player-Tagger/releases/latest)
[![Tests](https://img.shields.io/github/actions/workflow/status/Dathaze20/Music-Player-Tagger/test.yml?branch=main&label=tests)](https://github.com/Dathaze20/Music-Player-Tagger/actions/workflows/test.yml)
[![Build](https://img.shields.io/github/actions/workflow/status/Dathaze20/Music-Player-Tagger/build-apk.yml?branch=main&label=build)](https://github.com/Dathaze20/Music-Player-Tagger/actions/workflows/build-apk.yml)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![Android 7.0+](https://img.shields.io/badge/Android-7.0%2B-3ddc84)

**An Android music player that repairs your library while you listen.**

Fifteen thousand songs collected over the years is a library you can't browse: half the files have no artist, no year, no cover, and a filename where the title should be. My Music plays what is already on your phone and fills that in as you go — artist, album, year, genre, release type and **the real album cover** — from MusicBrainz and the Cover Art Archive. No account, no upload, no subscription.

Built and used every day against a real 15,000-song collection on a physical phone, not a demo set.

### [⬇ Download the APK](https://github.com/Dathaze20/Music-Player-Tagger/releases/latest)

<sub>or [scan a QR code](#install) · [How it was built](CASE_STUDY.md) · [Features](#features)</sub>

| | |
|:---:|:---:|
| <img src="screenshots/01-artists-library.jpg" alt="Artists tab showing 2,417 artists and 15,231 songs, each artist row carrying a four-cover mosaic" width="340"> | <img src="screenshots/02-now-playing.jpg" alt="Now Playing: Seduction by Eminem, synced lyrics scrolling over the album art, Repeat and Shuffle shown as labelled capsules" width="340"> |
| **A real library** — 2,417 artists, 15,231 songs, 3,475 albums, scrolling smoothly | **Synced lyrics that follow the song**, line by line over the cover, in portrait and landscape |

### What you probably can't get elsewhere

- **Real album covers, found from inside the app.** One tap looks the record up and pulls the official artwork from the Cover Art Archive at 1200px — no browser, no saving files by hand, no cropping. Non-square art is squared for you, and it tells you how big what it found is before you keep it.
- **One tap fixes a whole album.** Artist, album artist, year, genre and release type, from MusicBrainz (free, no key) and optionally Google Gemini. It says what it found and leaves a field blank rather than guessing.
- **It does not slow down as your library grows.** Virtual-scrolled lists keep about 70 rows in the page no matter how many songs you own, and artwork is decoded natively off the main thread.
- **Cut any song into a ringtone** on a waveform, right in the app — no second app, no file manager.
- **It keeps itself up to date.** Checks GitHub and installs the new version in-app. No store, no account.
- **Nothing leaves your phone** except the metadata lookups you ask for.

### In plain words

You already have music on your phone — downloaded, ripped, moved over from an
old device. This plays it. It never streams, never asks you to sign in, and
never uploads your files anywhere.

The difference from any other player is what it does about the mess. Music
pulled in from a downloader — spotDL, a YouTube or SoundCloud ripper, an old
hard drive — usually arrives with the artist missing, no year, no genre and no
cover, so your library is thousands of grey squares you cannot browse. My Music looks each record up and fills that in — **including the real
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

### AI-assisted metadata repair — before and after

A single-track rip of *Street Cinema* with no album artist, no year and no genre. One tap of **AI Fill** resolves all three automatically, and the button turns to Done.

| Before | After |
|:---:|:---:|
| <img src="screenshots/03-ai-fill-before.jpg" alt="Edit Album dialog before AI Fill: Album Artist, Year and Genre fields are all empty, showing only their grey placeholder text" width="340"> | <img src="screenshots/04-ai-fill-after.jpg" alt="The same dialog after AI Fill: Album Artist reads Sporty Thievz, Year reads 1998, Genre reads Hip-Hop, and the AI Fill button now reads Done" width="340"> |
| Album artist blank, year **Not set**, genre blank — the grey text is placeholder, not a value | Album artist **Sporty Thievz**, year **1998**, genre **Hip-Hop** — then Save All writes it to every track |

---

**A player first.** Browse by artist, album, genre or playlist; queue and shuffle; background playback with lock-screen controls; a home-screen widget; a 5-band equalizer; volume boost; a sleep timer; synced lyrics that follow the song; favorites; search; and artwork throughout.

Built as **pure HTML/CSS/JavaScript with zero build tools** for the web layer, wrapped with **Capacitor 8 and a hand-written native Java plugin** (~2,900 lines) for Android. 662 unit tests, lint and a signed build run on every push.

**Contents:** [Install](#install) · [Features](#features) · [Gemini key](#getting-a-free-gemini-api-key) · [Known limitations](#known-limitations)

**For developers:** [How it was built](CASE_STUDY.md) — the problem, the native layer, the hardest engineering and what is still unfinished · [Building and testing](BUILDING.md)

---

## Features

### Playback
- Play/pause, previous/next, seek, and playback speed (0.75× / 1× / 1.25× / 1.5× / 2×)
- Shuffle with Fisher–Yates reshuffling of the remaining queue; repeat off / one / all. **Play means in order** — every Play button turns shuffle off, so an album started from track 1 runs 1, 2, 3. Shuffle is something you ask for, and the shuffle button is how you ask
- **A shuffle of the whole library survives the app being killed.** A 15,000-song running order used to be discarded on every restart, so playback fell back to date-added order and quietly served up the same recent tracks again. Any size of order is now stored and picked back up where it left off
- The next track is preloaded for a seamless handoff, with an optional crossfade up to 8 seconds. The preload re-arms **the moment a track changes** rather than four seconds in, so flicking quickly through songs is as fast on the tenth press as the first — measured at 12 of 12 served from the preload, against 1 of 12 before
- **Previous retraces what you actually played**, by filename rather than by an id the app regenerates at every launch, and the trail is saved — so skipping past something you wanted is still a couple of presses to recover after Android has reloaded the app
- Queue panel — see what's next, add to queue, clear
- 5-band equalizer with presets, in plain words: the bands are named for what they do (Deep bass, Bass, Vocals, Clarity, Sparkle) and each setting reads Normal / A little more / More / Much more / Max rather than a decibel figure, on nine notches you can see and feel. Presets sit on the same notches, so one can be nudged into another
- **Volume boost** for quiet rips — Off / Low / Medium / High (up to +12 dB), picked from a list rather than cycled through. A limiter and a soft ceiling ride the lift down so a loud transient cannot clip: measured at +12 dB the worst peak is 0.98 of full scale, and with the boost off the chain is a true bypass — bit-identical to no processing at all, verified rather than assumed
- **Sleep timer** — 15, 30, 45 or 60 minutes, or the end of the current track. It fades out rather than cutting off, and the menu row shows how long is left so you can check without opening anything
- **Home-screen widget** — cover, title, artist and previous / play-pause / next, updated from the playback service, so the phone can be controlled without unlocking into the app
- Background playback via a foreground service; keeps going with the screen off
- **The battery-optimisation exemption is re-checked, not asked once.** Background playback hangs on that one setting, and phones revoke it on their own — after an update, or when "put unused apps to sleep" sweeps it up. It used to be asked once and never again, so a later revocation went unmentioned for good. It is now checked at every launch and every return to the app, and a dismissal lasts a fortnight rather than forever
- Survives Android killing the web view to reclaim memory, which another app opening a camera or a video does readily — the address a song plays from is rebuilt on demand rather than leaving the play button doing nothing
- Picks itself back up after a phone call or another app borrowing the speaker, without needing the app reopened. Handing over to another music app stays handed over, and disconnecting headphones or Bluetooth pauses rather than switching to the phone's loudspeaker
- Swipe a song row right to queue it, left to favorite it
- Synced lyrics and playback position restore correctly when you return to the app

### Library
- **Artists** — virtual-scrolled list with a circular album-art mosaic, an A–Z jump strip, and list / 2-column / 3-column views. Sort A–Z, Z–A, or by song count
- **Songs** — virtual-scrolled list built for libraries in the tens of thousands. Sort by title, artist, album (disc then track), year, duration, date added, or most played. Every sort breaks ties on the title, so the order is stable between visits
- **Albums** — 2-column virtual-scroll grid with filter chips (All / Albums / Mixtapes / EPs & Singles) and an A–Z strip. Sort A–Z, by year, or by song count
- **Playlists** — manual playlists, plus four that build themselves: Top Tracks, Last Added (by the date Android recorded for the file, not the order the library happens to hold it in), Recently Played, Favorites
- **Genres** — browse by genre with per-genre counts
- **New downloads appear by themselves** — a mixtape saved since you last opened the app is picked up on launch, tagged and sorted to the top of Last Added, with no rescan to run. Adding only, never removing: a memory card that has not mounted yet, or a scan that comes back short, would otherwise read as thousands of deletions and take their tag edits with them
- **Favorites** — heart any song; available as its own view
- **Search** — across title, artist, album, album artist, genre and featured artists. Artists first, then albums as cover cards, then songs, with All / Artists / Albums / Songs filters carrying their counts. Albums match on the artist as well as the title, and on guest credits, so a verse can be followed to the record it lives on. A name has to match a whole word or the start of one, so searching "Nas" leads with *Illmatic* rather than *Aijuswanaseing*, while a half-typed "Illm" still finds it. An artist with 47 albums does not bury the songs: each kind shows a handful with a See all beneath

### Now Playing
- Full-screen album art with ambient colour sampled from the artwork
- Blurred background matched to the current cover
- Tap the album or artist name to jump straight to that page
- Synced lyrics (LRC) with live line highlighting, in portrait and landscape
- Repeat and shuffle are labelled capsules rather than bare glyphs — they say what they are, fill in solid when active, and are a fixed width so the transport does not shift as the label changes. Speed, add-to-playlist, the queue, the equalizer and the tag editor sit behind the ⋮ menu in the header
- **Cut a ringtone out of the song, on a waveform.** The ⋮ menu offers ringtone, notification sound and alarm; each opens a trimmer with the waveform drawn, two handles and Preview, so you take the 30 seconds you actually want rather than the first 30 the file happens to start with. Up to 40 seconds, or **Whole song** in one tap. The clip is written as its own file, so your song is never flagged as a ringtone and never vanishes from the library
- **It tells you which song is in use, and takes it back off.** A pill reads **✓ In use — tap to remove** or **○ Not in use — tap to set**, and the menu rows carry the same check, so you never have to guess which song is your ringtone
- **Ringtone & Alerts** in the side drawer handles all three: put back what you had before My Music changed it, pick any sound on the phone, or set it to **Silent**
- Android has to be told to allow this the first time. The app finishes the job on the way back from that screen rather than making you press the same button twice, and reads the setting back afterwards so it never claims a ringtone that is not set
- Swipe the artwork left or right to change track. Swiping up and down still scrolls the lyrics, and a tap still shows and hides them

### Tagging

#### Filling in what's missing

- **MusicBrainz lookup** — free, no key; year, genre, release type, and artist credit. Results take priority over AI guesses. The release group is looked up in full, so the year is the record's original release date rather than the date of whichever pressing a search happened to return, and the genre is the album's own. Five releases are requested and the earliest date any of them carries is used when the release group cannot be reached — they all arrive in the same response, so the extra candidates cost nothing and rescue the common case where the best match has no date but an older pressing beside it does. Falls back to the artist's genre when a release is too obscure to be in the database
- **Requests are queued a second apart**, the rate MusicBrainz asks for, and a refusal is waited out and asked again — firing them together meant the request carrying the year was routinely turned away. Answers are kept for the session, so a second song off the same record fills instantly
- **Both lookups run at once**, and both are given the tidied album name, so a file called `Album_-_II` is searched for as `II`
- **Genres are spelled one way** wherever they come from. "RB", "rnb", "R&b" and "Rhythm and Blues" all resolve to `R&B`; acronyms survive (`EDM`, not `Edm`); `east coast hip hop` stays `East Coast Hip-Hop`. Anything unrecognised is title-cased and left alone, and genres already in the library are corrected once, silently, on upgrade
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
- **A cover that is not square is squared for you**, without asking. Within 15% of square it is stretched closed, which is invisible and keeps every corner — the sides are where a parental advisory mark sits. Beyond that it is cropped from the middle. Art from any source goes through the same treatment, so found art and chosen art never look out of place beside each other
- **Search the web for it** — opens a picture search for that album in Chrome by name, because the results are opened and saved from there afterwards and an in-app browser is a dead end
- **Choose from phone** — the picker it has always been

Coverage is good for released records and poor for mixtapes that were never catalogued, so a miss offers the search rather than giving up. Artwork already on a song is never replaced without asking, and none of this is wired into AI Fill, which still leaves covers alone.

#### Everything else

- **Get lyrics / Resynchronize** — one button, labelled for whichever job it is about to do: **Get lyrics** when the box is empty, **Resynchronize** when it already holds something. Lyrics only follow the music when each line carries a `[mm:ss.xx]` stamp, and an untimed copy used to be permanent because the automatic lookup gave up on any song that held lyrics at all. This asks again on purpose, using the title and artist as they stand in the form — so correcting a misspelled title and pressing it finds the right song. It never replaces timed lyrics with an untimed copy, and says plainly when there is no connection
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
- **Export** writes a JSON backup to your Downloads folder: every manual edit, your playlists, favorites, play counts, play history, profile name and photo
- **Import** merges a backup back in — safe to run repeatedly, and it never wipes what's already there. Play counts merge upward, so importing an older backup never lowers a count. Playlists merge rather than overwrite, and nothing is ever removed from one, since a song taken out on purpose should stay out
- Designed so your tagging work survives reinstalling the app

### Staying Current
- **The app says when an update is out.** On launch it quietly asks GitHub whether a newer release exists and, if one does, shows a strip at the bottom of its own screen — **Update Now** or dismiss. Nothing downloads without a press. No Android notification, no permission, no push, no backend, and at most one request a day
- **Check for Updates** in the side drawer goes straight to the newest version, however many releases have come out since yours, then **downloads and installs it in the app** — no browser. It picks the highest version number that has an APK attached rather than trusting GitHub's "latest" pointer, and if you are several behind it says so, so it is clear one jump covers all of them
- The first update asks for Android's permission to install apps. That is a one-time switch; after that updating is two taps
- **The update downloads in the background.** The dialog used to hold the screen and ask to be left open; it can be dismissed now and a slim bar below the tabs keeps you posted, with the installer opening when it is ready
- **Download is always on screen.** The dialog is a column with one scrolling part: a release with several lines of notes used to push the button below the fold, so the first thing an update asked of you was to go looking for how to take it. Only the notes scroll; the title and buttons are pinned
- **The update row in the menu is hard to miss** — a tinted row with a lit edge, the label in the app's colour and a dot that pulses, rather than a single 8px dot. The pulse is dropped under `prefers-reduced-motion`
- **The pre-1.9.0 copy of the app is detected and can be removed in one tap.** The applicationId changed in 1.9.0, so Android treats the old install as a separate app — same name, same icon, pinned at v1.8.4 and unreachable by any update since. A banner offers to uninstall it, and stops once the package is gone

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

## Known Limitations

- **SD card tag writing** is implemented natively but no UI triggers the permission request, so it cannot currently be used.
- **Damaged audio files** cannot be played. The WebView uses Chromium's decoders, which reject some truncated or malformed downloads. The app reports the reason and the file's extension, including the file size when a download is incomplete, so a broken file is easy to tell apart from an unsupported format. A file that fails is retried by its real path first — see [why a song is asked for twice](CASE_STUDY.md#why-a-song-is-asked-for-twice) — so only files Chromium genuinely cannot decode reach this state.
- **Crossfade and the equalizer** rely on the Web Audio API and are unavailable on files the WebView cannot decode.
- **Automated tests cover logic, not the device.** Filename, LRC and time parsing, album grouping, artist-page navigation, and — since the playback bugs of v1.9.36–38 — queue position, the gapless preload, shuffle, the back-trail and session restore. They are lifted out of `app.js` by name, since it has no exports, and driven in a real browser where behaviour rather than wording is the point ([details](BUILDING.md#tests-and-linting)). Scanning, tag writing and the native layer are still verified by hand on a device, and so is anything whose cause is the phone's own storage speed.
- **AI Fill cannot always find a year.** A release missing from MusicBrainz, or one whose title is too short or generic to search on, may come back with a genre but no year. The app leaves the field empty and says "no year found" rather than estimating, since a confident wrong year is worse than a blank one — type it in yourself in that case.
- **A tag write deferred while a song is playing is lost if the app closes first.** The change is still saved in the app and the library stays correct; only the tag inside the file waits for the next edit. The pending queue is deliberately in memory rather than persisted.
- **Music can still stop when Android reclaims memory.** Audio plays through an `<audio>` element inside the WebView, so the playback service owns the MediaSession and the notification but not the sound itself. When Android destroys the WebView — which it will, under memory pressure, when another app opens a camera or a video — the audio goes with it, and the lock-screen controls are left pointing at a player that no longer exists. Keeping the battery exemption alive makes it far less frequent and the player now repaints instantly on return, but neither is a cure. The cure is moving playback to ExoPlayer in the foreground service, which also means rebuilding the equaliser, volume boost and crossfade on Android's own audio effects rather than Web Audio. Not yet done.
- **Android only.** The web layer runs in any Chromium browser, but every native capability is Android-specific.

---

## License

MIT — see [LICENSE](LICENSE).

---

⭐ **If My Music is useful to you, please star the repo** — it is how other people find it. Want to support development? [Buy me a coffee](https://buymeacoffee.com/dathaze20j).
