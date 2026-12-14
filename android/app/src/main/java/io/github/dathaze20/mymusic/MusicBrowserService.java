package io.github.dathaze20.mymusic;

import android.media.browse.MediaBrowser;
import android.media.session.MediaSession;
import android.os.Bundle;
import android.service.media.MediaBrowserService;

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
 * This service does not play anything. It cannot: playback is an audio
 * element inside the WebView, so there is no sound without the app being up.
 * What it does is take the words and bring the app to the front carrying
 * them, which is also the only honest thing to do when the request arrives
 * with the app closed.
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
            session.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlayFromSearch(String query, Bundle extras) {
                    VoiceSearch.openAppWith(getApplicationContext(), query);
                }

                @Override
                public void onPlay() {
                    // "Hey Google, play music" with no name. An empty query
                    // is still a request; the page reads it as a shuffle.
                    VoiceSearch.openAppWith(getApplicationContext(), "");
                }

                @Override
                public void onPlayFromMediaId(String mediaId, Bundle extras) {
                    VoiceSearch.openAppWith(getApplicationContext(), "");
                }
            });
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
