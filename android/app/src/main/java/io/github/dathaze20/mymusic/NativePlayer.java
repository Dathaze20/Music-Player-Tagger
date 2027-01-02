package io.github.dathaze20.mymusic;

import android.content.Context;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;

/**
 * Playing audio with Android's own player instead of an &lt;audio&gt; element
 * inside the WebView.
 *
 * Why this exists at all: the music stops on its own. Not when the app is being
 * used — when the phone is in a pocket, on a bike, with the screen off. The
 * sound comes from an &lt;audio&gt; element living in the WebView, so it lasts
 * exactly as long as the WebView does, and the WebView goes when Android
 * decides to reclaim the app. Nothing written inside the player can prevent
 * that; the audio has to stop being the WebView's property.
 *
 * It should also take the frozen seek bar and the slow skipping with it. Those
 * share one cause: every file is read through a small HTTP server inside the
 * app so the WebView can fetch it as a URL. ExoPlayer opens the file directly.
 *
 * What this class is NOT: it holds no notification, no media session and no
 * queue. The service owns those already, and the queue lives in the web layer
 * with the shuffle, the history and the play counts. This plays one file and
 * reports what it is doing, which is the whole of what the &lt;audio&gt; element
 * did.
 *
 * Everything here runs on the main thread. ExoPlayer requires it, and the
 * callbacks come back on it, so the caller never has to think about threads.
 */
public class NativePlayer {

    private static final String TAG = "NativePlayer";

    /** How often the position is reported while playing. */
    private static final long TICK_MS = 250;

