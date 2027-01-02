package io.github.dathaze20.mymusic;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.util.Log;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * What a spoken request is playing while there is no page.
 *
 * The app's queue lives in the web layer, and every control reaches it the
 * same way: the lock screen, the notification buttons, a Bluetooth button
 * and "next song" all end up broadcasting to a receiver that the plugin
 * registers. That receiver exists only while the WebView does.
 *
 * Which was fine while nothing could play without the app being open. A
 * spoken request now can, and by definition has no page -- so every one of
 * those controls would have done nothing, and pressing next on the
 * notification of music the phone was audibly playing would have been
 * ignored. Holding the queue here, where both services can reach it, is what
 * makes those buttons mean something.
 *
 * It is deliberately small: a list, a position, and the four things a person
 * can ask of music they are not looking at. The page's queue is the real one
 * and knows about edited names, favourites, play counts and the widget. This
 * hands over the moment a page exists.
 */
final class VoiceQueue {

    private VoiceQueue() {}

    private static final String TAG = "MyMusic";

    private static List<VoiceLibrary.Track> items = new ArrayList<VoiceLibrary.Track>();
    private static int at = -1;

    /** Whether a spoken request is what is playing. */
    static synchronized boolean active() {
        return !items.isEmpty();
    }

    /** Forget it, once a page has taken the queue over. */
    static synchronized void clear() {
        items = new ArrayList<VoiceLibrary.Track>();
        at = -1;
    }

    /**
     * Start a spoken request.
     *
     * Shuffled only when no name was said. "Play music" means a shuffle --
     * it is what the page does with the same words, and an alphabetical walk
     * from the letter A is nobody's idea of putting music on. A name is
     * played in its own order, because an album out of order is not the
     * album and an artist is usually wanted album by album.
     */
    static synchronized boolean start(Context ctx, List<VoiceLibrary.Track> found,
                                      boolean shuffle) {
        if (found == null || found.isEmpty()) return false;
        items = new ArrayList<VoiceLibrary.Track>(found);
        if (shuffle) Collections.shuffle(items);
        at = -1;
        return next(ctx) != null;
    }

    /** The song playing now, or null. */
    static synchronized VoiceLibrary.Track current() {
        if (at < 0 || at >= items.size()) return null;
        return items.get(at);
    }

    static synchronized VoiceLibrary.Track next(Context ctx) {
        if (items.isEmpty()) return null;
        if (at + 1 >= items.size()) { stop(ctx); return null; }
        at++;
        return playHere(ctx);
    }

    static synchronized VoiceLibrary.Track prev(Context ctx) {
        if (items.isEmpty()) return null;
        // Before the first song, previous means the first song again, which
        // is what every other player does and what the button looks like it
        // will do.
        if (at > 0) at--;
        return playHere(ctx);
    }

    static synchronized void toggle(Context ctx) {
        try {
            NativePlayer p = NativeAudioPlugin.sharedPlayer(ctx);
            if (p.isPlaying()) p.pause(); else p.play();
            VoiceLibrary.Track t = current();
            if (t != null) notifyOf(ctx, t, p.isPlaying());
        } catch (Exception e) {
            Log.w(TAG, "could not toggle a spoken request: " + e);
        }
    }

    static synchronized void stop(Context ctx) {
        try { NativeAudioPlugin.sharedPlayer(ctx).pause(); } catch (Exception ignored) {}
        clear();
        try {
            Intent i = new Intent(ctx, PlaybackService.class);
            i.setAction(PlaybackService.ACTION_HIDE);
            ctx.startService(i);
        } catch (Exception ignored) {}
    }

    /** Load and play whatever `at` points at. */
    private static VoiceLibrary.Track playHere(Context ctx) {
        VoiceLibrary.Track t = current();
        if (t == null) return null;
        try {
            NativePlayer p = NativeAudioPlugin.sharedPlayer(ctx);
            p.setFallbackEvents(new NativePlayer.Events() {
                @Override public void onReady() {}
                @Override public void onDuration(double seconds) {}
                @Override public void onTime(double seconds) {}
                @Override public void onPlayingChanged(boolean playing) {}
                // Advancing has to come from somewhere with no page in it.
                // This listener is ignored the moment one attaches, so it
                // cannot fight the page for the queue later on.
                @Override public void onEnded() { next(ctx); }
                @Override public void onError(String message) { next(ctx); }
            });
            // The content URI itself, not an address pointing at it: Android's
            // player reads the file through the system's own resolver, and
            // anything served by the WebView is unreachable with no page.
            p.load(t.uri.toString(), 0);
            p.play();
            notifyOf(ctx, t, true);
            return t;
        } catch (Exception e) {
            Log.w(TAG, "could not play a spoken request: " + e);
            return null;
        }
    }

    /**
     * Put it in the shade.
     *
     * Not decoration: audio started from the background with no notification
     * is a foreground service violation and Android stops it. Same route and
     * same extras the page uses, so it looks no different for having been
     * started by a voice request.
     */
    static void notifyOf(Context ctx, VoiceLibrary.Track t, boolean playing) {
        try {
            Intent i = new Intent(ctx, PlaybackService.class);
            i.setAction(PlaybackService.ACTION_UPDATE);
            i.putExtra("title",  t.title);
            i.putExtra("artist", t.artist);
            i.putExtra("album",  t.album);
            i.putExtra("art",    "");
            i.putExtra("playing", playing);
            i.putExtra("position", 0L);
            i.putExtra("duration", 0L);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !PlaybackService.isRunning) {
                ctx.startForegroundService(i);
            } else {
                ctx.startService(i);
            }
        } catch (Exception e) {
            Log.w(TAG, "could not show the notification: " + e);
        }
    }
}
