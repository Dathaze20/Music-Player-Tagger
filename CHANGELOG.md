# Changelog

What changed in each release, in plain language. The release workflow reads the
section matching the tag it is building and publishes it as the release notes,
so this file is what people see on the download page.

Add a `## vX.Y.Z` section before tagging. Without one, the notes fall back to
the commit subjects since the previous tag.

## v2.2.1

- **The restart message now tells you which of two different things
  happened.** Android says whether the page actually crashed or whether it
  simply took the memory back for something else — the app has recorded that
  since the protection shipped, and then ignored it, calling both a bad Play
  Store update to Android System WebView.

  A crash still says that, because that is usually the cause. A memory
  reclaim now says so instead: it is normal, it is not a fault, and it is
  more likely with a big library, a low battery, or another app playing.

## v2.2.0

- **"Hey Google, play music on My Music" now shuffles**, as it does in the
  app. It was playing your library alphabetically from the letter A, which is
  nobody's idea of putting music on. Say an artist or an album and it still
  plays in its proper order.

- **"Hey Google, next song" works with the app closed** — and so does
  everything else you can press: previous, play, pause, the buttons on the
  notification, the lock screen, and a Bluetooth button.

  None of them did. Every one of those reaches the app's queue the same way,
  through a part of the app that only exists while the app is open. That was
  fine while nothing could play without it. Now a spoken request can, so
  pressing next on the notification of music your phone was audibly playing
  was being ignored.

## v2.1.1

- **Fixed: a song every other app on the phone plays could fail here**, with
  the app itself reporting "Android says it plays, the app could not".

  Songs were being handed to Android's player as a web address pointing at
  the file, rather than as the file. That address is served by the part of
  the app a web page runs in, and it works out a file's type from the
  address alone — which for a song has no file extension on the end, so the
  type came back empty every time and the player was left to identify the
  file from its bytes. It managed that for most of them and gave up on the
  rest.

  Android's player can read the file directly. Now it does. No web address,
  nothing to guess, and nothing that depends on the page still being alive —
  which also means a track can start while the app is closed or recovering.

## v2.1.0

- **"Hey Google, play Stack Bundles on My Music" actually plays now.**

  It reached the app before and then failed with an error the assistant
  couldn't explain. The app was answering by trying to open its own window,
  and Android blocks a background app from doing that — it had been failing
  silently on every phone sold since 2019.

  It plays the music instead, with nothing opening. Say an artist and you get
  their catalogue; say an album and you get it in track order; say a song and
  you get the song. "Play music" with no name shuffles everything.

  Nothing is stored to make this work. Android already keeps a list of every
  song on the phone — the same one Rescan Library reads — so a spoken request
  just asks it, and asks for the matches only.

  Note: played this way it uses the names in the files themselves, not the
  ones you have edited in the app. Open the app and it takes over with yours.

- **Fixed: the app could show an empty Now Playing over music you could
  hear.** If the phone reclaimed the app while music played, or the WebView
  crashed, the music kept going — by design — but the app came back looking
  stopped, and tapping that song restarted it from the beginning. It now
  picks up the song that is already playing.

## v2.0.0

- **The music is played by Android now, not by a web page.**

  Until today the sound came out of a page inside the app, the same kind of
  page a website runs in. Android treats those as something it can freeze the
  moment you look at something else — which is why playback used to get
  fragile when you switched apps, and why the lock screen did not always keep
  up with the track.

  It is now Android's own player, held by a background service the system
  respects. Switching to another app, scanning a code, taking a call: the
  music keeps going. Skipping between tracks is quicker because there is no
  web page in the way. The lock screen follows the song properly.

  The equaliser and the volume boost were rebuilt against Android's audio
  system to match what they did before, note for note — including the three
  stages of the boost, so loud tracks still do not clip.

- **If anything at all goes wrong, the original is still there.** Menu →
  Playback Engine → Original. It is unchanged, and it is in the menu in plain
  sight rather than hidden, because a default you cannot undo is not a safe
  default. Anyone who had already chosen the original keeps it.

## v1.9.50

- **The menu icons match the app now.** They were emoji, which Android draws
  itself in its own colours — so the menu arrived in gold, red and blue
  against a teal app, and looked different on every phone. They are line
  drawings in the app's own colour now. Every word is exactly as it was.

- **Buttons you can actually hit.** Android asks for 48x48 and most of the
  Now Playing screen was under it. Worst were the album and artist names —
  they are buttons that jump to that album or artist, and they were 16 pixels
  tall. They are 48 now, grown by padding, so nothing looks any different.

- **"Repeat 1" no longer gets cut off.** Both capsules were pinned to a fixed
  62px, which is the exact width of that label and a crop of anything wider —
  and Android makes text bigger when you turn the font size up. At 115% the
  word was already being clipped. They take the width the words need now, both
  the same so the play button stays dead centre, and where five controls no
  longer fit a line the whole row scales together instead of cropping a word.
  They stay beside the forward and back buttons at every size.

- **Repeat, Shuffle and the heart buzz when pressed.** They were silent where
  the transport buzzes, which reads as the tap not landing.

- **Full screen when you turn the phone sideways.** Held that way the app is
  something you look at from across a room, and the status bar was sitting on
  top of the artwork taking a strip for the clock and the battery. Sideways it
  now gets the whole screen; upright nothing changes. Swipe from the edge any
  time to bring the bars back.

- **A microphone in the search box.** Tap it, say a song, artist or album, and
  it types what it heard — so you can fix a misheard word instead of saying it
  again. It uses Android's own voice input, the dialog you already know, and
  the button only appears on a phone that has it.

- **Fixed: choosing a ringtone from Android's picker could hang.** The result
  had nowhere to be delivered, so the app sat waiting for an answer that never
  arrived.

## v1.9.49

- **The menu now says when you last backed up.** A line under Export Backup:
  "Last backup: 5 days ago", or "about 2 months ago" once it has been a while.
  It turns a colour you will notice once it is over a month old.

- **And a nudge if it has been a month.** One quiet message, no more than once
  a week, and it stops the moment you take a backup.

  This is here because of what the WebView crash actually cost. The crash was
  survivable; the two-month-old backup was not. A backup nobody is reminded of
  goes stale quietly, and the bill only ever arrives on the worst possible day.

  It stays out of your way: a line of text where you are already looking, and
  a message you can ignore. Nothing to dismiss, and nothing on startup. If you
  have just installed the app, or just updated after backing up faithfully for
  months, the clock starts now rather than accusing you on day one.

## v1.9.48

- **The app can now survive the thing that actually broke it.** Android System
  WebView is a part of Android that this app is built on. It updates itself
  through the Play Store — you are not asked and you do not see it happen —
  and when one of those updates is bad, every app built on it crashes.

  That is what went wrong. Not the app, and not the size of anyone's library.
  Android would then offer to undo the WebView update, which sounds like the
  fix and carries its own danger: going backwards can leave information the
  newer version had saved unreadable. That is how a library of tags can vanish
  without anything being deleted.

  The app no longer disappears when that happens. It catches it, closes the
  broken part, and opens again by itself — a blink instead of a crash. No
  recovery dialog, nothing to undo, and nothing put at risk.

- **And it tells you.** Coming back quietly would hide the one thing worth
  knowing. If it ever restarts itself, it says so, and says plainly that it
  was Android's WebView rather than your music, and that nothing was lost.

## v1.9.47

- **Export Backup, actually fixed this time.** v1.9.46 changed how the file is
  written, and that part was a real improvement, but it was not where the
  problem was — so for anyone it was already failing for, nothing changed.

  The export was freezing and closing the app *before* it wrote anything. It
  began by reading every tag edit back out of storage, one record at a time,
  to build a list — except the app already keeps that exact list in memory and
  has done all along. On a large library that meant thousands of records read
  back for no reason, on the thread that draws the screen, and a complete
  second copy of them in memory. That is the freeze, and that is why Android
  closed the app.

  It now uses the list it already has. On a library of fifteen thousand songs
  the whole export takes about a twentieth of a second, and never holds the
  screen for longer than you could notice.

- **If a backup ever does fail, the app will now say where.** When Android
  closes an app there is no error and no message — it is simply gone, and
  every cause looks the same. The export now leaves a note as it goes that
  survives being closed, so the next time you open the app it tells you which
  step it got to and how much it was carrying.

## v1.9.46

- **Export Backup works again on a big library.** It had started freezing the
  app and closing it. Nothing was broken and nothing was lost — the backup had
  simply grown past what the old way of saving could carry.

  The whole backup was being handed over to Android in one piece, and that one
  piece ended up existing four times over at the same moment. A few megabytes
  of backup turned into tens of megabytes of memory all at once, and on a phone
  already holding a large library there wasn't room. It didn't fail politely:
  the app stopped responding and Android closed it.

  It now writes the file in small pieces instead, so the size of your library
  stops mattering. The backup file itself is exactly the same as before.

  This was always going to happen eventually, and to whoever had the most in
  their library — every song you tag and every song you play adds something to
  the backup.

  Backups you already have are untouched and still work. If a save does fail
  now, the half-written file is thrown away rather than left behind, because a
  backup that stops halfway would restore quietly and leave out everything
  after the break.

## v1.9.45

- **A backup now saves your sound settings too.** The equaliser, the crossfade
  length and the volume boost were the one thing a restored backup couldn't
  bring back — which mattered most in exactly the case a backup is for: the app
  set up again from scratch, everything else returned, and the sound not the way
  you had it.

  Backups you already have still work. They just don't carry the sound
  settings, because they were made before this.

## v1.9.44

- **Shuffle really shuffles now.** Two faults, and together they are why it
  kept coming back to the same songs.

  Six of the shuffle buttons weren't shuffling properly. They sorted the list
  with a random answer each time two songs were compared, which sounds like it
  should work and doesn't — the result comes out of the way sorting works
  rather than out of chance. Over 200,000 tries on a 20-song list, the first
  song landed in the first three slots 28% of the time when it should be 15%.
  It was worst on short lists, which is exactly where those buttons are: a
  playlist, an album, one artist.

  The bigger one: when a shuffled queue reached the end and repeat was on, it
  went back to the start of **the same shuffled order**. So the second time
  through an album or playlist you heard it in precisely the order you'd just
  heard it, and the third, and the fourth. It now shuffles again each time it
  comes round, so every pass is its own order.

  Playing something in its own order and repeating it is untouched — that
  still plays in the order you chose.

