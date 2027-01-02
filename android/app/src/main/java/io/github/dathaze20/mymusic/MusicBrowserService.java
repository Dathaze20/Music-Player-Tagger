package io.github.dathaze20.mymusic;

import android.app.PendingIntent;
import android.content.Intent;
import android.media.browse.MediaBrowser;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Bundle;
import android.service.media.MediaBrowserService;
import android.util.Log;

import java.util.ArrayList;
import java.util.List;

/**
 * The door Google Assistant and Android Auto knock on.
 *
 * Neither of them sends an app a command directly. They look for an installed
 * app that publishes a service of this type, connect to it, and talk to the
 * media session it hands back. Publishing one is the whole of what makes
 * "Hey Google, play X from My Music" possible — there is nothing to register
 * anywhere and nothing a store has to approve, because the search is of what
 * is installed on the phone.
 *
 * This service plays. It did not used to: playback was an audio element
 * inside the WebView, so it took the words and tried to bring the app to the
 * front carrying them. That never worked on this phone or any other sold in
 * the last six years -- Android 10 blocks a background service from opening
 * a window, the call failed silently into a swallowed exception, and the
 * assistant reported an error it had no way to explain. Google's own
 * guidance for media apps is explicit: the media browser service should
 * never launch an activity, and should do the playback work here.
 *
 * It can now because the player outlives the WebView. Songs are found by
 * asking MediaStore, which is the index Android already keeps of every audio
 * file on the phone and the same one the library scan reads -- so there is
 * no second copy of fifteen thousand songs to hold or to keep in step.
 *
 * While the app is closed this service also advances the queue, through the
 * player's fallback listener. The moment a page attaches it stops: the page
 * owns the queue, because the queue is where the edits, the favourites, the
 * play counts and the widget all live.
 *
 * It deliberately keeps its own small session rather than reaching for the
 * one PlaybackService owns. That session is the notification's, is created
 * and destroyed with playback, and is marked active so it can take headset
 * buttons. Borrowing it would mean this service either outliving it or
 * fighting it for button routing.
 */
public class MusicBrowserService extends MediaBrowserService {

    private static final String ROOT_ID = "mymusic_root";

    private MediaSession session;

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            session = new MediaSession(this, "MyMusicVoice");

            // Tapping what the assistant or the car shows has to reach the
            // app, and this is also the sanctioned way for the app to be
            // brought up by a voice request: the caller launches this, from
            // the foreground, where an activity launch is allowed. A service
            // starting an activity itself is blocked on Android 10 and up,
            // and the documentation says a media browser service should
            // never try.
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            session.setSessionActivity(PendingIntent.getActivity(
                this, 2100, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

            session.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlayFromSearch(String query, Bundle extras) {
                    playSpoken(query);
                }

                @Override
                public void onPrepareFromSearch(String query, Bundle extras) {
                    // The assistant calls prepare before it finishes speaking
                    // and play straight after. Parking here means the words
                    // are already waiting by the time the app comes up.
                    VoiceSearch.park(query == null ? "" : query);
                }

                @Override
                public void onPrepare() {
                    VoiceSearch.park("");
                }

                @Override
                public void onPlay() {
                    // "Hey Google, play music" with no name. An empty query
                    // is still a request, and means everything.
                    playSpoken("");
                }

                @Override
                public void onPlayFromMediaId(String mediaId, Bundle extras) {
                    playSpoken("");
                }

                @Override
                public void onPause() { pauseSpoken(); }

                @Override
                public void onStop() { pauseSpoken(); }

                @Override
                public void onSkipToNext() { advance(); }
            });

