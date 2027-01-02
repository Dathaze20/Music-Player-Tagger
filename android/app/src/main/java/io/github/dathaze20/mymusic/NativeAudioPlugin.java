package io.github.dathaze20.mymusic;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The bridge between the web layer and Android's own player.
 *
 * The app decides what to play — the queue, the shuffle, the history, the play
 * counts and the lyrics all stay exactly where they are, in app.js. This only
 * replaces the part that makes sound, and it deliberately mirrors the handful
 * of things an &lt;audio&gt; element can be told: take this file, start, stop,
 * go to this position, be this loud, play at this speed.
 *
 * Keeping that shape is what lets twelve thousand lines of app carry on
 * unchanged. The alternative — teaching the app a new way to play things —
 * would mean re-testing the queue, the shuffle and the counts as well, and
 * those are not what is broken.
 */
@CapacitorPlugin(name = "NativeAudio")
public class NativeAudioPlugin extends Plugin {

    /**
     * One player for the process, not one per plugin instance.
     *
     * Capacitor rebuilds the plugin whenever the activity is rebuilt, and the
     * activity is rebuilt on something as ordinary as a rotation. If the player
     * belonged to the plugin, every one of those would cut the music — which is
     * the bug this whole exercise is meant to remove, reintroduced one level
     * down. It is held statically so the sound survives the screen.
     */
    private static NativePlayer shared;

    private static synchronized NativePlayer player(android.content.Context ctx) {
        if (shared == null) shared = new NativePlayer(ctx);
        return shared;
    }

    /**
     * Stop and let go of the player, for code outside the WebView.
     *
     * Only for the app being dismissed outright. Nothing else should call it:
     * the whole point of the player being static is that it survives the
     * screen going away.
     */
    public static synchronized void releaseShared() {
        if (shared != null) {
            shared.setEvents(null);
            shared.release();
            shared = null;
        }
    }

    /**
     * Whether the Android player is the one playing, for code outside the
     * WebView to ask. The engine is chosen at runtime and that choice lives in
     * the web layer, so a service cannot read it -- but a player holding a
     * file is the same fact from the other side, and needs no new state.
     */
    public static synchronized boolean isNativeEngaged() {
        return shared != null && shared.hasSource();
    }

    /**
     * The one player, for code outside the WebView that needs to start sound
     * with no page in existence -- a spoken request arriving at the media
     * browser service while the app is closed.
     *
     * It creates the player if there is not one yet, which is the whole
     * point: on a cold voice request there is no plugin, no activity and no
     * WebView, and something still has to play. A page opening later attaches
     * to this same instance and finds the music already going.
     */
    public static synchronized NativePlayer sharedPlayer(android.content.Context ctx) {
        return player(ctx);
    }

    /**
     * Whether a page is attached and able to act on a spoken request itself.
     *
     * When one is, it should: the page knows the edited names, the
     * favourites and the play counts, and owns the queue. The media browser
     * service checks this before touching the player, so the two never drive
     * it at once.
     */
    public static synchronized boolean pageAttached() {
        return shared != null && shared.hasListener();
    }

    /**
     * A page has taken the player over, so the spoken queue stands down.
     *
     * Without this both would advance when a track ended and every other
     * song would be skipped. The page's queue is the real one; this one only
     * ever existed because there was no page.
     */
    public static void pageTookOver() {
        try { VoiceQueue.clear(); } catch (Exception ignored) {}
    }

    /** What is loaded, for a page working out what it has walked in on. */
    public static synchronized String engagedUri() {
        return shared == null ? null : shared.getUri();
    }

    /**
     * This instance's own listener, kept so that going away can be told apart
     * from having been replaced. See handleOnDestroy.
     */
    private NativePlayer.Events mine;

    @Override
    public void load() {
        mine = new NativePlayer.Events() {
            @Override public void onReady() { emit("ready", new JSObject()); }

            @Override public void onDuration(double seconds) {
                emit("duration", new JSObject().put("duration", seconds));
            }

            @Override public void onTime(double seconds) {
                emit("time", new JSObject().put("currentTime", seconds));
            }

            @Override public void onEnded() { emit("ended", new JSObject()); }

            @Override public void onPlayingChanged(boolean playing) {
                emit("playing", new JSObject().put("playing", playing));
            }

            @Override public void onError(String message) {
                emit("error", new JSObject().put("message", message));
            }
        };
        player(getContext()).setEvents(mine);
        // From here the page owns the queue; the spoken one stands down.
        pageTookOver();
    }