## v1.9.43

- **Fixed the most likely reason the music stops on its own.** The app kept
  every album cover in your library in memory and never gave any of them back.
  The cache was built for about 25 MB; two lines then raised its own ceiling to
  fit the whole library, which on a 3,500-album collection is closer to 180 MB
  held for as long as the app is open.

  An app that large sitting in the background is the first thing Android takes
  when it needs memory — and when Android takes it, the music stops. Nothing
  inside the player can prevent that, which is why the Back-button fix helped
  but didn't finish the job.

  The limit is now counted in bytes rather than in covers, so it holds whatever
  the size of your library, and the covers are handed back whenever the app is
  off screen. Android asking for memory is now answered instead of ignored.
  Nothing is lost: every cover is also stored on disk, so coming back re-reads
  only what is on screen, in about five milliseconds each.

- Playback itself is untouched in this release.

## v1.9.42

- **A way to measure the skip delay on the phone it actually happens on.**
  Twice now a fix for slow skipping has been judged on a desktop computer and
  come out backwards, because a desktop opens a file instantly and the delay
  being chased does not exist there. One of those attempts shipped and made
  things worse.

  So the app can now time it itself. Tap the version line at the bottom of the
  menu five times and a **Playback Diagnostics** row appears. Start recording,
  skip through ten or so songs the way you normally would, then come back and
  copy the results. It records how long each track change takes to become
  playable, when the seek bar learns the length of the song, when the counter
  starts moving, and the longest the screen was stuck — numbers only, no song
  names and no file paths.

  Nothing about playback changed in this release. Recording is off until
  switched on, and while off it costs one yes-or-no check per screen update.

## v1.9.41

- **Rolled back the playback change in v1.9.40.** The handoff rewritten in
  v1.9.40 made skipping worse rather than better on a real phone, and the seek
  bar froze harder than before, taking much of the screen with it. Playback is
  back to exactly what v1.9.39 did, which was the better version. Nothing else
  from v1.9.39 is affected: Back still leaves the app running instead of
  shutting it down, and the music keeps playing.

  What the change got wrong looks like this. The old code replaced the playing
  file's address with the next one, which told the phone to stop fetching the
  first. v1.9.40 kept the old track playing so it could fade out, which meant
  two songs were being read from storage at the same moment through the one
  small server inside the app. The reading is what the screen was waiting on,
  so asking for two at once made the freeze worse. The short fade on a
  deliberate skip is rolled back with it, since it was part of the same change.

## v1.9.40

- **Skipping is as fast as the song that was already loaded.** The app has
  always fetched the next song ahead of time, into a second player, so Next
  could be instant. It then ignored that: it took the *address* of the loaded
  song, handed it to the player that was already going, and made it load the
  same file all over again from nothing. Every bit of the preparation was
  thrown away on every skip. The two players now swap roles instead — the one
  already holding the song becomes the one you hear, and the one that was
  playing goes off to fetch the next. Nothing is loaded twice.

  This is most likely the same reason the seek bar sat still for three or four
  seconds after a skip: the app could not know how long a track was until
  enough of the file had arrived, and it was starting that wait over every
  time.

- **A song you ask for starts at full volume.** Crossfade was being applied to
  deliberate skips, so pressing Next started the song silent and took the full
  crossfade time — two seconds by default — to become audible. That reads as
  the app being slow, not as a fade. Crossfade now applies where it was meant
  to, when a track ends on its own; a press gets a fade just long enough to
  avoid a click. Your crossfade setting is unchanged and still does what it
  says between tracks.

- **Crossfade now actually fades both ways.** The outgoing track used to be cut
  off the instant the next one began, because both songs shared one player.
  With two players the old track can fade down while the new one comes up,
  which is what the setting always claimed to do.

## v1.9.39

- **Back no longer kills the music and the app.** Pressing Back on the main
  screen, with nothing left to close, used to shut the whole app down — not
  send it to the background, but tear it down completely. The music is played
  by the app's own screen, so destroying it stopped the song dead, and opening
  the app again meant a cold start: reloading a library of fifteen thousand
  songs from scratch. It now behaves the way Home does and the way every other
  music player does. The song keeps playing, the notification stays, and coming
  back is instant because nothing was thrown away. To close it properly, swipe
  it away in the recent-apps list.

  This is also part of the answer to music stopping when you leave the app.
  Android genuinely does reclaim memory from apps in the background, and that
  cause is still there — but every time you left using Back, this was doing it
  instead, and that part is now fixed.

## v1.9.38

- **Going back through songs works again after the app reopens.** Back keeps a
  trail of what you played, so skipping past something you wanted is a couple
  of presses to recover. But the trail was kept using internal numbers the app
  makes up fresh every time it starts, so the moment Android reloaded the app —
  which is often — the trail meant nothing and Back fell through to whatever
  happened to sit next in the list. It is kept by filename now, and saved, so
  it still works when you come back.
- **Shuffle stops serving up the same recent songs after you reopen the app.**
  Shuffling the Songs tab builds a running order of your whole library, and
  that order was only saved when it was under 600 songs — so yours, at 15,000,
  was thrown away every single time. The app then fell back to the library in
  the order songs were added, so Next played whatever was added around the
  current song, which is why the same recent tracks kept coming round. The
  shuffled order is now stored properly and picked back up where you left it.
  It was always a true random shuffle of everything; it just was not surviving.
- **The menu row for an update is easy to spot.** It was a small dot. The row
  is now tinted, the text takes the app's colour and the dot breathes.
- **No more scrolling to find the Download button.** The update box scrolled as
  one piece, so a release with a few lines of notes pushed Download off the
  bottom and the first thing you had to do was go looking for it. Only the
  notes scroll now; the buttons stay put.

- **Flicking through songs is quick now, not just the first press.** The app
  gets the next song ready behind the one playing, which is what makes Next
  instant — but after a handoff nothing got the following song ready until the
  new track had been playing for four seconds. Moving quickly never reaches
  four seconds, so the first press was instant and every one after it opened a
  file from scratch. Measured over twelve quick presses: one was instant
  before, all twelve are now.
- **"Play" plays an album in order again.** Every Shuffle button switched
  shuffle on and nothing ever switched it off, and it was remembered between
  sessions — so one tap of the shuffle button, or of the shuffle button on the
  Songs tab, left it on for good. Playing an album then gave you track 1 and a
  scramble, with no way to connect that to a button you pressed days earlier.
  Pressing Play now says the order you want, so it turns shuffle off. The
  shuffle button is untouched; that is still how you ask for it.
- **Tapping a song as the app opens no longer jumps to a different one.** The
  app puts last session's song back when the library finishes loading, and it
  was doing that even if you had already picked something in the meantime. The
  song you picked kept playing but the player showed the other one, so Next
  and the mini player were all working from the wrong song — which is why only
  picking another song put it right. Your choice now wins and the restore
  stands down.

## v1.9.37

- **Next should be quick again straight after switching back to the app.**
  v1.9.36 started showing the player from saved state before the whole library
  had loaded, so you no longer wait to see what is playing. But that stand-in
  carries an internal id that matches nothing yet, and every place that asks
  "where is this song in the queue?" matched on that id alone — so while the
  stand-in was on screen the app could not place the current song, and never
  got the next one ready behind it. Next then had to open the file from
  scratch, which is the delay you could hear, and it struck exactly when you
  came back from another app. Songs are now also matched by filename, which is
  the one thing that survives a reload.
- Honest note: if Next was already slow for you before v1.9.36, this will not
  be the whole story, and neither this nor v1.9.36 has touched the delay when
  tapping along the seek bar. Both are still being looked at.

## v1.9.36

- **You can open the album of a song you searched for.** Picking "Go to album"
  on a search result did nothing at all: the album was selected, but the search
  screen never closed, so you stayed looking at the results. Tapping the album
  picture worked, which is why it felt random. All five ways of jumping to an
  album or artist now share one piece of code, so they cannot drift apart.
- **Searching part of a name finds the albums too.** Searching "pac" listed
  2Pac and his songs but not one of his albums, because "pac" is not the start
  of a word in "2Pac". Albums by an artist the search is already showing now
  come up. Album titles are still matched strictly, so searching "Nas" will not
  turn up a record that merely has those letters buried inside it.
- **Freshly downloaded music can reach its album and artist.** A download with
  no album tag shows the artist's name under "Playing From", and that line had
  no tap at all — so nothing happened until you tagged the record by hand.
  Whatever that line shows is now what tapping it opens. An album with no name
  also showed a blank page; it says "No album" now.
- **Albums stop borrowing the wrong cover.** Android gives each file a shared
  address for its artwork, and the app took whichever song it happened to look
  at first. One odd file in a 28-track album could put a completely different
  record's cover on the whole thing, and on the artist's circle too. It now
  goes with whatever most of the album's files agree on.
- **AI Fill searches what you typed.** It was looking up the tags as they were
  when you opened the editor, so correcting a misspelt album and pressing the
  button searched the misspelling again — which is why it seemed stubborn when
  you knew the name was right. "Find cover art" had the same fault. Also, when
  the lookup found nothing it said "Already complete", which was not true and
  sent people hunting for a fault in their own tags; it now tells you it found
  nothing, and says if the AI half never ran because no key is set.
- **The player comes back instantly when you return to the app.** Only part of
  a big library loads at first, so if the song you were playing sat deeper in
  than that, there was nothing to show and the player waited for all 15,000
  songs. It needed one song and was waiting on all of them. It now paints
  straight away and the real song slots in behind it.
- **The app keeps asking to be allowed to play in the background.** The setting
  that stops Android pausing your music was asked about once in a lifetime —
  and pressing "Fix it" silenced the question even if you then backed out
  without granting it. Phones take that permission back on their own, and the
  app went quiet about it forever. It now checks every time you open the app,
  and a dismissal lasts two weeks rather than always.
- **Updates download in the background.** The update used to hold the screen
  and tell you to keep it open. You can close it now and carry on listening; a
  small bar keeps you posted and the installer opens when it is ready.
- **Menu tidy-up.** "Tap to edit name" goes once you have set a name or photo.
  New **Rate This App** and **Share This App** — Share gives you a QR code
  somebody can scan to install it, no account needed. Clear Library is red, and
  its warning now says the truth: your music files are safe, but the tags you
  fixed, covers you added, play counts, favourites and playlists are not. The
  version number at the bottom is readable.

