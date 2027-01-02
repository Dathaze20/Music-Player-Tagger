// "Hey Google, play Stack Bundles from My Music."
//
// Android hands over a string of words and nothing else: no id, no field, no
// hint about whether the words name a song, an artist or an album. And the
// words have been through speech recognition, which does not know that Stack
// Bundles is a name and will return "stack bundle", "stackbundles" or
// "stacked bundles" depending on the day.
//
// So these tests run the matcher for real against a library shaped like the
// one it has to work on — rap names, features in brackets, numbers, an
// apostrophe, an accent — and feed it the kinds of mistake a recogniser
// actually makes. Matching the exact string is the easy half.
//
// The other half is refusing. A player that shrugs and plays something random
// when it did not understand is worse than one that says it did not, so there
// is a floor, and these tests pin it from both sides.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC  = readFileSync(join(root, 'www', 'app.js'), 'utf8');
const JAVA = (f) => readFileSync(join(root, 'android', 'app', 'src', 'main', 'java',
  'io', 'github', 'dathaze20', 'mymusic', f), 'utf8');
const MANIFEST = readFileSync(join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');

function extract(name) {
  const start = SRC.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`app.js no longer defines ${name}()`);
  let depth = 0;
  for (let i = SRC.indexOf('{', start); i < SRC.length; i++) {
    if (SRC[i] === '{') depth++;
    else if (SRC[i] === '}' && --depth === 0) return SRC.slice(start, i + 1);
  }
  throw new Error(`could not find the end of ${name}()`);
}

const grab = (re) => {
  const m = SRC.match(re);
  if (!m) throw new Error(`app.js no longer has ${re}`);
  return m[0];
};

const api = new Function(`
  ${grab(/var VOICE_ANY = [^\n]+/)}
  ${grab(/var VOICE_TRIM = [^\n]+/)}
  ${grab(/var VOICE_FLOOR = [\d.]+;/)}
  var songs = [];
  ${extract('voiceNormalize')}
  ${extract('voiceTokens')}
  ${extract('voiceScore')}
  ${extract('voiceParse')}
  ${extract('voiceResolve')}
  return { voiceNormalize, voiceScore, voiceParse, voiceResolve, VOICE_FLOOR };
`)();

// Shaped like the real thing: features in brackets, a number in a name, an
// apostrophe, an accent, two artists whose names start the same way.
let id = 0;
const song = (title, artist, album) => ({ id: 'id' + (++id), title, artist, album });
const LIB = [
  song("I'll Be There (feat. Carl Thomas)", 'Loon', 'Loon'),
  song('Down For Me', 'Loon', 'Loon'),
  song('How You Want That', 'Loon', 'Loon'),
  song('Flood The Block', 'Stack Bundles', 'Rider Music'),
  song('Nothing But A Hustler', 'Stack Bundles', 'Rider Music'),
  song('Get Money', 'Stack Bundles', 'Free Agent'),
  song('Juicy', 'The Notorious B.I.G.', 'Ready To Die'),
  song('Big Poppa', 'The Notorious B.I.G.', 'Ready To Die'),
  song('Dear Mama', '2Pac', 'Me Against The World'),
  song('Hypnotize', 'The Notorious B.I.G.', 'Life After Death'),
  song('Crazy In Love', 'Beyoncé', 'Dangerously In Love'),
  song('All The Way Up', 'Fat Joe', 'Plata O Plomo'),
];