    /**
     * Reports are one-way and nothing waits on them, so a dead WebView must not
     * become an exception on the audio thread. If there is nobody to tell, the
     * music simply carries on being played to no one — which is precisely what
     * is wanted while the phone is in a pocket.
     */
    private void emit(String name, JSObject data) {
        try {
            notifyListeners("na_" + name, data);
        } catch (Exception ignored) {
        }
    }

    /**
     * Detach from this WebView without touching the player. Capacitor calls
     * this when the activity goes; the sound is meant to outlast it.
     *
     * Only clears the listener if it is still this instance's own. Rotating
     * the phone destroys one activity and builds another, and the order is not
     * guaranteed: if the new plugin has already registered its listener when
     * the old one is torn down, clearing blindly would throw away the live
     * listener instead of the dead one. The music would carry on playing while
     * the app heard nothing about it — a frozen seek bar and a track that
     * never advances, which is the very complaint this engine exists to fix.
     */
    @Override
    protected void handleOnDestroy() {
        NativePlayer p = shared;
        if (p != null && mine != null) p.clearEventsIf(mine);
        mine = null;
    }

    /**
     * Point the player at a file; nothing plays until play() is called, which
     * is how assigning to audio.src behaves. Named open rather than load
     * because Capacitor already uses load() for its own lifecycle, and an
     * overload that means something entirely different is a trap.
     */
    @PluginMethod
    public void open(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || uri.isEmpty()) { call.reject("no uri"); return; }
        // The fade-in the crossfade setting asks for. Absent means none.
        Double fade = call.getDouble("fadeIn");
        player(getContext()).load(uri, fade == null ? 0 : fade);
        call.resolve();
    }

    @PluginMethod
    public void play(PluginCall call) {
        player(getContext()).play();
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        player(getContext()).pause();
        call.resolve();
    }

    @PluginMethod
    public void seek(PluginCall call) {
        Double s = call.getDouble("seconds");
        if (s == null) { call.reject("no seconds"); return; }
        player(getContext()).seek(s);
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        Double v = call.getDouble("value");
        if (v == null) { call.reject("no value"); return; }
        player(getContext()).setVolume(v);
        call.resolve();
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        Double r = call.getDouble("value");
        if (r == null) { call.reject("no value"); return; }
        player(getContext()).setRate(r);
        call.resolve();
    }

    /**
     * The equaliser: one gain in decibels per band, in the order app.js keeps
     * them. Sent whenever a slider moves and once on startup, because the
     * effect is attached to an audio session and a new session starts flat.
     */
    @PluginMethod
    public void setEq(PluginCall call) {
        com.getcapacitor.JSArray arr = call.getArray("gains");
        if (arr == null) { call.reject("no gains"); return; }
        try {
            java.util.List<Object> list = arr.toList();
            double[] gains = new double[list.size()];
            for (int i = 0; i < list.size(); i++) {
                Object v = list.get(i);
                gains[i] = (v instanceof Number) ? ((Number) v).doubleValue() : 0;
            }
            player(getContext()).setEqGains(gains);
            call.resolve();
        } catch (Exception e) {
            call.reject("bad gains: " + e.getMessage());
        }
    }

    /** The volume lift in decibels: 0, 4, 8 or 12 as the app offers them. */
    @PluginMethod
    public void setBoost(PluginCall call) {
        Double db = call.getDouble("db");
        if (db == null) { call.reject("no db"); return; }
        player(getContext()).setBoost(db);
        call.resolve();
    }

    /**
     * Whether the device actually gave us these effects. Either can be refused
     * by the hardware or taken by another app, and the app should be able to
     * say so rather than leave someone moving a slider that does nothing.
     */
    @PluginMethod
    public void getEffects(PluginCall call) {
        NativePlayer p = player(getContext());
        call.resolve(new JSObject()
            .put("equalizer", p.hasEqualizer())
            .put("boost", p.hasBooster()));
    }

    /**
     * Where playback actually is. Asked for when a WebView comes back after
     * being reclaimed: the app has to find out what the music has been doing
     * without it, rather than assume it stopped.
     */
    @PluginMethod
    public void getState(PluginCall call) {
        NativePlayer p = player(getContext());
        call.resolve(new JSObject()
            .put("currentTime", p.getPosition())
            .put("duration", p.getDuration())
            .put("playing", p.isPlaying()));
    }
}