## v1.9.35

- **Next is quick again.** The app gets the next song ready in the background
  so it can start the moment you ask for it — but it was only doing that with
  shuffle switched off. With shuffle on it had to open the file from scratch
  every single time, which is the pause you could feel. It now gets the next
  song ready either way. It also used to only start doing this in the last
  eight seconds of a track, which is fine when a song ends on its own but no
  help at all when you press Next in the middle, so it starts earlier now.
- **Songs reached that way are counted properly.** A song that arrived by the
  quick handoff rather than by you tapping it was not being added to your play
  count, was missing from Recently Played, and was skipped by Previous. All
  three are fixed. This was rare before and would have been common now.
- **The song and artist counts no longer climb when you open the app.** Only
  part of a big library fits in the fast storage the app reads first, so the
  tabs counted that part and then jumped to the real figure a moment later —
  2,000 songs becoming 15,504 while you watched. Your real totals are now
  remembered from last time and shown straight away, so the numbers are right
  on the first frame and nothing moves. This changes only the number in the
  tab. Nothing about when the app opens has been touched.
- **The play, previous and next buttons stop blending together.** The glow
  around the play button was a solid ring wide enough to cover the edges of
  the two buttons beside it — by 12 pixels on a narrow screen, so the three
  read as one shape. It is now a soft glow that fades out, and the skip
  buttons have a clearer edge of their own. Same colours, same positions,
  same sizes; nothing moved.

## v1.9.34

- **Opening is back exactly as it was.** The splash theme change left in by
  v1.9.33 was the last piece of this still in the app, and it made the launch
  blink more rather than less. It is gone. Every file involved in starting the
  app — the page, the launch theme, the manifest, the activity — is now
  byte-for-byte what it was in v1.9.31: icon, about a second of rendering,
  then your songs.
- Nothing else changed. The ringtone pill and everything from v1.9.31 onward
  stays as it is.

## v1.9.33

- **The opening screen from v1.9.32 is gone.** It held the app behind the
  icon until the library was loaded so the counts would be right first time.
  It measured perfectly in a browser and was worse on a real phone: the app
  showed through before the cover did, so it added a transition instead of
  removing one, and the counts still moved afterwards. Opening goes back to
  what it was in v1.9.31 — straight to the library, counts settling a moment
  later.
- **Android's splash stays dark.** That part was a separate change and is
  worth keeping: the launch used to flash white before a dark app, and now it
  shows the app icon on the app's own background.

## v1.9.32

- **A proper opening, instead of watching the numbers climb.** On a big
  library the app could only show the first couple of thousand songs
  immediately — the rest lives in a second store that takes a moment to read —
  so the counts jumped from 2,000 songs to 15,504 while you watched. It now
  opens on your app icon, holds for the moment it takes to load, and lets go
  once the real numbers are on screen. Android's own splash was changed to the
  same colour and the same icon, so the two run together as one opening with
  no white flash in between.
- **It never holds you up.** The first run after installing skips it entirely,
  because a fresh scan takes far longer than any intro should. After that it
  waits at most five seconds, lets go the instant the library is ready, and
  lets go anyway if anything goes wrong — so it can never leave you staring at
  a logo.
- **The ringtone pill fits on one line.** At a large system font on a narrow
  screen it was breaking "In use as your notification sound" across three
  lines, and the menu row was cutting itself off at "Use as ringto…". The pill
  now reads "✓ In use — tap to remove" or "○ Not in use — tap to set", and the
  menu row wraps instead of truncating.

## v1.9.31

- **The ringtone mark finally works — here is what was actually wrong.** The
  app wrote down the address of the clip it handed to Android, then later
  asked Android what the ringtone was and compared the two as text. They are
  never the same text. A trimmed clip is saved to a volume Android calls
  `external_primary`, and the ringtone setting hands it back spelled
  `external`, or with the phone's user number stuck on the front — the same
  file, three different ways of writing it. The comparison said "that isn't
  ours", the note was thrown away as out of date, and the song never showed as
  in use. Worse, the menu you go through to reach the trim screen asks that
  very question on its way open, so the correct note written a second earlier
  was wiped on the way to the screen that needed it. The app now writes down
  Android's own answer instead of its own request, and compares by which file
  it is rather than by how it is spelled.
- **A pill that shows it and switches it.** Instead of a Remove button that
  only appeared once the song was already in use, the trim screen now always
  carries one pill under the song name. Lit, with a check mark: "In use as
  your ringtone — tap to remove". Dim: "Not your ringtone — tap to use this
  cut". One tap either way.
- **Setting a ringtone no longer closes the screen.** The pill lights up where
  you are already looking, so there is nothing to go back into and check.
- **The app now checks that Android took the change.** Android quietly ignores
  a ringtone it does not like without reporting an error, which the app used
  to celebrate as a success. It now reads the setting back and tells you if it
  did not stick.
- **"In use" is marked everywhere.** The Now Playing menu rows carry a check
  pill, and Ringtone & alerts names the song each of the three sounds is
  using.
- **The mark survives a restart** and is no longer erased when the app simply
  fails to read the setting — "I don't know" is not "no".
- **Ringtone & alerts can show its working.** A new "What Android says is set"
  entry prints what My Music set and what Android actually holds, for when
  something still looks wrong.

## v1.9.30

- **"Remove as ringtone", on the trim screen itself.** When the song you are
  looking at is already your ringtone, the way to undo it is now on that
  screen rather than three taps away in the side menu. It puts back whatever
  you had before. The same goes for the notification sound and the alarm.
- **The "in use" tick now shows the first time you look.** It was asking
  Android which song was the ringtone and drawing the menu in the same
  breath, so the answer always arrived just after the menu was already on
  screen — set a ringtone, open the menu, see nothing. The app now notes it
  at the moment it sets one, which is the one time it knows without asking,
  and an open menu corrects itself if Android disagrees.

## v1.9.29

- **A song now shows when it is in use.** The Now Playing menu ticks "Use as
  ringtone" when that song is your ringtone, and the same for the
  notification sound and the alarm. It asks Android each time rather than
  trusting a note of its own, so changing the ringtone elsewhere stops the
  tick rather than leaving it claiming something that is no longer true.
- **"Silent — no ringtone" is now a choice.** Tapping a sound in Ringtone &
  Alerts gives all three ways out: put back what you had, choose one on this
  phone, or no sound at all. Silence was previously only reachable by finding
  the Silent row inside Android's own picker.
- **The voice feature was published wrong, and is fixed.** Before an app is
  given a spoken "play X", the asking app looks at what the receiving app
  says it can do. My Music said nothing — the handler was there but it was
  never advertised — so the request went elsewhere. It is now declared up
  front, both by the voice service and by the player itself, which is the
  one that answers while music is already playing. See the note below about
  what this does and does not fix.

## v1.9.28

**"Hey Google, play Stack Bundles from My Music."**

- Say it and the app opens on that artist and starts playing. It works for a
  song, an artist or an album, and "play Juicy by Biggie" works too. Nothing
  to set up and nothing to sign in to — Android finds apps that can answer by
  looking at what is installed on the phone, so this update is the whole of
  it.
- It is built to survive what speech recognition does to names. Accents are
  flattened, numbers are kept, "stackbundles" finds Stack Bundles, "notorious
  big" finds The Notorious B.I.G., and a song is still found when its title
  carries a feature credit nobody says out loud. Where nothing is close
  enough it says so rather than playing something at random.
- The same plumbing is what Android Auto uses, so the app should now appear
  there as well.

## v1.9.27

Three things from using v1.9.26 on a phone.

- **A way back from a ringtone.** "Ringtone & Alerts" in the side menu puts
  back whatever was set before My Music first changed it — the trimmer's
  "Whole song" button is one tap away from save, and until now there was no
  undo. Android has no way to ask what ringtone a phone shipped with, so the
  app writes down what was there before it changes anything. Where there is
  nothing written down, it opens Android's own picker, which has the phone's
  ringtones, its default, and Silent.
- **Pick a volume boost instead of cycling through it.** All four levels on
  one list with a tick on the one that is on, rather than tapping through
  three you did not want at whatever volume they land on.
- **The boost does not clip any more, and Off is really off.** Measured, the
  old limiter let a sharp hit out at 1.53 on High — past full scale, so the
  phone clipped it, which is what the distortion was. No attack time fixes
  that; nothing that reacts to a sound can catch a transient it has not heard
  yet. There is now a ceiling after the limiter that is instant by nature,
  and is exactly straight below three-quarter volume, so quiet music goes
  through it untouched. Worst case measured 0.98 with none of the loudness
  lost. Separately: with the boost switched Off the limiter was still
  squashing every peak above -4dB. Off now bypasses the whole chain.

## v1.9.26

A sleep timer, a volume boost, a ringtone trimmer and a home-screen widget.

- **Sleep timer.** In the Now Playing menu: 15, 30, 45 or 60 minutes, or stop
  at the end of this track. It fades out over eight seconds rather than
  cutting off, so it does not wake you with the silence. The menu shows how
  long is left, and it counts to a fixed time rather than ticking, so the
  phone going to sleep cannot stretch it.
- **Volume boost.** Off, Low, Medium or High, also in the Now Playing menu. A
  library built from many sources is not mastered to one level. Rather than
  measuring every file and turning the loud ones down, this lifts everything
  and caps what comes out: quiet tracks climb the full amount, loud ones run
  into the ceiling and stop. Measured, the gap between a quiet and a loud
  track closes from 6.5x to 1.8x, and nothing clips.
- **Pick the part of the song you want as a ringtone.** "Use as ringtone",
  notification or alarm now opens the song's waveform with a handle at each
  end. Drag the start, drag the end if you want one other than thirty seconds
  later, hear just that piece, save. It writes the clip as its own file, so
  your song is untouched and stays in your library — and the clip turns up in
  Android's own ringtone list under its name. "Whole song" is still one tap.
- **Home-screen widget.** Cover, title, artist and play/previous/next. While
  music is loaded the buttons work without opening the app; when nothing is
  playing it says "Tap to open" instead of showing buttons that would do
  nothing.

## v1.9.25

A tab you switch to shows its list straight away, instead of a blank screen.