            // Without this the session advertises nothing, and a caller
            // deciding which installed app can answer "play X" reads that as
            // "cannot". It has to be set before the first command arrives,
            // not when playback starts — there is no playback here to wait
            // for. Leaving it out is why the first attempt at this went to
            // another app instead.
            session.setPlaybackState(new PlaybackState.Builder()
                .setActions(ACTIONS)
                .setState(PlaybackState.STATE_NONE, 0, 0f)
                .build());
            // Never marked active: PlaybackService's session is the one that
            // should answer a headset button, and two active sessions would
            // race for it. A transport command sent to this one by a
            // controller still arrives.
            setSessionToken(session.getSessionToken());
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        try { if (session != null) session.release(); } catch (Exception ignored) {}
        session = null;
        super.onDestroy();
    }

    // ─── Playing what was asked for ────────────────────────────────────────

    private static final String TAG = "MyMusic";

    private static final long ACTIONS =
          PlaybackState.ACTION_PLAY
        | PlaybackState.ACTION_PAUSE
        | PlaybackState.ACTION_PLAY_PAUSE
        | PlaybackState.ACTION_STOP
        | PlaybackState.ACTION_SKIP_TO_NEXT
        | PlaybackState.ACTION_PLAY_FROM_SEARCH
        | PlaybackState.ACTION_PREPARE
        | PlaybackState.ACTION_PREPARE_FROM_SEARCH;

    /**
     * Find what was asked for and play it.
     *
     * The words are parked as well as played. Parking is what lets the page
     * rebuild the queue properly when the app is next opened -- with the
     * edits and the favourites this service cannot see -- and it is the
     * whole answer when the page is already up, because then the page plays
     * it and this never touches the player at all.
     */
    private void playSpoken(String spoken) {
        String q = spoken == null ? "" : spoken.trim();
        VoiceSearch.park(q);

        // A page that exists can do this better than we can: it knows the
        // edited names, the favourites and the play counts. Tell it, and
        // leave the player alone -- two things driving one player is the bug
        // this service used to be.
        if (NativeAudioPlugin.pageAttached()) {
            VoiceQueue.clear();
            MainActivity.nudgeVoice();
            return;
        }

        VoiceLibrary.Found found = VoiceLibrary.search(getApplicationContext(), q);
        if (!found.any()) {
            // Nothing matched. Say so in the state rather than going quiet,
            // or the assistant waits for a song that is never coming.
            setState(PlaybackState.STATE_ERROR, 0);
            return;
        }
        // No name means "play music", which means a shuffle. A name is
        // played in its own order.
        boolean ok = VoiceQueue.start(getApplicationContext(), found.tracks, q.isEmpty());
        setState(ok ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_ERROR, 0);
    }

    private void advance() {
        boolean ok = VoiceQueue.next(getApplicationContext()) != null;
        setState(ok ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_STOPPED, 0);
    }

    private void pauseSpoken() {
        try {
            if (NativeAudioPlugin.isNativeEngaged()) {
                NativeAudioPlugin.sharedPlayer(getApplicationContext()).pause();
            }
        } catch (Exception ignored) {}
        setState(PlaybackState.STATE_PAUSED, 0);
    }

    /**
     * Tell the assistant how it went.
     *
     * Reporting this is not decoration. A controller that asks an app to play
     * and is never told that it did reports a failure, which is exactly what
     * the assistant did here for as long as this service only ever parked
     * words and hoped.
     */
    private void setState(int state, long positionMs) {
        try {
            if (session == null) return;
            session.setPlaybackState(new PlaybackState.Builder()
                .setActions(ACTIONS)
                .setState(state, positionMs, state == PlaybackState.STATE_PLAYING ? 1f : 0f)
                .build());
        } catch (Exception ignored) {}
    }

    @Override
    public BrowserRoot onGetRoot(String clientPackageName, int clientUid, Bundle rootHints) {
        // Everything that asks is allowed to connect. Nothing here exposes
        // the library, so there is nothing to gate: the only thing a caller
        // can do with this service is ask for something to be played, which
        // opens the app in front of the person holding the phone.
        return new BrowserRoot(ROOT_ID, null);
    }

    @Override
    public void onLoadChildren(String parentId, Result<List<MediaBrowser.MediaItem>> result) {
        // No browse tree. Browsing would mean handing over a list of 15,000
        // songs and then being asked to play one with no app running, which
        // this cannot do. Search is answered; browsing says so by being
        // empty rather than by hanging, hence the explicit empty result.
        result.sendResult(new ArrayList<MediaBrowser.MediaItem>());
    }
}
