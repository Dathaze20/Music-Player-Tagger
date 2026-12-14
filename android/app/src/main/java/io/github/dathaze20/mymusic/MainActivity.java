package io.github.dathaze20.mymusic;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaStorePlugin.class);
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