- **Switching tabs on a big library could land you on an empty screen.** Songs,
  Artists and Albums each draw only the handful of rows you can see, placed
  inside a tall empty box. Each of them drew that first handful at the very top
  of the list whatever the screen was doing — and switching tabs did not move
  the screen. So on a library big enough to scroll a long way, the new tab put
  its rows thousands of pixels above where you were looking and nothing redrew
  until you scrolled. The list was never slow; it was drawn out of sight. Each
  list now works out where the screen actually is before it draws, and
  switching tabs starts the new list at its own top.

## v1.9.24

One update brings you current, instead of two.

- **The notice no longer offers a version that has been overtaken.** A launch
  shows the answer it remembered first, so the app works offline, and then
  asks GitHub. When the remembered answer turned out to be older than what
  GitHub said, the notice already on screen stayed as it was and still carried
  the old version — so tapping it installed that one, and you had to update a
  second time to come current. It now catches up as soon as the answer lands.
- A notice is also taken down if the live answer says there is nothing on
  offer after all, rather than pointing at a release that has been pulled.

## v1.9.23

The update notice comes back after you install one, and it no longer takes
over the screen to say so.

- The notice is now a small bubble under the menu button with its point on it,
  saying which version is out. Tap it to update. It fades on its own after
  about five seconds, and the menu button keeps a dot until you do update, so
  the news does not disappear with it. The menu row still reads "Update to
  vX.Y.Z" with a dot of its own.

- The app checks for a new version at most once a day, and it used to count
  that check by the clock alone. Install an update and it kept the old answer
  for the rest of the day — so on the launch straight after updating, the one
  launch where the next release is most likely to be waiting, it said nothing.
  The check now remembers which version it was asking about, and installing a
  different one makes it look again on the next launch.
- A stored check whose clock sits in the future no longer silences the notice
  for good.

## v1.9.22

Picking a cover from the gallery now goes through the same rule a found one
does, and the question it asks looks like the rest of the app.

- **A cover picked from your gallery is squared the same way a found one is.**
  Picking cropped to the short side whatever the picture was, so a cover you
  downloaded yourself that was a little wider than it was tall came back with
  the ends of its words missing — the same fault the archive side had, in the
  one place you could see both side by side. Both go through one rule now:
  within 15% of square it is stretched closed and nothing is lost, beyond that
  it is cropped from the middle. One number drives both, and a test fails if
  the two ever drift apart
- **"Replace this cover?" is asked in the app's own card.** It was the plain
  white system box, which looks like something has gone wrong rather than
  something is being asked. It is the same dark card the editors use now, and
  the buttons say what they do — **Keep mine** and **Replace** — instead of
  Cancel and OK. Tapping outside it, or the back gesture, keeps what you have
- **The gallery row shows a picture instead of a camera.** It opens what is
  already on your phone; it does not take a photo

## v1.9.21

No more questions about cover art. It is handled the way a picture from your
phone always has been.

- **Finding a cover asks you nothing.** v1.9.20 put the problem back on you: it
  said the archive's copy was not square, worked out how much would come off
  the sides, and made you decide. That is the app's job, not yours. The only
  question left is the one worth asking — whether to replace a cover that is
  already there
- **A cover that is nearly square is stretched closed instead of cut.** Most
  archive scans are barely out: the album this was reported against is 600 by
  550. Cutting 50 pixels off the sides of that takes the end of the album title
  with it, and the sides are where a parental advisory mark sits. Stretching it
  closed is nine percent on one axis, which nobody can see, and loses nothing.
  Anything within 15% of square is stretched now. Beyond that it is not a cover
  with scanning slop around it but a picture with something else in the frame,
  and those are still cropped from the middle. Art embedded by other taggers
  goes through the same rule on its way to the screen
- **A found cover always comes out the exact size a picked one does.** It used
  to stop at whatever the archive had if that was smaller, so a found cover and
  a chosen one were different sizes and looked it. Both are drawn to the full
  size now, enlarging where they have to, which is what picking a picture from
  the phone has always done

## v1.9.20

A found cover and a cover you picked are now the same thing, and nothing gets
cut off one without asking you first.

- **A picked cover is stored at the same size as a found one.** Picking a
  picture from your phone stored it at 512 pixels; a cover found on the archive
  is stored at 1200. Side by side in the same grid, the two could not help
  looking different. Both are 1200 now, at the same quality, from one setting
  rather than two numbers that happened to agree. 512 was also below the 600
  the big now-playing view asks for, so a picked cover was being enlarged for
  that one screen and going slightly soft in it. Covers already in your library
  are not touched — this is about new ones
- **Nothing is cut off a cover without asking.** A cover is square. One that is
  not is somebody's scan with extra around the edges, and making it fit a
  square means slicing a strip off each side — which is exactly where a
  parental advisory mark, or anything else in a corner, lives. That slicing
  used to happen silently, so a cover could come back with a corner quietly
  missing. It now says what shape the picture is, how much would come off, and
  what that can take with it, and offers the web search instead. A couple of
  percent off square is scanning slop rather than lost artwork and passes
  without a word

## v1.9.19

Found covers come back sharp and square, the way a picked one always has.

- **Found covers are no longer the worst copy the archive has.** The app asked
  the Cover Art Archive for a 600-pixel cover. The archive only makes three
  sizes — 250, 500 and 1200 — and rather than refuse an unknown number it
  quietly hands back the raw file somebody uploaded instead. That original is
  routinely *worse* than the thumbnails made from it: for Donell Jones' "My
  Heart" it is 35 KB against 58 KB for the 1200. Every cover found since the
  feature shipped came back that way. It now asks for the 1200, and only looks
  at the original if a record is old enough to have no thumbnails at all
- **Found covers are square.** The art was only squared when it happened to be
  larger than the size requested — which, asking for a size that does not
  exist, it usually was not. Anything smaller was kept at whatever shape it
  arrived in, and a cover wider than it is tall then got squeezed into a square
  box at display time, coming out stretched and soft with its own title sliced
  off the edge. Covers are square now before they are stored, the same way a
  picture chosen from the phone always has been
- **Art that is not square is cropped, not stretched.** Reading embedded art
  for display scaled it straight to a square whatever shape it was, so art
  written by other taggers was stretched too. It is now cropped from the middle
- **It tells you how big the cover it found is**, on the replace prompt and
  afterwards, and offers the web search instead when what it found is too small
  to be worth keeping. Some records are only in the archive as a poor scan, and
  that is worth knowing before it replaces one you chose yourself

## v1.9.18

Fixes the cover art menu not appearing where most people would look for it, and
makes AI Fill easier to spot.

- **The pencil offers the cover art choices in every editor now.** In v1.9.17
  only the single-song tag editor had them. Editing a whole album, or a
  selection of songs, still went straight to the photo picker as before — and
  the album editor is the obvious place to want an album cover, so it looked
  like the feature had not shipped at all. All three offer the same three
  choices, and a cover found there is applied exactly the way a picked file is
- **AI Fill glows when it has something to offer.** The button never stood out
  against everything else in the editor. Now a slowly turning colour ring sits
  around it whenever the song is missing an artist, album, album artist, year
  or genre — including the "Unknown Artist" that Android puts in for an
  untagged file. Nothing about the button changes, only how it looks, and it
  goes quiet on a song whose tags are already complete, so the glow always
  means there is something there to fill. It holds still if your phone is set
  to reduce motion

## v1.9.17

One "Allow" for a whole album instead of one per song, two new ways to get a
cover without leaving the tag editor, and the end of being told the song that
is playing is not in your library.

- **Saving an album asks Android once, not once per song.** Changing the artist
  on a 22-track album meant 22 "Allow" taps, one after another, for something
  you asked for once. Android has a way to ask about a whole batch in a single
  dialog, and the app had it built and wired up but never actually called it.
  It does now, for the album editor and for editing a selection of songs. If
  the one dialog is declined or the phone is too old to have it, every file
  still gets written exactly the way it did before — this can only ever remove
  prompts, never add one, and never stops a save that used to work
- **The pencil on the cover offers to find it for you.** It used to go
  straight to your photos. Now it asks which way you want: **Find cover art**
  looks the record up and fetches the official cover, **Search the web for it**
  opens a picture search for that exact album in Chrome, and **Choose from
  phone** is the picker it always was, unchanged. The lookup is good for
  properly released records — it found covers for every one of nine albums
  tested, underground ones included — and finds nothing for a lot of mixtapes,
  which simply are not in the database. When it comes up empty it offers you
  the search rather than just giving up
- **A cover you already have is never replaced without asking.** If there is
  artwork on the song, a cover found by the lookup asks first and names what it
  is about to do. Picking a file yourself still replaces it straight away,
  because that is an explicit choice about that one song. Cover art is kept
  out of AI Fill entirely, so nothing about tagging has changed
- **The menu on the Now Playing screen works on the song that is playing.**
  Opening ⋮ while a track played and choosing Tag editor could answer *"That
  song is no longer in the library"* — about the song audibly coming out of the
  speaker. Songs are given a short-lived internal number each time the library
  is read, and a scan that cannot line a file up with the entry it already has
  gives that file a new one. Nothing moved the playing song onto the new entry,
  so the app went looking for it under a number that no longer existed and
  concluded it was gone. The scan now moves the playing song, the queue and the
  next track queued up onto the entries it has just rebuilt, and the menu says
  which song it means in a way that survives the change. A song the scan did
  not return at all is kept rather than dropped, since it is playing and one
  missed card is no reason to throw it out of the library
- **The heart on the Now Playing screen stops failing silently.** It went
  through the same lookup, so in the same situation tapping it simply did
  nothing at all — no change, and nothing on screen to say why
- **The ⋮ menu no longer acts on the wrong song.** Tag editor and Add to
  playlist read whichever song was playing at the moment you tapped them rather
  than the one the menu was opened on, so a track change while the menu sat
  open sent them to the new song. The three "Use as ringtone" entries already
  guarded against this; now all of them do

## v1.9.15

A Delete button where you select songs, and the app stops claiming your files
have been deleted when they have not.

- **Delete is in the selection bar now.** Holding a song inside an album to
  pick a few of them gave you **Edit Tags** and nothing else, so removing
  three tracks from an album meant opening each one's tag editor and deleting
  from inside it, one at a time. The bar now has a Delete button next to Edit
  Tags and takes everything you have ticked in one go. Because it sits right
  beside Edit Tags, it asks first and names what it is about to remove —
  Android asks as well, but only after the app has committed to the list