describe('hearing the words', () => {
  it('strips the request and leaves the music', () => {
    expect(api.voiceParse('play Stack Bundles from My Music').query).toBe('stack bundles');
    expect(api.voiceParse('Play Juicy').query).toBe('juicy');
    expect(api.voiceParse('listen to Dear Mama on My Music').query).toBe('dear mama');
  });

  it('pulls apart "X by Y", which is the one bit of structure speech carries', () => {
    const p = api.voiceParse('play Juicy by Notorious BIG');
    expect(p.title).toBe('juicy');
    expect(p.artist).toBe('notorious big');
  });

  it('does not split a title that merely contains the word by', () => {
    // There is no artist half here worth having, but the song still has to
    // be findable, so the whole query is kept alongside any split.
    expect(api.voiceParse('play stand by me').query).toBe('stand by me');
  });

  it('flattens accents, because the recogniser does not type them', () => {
    expect(api.voiceNormalize('Beyoncé')).toBe('beyonce');
  });

  it('keeps digits, which are part of a name and not noise', () => {
    expect(api.voiceNormalize('2Pac')).toBe('2pac');
    expect(api.voiceNormalize('Blink-182')).toBe('blink 182');
  });

  it('reads an ampersand as the word, which is how it is said', () => {
    expect(api.voiceNormalize('Salt & Pepa')).toBe('salt and pepa');
  });

  it('drops the punctuation speech never produces', () => {
    expect(api.voiceNormalize("I'll Be There (feat. Carl Thomas)")).toBe('i ll be there feat carl thomas');
    expect(api.voiceNormalize('The Notorious B.I.G.')).toBe('the notorious b i g');
  });
});

