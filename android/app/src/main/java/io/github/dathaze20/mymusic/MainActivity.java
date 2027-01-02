package io.github.dathaze20.mymusic;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaStorePlugin.class);
        registerPlugin(NativeAudioPlugin.class);
        super.onCreate(savedInstanceState);

        // onBackPressed() is deprecated on Android 13+ — use OnBackPressedDispatcher instead.
        // Fires a JS event so the WebView handles navigation (close overlay → exit app).
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "document.dispatchEvent(new Event('capacitorBackButton'));", null);
                }
            }
        });

        // A spoken request can be what started the app.
        handleVoiceIntent(getIntent());
    }

    /**
     * Pass Android's "I am running short of memory" on to the web layer.
     *
     * The app holds album art in memory to keep scrolling smooth. Android
     * gives warning before it starts killing background apps, and an app that
     * answers by giving memory back is far less likely to be the one taken —
     * which, for a music player, is the song stopping in somebody's pocket.
     *
     * Everything dropped in response is also stored on disk, so this costs a
     * few milliseconds of re-reading and nothing else. The lower levels are
     * ignored deliberately: they fire routinely and dropping the cache on
     * every one of them would make scrolling worse for no gain.
     */
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level < TRIM_MEMORY_RUNNING_LOW) return;
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(new Runnable() {
                    @Override public void run() {
                        try {
                            getBridge().getWebView().evaluateJavascript(
                                "document.dispatchEvent(new Event('mymusicTrimMemory'));", null);
                        } catch (Exception ignored) {}
                    }
                });
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Capacitor's bridge reads getIntent() in places, so the activity's
        // idea of its intent has to move on too, not just this method's copy.
        setIntent(intent);
        handleVoiceIntent(intent);
    }

    /**
     * Park a spoken request and nudge the page to collect it.
     *
     * The nudge is deliberately not the words themselves. On a cold start
     * this runs before the WebView exists, let alone before the library has
     * been read, so anything pushed now would be pushed at nothing. Parking
     * it means the page can ask on startup and get what it missed; nudging a
     * page that is already up means a request does not sit unnoticed until
     * the next launch.
     */
    private void handleVoiceIntent(Intent intent) {
        String query = VoiceSearch.queryOf(intent);
        if (query == null) return;
        VoiceSearch.park(query);
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(new Runnable() {
                    @Override public void run() {
                        try {
                            getBridge().getWebView().evaluateJavascript(
                                "document.dispatchEvent(new Event('mymusicVoiceSearch'));", null);
                        } catch (Exception ignored) {}
                    }
                });
            }
        } catch (Exception ignored) {}
    }
}
