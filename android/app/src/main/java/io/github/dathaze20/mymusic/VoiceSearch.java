package io.github.dathaze20.mymusic;

import android.app.SearchManager;
import android.content.Context;
import android.content.Intent;
import android.provider.MediaStore;

/**
 * Where a spoken request waits until the page can take it.
 *
 * Android delivers "play X" as words and nothing else, and it can arrive at a
 * moment when there is nothing able to act on it: a cold start puts the
 * activity on screen long before the library has been read. Pushing the words
 * straight at the WebView would mean pushing them at a page that is not there.
 *
 * So the words are parked here and the page collects them when it is ready.
 * Collecting is what clears them, so one spoken request plays once however
 * many times the page asks.
 */
public final class VoiceSearch {

    private VoiceSearch() {}

    private static String pending = null;

    /** Android's own action for a spoken request to play something. */
    public static boolean isVoiceIntent(Intent intent) {
        if (intent == null || intent.getAction() == null) return false;
        String a = intent.getAction();
        return MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH.equals(a)
            || Intent.ACTION_SEARCH.equals(a);
    }

    /**
     * Pull the words out of an intent. Returns null when there is nothing to
     * act on, including the empty query that "play music" with no name
     * produces — that is still a request, so it comes back as an empty string
     * rather than null, and the page turns it into a shuffle.
     */
    public static String queryOf(Intent intent) {
        if (!isVoiceIntent(intent)) return null;
        String q = intent.getStringExtra(SearchManager.QUERY);
        if (q == null) q = "";
        // The assistant sometimes sends the parts separately as well as, or
        // instead of, the whole query. Any of them is better than nothing.
        if (q.trim().isEmpty()) {
            String title  = intent.getStringExtra(MediaStore.EXTRA_MEDIA_TITLE);
            String artist = intent.getStringExtra(MediaStore.EXTRA_MEDIA_ARTIST);
            String album  = intent.getStringExtra(MediaStore.EXTRA_MEDIA_ALBUM);
            if (title != null && artist != null && !title.trim().isEmpty() && !artist.trim().isEmpty()) {
                q = title + " by " + artist;
            } else if (title != null && !title.trim().isEmpty()) {
                q = title;
            } else if (artist != null && !artist.trim().isEmpty()) {
                q = artist;
            } else if (album != null && !album.trim().isEmpty()) {
                q = album;
            }
        }
        return q.trim();
    }

    public static synchronized void park(String query) {
        if (query == null) return;
        pending = query;
    }

    /** Hand the words over, once. */
    public static synchronized String take() {
        String q = pending;
        pending = null;
        return q;
    }

    public static synchronized boolean waiting() {
        return pending != null;
    }

    /**
     * Bring the app to the front carrying a spoken request. Used by the media
     * browser service, which can be reached while the app is not running at
     * all: playback lives in the WebView, so there is nothing to play with
     * until the activity is up.
     */
    public static void openAppWith(Context ctx, String query) {
        try {
            Intent i = new Intent(ctx, MainActivity.class);
            i.setAction(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
            i.putExtra(SearchManager.QUERY, query == null ? "" : query);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }
}