- **"The file is gone" no longer appears for files that are still there.** A
  song that would not play could report *"… is not on the phone any more. The
  file is gone but the library still lists it"* when the file was sitting
  safely on the card. The app decided this from two things that cannot carry
  it: whether the file could be reached by its raw path — which Android
  refuses for plenty of perfectly good files on a memory card — and whether
  opening it failed at all, without ever looking at *why* it failed. A card
  that hiccuped, or a moment when Android said no, read exactly like a deleted
  file. Now only the one error that actually means the file is missing says
  so; anything else says the song would not open just now and may well be
  fine, and a refusal says plainly that Android would not allow it
- **The dead-file sweep no longer condemns healthy songs.** The same mistake
  sat in *Find dead files*, which offers to delete everything it lists — and
  deleting a song also throws away the tag edits you saved for it. Any
  hiccup while checking a file was enough to put it on that list. It now
  reports a file as dead only when the file is genuinely missing, so the worst
  a passing error costs is one more scan instead of your work

## v1.9.14

Three fixes: skipping works again after you come back to the app, tapping a
single song plays it, and the Equalizer got a tidy-up.

- **Next and Previous work again after you leave the app and come back.** If
  you switched to another app — or just closed and reopened My Music — the
  song came back but the skip buttons did nothing, and playing the same track
  again was the only thing that worked, as if it were stuck on repeat. The
  list of songs behind what was playing was never saved, only the song itself,
  so there was nothing left to skip through. It is saved now and comes back
  with the song, in the order you were playing it, shuffled order included
- **Tapping one song plays it.** Tapping a single track could say *"Re-import
  your music folder to enable playback"* and refuse, even though the very same
  song played perfectly if you started the album and skipped forward to it.
  The address the app uses to open a file is rebuilt fresh every time the app
  starts; starting an album rebuilt it, tapping a song did not and gave up
  instead. Both now do the same thing, so a tap works wherever the song is
- **The Equalizer is easier to read.** Each band now fills in from the middle
  out to where you have set it, so how far it is pushed — and whether it is up
  or down — is visible at a glance instead of having to find the dot. Bands
  still sitting at Normal are greyed out so the ones you have changed stand
  out, and the sliders now match the crossfade slider underneath them. The
  sound, the steps, the presets and the crossfade are exactly as they were —
  only the look changed

## v1.9.13

The app tells you when there is an update, instead of waiting to be asked.

- **An update notice appears on its own.** Until now the only way to learn about
  a new version was to open the drawer and press Check for Updates, which
  almost nobody does, so people stayed on old versions without knowing anything
  had been fixed. The app now asks GitHub itself a few seconds after it opens
  and, if there is something newer, shows a strip at the bottom of its own
  screen: the version, the size, **Update Now**, and an ✕
- **It stays out of the way.** Nothing appears if you are up to date. It is not
  an Android notification and asks for no permission. It never downloads or
  installs anything by itself — Update Now opens the same dialog the button has
  always opened, and the download still starts on your press. It does not cover
  the player or interrupt what is playing, and it never appears while the app
  is still starting up
- **It does not nag.** Dismissing holds that version back for a day. The drawer
  keeps a dot beside Check for Updates in the meantime, so dismissing the strip
  does not make the news vanish
- **It is frugal.** At most one request a day, and the answer is remembered, so
  opening the app again inside that window asks for nothing. No connection, a
  GitHub error or a rate limit all pass in silence and are retried next launch
- The Check for Updates button behaves exactly as before, and a press that
  finds nothing now counts as the day's check, so the quiet one does not go
  asking again an hour later

## v1.9.12

AI Fill works on a single song again, the Songs tab stops grabbing long
presses, and the equalizer says what it is doing in words.

- **AI Fill on a single song works without a Gemini key.** The button was only
  wired up when a key was set, so on a phone with none it drew itself and did
  nothing. Most of what it fills comes from MusicBrainz, which is free and
  needs no key — the album editor has always worked that way, which is why it
  kept working while the single-song one appeared to break. Nothing about the
  key changed; the key is simply no longer required to press the button
- **The tag editor opens on songs that refused before.** Every song is given an
  internal number when the library loads, and the screen remembers the numbers
  it was drawn with. They are reissued on the next load, so a row drawn a
  moment earlier pointed at a number nothing answered to, and the ⋮ menu and
  the tag editor did nothing at all, with no sign why. Rows now also carry the
  file's own name, which does not change, and that is used when the number
  misses. If a song really has gone, it says so instead of ignoring the tap
- **Two songs could share that number.** It was built from the clock plus six
  random characters, and the clock reads the same for every song in a loop that
  numbers fifteen thousand of them — about a one in twenty chance per load that
  two collided, which pointed one song's row at another song's tags. Numbered
  in sequence now, so it cannot happen
- **No more selection mode on the Songs tab.** Same as the Artists tab last
  time. Holding a song inside an album, an artist, a genre or a playlist still
  starts a selection, which is where it is useful
- **Tapping a song on the Songs tab plays from the Songs tab.** After visiting
  an artist, every tap was being handled twice — once by the tab and once by
  the screen you had left — and the older one won, so the queue became that
  artist's songs instead of the whole list
- **A new playlist made from a song's ⋮ menu keeps its song.** It stored the
  song's internal number, which is reissued on the next load, so the playlist
  came back empty. It stores the file now, like every other way of adding one
- **The equalizer is in plain words.** The bands are named for what they do —
  Deep bass, Bass, Vocals, Clarity, Sparkle — and each setting reads Normal, A
  little more, More, Much more, Max, and the same downwards, instead of a
  number of decibels. Nine notches you can see on the track and feel as you
  pass them, so you can set one by feel and mix two presets together. Presets
  sit on the same notches; settings saved before this move to the nearest one

## v1.9.11

The Artists tab stops grabbing long presses, and selecting songs gets an All.

- **No more selection mode on the Artists tab.** Holding an artist for a moment
  put the whole tab into a select-several-artists mode, which went off by
  accident far more often than it was wanted. It is gone from that tab. Tapping
  an artist and the ⋮ menu are unchanged, and selecting songs by holding one
  still works everywhere it did
- **"All" when selecting songs.** Hold a song to start selecting, then tap
  **All** rather than every song in turn; tap it again to clear. It takes the
  whole list you are in, not just the rows on screen, so on the Songs tab that
  is every song, and the bar reads "14 of 14" so you can see what you have
- **Ticks survive scrolling.** Rows are rebuilt as they come back into view and
  were losing their tick on the way, so a long selection looked like it had
  come undone. The selection itself was always intact; now it looks it
- **One press, one list.** Holding a song fired every set of listeners the
  screen had ever been given, each remembering the list it was handed at the
  time, and the last one to run decided what you had selected. It never showed
  before because nothing read that list; "All" does
- **The cover should match what you can hear.** Two fixes. A seamless handoff
  into the next track threw away the failure if the track would not start, so
  an interruption at a track boundary left the screen on the next song while
  nothing was playing. And coming back to the app now checks the two against
  each other: if the screen has moved on and the audio has not, the screen is
  put back to the song that is actually playing

That last one happens only sometimes and could not be reproduced here, so it is
a fix for a real fault found on that path rather than a confirmed cure. Worth
saying if it still happens.

## v1.9.10

The old copy of the app, and clearer wording on the lyrics button.

- **The app now spots the old copy of itself and offers to remove it.** When
  the app's identity had to change in 1.9.0, Android started treating the old
  install as a separate app. It carries the same name and the same icon, no
  update released since can reach it, and it sits at v1.8.4 forever. Open it by
  mistake and you get an old version with an update prompt that never goes
  away: you update, that updates *this* app, and the old icon is unchanged next
  time. There is a banner now that says so and removes it in one tap. If you
  cancel Android's confirmation it comes back next launch, and it stops for good
  once the old copy is gone — or if you dismiss it
- **The lyrics button says which job it is about to do.** It was always called
  Resynchronize, which means nothing to someone whose song has no lyrics at all
  — and it fetches those too. It reads **Get lyrics** when the lyrics box is
  empty and **Resynchronize** when there is something in it, and it changes as
  you type. One button, as before; it just stops hiding half of what it does

## v1.9.9

Updating takes you to the newest version in one go.

- **Check for Updates goes straight to the latest release.** It asked GitHub
  for its "latest" pointer, which means most recently *created* — not the
  highest version number, and it reorders if a release is edited or
  re-published. It now reads the release list and picks the highest version
  that actually has an APK attached, so however many versions have come out
  since yours, one update gets you all the way there. If you are several
  behind it says so. It also refuses to use a cached answer, which could only
  ever be out of date
- **If the newest release has no APK yet**, it offers the newest one that does,
  instead of telling you there is nothing to install
- **Importing a backup no longer deletes playlists you made since.** Every
  other part of an import already merged — your tag edits, favourites and play
  counts are added to what is there — but the playlists were assigned straight
  over the top, so a playlist created after the backup was taken was gone the
  moment you restored. They merge now: a playlist the backup does not know
  about is left alone, one it shares with you gains any songs it is missing,
  and a playlist you have since deleted comes back. Nothing is ever removed
  from a playlist, because a song you took out on purpose should stay out
- **Resynchronize also fills in lyrics that were never there.** It would find
  an untimed version, decline to use it and say so — right for a song whose
  lyrics you have already corrected, wrong for a song with no lyrics at all,
  where having the words beats having none. An empty lyrics box now gets
  filled; one that already has something is still left alone

The README now covers everything added recently, and leads with what the app
actually is: a music player that keeps your library tidy while you listen.

## v1.9.8

A Resynchronize button in the tag editor, for lyrics that sit still.

- **Lyrics that do not follow the song can be fixed from the tag editor.**
  Words only move with the music when they are stored with a timestamp on each
  line. Lyrics that came off the file's own tags, or that the lyrics service
  only had a plain copy of, have no timestamps and just sit there. There was no
  way to ask again either: the automatic lookup gives up on a song the moment it
  has any lyrics at all, so one untimed copy meant that song would never be
  offered a timed one again

  **Resynchronize** sits on the Release Type line, in the space beside the last
  chip, in amber so it cannot be mistaken for a fifth release type. It looks the
  song up again on purpose and drops the timed version into the lyrics box ready
  to save. It searches with the title and artist as they are in the form, so
  correcting a misspelled title and then pressing it finds the right song

  When there is only an untimed version it says so and leaves your lyrics alone,
  rather than replacing what you have with another copy that will not move
  either. With no connection it says that, instead of sending you off to check
  tags that were never the problem