describe('finding the right thing', () => {
  const resolve = (q) => api.voiceResolve(q, LIB);

  it('finds an artist said exactly', () => {
    const r = resolve('play Stack Bundles from My Music');
    expect(r.kind).toBe('artist');
    expect(r.name).toBe('Stack Bundles');
    expect(r.songs).toHaveLength(3);
  });

  it('finds an artist the recogniser ran together', () => {
    expect(resolve('play stackbundles').name).toBe('Stack Bundles');
  });

  it('finds an artist the recogniser left a word off', () => {
    const r = resolve('play stack bundle');
    expect(r.kind).toBe('artist');
    expect(r.name).toBe('Stack Bundles');
  });

  it('finds a song by its title', () => {
    const r = resolve('play Flood The Block');
    expect(r.kind).toBe('song');
    expect(r.song.title).toBe('Flood The Block');
  });

  it('finds a song whose title has a feature credit stuck on it', () => {
    // Nobody says "feat. Carl Thomas" out loud.
    const r = resolve("play I'll Be There");
    expect(r.kind).toBe('song');
    expect(r.song.title).toMatch(/I'll Be There/);
  });

  it('uses both halves of "X by Y" when both land', () => {
    const r = resolve('play Hypnotize by Notorious BIG');
    expect(r.kind).toBe('song');
    expect(r.song.title).toBe('Hypnotize');
  });

  it('picks the right artist when two songs share a title word', () => {
    const r = resolve('play Dear Mama by 2Pac');
    expect(r.song.artist).toBe('2Pac');
  });

  it('finds an album', () => {
    const r = resolve('play Ready To Die');
    expect(r.kind).toBe('album');
    expect(r.songs).toHaveLength(2);
  });

  it('finds an accented name said plainly', () => {
    const r = resolve('play beyonce');
    expect(r.kind).toBe('artist');
    expect(r.name).toBe('Beyoncé');
  });

  it('finds a name with a digit in it', () => {
    expect(resolve('play 2pac').name).toBe('2Pac');
  });

  it('prefers the artist when a name is both artist and album', () => {
    // "Loon" is both. Someone saying a name alone usually means the artist,
    // and the artist is the larger answer, so a tie goes that way.
    const r = resolve('play Loon');
    expect(r.kind).toBe('artist');
    expect(r.songs).toHaveLength(3);
  });

  it('lets an exact song title beat a loose artist match', () => {
    const r = resolve('play Get Money');
    expect(r.kind).toBe('song');
    expect(r.song.title).toBe('Get Money');
  });

  it('does not let a prolific artist out-vote an exact album title', () => {
    // Scored once per name rather than once per song, or three Loon tracks
    // would outweigh one exact album.
    const r = resolve('play Free Agent');
    expect(r.kind).toBe('album');
    expect(r.name).toBe('Free Agent');
  });
});

describe('knowing when it did not understand', () => {
  const resolve = (q) => api.voiceResolve(q, LIB);

  it('refuses a name that is not in the library', () => {
    expect(resolve('play Taylor Swift')).toBeNull();
    expect(resolve('play the weather forecast')).toBeNull();
  });

  it('refuses a single common word rather than playing the first hit', () => {
    // "the" appears in half these titles. Matching on it would be noise.
    expect(resolve('play the')).toBeNull();
    expect(resolve('play a')).toBeNull();
  });

  it('does not stretch to a name that merely starts the same', () => {
    expect(resolve('play stack overflow')).toBeNull();
  });

  it('shuffles when no name was said at all', () => {
    for (const q of ['play music', 'play some music', 'play songs', 'shuffle', 'play something', '']) {
      expect(api.voiceResolve(q, LIB).kind).toBe('shuffle');
    }
  });

  it('shuffles rather than failing when the query is only the request words', () => {
    expect(api.voiceResolve('play', LIB).kind).toBe('shuffle');
    expect(api.voiceResolve('play from my music', LIB).kind).toBe('shuffle');
  });

  it('returns nothing rather than throwing on an empty library', () => {
    expect(api.voiceResolve('play Loon', [])).toBeNull();
  });

  it('survives songs with missing fields', () => {
    const ragged = [{ id: 'x', title: 'No Artist Here' }, { id: 'y', artist: 'Ghost' }];
    expect(() => api.voiceResolve('play ghost', ragged)).not.toThrow();
    expect(api.voiceResolve('play ghost', ragged).name).toBe('Ghost');
  });

  it('has a floor that is actually consulted', () => {
    expect(api.VOICE_FLOOR).toBeGreaterThan(0.4);
    expect(api.VOICE_FLOOR).toBeLessThan(0.8);
    expect(extract('voiceResolve')).toMatch(/score < VOICE_FLOOR/);
  });
});

describe('scoring behaves', () => {
  it('is 1 for the same words and 0 for nothing', () => {
    expect(api.voiceScore('Loon', 'loon')).toBe(1);
    expect(api.voiceScore('', 'loon')).toBe(0);
    expect(api.voiceScore('Loon', '')).toBe(0);
  });

  it('never exceeds 1, however many ways a name matches', () => {
    for (const [a, b] of [['Stack Bundles', 'stack bundles'], ['Loon', 'loon loon'],
                          ['Get Money', 'get money get money']]) {
      expect(api.voiceScore(a, b)).toBeLessThanOrEqual(1);
    }
  });

  it('scores a longer stretch of a name higher than a shorter one', () => {
    expect(api.voiceScore('Stack Bundles', 'stack bundle'))
      .toBeGreaterThan(api.voiceScore('Stack Bundles', 'stack'));
  });

  it('does not reward one word out of many', () => {
    expect(api.voiceScore("I'll Be There (feat. Carl Thomas)", 'there')).toBeLessThan(api.VOICE_FLOOR);
  });
});

describe('the native side', () => {
  it('publishes the service Assistant and Android Auto look for', () => {
    expect(MANIFEST).toMatch(/android:name="\.MusicBrowserService"/);
    expect(MANIFEST).toMatch(/android\.media\.browse\.MediaBrowserService/);
  });

  it('is exported, or nothing could connect to it', () => {
    const svc = MANIFEST.slice(MANIFEST.indexOf('.MusicBrowserService'));
    expect(svc.slice(0, 200)).toMatch(/android:exported="true"/);
  });

  it('also takes the plain spoken-play intent, which is the simpler route', () => {
    expect(MANIFEST).toMatch(/android\.media\.action\.MEDIA_PLAY_FROM_SEARCH/);
  });

  it('answers a browse request instead of hanging', () => {
    // A caller that connects and gets no reply waits for a timeout.
    expect(JAVA('MusicBrowserService.java')).toMatch(/result\.sendResult\(new ArrayList/);
  });

  it('does not activate a second session that would fight for headset buttons', () => {
    expect(JAVA('MusicBrowserService.java')).not.toMatch(/setActive\(true\)/);
  });

  it('releases its session rather than leaking it', () => {
    expect(JAVA('MusicBrowserService.java')).toMatch(/session\.release\(\)/);
  });

  it('plays, rather than trying to open a window', () => {
    // It used to call startActivity from the service. Android 10 blocks a
    // background service from opening a window, so it failed silently on
    // every phone sold since 2019 and the assistant reported an error it
    // could not explain. Google's guidance: never launch an activity here.
    const svc = JAVA('MusicBrowserService.java');
    expect(svc).toMatch(/onPlayFromSearch[\s\S]{0,200}playSpoken\(query\)/);
    expect(svc).not.toMatch(/startActivity/);
    expect(JAVA('VoiceSearch.java')).not.toMatch(/ctx\.startActivity/);
  });

  it('treats a nameless "play" as a request, not as nothing', () => {
    expect(JAVA('MusicBrowserService.java')).toMatch(/onPlay\(\)[\s\S]{0,200}playSpoken\(""\)/);
  });

  it('parks the words instead of pushing them at a page that may not exist', () => {
    const act = JAVA('MainActivity.java');
    expect(act).toMatch(/VoiceSearch\.park\(query\)/);
    expect(act).toMatch(/mymusicVoiceSearch/);
    // and the nudge carries no payload, so a page that missed it loses nothing
    expect(act).not.toMatch(/evaluateJavascript\([^)]*\+\s*query/);
  });

  it('handles a request that arrives while the app is already open', () => {
    expect(JAVA('MainActivity.java')).toMatch(/onNewIntent[\s\S]{0,400}handleVoiceIntent\(intent\)/);
  });

  it('moves the activity on to the new intent, which the bridge also reads', () => {
    expect(JAVA('MainActivity.java')).toMatch(/setIntent\(intent\)/);
  });

  it('hands the words over exactly once', () => {
    const vs = JAVA('VoiceSearch.java');
    expect(vs).toMatch(/String q = pending;\s*pending = null;/);
  });

  it('falls back to the parts when the whole query is empty', () => {
    const vs = JAVA('VoiceSearch.java');
    expect(vs).toMatch(/EXTRA_MEDIA_TITLE/);
    expect(vs).toMatch(/EXTRA_MEDIA_ARTIST/);
    expect(vs).toMatch(/title \+ " by " \+ artist/);
  });

  it('is reachable from the page', () => {
    const bridge = readFileSync(join(root, 'www', 'native-bridge.js'), 'utf8');
    expect(bridge).toMatch(/getPendingVoiceSearch: getPendingVoiceSearch/);
    // and resolves empty rather than rejecting on a build that has no such
    // method, so the startup check cannot throw on an older plugin
    expect(bridge).toMatch(/Promise\.resolve\(\{ query: '', had: false \}\)/);
  });

  it('is collected on startup and on resume, not only when nudged', () => {
    expect(SRC).toMatch(/setTimeout\(checkPendingVoiceSearch/);
    expect(SRC).toMatch(/document\.addEventListener\('mymusicVoiceSearch'/);
    const resume = SRC.slice(SRC.indexOf("document.addEventListener('resume'"));
    expect(resume.slice(0, 300)).toMatch(/checkPendingVoiceSearch\(\)/);
  });

  it('plays nothing when there was nothing parked', () => {
    expect(extract('checkPendingVoiceSearch')).toMatch(/if \(res && res\.query\) voicePlay/);
  });
});

describe('the session says what it can do', () => {
  // The first version of this set a callback and nothing else. A caller
  // deciding which installed app can answer "play X" reads a session that
  // advertises no actions as one that cannot, so it was skipped in favour of
  // another app — which is exactly what happened on the first phone test.
  // Google's own guidance: "The Assistant expects your media app to set the
  // playback actions before the Assistant sends the first playback command."
  const svc = () => JAVA('MusicBrowserService.java');
  const play = () => JAVA('PlaybackService.java');

  it('advertises play-from-search before any command can arrive', () => {
    expect(svc()).toMatch(/ACTIONS\s*=[\s\S]{0,400}ACTION_PLAY_FROM_SEARCH/);
    expect(svc()).toMatch(/setPlaybackState[\s\S]{0,200}setActions\(ACTIONS\)/);
    // set in onCreate, not when something starts playing — there is no
    // playback in this service to wait for
    const create = svc().slice(svc().indexOf('public void onCreate'), svc().indexOf('public void onDestroy'));
    expect(create).toMatch(/setPlaybackState/);
  });

  it('advertises the prepare actions the assistant calls first', () => {
    expect(svc()).toMatch(/ACTION_PREPARE_FROM_SEARCH/);
    expect(svc()).toMatch(/onPrepareFromSearch/);
  });

  it('parks the words on prepare, which lands before play', () => {
    expect(svc()).toMatch(/onPrepareFromSearch[\s\S]{0,400}VoiceSearch\.park/);
  });

  it('gives the session an activity to launch, rather than launching one itself', () => {
    // A service starting an activity is blocked on Android 10+, and the
    // documentation says a media browser service should never try. The
    // caller launches this instead, from the foreground, where it is allowed.
    expect(svc()).toMatch(/setSessionActivity\(PendingIntent\.getActivity/);
  });

  it('uses an immutable pending intent, as required since Android 12', () => {
    expect(svc()).toMatch(/FLAG_IMMUTABLE/);
  });

  it('does not collide with the playback session\'s pending intent request code', () => {
    const a = svc().match(/getActivity\(\s*this,\s*(\d+)/)[1];
    const b = play().match(/PendingIntent\.getActivity\(this,\s*(\d+)/)[1];
    expect(a).not.toBe(b);
  });

  it('lets the playing session answer a spoken request too', () => {
    // When music is already playing, that session is the active one and is
    // where a transport command lands — not the browser service's.
    expect(play()).toMatch(/ACTION_PLAY_FROM_SEARCH/);
    expect(play()).toMatch(/onPlayFromSearch[\s\S]{0,300}VoiceSearch\.park/);
  });

  it('routes that through the same door a cold start uses', () => {
    expect(play()).toMatch(/ACTION_VOICE_SEARCH/);
    const plugin = JAVA('MediaStorePlugin.java');
    expect(plugin).toMatch(/filter\.addAction\(ACTION_VOICE_SEARCH\)/);
    expect(plugin).toMatch(/ACTION_VOICE_SEARCH\.equals\(action\)[\s\S]{0,900}mymusicVoiceSearch/);
  });

  it('does not push the words through that broadcast', () => {
    // The broadcast only says "come and get it"; the words are already
    // parked. Carrying them twice is how one request plays twice.
    const branch = JAVA('MediaStorePlugin.java');
    const i = branch.indexOf('ACTION_VOICE_SEARCH.equals(action)');
    expect(branch.slice(i, i + 600)).not.toMatch(/getStringExtra/);
  });
});

describe('finding the song with the app closed', () => {
  const vl  = () => JAVA('VoiceLibrary.java');
  const svc = () => JAVA('MusicBrowserService.java');

  it('asks MediaStore rather than keeping its own copy of the library', () => {
    // Holding fifteen thousand songs to answer one spoken question is a lot
    // of memory, and Android already keeps exactly that index -- built from
    // the same files and read by the library scan.
    expect(vl()).toMatch(/MediaStore\.Audio\.Media/);
    expect(vl()).not.toMatch(/SharedPreferences|writeToFile|FileOutputStream/);
  });

  it('reads an artist name as the artist, not as a song that shares it', () => {
    // "play Stack Bundles" means the catalogue, not one track. Getting the
    // order backwards plays a single song when an artist was asked for.
    const body = vl();
    const a = body.indexOf('ARTIST + " LIKE ?"');
    const b = body.indexOf('ALBUM + " LIKE ?"');
    const c = body.indexOf('TITLE + " LIKE ?"');
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });

  it('ignores case, because an assistant capitalises how it likes', () => {
    // LIKE without wildcards is an exact match that ignores case; "=" does not.
    expect(vl()).not.toMatch(/ARTIST \+ " = \?"/);
    expect(vl()).toMatch(/ARTIST \+ " LIKE \?"/);
  });

  it('never queues ringtones or voice recordings', () => {
    expect(vl()).toMatch(/IS_MUSIC \+ " != 0"/);
  });

  it('binds the spoken words instead of pasting them into the query', () => {
    // A spoken phrase is outside text, and one with a quote in it would
    // otherwise break the query or worse.
    expect(vl()).toMatch(/new String\[\]\{ q \}/);
    expect(vl()).not.toMatch(/"\s*\+\s*q\s*\+\s*"'/);
  });

  it('bounds how much one spoken request can queue', () => {
    expect(vl()).toMatch(/LIMIT = \d+/);
    expect(vl()).toMatch(/out\.tracks\.size\(\) < LIMIT/);
  });

  it('plays an album in its own order', () => {
    expect(vl()).toMatch(/ALBUM \+ " LIKE \?"[\s\S]{0,200}MediaStore\.Audio\.Media\.TRACK/);
  });

  it('says so rather than going quiet when nothing matches', () => {
    // A controller waiting on a song that is never coming just hangs.
    expect(svc()).toMatch(/if \(!found\.any\(\)\)[\s\S]{0,200}STATE_ERROR/);
  });
});

describe('who drives the queue', () => {
  const svc = () => JAVA('MusicBrowserService.java');

  it('leaves it to the page whenever there is one', () => {
    // The page knows the edited names, the favourites and the play counts.
    expect(svc()).toMatch(/if \(NativeAudioPlugin\.pageAttached\(\)\)[\s\S]{0,120}return;/);
  });

  it('advances only through a listener a page switches off', () => {
    // Both advancing would skip every other track.
    expect(JAVA('VoiceQueue.java')).toMatch(/setFallbackEvents/);
    const np = JAVA('NativePlayer.java');
    expect(np).toMatch(/return e != null \? e : fallback;/);
  });

  it('tells the assistant it worked, which is what was missing', () => {
    expect(svc()).toMatch(/PlaybackState\.STATE_PLAYING/);
    expect(svc()).toMatch(/setState\(ok \? PlaybackState\.STATE_PLAYING/);
  });

  it('shows a notification, or Android stops the audio', () => {
    // Background audio with nothing in the shade is a foreground service
    // violation.
    expect(JAVA('VoiceQueue.java')).toMatch(/PlaybackService\.ACTION_UPDATE/);
    expect(JAVA('VoiceQueue.java')).toMatch(/startForegroundService/);
  });
});

describe('walking in on music that is already playing', () => {
  it('adopts the song instead of starting it again', () => {
    // Opening the app after a spoken request, or coming back from a crashed
    // WebView, used to show an empty Now Playing over audible music -- and
    // reaching that song restarted it.
    expect(SRC).toMatch(/if \(_adoptPlaying\(song\)\) \{/);
    expect(SRC).toMatch(/_adoptUri = '';\s+\/\/ once, for this song only/);
  });

  it('never adopts over something the person started here', () => {
    expect(SRC).toMatch(/if \(uri && !currentSong\) _adoptUri = uri;/);
  });

  it('checks before the voice pickup, so the queue rebuild does not restart it', () => {
    const i = SRC.indexOf('_checkAlreadyPlaying();');
    const j = SRC.indexOf('setTimeout(checkPendingVoiceSearch');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(j);
  });
});

describe('controlling music that has no page', () => {
  const vq   = () => JAVA('VoiceQueue.java');
  const play = () => JAVA('PlaybackService.java');
  const plug = () => JAVA('NativeAudioPlugin.java');

  it('answers next, previous, play/pause and stop without the app open', () => {
    // Every control reaches the app's queue by broadcasting to a receiver
    // the plugin registers, and that exists only while the WebView does.
    // A spoken request has no page by definition, so all four did nothing.
    const b = play().slice(play().indexOf('private void broadcast'));
    const head = b.slice(0, 1400);
    expect(head).toMatch(/ACTION_NEXT\.equals\(action\)[\s\S]{0,60}VoiceQueue\.next/);
    expect(head).toMatch(/ACTION_PREV\.equals\(action\)[\s\S]{0,60}VoiceQueue\.prev/);
    expect(head).toMatch(/ACTION_PLAY_PAUSE\.equals\(action\)[\s\S]{0,60}VoiceQueue\.toggle/);
    expect(head).toMatch(/ACTION_CLOSE\.equals\(action\)[\s\S]{0,60}VoiceQueue\.stop/);
  });

  it('fixes the notification buttons by the same stroke', () => {
    // They broadcast the same actions, so one chokepoint covers the lock
    // screen, the notification, Bluetooth and "next song" together.
    const b = play().slice(play().indexOf('private void broadcast'), play().indexOf('private void broadcast') + 1600);
    expect(b).toMatch(/sendBroadcast\(i\);/);          // still the path with a page
    expect(b.indexOf('VoiceQueue.next')).toBeLessThan(b.indexOf('sendBroadcast'));
  });

  it('never answers them when a page is there to do it properly', () => {
    expect(play()).toMatch(/if \(!NativeAudioPlugin\.pageAttached\(\) && VoiceQueue\.active\(\)\)/);
  });

  it('stands down the moment a page attaches', () => {
    // Otherwise both advance on a finished track and every other song is
    // skipped.
    expect(plug()).toMatch(/setEvents\(mine\);[\s\S]{0,160}pageTookOver\(\)/);
    expect(plug()).toMatch(/VoiceQueue\.clear\(\)/);
  });

  it('shuffles when no name was said, and not otherwise', () => {
    // "Play music" means a shuffle -- an alphabetical walk from A is nobody's
    // idea of putting music on. A named album must stay in its own order.
    expect(JAVA('MusicBrowserService.java'))
      .toMatch(/VoiceQueue\.start\(getApplicationContext\(\), found\.tracks, q\.isEmpty\(\)\)/);
    expect(vq()).toMatch(/if \(shuffle\) Collections\.shuffle\(items\)/);
  });

  it('reads the file itself rather than an address pointing at it', () => {
    // Anything served by the WebView is unreachable with no page.
    expect(vq()).toMatch(/p\.load\(t\.uri\.toString\(\), 0\)/);
    expect(vq()).not.toMatch(/localhost|_capacitor_/);
  });

  it('stops at the end instead of running off the list', () => {
    expect(vq()).toMatch(/if \(at \+ 1 >= items\.size\(\)\) \{ stop\(ctx\); return null; \}/);
  });

  it('treats previous on the first song as the first song', () => {
    expect(vq()).toMatch(/if \(at > 0\) at--;/);
  });

  it('keeps the notification alive, or Android stops the audio', () => {
    expect(vq()).toMatch(/PlaybackService\.ACTION_UPDATE/);
    expect(vq()).toMatch(/startForegroundService/);
  });

  it('holds the queue in one place both services can reach', () => {
    // It used to live in the browser service, where PlaybackService -- which
    // owns the active session and therefore the buttons -- could not see it.
    expect(JAVA('MusicBrowserService.java')).not.toMatch(/private List<VoiceLibrary\.Track>/);
  });
});