    /**
     * What the web layer is told. These line up deliberately with the events an
     * &lt;audio&gt; element fires, because the app is listening for those and
     * should not have to learn a second vocabulary.
     */
    public interface Events {
        /** Enough has arrived to begin. The &lt;audio&gt; equivalent is canplay. */
        void onReady();
        /** The length is known — which is when the seek bar becomes usable. */
        void onDuration(double seconds);
        /** Position, while playing. */
        void onTime(double seconds);
        /** The file finished on its own. */
        void onEnded();
        /** Playing actually started or stopped, as opposed to being asked to. */
        void onPlayingChanged(boolean playing);
        /** Something went wrong with this file. */
        void onError(String message);
    }

    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());

    /**
     * Where the reports go. Settable, and allowed to be absent, because the
     * whole point of this class is to outlive the WebView: when Android
     * reclaims it the music must keep playing with nobody listening, and when
     * a new WebView arrives it becomes the listener. Volatile because it is
     * read on the main thread and written when a plugin attaches.
     */
    private volatile Events events;

    private ExoPlayer player;

    /**
     * The equaliser and volume boost. They attach to an audio session rather
     * than to a player, so they are kept here alongside the one that owns it.
     */
    private final NativeEq eq = new NativeEq();

    /**
     * The volume boost, done on the samples rather than with Android's
     * LoudnessEnhancer. See NativeLoudness: the boost has always been a lift,
     * a limiter and a ceiling together, and the lift on its own would clip the
     * loud music the feature exists for.
     */
    private final NativeLoudness loudness = new NativeLoudness();

    /**
     * Whether the length of the current file has been reported. ExoPlayer
     * settles on a duration partway through preparing, and can mention it more
     * than once; the app wants to hear it the first time it is genuinely known.
     */
    private boolean durationSent;

    /** Reported so the same position is not sent over and over while paused. */
    private double lastTimeSent = -1;

    /**
     * The last known position, length and whether it is playing.
     *
     * ExoPlayer may only be touched from the main thread — reading it from
     * another one throws just as surely as writing does. Capacitor hands
     * plugin calls to a background thread, so getState() cannot ask the player
     * directly. These are written on the main thread and read from anywhere,
     * which costs nothing and cannot deadlock. Blocking on the main thread
     * instead would risk exactly that, since the main thread is sometimes the
     * caller.
     */
    private volatile double cachedPosition = 0;
    private volatile double cachedDuration = 0;
    private volatile boolean cachedPlaying = false;

    /**
     * Volume is two numbers, not one.
     *
     * The app sets a volume of its own, and it animates it: the sleep timer
     * ramps it to nothing over half a minute. The fade-in at the start of a
     * track is a separate thing happening at the same time. Holding one number
     * would mean whichever wrote last won, and a sleep timer that faded out
     * into a track change would jump back to full.
     *
     * So the app's volume and the fade are kept apart and multiplied. Either
     * can move without destroying the other.
     */
    private volatile double userVolume = 1.0;
    private volatile double fadeFactor = 1.0;

    /** How often the fade-in steps. Smooth enough not to hear the steps. */
    private static final long FADE_STEP_MS = 50;
    private Runnable fadeStep;

    /**
     * The fade this track is owed, held until it actually starts playing.
     *
     * Starting the clock when the file is opened is wrong: opening is followed
     * by however long the file takes to buffer, and the fade would be running
     * through all of it. On a slow read the whole fade could elapse before a
     * note was heard, and the track would begin at full volume having faded
     * in to an empty room. So the length is remembered here and the ramp
     * starts on the first moment the player reports it is really playing.
     */
    private double pendingFadeSeconds = 0;
    private boolean fadeArmed = false;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            double pos = player.getCurrentPosition() / 1000.0;
            cachedPosition = pos;
            // Ask again for a length we do not have yet. Some files do not
            // give one up at the moment they become ready, and a length
            // reported once or never would leave those playing with a seek bar
            // that has no end -- no progress, nothing to drag.
            if (!durationSent) reportDuration();
            if (pos != lastTimeSent) {
                lastTimeSent = pos;
                Events e = listener();
                if (e != null) e.onTime(pos);
            }
            if (player.isPlaying()) main.postDelayed(this, TICK_MS);
        }
    };

    public NativePlayer(Context context) {
        // The application context, never an activity's: this instance outlives
        // activities by design, and holding one would leak it.
        this.context = context.getApplicationContext();
    }

    /** Whether a file has been handed to this player. */
    public boolean hasSource() { return hasSource; }

    /** The file that is loaded, or null. */
    public String getUri() { return currentUri; }

    /** Whether a page is listening, as opposed to only the fallback. */
    public boolean hasListener() { return events != null; }
    private volatile boolean hasSource = false;

    /**
     * What is loaded, so a page arriving after the fact can work out which
     * song is already playing and show it instead of showing nothing. The
     * player outliving the WebView is the point of this class; until now
     * nothing recorded WHAT it was outliving it with.
     */
    private volatile String currentUri = null;

    /** Attach the current listener, or pass null when it goes away. */
    public void setEvents(Events e) { this.events = e; }

    /**
     * Where reports go when no page is listening.
     *
     * The media browser service plays with the app closed, and something has
     * to start the next song when one finishes -- normally the page, which
     * does not exist. It cannot simply be a second listener: when the app
     * does come up, both would advance the queue and every track would be
     * skipped. So this one is consulted ONLY while `events` is null, and
     * falls silent the moment a page attaches and takes over.
     */
    private volatile Events fallback;

    public void setFallbackEvents(Events e) { this.fallback = e; }

    /** The listener that should hear about this, or null. */
    private Events listener() {
        Events e = events;
        return e != null ? e : fallback;
    }

    /**
     * Clear the listener only if it is still the one given.
     *
     * A plugin being torn down must not unhook a listener that a newer one has
     * already installed. Rotating the phone builds a new activity and destroys
     * the old one, and the order between those is not guaranteed.
     */
    public synchronized void clearEventsIf(Events e) {
        if (events == e) events = null;
    }

    /** Built on first use: an idle player still holds a codec and a thread. */
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private ExoPlayer ensurePlayer() {
        if (player != null) return player;

        // The boost sits inside the player's own audio path. Built here rather
        // than attached afterwards because the sink's processors are fixed when
        // it is created.
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(context) {
            @Override
            protected AudioSink buildAudioSink(Context ctx, boolean enableFloatOutput,
                                               boolean enableAudioTrackPlaybackParams) {
                return new DefaultAudioSink.Builder(ctx)
                    .setAudioProcessors(new androidx.media3.common.audio.AudioProcessor[] { loudness })
                    .build();
            }
        };
        player = new ExoPlayer.Builder(context, renderers).build();

        // Make the audio session ourselves instead of waiting to be told what
        // it is. ExoPlayer settles on one partway through preparing, and
        // effects can only be attached once it exists — so asking for it later
        // means a race, and losing that race means the first song of a session
        // plays with the equaliser silently doing nothing.
        try {
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            int session = am != null ? am.generateAudioSessionId() : AudioManager.ERROR;
            if (session != AudioManager.ERROR) {
                player.setAudioSessionId(session);
                eq.attach(session);
            }
        } catch (Exception e) {
            // An equaliser is worth having and not worth failing over.
            Log.w(TAG, "could not set up the audio session: " + e);
        }

        // Tell Android this is music. Without it the player is treated as a
        // generic stream, which costs the automatic pause when headphones are
        // pulled out and the ducking when something else needs to be heard.
        player.setAudioAttributes(
            new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            /* handleAudioFocus= */ true);

        player.addListener(new Player.Listener() {
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_READY) {
                    reportDuration();
                    Events e = listener();
                    if (e != null) e.onReady();
                } else if (state == Player.STATE_ENDED) {
                    cachedPlaying = false;
                    stopTicking();
                    Events e2 = listener();
                    if (e2 != null) e2.onEnded();
                }
            }

            @Override public void onIsPlayingChanged(boolean isPlaying) {
                cachedPlaying = isPlaying;
                // The fade belongs to the start of the sound, not to the start
                // of the loading. This is the first moment there is any.
                if (isPlaying && fadeArmed) {
                    fadeArmed = false;
                    startFadeIn(pendingFadeSeconds);
                }
                if (isPlaying) startTicking(); else stopTicking();
                Events e = listener();
                if (e != null) e.onPlayingChanged(isPlaying);
            }

            @Override public void onPlayerError(PlaybackException error) {
                stopTicking();
                // The message is for a log, not for the user. The web layer
                // already knows how to say "this file will not play" in terms
                // that mean something to somebody looking at their phone.
                String msg = error.getErrorCodeName();
                Log.w(TAG, "playback error: " + msg, error);
                Events e = listener();
                if (e != null) e.onError(msg);
            }
        });

        return player;
    }

    private void reportDuration() {
        if (durationSent || player == null) return;
        long d = player.getDuration();
        if (d == C.TIME_UNSET || d <= 0) return;
        durationSent = true;
        cachedDuration = d / 1000.0;
        Events e = listener();
        if (e != null) e.onDuration(cachedDuration);
    }

    private void startTicking() {
        main.removeCallbacks(tick);
        main.post(tick);
    }

    private void stopTicking() {
        main.removeCallbacks(tick);
    }

    /**
     * Run something on the main thread, whichever thread asked.
     *
     * ExoPlayer may only be touched from the main thread. Capacitor hands
     * plugin calls to a background thread, so without this every play, pause
     * and seek would raise "Player is accessed on the wrong thread" — which
     * compiles perfectly and fails on the phone. Posting when already on the
     * main thread would also reorder operations against one another, so the
     * common case runs straight through.
     */
    private void onMain(Runnable r) {
        if (Looper.myLooper() == Looper.getMainLooper()) r.run();
        else main.post(r);
    }

    /**
     * Point the player at a file. Nothing plays until play() is called, which
     * is how assigning to audio.src behaves and what the app expects: it sets
     * a source, then decides.
     */
    public void load(final String uri, final double fadeInSeconds) {
        onMain(new Runnable() { @Override public void run() {
            ExoPlayer p = ensurePlayer();
            durationSent = false;
            lastTimeSent = -1;
            cachedPosition = 0;
            cachedDuration = 0;
            stopTicking();
            // Explicitly not carrying the last track's intent over. ExoPlayer
            // would start the new file the moment it is ready if the old one
            // was playing, where assigning to audio.src waits to be told.
            p.setPlayWhenReady(false);
            p.setMediaItem(MediaItem.fromUri(Uri.parse(uri)));
            p.prepare();
            hasSource = true;
            currentUri = uri;
            // Silent from here until it starts, so the fade has something to
            // come up from. Without this the first instant of the track is at
            // full volume before the ramp takes hold.
            if (fadeStep != null) main.removeCallbacks(fadeStep);
            pendingFadeSeconds = fadeInSeconds;
            fadeArmed = fadeInSeconds > 0;
            fadeFactor = fadeArmed ? 0.0 : 1.0;
            applyVolume();
        }});
    }

    public void play() {
        onMain(new Runnable() { @Override public void run() {
            ensurePlayer().setPlayWhenReady(true);
        }});
    }

    public void pause() {
        onMain(new Runnable() { @Override public void run() {
            if (player != null) player.setPlayWhenReady(false);
        }});
    }

    /**
     * Seek. The position is reported straight back rather than waiting for the
     * next tick, because a seek bar that does not move under the thumb reads as
     * a frozen app — which is the very complaint this work is about.
     */
    public void seek(final double seconds) {
        // Answer before the seek, not after it. A seek bar that does not move
        // under the thumb reads as a frozen app, which is one of the
        // complaints this engine is for.
        cachedPosition = seconds;
        lastTimeSent = seconds;
        Events e = listener();
        if (e != null) e.onTime(seconds);
        onMain(new Runnable() { @Override public void run() {
            if (player != null) player.seekTo((long) (seconds * 1000));
        }});
    }

    public void setVolume(final double v) {
        userVolume = Math.max(0, Math.min(1, v));
        onMain(new Runnable() { @Override public void run() { applyVolume(); }});
    }

    /** Main thread only. */
    private void applyVolume() {
        if (player == null) return;
        double v = userVolume * fadeFactor;
        player.setVolume((float) Math.max(0, Math.min(1, v)));
    }

    /**
     * Fade the new track up from silence.
     *
     * This is what the app has always called crossfade, and it is worth being
     * precise about: it only ever faded the incoming track IN. The outgoing one
     * was not faded out, it was simply replaced. An earlier attempt at a true
     * crossfade kept both tracks playing to fade between them, which meant
     * reading two files at once and made skipping worse rather than better. So
     * this reproduces what the setting has always done, and nothing more.
     *
     * Main thread only.
     */
    private void startFadeIn(double seconds) {
        // Guarded: removeCallbacks(null) does not mean "remove nothing", and
        // fadeStep is null until the first fade.
        if (fadeStep != null) main.removeCallbacks(fadeStep);
        if (seconds <= 0) {
            fadeFactor = 1.0;
            applyVolume();
            return;
        }
        final long totalMs = (long) (seconds * 1000);
        final long startedAt = android.os.SystemClock.uptimeMillis();
        fadeFactor = 0.0;
        applyVolume();
        fadeStep = new Runnable() {
            @Override public void run() {
                long elapsed = android.os.SystemClock.uptimeMillis() - startedAt;
                double p = totalMs <= 0 ? 1.0 : (double) elapsed / totalMs;
                if (p >= 1.0) {
                    fadeFactor = 1.0;
                    applyVolume();
                    return;
                }
                fadeFactor = p;
                applyVolume();
                main.postDelayed(this, FADE_STEP_MS);
            }
        };
        main.postDelayed(fadeStep, FADE_STEP_MS);
    }

    /** Playback speed. Pitch is left alone, as the &lt;audio&gt; element does. */
    public void setRate(final double r) {
        if (r <= 0) return;
        onMain(new Runnable() { @Override public void run() {
            ensurePlayer().setPlaybackParameters(
                new androidx.media3.common.PlaybackParameters((float) r));
        }});
    }

    // The audio effects are their own synchronized object and do not touch the
    // player, so these need no thread of their own.
    /** Band gains in decibels, in the order app.js keeps them. */
    public void setEqGains(double[] gains) { eq.setGains(gains); }

    /** The volume lift in decibels. */
    public void setBoost(double db) { loudness.setBoostDb(db); }

    /** Whether the device actually gave us an equaliser. */
    public boolean hasEqualizer() { return eq.hasEqualizer(); }

    /** Whether the device actually gave us a volume boost. */
    // Always true: the boost is ours and does not depend on the device
    // offering an effect, which is the whole reason it is done on the samples.
    public boolean hasBooster() { return true; }

    // These are asked for from Capacitor's background thread, so they read the
    // cache rather than the player. See the note on the cached fields.
    public double getPosition() { return cachedPosition; }

    public double getDuration() { return cachedDuration; }

    public boolean isPlaying() { return cachedPlaying; }

    /**
     * Give up the codec and the audio thread. Worth doing when the service
     * stops: an idle player is not free, and this app already has a problem
     * with holding things it is not using.
     */
    public void release() {
        onMain(new Runnable() { @Override public void run() { releaseOnMain(); }});
    }

    private void releaseOnMain() {
        // Guarded: removeCallbacks(null) does not mean "remove nothing", and
        // fadeStep is null until the first fade.
        if (fadeStep != null) main.removeCallbacks(fadeStep);
        fadeFactor = 1.0;
        fadeArmed = false;
        pendingFadeSeconds = 0;
        stopTicking();
        eq.release();
        if (player != null) {
            player.release();
            player = null;
        }
        durationSent = false;
        lastTimeSent = -1;
        cachedPosition = 0;
        cachedDuration = 0;
        cachedPlaying = false;
    }
}