## v1.9.7

New downloads turn up on their own, and a clear-out of code that did nothing.

- **A mixtape you just downloaded is there when you open the app.** The launch
  check only rebuilt the library when your phone had *materially* more songs
  than the app did — more than five per cent plus ten. A handful of new tracks
  never came close, so they stayed invisible until you went and ran a rescan by
  hand. Anything on the phone the library has not seen is now added on the spot,
  with its tags and artwork, and it sorts to the top of "Last Added" where you
  can get at it

  Adding only, never the reverse. A memory card that has not mounted yet, or a
  scan that comes back short, would otherwise read as thousands of deletions,
  and a song wrongly dropped takes your tag edits with it. Songs that have
  genuinely gone are still cleared by the dead-file sweep

- **Dead code removed.** About 140 lines that nothing could reach: a lyrics
  panel with "Search Lyrics" and "Add Manually" buttons that no screen ever
  showed, leftover state from a crossfade feature that is no longer there, and
  several variables written but never read, plus the styling that went with
  them. Nothing visible changes — automatic lyrics still work the way they do
  now, from the Now Playing screen

Startup speed was measured again and left alone: at fifteen thousand songs the
launch is more than half spent waiting on storage, not running code, so there
was no honest gain to be had without changing how the library is stored.

## v1.9.6

Opening is instant again.

- **The app shows your library the moment it opens.** v1.9.4 and v1.9.5 held
  the first screen back so the song count would be right the first time, which
  meant staring at an empty screen for about a second on a large library. That
  is a worse trade than the thing it was fixing. The library goes up
  immediately again, as it did before, and the count settles a moment later

Everything else from those two releases stays, because none of it is about
waiting — the launch no longer redraws the screen six times, the bridge check
runs once instead of four times, and it no longer compares a part-loaded
library against your phone and concludes songs went missing.

Measured against the build from before any of this work, on a fifteen-thousand
song library on a slow phone: the list is on screen at 207ms, against 217ms
before; the full library is complete at 1.9 seconds, against 2.1 before.
Nothing opens slower than it used to and the rest is a little faster.

## v1.9.5

The app no longer opens on the wrong library and then corrects itself.

- **It opens on your whole library, once.** Only part of a large library fits
  in the quick store, so the app put that part on screen immediately and
  replaced it a second later with the real thing out of the main store. You saw
  the wrong song count, the wrong album count and tags without your latest
  edits, and then watched them change. That is the "restoring" everyone kept
  seeing. The short version is no longer painted at all: the screen below the
  tabs stays empty for the moment it takes to load the real library, and what
  you see first is correct

v1.9.4 aimed at this and missed. Its quarter-second wait was measured against a
four-thousand-song library on a fast machine, where storage always won the race.
On a phone with fifteen thousand songs storage takes about a second, so the wait
expired every time and the swap was still there. It is measured against a
full-size library on phone-speed storage now, and the swap does not happen in
either case.

Searching while the app is still opening works throughout, as before.

## v1.9.4

Opening the app stops looking like it is putting itself back together.

- **One paint on launch instead of six.** Every stage of startup redrew the
  whole screen — the saved view, the library coming out of IndexedDB, the
  stored artwork, and then the bridge check firing four separate times, each
  one re-converting every playback address and re-asking Android for the song
  list from scratch. Six teardowns and rebuilds of the list you were looking
  at, which is the flicker. The bridge check now runs once per launch, the
  redraws that would have drawn the identical screen are dropped, and a redraw
  nobody can see — a playback address refreshed behind the scenes, a missing
  date filled in — no longer repaints anything
- **The library arrives whole.** The first screen used to be the two thousand
  songs that fit in the small store, with the real library replacing them a
  moment later; that swap, with the counts changing underneath, is what read as
  "restoring". The first paint now waits a quarter-second for the full library,
  which almost always beats it, so the first thing you see is everything. If it
  is slow, the preview goes up as before and nothing is worse than it was
- **Safer while it loads.** One of those early bridge checks ran before the
  library had finished loading, compared the two thousand songs against your
  phone, concluded the library had been truncated and rebuilt it from Android's
  copy — with the metadata of thirteen thousand songs missing from the
  comparison. It no longer runs until the real library is in

Searching while the app is still opening still works, and still survives
everything finishing behind it.

## v1.9.3

Two fixes from the bug sweep, both chosen for being contained.

- **A part-finished delete no longer throws away the songs it did not delete.**
  Android can refuse some files and remove others in the same batch — a file
  another app owns, or one on a card that is being awkward. The app was told
  only how many went, not which, so it forgot the whole selection and wiped
  their saved tag edits with it. The files still on your phone then came back
  on the next scan stripped of every correction you had made. Android now
  reports which files it actually removed, and only those are forgotten
- **"Last Added" shows what you actually added last.** It was reverse
  alphabetical. Android hands the library over sorted by title and the playlist
  simply flipped that round, so a mixtape downloaded an hour ago sat wherever
  its name happened to fall. It sorts by the date the file arrived now, the
  same date the Songs tab uses

## v1.9.2

Security fix. Worth installing even though nothing was going wrong for you.

- **A song's own tags could run code inside the app.** When a cover failed to
  load, the app fell back to a coloured placeholder, and it did that by pasting
  the song's title into a small piece of JavaScript written directly into the
  page. Apostrophes in the title were handled; backslashes were not — so a
  title containing the right pair of characters stopped being text and started
  being instructions. Anything a file was tagged with could then run with the
  app's own access, including the saved API key. Files downloaded from random
  sites can be tagged with anything at all
- **The same was true of album art carried in a backup file.** Anything
  beginning "data:" was accepted whole, and could close the attribute it sat in
  and open one of its own
- There is no JavaScript written into that markup any more, so the whole class
  of problem is gone rather than patched. Covers that fail to load still fall
  back to the placeholder exactly as before
- Six tests now cover this. Putting the old version back fails four of them

## v1.9.1

- **The flicker on opening the app is gone.** Startup finishes in stages — the
  quick preview of the library, your saved edits, the real library, the covers,
  the scan — and each one asked for the screen to be redrawn when it landed. A
  redraw tears the list down and builds it again, so three or four of them
  arriving over a second or two is the flashing you see. Measured on a cold
  open, every one of those redraws drew exactly the same thing. A stage that
  genuinely changed something still redraws; the rest now do nothing
- **Searching while the app is still loading works.** Those background redraws
  closed the search bar and threw the results away, so typing into search in
  the first second or two was undone two or three times over. A redraw nobody
  asked for no longer disturbs a search in progress
- **Back from a search result returns to the search.** Opening an artist or an
  album from the results and then going back landed on whichever tab was
  underneath, so editing a run of albums found by one search meant retyping it
  every time. It goes back to the results, with the query and the filter you
  had. Going back out of an album opened from an artist page still lands on the
  artist page first
- Dependencies brought up to date, which clears a high-severity advisory in a
  build tool. Nothing that ships inside the app has a known vulnerability

## v1.9.0

**This one installs as a separate app. Read this before you install it.**

The app's internal Android identity was `com.muzioai.app`. "Muzio" is an
unrelated music player with over a hundred million installs on Google Play, and
that identity is permanent once an app is published there — Google will not let
it be changed afterwards, and an app cannot be published under a name that
leans on somebody else's. It is now `io.github.dathaze20.mymusic`, which is
unambiguously yours.

Android treats a changed identity as a different app, so:

- **It will not install over the old one.** You will have My Music twice until
  you remove the old one
- **The new app cannot see the old one's data.** Your music files are untouched
  and rescan by themselves, but tags you have fixed, favourites, playlists and
  play history live in the old app's private storage

So: export a backup from the old app first, install this, then import it. The
previous release added play history to the backup, so nothing is lost.

- Check for Updates works exactly as before once you are on this version. It
  reads the installed version at runtime rather than from a fixed name, so
  every update after this one installs over the top normally. Only this single
  crossover behaves as a fresh install

## v1.8.4

- **Export Backup now saves your play counts and play history too.** It already
  carried every tag you had fixed, your favourites, playlists, profile and any
  album art you had chosen — but not how often you had played things, so a
  restore brought everything back except "Most played", which came back empty.
  Older backup files still import; they simply have no play history in them

Worth taking a fresh backup from the menu after installing this one.

## v1.8.3

- **"Date added" keeps working after a restart.** The previous release taught
  the app to read the date Android records for each file, but the main library
  store was still not saving it — the date reached the small quick-access copy
  and was dropped on the way into the real one. It survived each session only
  because the app rebuilt it from scratch during the next scan, so the sort was
  wrong for the first few seconds of every launch. It is stored properly now
- A set of tests now compares the lists of fields a song is written out with,
  in each of the places that write one. Both of the dropped-field bugs from the
  last two releases are caught by them

## v1.8.2

Now Playing screen.

- **The arrow at the top left points back**, which is what it does. It was a
  downward chevron, which says "put this away downwards" and reads as nothing
  much at all
- **Repeat and shuffle are labelled buttons instead of two bare arrows.** They
  sit where the symbols sat and say what they are, and when one is on it fills
  in solid rather than changing to a slightly different shade of grey. Repeat
  reads "Repeat 1" when it is repeating the one track. Both are a fixed width,
  so the row no longer shifts sideways under your thumb as the label changes
- **The three-line button beside the song title is gone.** It opened the queue,
  which is not what three lines next to an album title look like they do. The
  queue is in the ⋮ menu as "Up next", and the title gets the room back
- The equalizer gets its own icon in that menu rather than sharing one with the
  queue

Shuffle shows as on because it is on: the big shuffle button on the Songs list
turns it on and it stays on until you turn it off. That has not changed — it is
just possible to see now.

## v1.8.1

- **"Date added" works.** It never did. Android tells the app when it first saw
  each file, but the step that turns a scan result into a song was quietly
  dropping that date, so every song in the library was stored as having been
  added at the same moment. The sort then had nothing to sort by: it ran, it
  reordered nothing, and a mixtape downloaded an hour ago sat wherever it
  happened to land. Newly downloaded music now appears at the top where you can
  get at it
- **Dates are filled in for music you already have**, not just for anything
  downloaded from here on, so the list is useful immediately
