package io.github.dathaze20.mymusic;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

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

        surviveWebViewCrashes();
        applyFullScreen(getResources().getConfiguration());
        live = new java.lang.ref.WeakReference<MainActivity>(this);

        // A spoken request can be what started the app.
        handleVoiceIntent(getIntent());
    }

    /**
     * Give the whole screen over to the music when the phone is turned.
     *
     * Held sideways this app is something you look at from across a room --
     * the artwork and the lyrics on a TV -- and the status bar sits on top of
     * it taking a strip of that for the time and the battery. Other apps lose
     * it because they ask Android to; this one never asked, so the bar stayed.
     *
     * Only in landscape. Upright the app is something you hold and use, and
     * hiding the clock and the signal there would be taking something away
     * rather than giving the picture room. The bars come back with a swipe
     * from the edge whenever they are wanted, and again the moment the phone
     * is turned back.
     */
    private void applyFullScreen(Configuration cfg) {
        try {
            boolean sideways = cfg != null
                && cfg.orientation == Configuration.ORIENTATION_LANDSCAPE;
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(
                getWindow(), getWindow().getDecorView());
            if (bars == null) return;
            if (sideways) {
                bars.setSystemBarsBehavior(WindowInsetsControllerCompat
                    .BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsetsCompat.Type.systemBars());
            } else {
                bars.show(WindowInsetsCompat.Type.systemBars());
            }
        } catch (Exception e) {
            Log.w(TAG, "could not change the system bars: " + e);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyFullScreen(newConfig);
    }

    private static final String TAG = "MyMusic";
    /** The same store MediaStorePlugin uses, so the page reads it from one place. */
    static final String CRASH_PREFS = "muzio_prefs";

    /**
     * Come back from a WebView crash instead of disappearing with it.
     *
     * Android System WebView updates itself through the Play Store, without
     * asking and without being visible. This app is built on it, so when one
     * of those updates is bad the app crashes -- and Android then offers to
     * roll the update back, which is its own hazard: going backwards can
     * leave storage written by the newer version unreadable. That is how
     * months of tags were lost here. Not a bug in this app, but a component
     * underneath it moving while nobody was looking.
     *
     * The renderer dying need not take the app with it. Capacitor already
     * asks its listeners whether the crash was handled and passes the answer
     * back to Android; nothing answered, so the default of "no" stood and the
     * process was killed. Answering yes and returning with a fresh WebView
     * turns a crash, a recovery dialog and a rollback into a blink.
     *
     * The dead WebView can never be used again -- touching it after this
     * throws -- so it leaves the view tree and is destroyed before the
     * activity starts afresh.
     */
    private void surviveWebViewCrashes() {
        if (getBridge() == null) return;
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                // didCrash() tells a genuine crash from the system reclaiming
                // memory. Both arrive here; only one is a fault.
                boolean crashed = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null) {
                    try { crashed = detail.didCrash(); } catch (Exception ignored) {}
                }
                Log.w(TAG, "WebView renderer gone (crashed=" + crashed + "), restarting");
                noteWebViewCrash(MainActivity.this, crashed);

                try {
                    ViewParent parent = webView.getParent();
                    if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(webView);
                    webView.destroy();
                } catch (Exception ignored) {}

                try {
                    Intent again = new Intent(MainActivity.this, MainActivity.class);
                    again.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    startActivity(again);
                } catch (Exception e) {
                    Log.w(TAG, "could not restart after the renderer died: " + e);
                }
                finish();

                // The whole point: say this was handled, so Android neither
                // kills the process nor offers to roll WebView back.
                return true;
            }
        });
    }

    /** Leave a note so the page can say what happened once it is back. */
    static void noteWebViewCrash(Context ctx, boolean crashed) {
        try {
            ctx.getSharedPreferences(CRASH_PREFS, Context.MODE_PRIVATE).edit()
                .putLong("webview_crash_at", System.currentTimeMillis())
                .putBoolean("webview_crash_did_crash", crashed)
                .apply();
        } catch (Exception ignored) {}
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
    /**
     * The live activity, so code with no activity of its own can reach the
     * page. Weak, because holding an activity strongly from a static field
     * leaks the whole screen for as long as the process lives.
     */
    private static java.lang.ref.WeakReference<MainActivity> live =
        new java.lang.ref.WeakReference<MainActivity>(null);

    /**
     * Tell the page a spoken request is waiting, from anywhere.
     *
     * The media browser service parks the words and calls this instead of
     * playing them itself whenever a page exists, because the page can do it
     * properly. Does nothing when there is no page, which is the case the
     * service handles on its own.
     */
    static void nudgeVoice() {
        final MainActivity a = live.get();
        if (a == null) return;
        try {
            if (a.getBridge() == null || a.getBridge().getWebView() == null) return;
            a.getBridge().getWebView().post(new Runnable() {
                @Override public void run() {
                    try {
                        a.getBridge().getWebView().evaluateJavascript(
                            "document.dispatchEvent(new Event('mymusicVoiceSearch'));", null);
                    } catch (Exception ignored) {}
                }
            });
        } catch (Exception ignored) {}
    }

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
