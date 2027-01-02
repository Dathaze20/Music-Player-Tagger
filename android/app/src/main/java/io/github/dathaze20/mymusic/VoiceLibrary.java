package io.github.dathaze20.mymusic;

import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;

/**
 * Finding what a spoken request meant, without the app being open.
 *
 * The obvious way to answer "play Stack Bundles" from a background service is
 * to keep a copy of the library where the service can read it. That was the
 * plan and it was wrong: Android already keeps exactly that index, built from
 * the same files, kept current by the system, and the app already reads it —
 * it is what Rescan Library scans. Writing a second one would have meant
 * holding a duplicate of fifteen thousand songs and then owning the job of
 * keeping it in step for ever.
 *
 * So there is no index here. Each of the queries below asks the system for
 * the rows that match and nothing else, which is a handful of songs, not a
 * library. Nothing is held between requests.
 *
 * ORDER MATTERS. A name is tried as an artist first, then as an album, then
 * as a song, because "play Stack Bundles" nearly always means the artist even
 * where a song happens to share the name, and getting that backwards plays
 * one track when a whole catalogue was wanted. Only when none of the three
 * matches outright does it fall back to a loose search, which is where a
 * half-heard word still lands somewhere sensible.
 */
final class VoiceLibrary {

    private VoiceLibrary() {}

    private static final String TAG = "MyMusic";

    /** How many songs one spoken request may queue. */
    private static final int LIMIT = 300;

    /** One song: enough to play it and to name it in the notification. */
    static final class Track {
        final Uri uri; final String title; final String artist; final String album;
        Track(Uri u, String t, String ar, String al) {
            uri = u; title = t == null ? "" : t;
            artist = ar == null ? "" : ar; album = al == null ? "" : al;
        }
    }

    /** What a match came back as, so the caller can say what it is playing. */
    static final class Found {
        final List<Track> tracks = new ArrayList<Track>();
        String what = "";      // "Stack Bundles", for the assistant and the log
        boolean any() { return !tracks.isEmpty(); }
    }

    private static Uri collection() {
        return android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q
            ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
            : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
    }

    /**
     * Songs matching a spoken phrase, best reading first.
     *
     * Returns an empty result rather than null when nothing matches, and also
     * when the phrase is empty — "play music" with no name, which the caller
     * turns into everything rather than into a failure.
     */
    static Found search(Context ctx, String spoken) {
        Found out = new Found();
        if (ctx == null) return out;
        String q = spoken == null ? "" : spoken.trim();

        try {
            if (q.isEmpty()) {
                // "Hey Google, play music" — no name, so everything, and the
                // caller shuffles. Still bounded: LIMIT applies as below.
                collect(ctx, null, null, MediaStore.Audio.Media.TITLE, out);
                out.what = "your music";
                return out;
            }

            // An artist first: the usual meaning of a bare name.
            collect(ctx, MediaStore.Audio.Media.ARTIST + " LIKE ?",
                    new String[]{ q },
                    MediaStore.Audio.Media.ALBUM + ", " + MediaStore.Audio.Media.TRACK, out);
            if (out.any()) { out.what = q; return out; }

            // Then an album, in track order, because an album played out of
            // order is not the album.
            collect(ctx, MediaStore.Audio.Media.ALBUM + " LIKE ?",
                    new String[]{ q },
                    MediaStore.Audio.Media.TRACK, out);
            if (out.any()) { out.what = q; return out; }

            // Then one song by name.
            collect(ctx, MediaStore.Audio.Media.TITLE + " LIKE ?",
                    new String[]{ q }, null, out);
            if (out.any()) { out.what = q; return out; }

            // Nothing matched outright. A loose search across all three is
            // what rescues a half-heard word, and it is last because it will
            // match far more than was asked for.
            String like = "%" + q + "%";
            collect(ctx,
                    MediaStore.Audio.Media.ARTIST + " LIKE ? OR "
                  + MediaStore.Audio.Media.ALBUM  + " LIKE ? OR "
                  + MediaStore.Audio.Media.TITLE  + " LIKE ?",
                    new String[]{ like, like, like },
                    MediaStore.Audio.Media.ARTIST + ", " + MediaStore.Audio.Media.TRACK, out);
            if (out.any()) out.what = q;
        } catch (Exception e) {
            Log.w(TAG, "voice search failed: " + e);
        }
        return out;
    }

    /**
     * Run one query and add what it finds.
     *
     * IS_MUSIC is always required: without it a spoken request can queue
     * ringtones, notification sounds and voice recordings, which are audio
     * files on the same volume and are not music. The library scan already
     * excludes them and this has to agree with it.
     *
     * Arguments are bound, never pasted into the selection, because a spoken
     * phrase is outside text and one with a quote in it would otherwise break
     * the query or worse.
     */
    private static void collect(Context ctx, String where, String[] args,
                                String order, Found out) {
        String sel = MediaStore.Audio.Media.IS_MUSIC + " != 0";
        if (where != null && !where.isEmpty()) sel += " AND (" + where + ")";

        String[] proj = {
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM
        };
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(collection(), proj, sel, args, order);
            if (c == null) return;
            // The exact-match queries above use LIKE with no wildcards
            // rather than "=", because LIKE ignores case and "=" does not,
            // and an assistant capitalises a name however it feels. "Stack
            // Bundles" has to find a tag written "STACK BUNDLES".
            while (c.moveToNext() && out.tracks.size() < LIMIT) {
                out.tracks.add(new Track(
                    ContentUris.withAppendedId(collection(), c.getLong(0)),
                    c.getString(1), c.getString(2), c.getString(3)));
            }
        } catch (Exception e) {
            Log.w(TAG, "voice query failed: " + e);
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) {}
        }
    }
}