- **"Most played" now means most played.** It was sorting by when you last
  played something, so a song played once yesterday beat one played two hundred
  times last week
- **Sorting by album keeps a two-disc album in order** — disc one, then disc
  two, instead of interleaving both
- **Every sort now has a fixed order for ties.** Songs that match on the thing
  being sorted fall back to the title, so the list no longer shuffles items
  around between visits

## v1.8.0

Maintenance release: four bugs and a dependency refresh.

- **The music no longer dies when you switch apps.** Android kills this app's
  web view whenever another app wants the memory — a camera or a video does it
  readily — and rebuilding it leaves the song showing in the mini player but
  without the address it plays from. Tapping play did nothing at all: no error,
  no message, nothing to do but force-quit. The address is rebuilt from the
  song's own file reference now, on the spot, and playback carries on from
  where it stopped. If a file genuinely cannot be reopened it says so instead
  of sitting there
- **The song you were playing is found again even in a big library.** It was
  looked up only among the first two thousand songs, and nothing looked again
  once the rest had loaded
- **No more "Library restored" notice, and no more song count stuck at 2000.**
  Both had the same cause. The library is too big for the browser's small
  storage, so the first two thousand songs load instantly and the rest arrive
  from the database a moment later — but anything that saved in between wrote
  those two thousand over the full copy. Backgrounding the app was enough. From
  then on every launch found the library short, rebuilt it from scratch, and
  announced it. Saving is now refused until the real library is in, and the
  rebuild, when it is needed, is silent
- **Genres are spelled properly and consistently.** "RB", "rnb", "R&b" and
  "Rhythm and Blues" were four different genres of the same music, and the
  music database's lowercase tags were capitalised one letter deep, so "r&b"
  became "R&b" and "edm" became "Edm". Every genre is now written one way
  wherever it comes from — the file, the database, or the AI — and the genres
  already in your library are corrected once, automatically and silently
- **AI Fill finds more years.** The lookup asked for three matching releases
  and read the date off one of them. It now asks for five and takes the
  earliest date any of them carries, which costs nothing — they all arrive in
  the same answer — and rescues the common case where the best match has no
  date but an older pressing beside it does
- Capacitor updated to 8.5.2, test and lint tooling brought up to date, and a
  critical advisory in a build dependency cleared. Nothing that ships inside
  the app has a known vulnerability

## v1.7.21

- **Disconnecting Bluetooth headphones now pauses instead of switching to the
  phone's loudspeaker.** Android announces the change a moment before it moves
  the sound, so an app can stop itself — it does not stop anything for you. The
  app was listening for that announcement but only using it to make sure the
  song was not resumed later; nothing actually paused, so the music carried on
  out loud through the phone. Unplugging wired headphones was the same
- **It stays paused.** Coming back to the app, or Android reporting that an
  interruption is over, will not start it again — a disconnect is not an
  interruption that ends, and there is nothing left to play it through
- Picking back up after a phone call is unchanged

## v1.7.20

- **AI Fill finds the year on the first tap.** It used to take three or four
  goes while the album name came straight back — and that difference was the
  clue. The name is in the first thing the app asks MusicBrainz for; the year is
  only in the second. MusicBrainz allows one request a second and refuses the
  rest, and the app was firing two or three at once, so the request carrying the
  year was the one being turned away. Nothing retried it, so the field just
  stayed empty. Requests now queue a second apart and a refusal is waited out
  and asked again
- **A fill takes about a second longer and works, instead of being instant and
  empty three times over.** The button still says "Looking up…" while it waits
- **The same album is never looked up twice.** Answers are kept for the session,
  so the second song off a record fills instantly
- **"AI Fill all unknown albums" is roughly twice as fast.** It had its own
  one-second pause between albums, added to slow it down — but that only spaced
  out the albums while the requests inside each one still went out together,
  which was the part being refused. The queue handles pacing properly now, so
  the extra pause is gone
- With no signal, a fill still fails immediately rather than sitting through
  retries that cannot leave the phone

## v1.7.19

- **Search album results start with the artist's own records again.** Searching
  "Nas" led with *Aijuswanaseing* and *Against All Odds* instead of *Illmatic*:
  the letters n-a-s sit inside both, and a plain substring match counted them as
  his. A name now has to match a whole word, or the start of one, and the two
  rank differently — so *Illmatic* beats *Nasheim Myrick* beats a guest verse.
  Half-typed searches still work: "Illm" finds *Illmatic*
- **Within each of those, oldest first**, the same order the artist's own page
  uses, so a search lands at the start of their run of albums rather than in the
  middle of it alphabetically
- **Ten album covers, five to a row.** The cards were a fixed size that only fit
  two across on a phone, which turned the album results back into the list they
  were meant to replace. The Albums tab spreads out to three across and keeps the
  artist and song count under each cover
- **Artists in search are ordered too** — an exact match first, and within that
  whoever you have the most songs by, instead of whoever happened to be earliest
  in the library

## v1.7.18

- **Search now finds the albums an artist is featured on**, not just their own.
  Searching a name already brought up their guest verses as songs; the records
  those verses live on were the one thing it would not show
- Their own albums come first, so a compilation carrying a single guest verse
  never outranks the records they made. A guest album is listed under whoever it
  actually belongs to, so it is obvious which is which

## v1.7.17

- **Searching an artist finds their albums.** It was only matching album titles,
  so "2Pac" turned up one album — the one with "2pac" in its name — while his
  other thirteen were ignored. It now matches the artist too
- **"See all" under each section.** The mixed list shows a handful of each so
  nothing buries anything else, and one tap opens the full set. An artist with
  47 albums no longer pushes the songs off the bottom of the screen
- **An artist in search says how many albums as well as songs**, the same as the
  main artists list

## v1.7.16

- **The keyboard goes away when you press enter.** It was staying up and
  covering the results you had just asked for
- **Artists come first in search, then albums, then songs.** Searching a name is
  nearly always looking for the person or the record, and those were buried
  under twenty song rows
- **Albums in search are cards with the cover at a proper size**, like on an
  artist page, instead of a small thumbnail in a list row
- **All / Artists / Albums / Songs buttons at the top of the results**, each with
  its count, so you can go straight to the kind you are after. Picking one shows
  many more of that kind than the mixed list does
- Tapping an album in search opens the right record. It was keyed to the song's
  own artist, so an album reached through a track with a guest credit could open
  onto nothing

## v1.7.15

- **Setting a ringtone is one tap now.** The first time on a phone, Android has
  to be told to allow it — and after you allowed it you had to go back and press
  the same button again, which looks exactly like the first press not working.
  It now finishes by itself when you come back from that screen
- If you come back without turning the switch on, it says so instead of leaving
  you wondering

## v1.7.14

- **The artist circle fix from the last version did not work** — there was a
  second piece of code in front of it that I missed. When any album had a cover
  you had picked by hand, that cover was drawn on its own and filled the whole
  circle, so the album order never got a look in. Nas's picture stayed a DJ Clue
  tape
- There is now one way the circle is built, for everyone. Albums oldest first,
  and a cover you chose by hand takes that album's place in the four rather than
  replacing them

## v1.7.13

- **An artist's circle shows their own albums again.** It was picking the first
  four covers in file order, which is no order at all — so tagging a 24-track
  compilation to an artist put that cover at the front, and when it was the only
  one that loaded it filled the whole circle. Nas's picture became a DJ Clue
  tape. It now uses their earliest albums, the same four the artist page shows

## v1.7.12

- **Find dead files is now on the Unknown Artist page too**, next to the album
  lookup, instead of only on the main list. That is where you go looking for it
- **The untagged-album count was too high, and the lookup could have overwritten
  good tags.** An album whose album-artist field says "unknown" was counted as
  untagged even when every song on it was correctly credited — and the lookup
  would then have replaced those real artist names with what it found. It now
  only counts an album that genuinely has songs with no artist, and only ever
  writes to a song that has none

## v1.7.11

- **Find dead files.** In the ⋮ menu. It checks every song in your library for
  files nothing can open — downloads that never wrote a byte, files cut off part
  way, and error pages saved with a song's name — then tells you how many of
  each it found and offers to delete them. Progress bar, and you can stop it
  whenever you like
- It only condemns a file on proof: nothing opens it, it has no bytes, it starts
  with a web page instead of audio, or nothing on the phone — including
  Android's own reader — can work out how long it is. A format it does not
  recognise is never assumed to be broken
- Nothing is deleted without you saying so, and Android asks again on top of that

## v1.7.10

- A voice message is no longer called a script. AMR recordings — what Samsung
  Messages saves — begin with the same two characters a shell script does, and
  the check that spotted fake downloads was catching them too
- A file in a format the app genuinely cannot decode now says so honestly,
  instead of implying the file is broken. AMR and WMA play on Android but not in
  the browser engine the app is built on; that is a limit of the app, not a
  fault in the file

## v1.7.9

- **"Format not supported" now tells you what is actually wrong.** That message
  was a guess — the player reports the same error for everything it could not
  start, and calling an .mp3 an unsupported format is plainly wrong. The app now
  opens the file and looks, then says which it is: the file is gone, the file is
  empty, Android will not let it be read, the download saved a web page instead
  of a song, or the file is genuinely damaged
- **"Why won't this play?" in a song's ⋮ menu** gives the same answer for any
  song, whenever you want it
- If Android can play a file and the app cannot, it now says so outright rather
  than blaming the file

## v1.7.8

- **Songs that said "format not supported" should play now.** The app asked
  Android for each song in a way that never mentioned what kind of file it was,
  so the player had to work it out from the contents — which it managed for most
  songs and gave up on for the rest. Those same files play in other music apps,
  which is exactly what you would expect, because other apps never have to guess.
  A song that will not play is now asked for a second time by its real filename,
  which says .mp3 or .m4a on the end and settles it
- When a song genuinely cannot be played, the message now says which kind of
  file it was, rather than just "format not supported"

## v1.7.7

- The untagged-album lookup is now offered on the Unknown Artist page itself,
  which is where you go looking for it. The dots at the top of an artist page
  open that artist's menu rather than the main one, so it was only reachable
  from the main list — the one place you would not think to look

## v1.7.6

- **Look up every untagged album in one go.** The ⋮ menu offers it with the
  count in the label. It works through them one at a time with a progress bar,
  and you can stop it whenever you like and keep whatever it found
