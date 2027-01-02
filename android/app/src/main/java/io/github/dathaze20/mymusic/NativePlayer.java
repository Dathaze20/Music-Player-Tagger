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
import androidx.media3.exoplayer.ExoPlayer;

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
     * Whether the length of the current file has been reported. ExoPlayer
     * settles on a duration partway through preparing, and can mention it more
     * than once; the app wants to hear it the first time it is genuinely known.
     */
    private boolean durationSent;

    /** Reported so the same position is not sent over and over while paused. */
    private double lastTimeSent = -1;

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (player == null) return;
            double pos = player.getCurrentPosition() / 1000.0;
            if (pos != lastTimeSent) {
                lastTimeSent = pos;
                Events e = events;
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

    /** Attach the current listener, or pass null when it goes away. */
    public void setEvents(Events e) { this.events = e; }

    /** Built on first use: an idle player still holds a codec and a thread. */
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private ExoPlayer ensurePlayer() {
        if (player != null) return player;

        player = new ExoPlayer.Builder(context).build();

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
                    Events e = events;
                    if (e != null) e.onReady();
                } else if (state == Player.STATE_ENDED) {
                    stopTicking();
                    Events e2 = events;
                    if (e2 != null) e2.onEnded();
                }
            }

            @Override public void onIsPlayingChanged(boolean isPlaying) {
                if (isPlaying) startTicking(); else stopTicking();
                Events e = events;
                if (e != null) e.onPlayingChanged(isPlaying);
            }

            @Override public void onPlayerError(PlaybackException error) {
                stopTicking();
                // The message is for a log, not for the user. The web layer
                // already knows how to say "this file will not play" in terms
                // that mean something to somebody looking at their phone.
                String msg = error.getErrorCodeName();
                Log.w(TAG, "playback error: " + msg, error);
                Events e = events;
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
        Events e = events;
        if (e != null) e.onDuration(d / 1000.0);
    }

    private void startTicking() {
        main.removeCallbacks(tick);
        main.post(tick);
    }

    private void stopTicking() {
        main.removeCallbacks(tick);
    }

    /**
     * Point the player at a file. Nothing plays until play() is called, which
     * is how assigning to audio.src behaves and what the app expects: it sets
     * a source, then decides.
     */
    public void load(String uri) {
        ExoPlayer p = ensurePlayer();
        durationSent = false;
        lastTimeSent = -1;
        stopTicking();
        p.setMediaItem(MediaItem.fromUri(Uri.parse(uri)));
        p.prepare();
    }

    public void play() {
        ensurePlayer().setPlayWhenReady(true);
    }

    public void pause() {
        if (player != null) player.setPlayWhenReady(false);
    }

    /**
     * Seek. The position is reported straight back rather than waiting for the
     * next tick, because a seek bar that does not move under the thumb reads as
     * a frozen app — which is the very complaint this work is about.
     */
    public void seek(double seconds) {
        if (player == null) return;
        player.seekTo((long) (seconds * 1000));
        lastTimeSent = seconds;
        Events e = events;
        if (e != null) e.onTime(seconds);
    }

    public void setVolume(double v) {
        ensurePlayer().setVolume((float) Math.max(0, Math.min(1, v)));
    }

    /** Playback speed. Pitch is left alone, as the &lt;audio&gt; element does. */
    public void setRate(double r) {
        if (r <= 0) return;
        ensurePlayer().setPlaybackParameters(
            new androidx.media3.common.PlaybackParameters((float) r));
    }

    /** Band gains in decibels, in the order app.js keeps them. */
    public void setEqGains(double[] gains) { eq.setGains(gains); }

    /** The volume lift in decibels. */
    public void setBoost(double db) { eq.setBoost(db); }

    /** Whether the device actually gave us an equaliser. */
    public boolean hasEqualizer() { return eq.hasEqualizer(); }

    /** Whether the device actually gave us a volume boost. */
    public boolean hasBooster() { return eq.hasBooster(); }

    public double getPosition() {
        return player == null ? 0 : player.getCurrentPosition() / 1000.0;
    }

    public double getDuration() {
        if (player == null) return 0;
        long d = player.getDuration();
        return (d == C.TIME_UNSET || d < 0) ? 0 : d / 1000.0;
    }

    public boolean isPlaying() {
        return player != null && player.isPlaying();
    }

    /**
     * Give up the codec and the audio thread. Worth doing when the service
     * stops: an idle player is not free, and this app already has a problem
     * with holding things it is not using.
     */
    public void release() {
        stopTicking();
        eq.release();
        if (player != null) {
            player.release();
            player = null;
        }
        durationSent = false;
        lastTimeSent = -1;
    }
}