- **The artist is taken from the album's own name when nothing else knows it.**
  "Best of Nas - Anniversary Edition" says who it is by right there, and a
  compilation like that is in no music database — so the answer was sitting in
  the title while every lookup came back empty. It only matches whole words
  against artists already in your library, so "Nashville" is not read as Nas
- **A song that will not play says so in the list** instead of waiting to be
  found out when you tap it. Android reports the file as empty or a few
  kilobytes, which means the download never finished
- Albums made up entirely of unfinished downloads are left out of the bulk
  lookup — there is nothing there worth tagging

## v1.7.5

- **AI Fill now fills in the artist on an album that came in untagged.** The
  music database says who a record is by, but files that under album artist —
  so the Artist box was left empty unless the AI happened to answer as well.
  Whoever the record is by is now used for its songs. This is the one that
  matters for an album where nothing is tagged, since there is no artist
  anywhere in it to copy from

## v1.7.4

- **Fix unknown artists from their albums.** A song whose artist tag is empty
  goes to Unknown Artist even when the rest of its album is tagged properly. The
  ⋮ menu at the top now offers to give those songs the artist the rest of their
  album names — it says how many and on which albums, and asks before doing
  anything
- It only does this where there is one clear answer. An album whose name
  identifies nothing ("Unknown Album", "Greatest Hits") is skipped, so is an
  album title two different artists share, and a guest credit is not treated as
  a disagreement. Anything it does can be changed in the tag editor like any
  other edit

## v1.7.3

- **Use any song as your ringtone, notification sound or alarm.** The three are
  in the ⋮ menu on the Now Playing screen. The first time, Android will ask you
  to allow My Music to change system settings — that is a one-time switch, and
  the app tells you what it is for before sending you there
- The song stays in your library afterwards. Android marks a ringtone as not
  being music, which would have made the track vanish from My Music, so the file
  itself is left alone and only the ringtone setting is changed

## v1.7.2

- A featured artist no longer splits a song off its own album. A track credited
  to "Sheek Louch/Dave East" was filed as an album of its own, one song long,
  next to the album it belongs to — and it stayed behind when you edited the
  real one. It is part of the album again, and editing the album covers it.
  This is where a lot of the stray one-song albums came from
- Editing an album keeps the guest's name. "Sheek Louch/Dave East" stays as it
  is instead of being overwritten with "Sheek Louch"
- Albums on an artist's page open properly. A guest verse on somebody else's
  record — one Fabolous song on a DJ Clue tape — showed a card saying "1 song"
  that opened onto an empty album. It now opens the record the song is on, so
  you can follow a feature across to where it lives
- An album no longer comes up empty right after you save it, which happened
  whenever the album artist differed from the artist
- Go to artist from a mixtape or compilation goes to someone who is actually on
  it, instead of an empty page
- **Music picks itself back up after a phone call**, without having to open the
  app again. Same after another app borrows the speaker for a video. If you
  properly hand over to another music app it stays handed over, and pulling out
  your headphones will not start the song again out loud

## v1.7.1

- The year is far more reliable. AI Fill was reading it off whichever single
  pressing of a record the search happened to return — often a reissue years
  later, and frequently carrying no date at all. It now asks the music database
  for the record itself, which is where the original release date lives
- The genre now comes from the album where the database has one, instead of
  always falling back to the artist's genre
- The Year box no longer shows a greyed-out "2024" when it is empty. That is a
  hint, not a value, but it reads exactly like a filled-in year. It says "Not
  set" now
- AI Fill says "no year found" when it could not find one, rather than leaving
  an empty box to be interpreted

## v1.7.0

- Editing an album no longer skips the song you are playing. Android will not
  let the file be rewritten while the player has it open, so that one song kept
  its old tags and the failure was never reported. The change is now held and
  written by itself as soon as you move to another song — no need to go and play
  something else first
- Nothing flickers over albums that have no artwork. A moving band of light was
  sweeping across every art-less tile, forever, which on a page full of them was
  the whole screen moving at once. It is a plain still colour now

## v1.6.9

- The year fills in again. The lookup was being run on the raw album name from
  the file rather than the tidied one, so "Album_-_II" matched no record
  anywhere and a famous album came back with no year
- AI Fill is roughly twice as fast. It was asking the music database and the AI
  one after the other; they do not depend on each other, so now it asks both at
  once

## v1.6.8

- AI Fill finds a genre far more often. When the music database has never heard
  of a mixtape it now asks who the artist is, instead of giving up — small
  releases are usually missing while the artist is not
- A broken genre tag reading "Genre:" or "Unknown" no longer sits in the editor
  looking like a real value
- AI Fill will give the genre it would expect from the artist when it does not
  know a specific release. It still will not guess at the year, since a wrong
  year is worse than none

## v1.6.7

- Opening the tag editor now shows the tidied album name straight away, so
  pressing Save is enough. Before, the tidying only happened if you ran AI
  Fill, so opening the editor and saving kept the messy name

## v1.6.6

- AI Fill now strips the uploader's label off an album name. "Album_-_The
  Blixky_Tape" becomes "The Blixky Tape" instead of "Album - The Blixky Tape",
  and tags like [320kbps] or [Explicit] come off too. Real names such as "The
  Album", "LP1" or "Aquemini (Deluxe Edition)" are left exactly as they are

## v1.6.5

- AI Fill now knows every genre, not just hip-hop. It was being told it
  specialised in rap, so it leaned that way on folk, soul, rock and everything
  else in a mixed library
- Genres like "american", "90s" or "female vocalists" no longer come back as a
  song's genre. Those come from the free-text side of the music database and
  were being taken at face value
- AI Fill is now asked for the year of the original release rather than a
  reissue or remaster

## v1.6.4

- The album art is bigger, filling the width of the screen the way it should

## v1.6.3

- Nothing moves when the song changes. The artwork keeps the same size whether
  a song has a sleeve or not, so the buttons stay exactly where they were
- Speed, add to playlist, the equalizer and the tag editor have moved into a
  menu behind the dots at the top right. All four still work the same; the
  player itself is now just the artwork and the controls

## v1.6.2

- The album art shows whole again, corner to corner, instead of having the top
  and bottom trimmed off. The parental advisory strip is back
- The A-Z strip no longer shows through on the Now Playing screen
- Speed, add-to-playlist and EQ sit together as one tidy row instead of being
  pushed into the corners. All three still do exactly what they did

## v1.6.1

- The play button works again. It was starting the song and stopping it in the
  same press, and staying on pause
- Swiping the album art forward changes song instead of dropping back to the
  mini player, and swiping back moves exactly one song

## v1.6.0

- **Updates download inside the app.** Press Update and it fetches the new
  version itself, shows the progress, and opens the installer. No browser, so
  no more downloads stuck at 100%
- The first update will ask you to allow My Music to install apps. That is a
  one-time Android switch; after that updating is two taps

## v1.5.10

- Swiping the album art moves one song, not two, and no longer drops you back
  to the mini player when the swipe drifts downward
- The play button no longer shows paused over music that is playing, after
  skipping tracks quickly

## v1.5.9

- Swipe across the album art to move to the next or previous song. Swiping up
  and down still scrolls the lyrics, and tapping still shows and hides them

## v1.5.8

- Music no longer stops for good when you switch to another app. The app now
  claims the speaker properly and picks the song back up when a temporary
  interruption ends. Opening another music app still hands it over for good,
  as it should
- Coming back after Android has cleared the app from memory, the song is ready
  to play again from where it left off, instead of showing a song that would
  not start

## v1.5.7

- The lock-screen progress bar follows the song instead of standing still. It
  also holds position while paused, and keeps up at other playback speeds

## v1.5.6

- Playback no longer goes silent while the song appears to keep running. If
  anything interrupts the audio it now recovers by itself within a second

## v1.5.5

- Tapping the album name opens that artist's album, not another artist's album
  that happens to share the title

## v1.5.4

- The app no longer gets stuck on the wrong Google endpoint. It remembers which
  one answered, but now treats that as a shortcut rather than a rule: if a
  different model will not answer there, it tries the other one and relearns

## v1.5.3

- Auto-tagging now picks a proper Flash model. A date inside a model's name was
  being read as a very high version number, so a preview model was winning over
  the stable ones. Preview models have much tighter free limits, which would
  have stopped tagging part-way through a large library

## v1.5.2

- Google has not published the details of its new text endpoint, so rather than
  guess once, the app now tries the possible request formats and keeps the one
  Google accepts

## v1.5.1

- Auto-tagging works with the models Google issues alongside its new API keys.
  Those models do not answer on the old endpoint at all, and the app now uses
  the new one when a model asks for it
- Models built for deep research are skipped: they take minutes to answer, which
  is the wrong tool for tagging a single song

## v1.5.0

- **Fixes Gemini API keys that would not work.** Google changed the format:
  keys now start with `AQ.` instead of `AIza`, and must be sent a different way.
  A correctly created key was being rejected. Both kinds now work
- This also matters for existing keys — Google stops accepting the older `AIza`
  keys in September 2026
- The menu no longer claims a key must start with `AIza`

## v1.4.4

- The key setup screen reads your clipboard and tells you what is on it, so a
  copy that caught a link instead of the key is obvious before you save it

## v1.4.3

- Setting the API key is a proper screen instead of a one-line box: the whole
  key is visible, there is a Paste button, and it says whether the key looks
  right as you type
- A key pasted with a label or stray characters around it is now recovered
  instead of rejected

## v1.4.2

- When a key does not work, the menu says why in plain words instead of only
  showing a warning symbol

## v1.4.1

- The Gemini key check no longer gives up after a single failed request, and a
  key that failed once is checked again on the next launch instead of being
  written off for good

## v1.4.0

- Deleting a song removes the file and frees the space, instead of leaving it
  behind to reappear on the next scan
- Deleting the song that is playing moves to the next one and leaves nothing
  behind
- Export Backup writes a real file to your Downloads folder
- Import Backup restores your edits, playlists and artwork
- Album art you choose shows everywhere: song rows, album grid, artist pages
  and artist avatars
- Songs Android does not label as music, which is where most downloaded tracks
  land, are picked up by the scanner
- Error messages say why a file will not play, including whether the download
  is incomplete
- Check for Updates in the menu, so there is no need to visit the website
- The alphabet strip down the side spreads across the full height
