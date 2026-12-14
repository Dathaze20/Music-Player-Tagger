package io.github.dathaze20.mymusic;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.os.Build;
import android.util.Log;
import android.widget.RemoteViews;

/**
 * The home-screen widget.
 *
 * What it shows comes from PlaybackService, which already decodes the art and
 * knows the title, the artist and whether anything is playing for the
 * notification. This is the same state drawn somewhere else, so the service
 * calls publish() at the end of the same update that refreshes the
 * notification and the two can never disagree.
 *
 * The buttons are the catch, and they decide the whole design.
 *
 * The transport actions are broadcasts received by a receiver the plugin
 * registers at runtime, not one declared in the manifest. That receiver only
 * exists while the app's WebView is alive — which is exactly as long as
 * anything can play, since playback is an <audio> element inside it. So the
 * buttons work while there is something to control and would do nothing at
 * all once the app is gone.
 *
 * A widget whose buttons silently do nothing is worse than a widget with no
 * buttons. So it has two faces: while the service is feeding it, the controls
 * are shown and they work; once it stops, the widget says so and the whole
 * card opens the app. The state is remembered in SharedPreferences so a
 * redraw after a reboot — when nothing is running and nothing will call
 * publish() — comes back in the idle face rather than showing a song that
 * cannot be paused.
 */
public class MusicWidget extends AppWidgetProvider {

    private static final String TAG = "MusicWidget";

    // Deliberately the same strings PlaybackService and the plugin's receiver
    // use. The widget is another sender of the actions that already exist, not
    // a new control path.
    private static final String ACTION_PREV       = "io.github.dathaze20.mymusic.ACTION_PREV";
    private static final String ACTION_PLAY_PAUSE = "io.github.dathaze20.mymusic.ACTION_PLAY_PAUSE";
    private static final String ACTION_NEXT       = "io.github.dathaze20.mymusic.ACTION_NEXT";

    private static final String PREFS   = "muzio_widget";
    private static final String K_TITLE = "title";
    private static final String K_SUB   = "sub";
    private static final String K_PLAY  = "playing";
    private static final String K_LIVE  = "live";

    /**
     * The last art pushed. Held in memory only: a Bitmap is too big for
     * SharedPreferences and writing it to disk on every track change would be
     * steady IO for a 52dp thumbnail. If the process has been restarted the
     * widget is in its idle face anyway, where no art is shown.
     */
    private static Bitmap lastArt = null;

    /** Called by PlaybackService whenever it refreshes the notification. */
    static void publish(Context ctx, String title, String sub, Bitmap art, boolean playing) {
        if (ctx == null) return;
        // Guarded as a whole, not just the draw: this is called from inside
        // the service's notification update, and nothing the widget does is
        // worth interrupting playback for.
        try {
            lastArt = art;
            SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
            e.putString(K_TITLE, title == null ? "" : title);
            e.putString(K_SUB,   sub   == null ? "" : sub);
            e.putBoolean(K_PLAY, playing);
            e.putBoolean(K_LIVE, true);
            e.apply();
            renderAll(ctx);
        } catch (Exception e) {
            Log.w(TAG, "widget publish: " + e.getMessage());
        }
    }

    /**
     * Called when playback is torn down. Without this the widget would keep
     * offering a pause button for a service that is no longer there.
     */
    static void publishIdle(Context ctx) {
        if (ctx == null) return;
        try {
            lastArt = null;
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean(K_LIVE, false)
                .putBoolean(K_PLAY, false)
                .apply();
            renderAll(ctx);
        } catch (Exception e) {
            Log.w(TAG, "widget idle: " + e.getMessage());
        }
    }

    private static void renderAll(Context ctx) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, MusicWidget.class));
            if (ids == null || ids.length == 0) return;   // nobody has added one
            for (int id : ids) mgr.updateAppWidget(id, build(ctx));
        } catch (Exception e) {
            // A widget that fails to draw must never take playback down with
            // it: this runs inside the service's own update.
            Log.w(TAG, "widget render: " + e.getMessage());
        }
    }

    private static PendingIntent broadcast(Context ctx, String action, int code) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                  | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent i = new Intent(action).setPackage(ctx.getPackageName());
        return PendingIntent.getBroadcast(ctx, code, i, flags);
    }

    private static PendingIntent openApp(Context ctx) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT
                  | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Intent i = new Intent(ctx, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 2000, i, flags);
    }

    private static RemoteViews build(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean live    = p.getBoolean(K_LIVE, false);
        boolean playing = p.getBoolean(K_PLAY, false);
        String  title   = p.getString(K_TITLE, "");
        String  sub     = p.getString(K_SUB, "");

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_player);

        if (live && !title.isEmpty()) {
            v.setTextViewText(R.id.widgetTitle, title);
            v.setTextViewText(R.id.widgetArtist, sub.isEmpty() ? "My Music" : sub);
        } else {
            v.setTextViewText(R.id.widgetTitle, "My Music");
            v.setTextViewText(R.id.widgetArtist, "Tap to open");
        }

        if (lastArt != null && live) {
            v.setImageViewBitmap(R.id.widgetArt, lastArt);
        } else {
            v.setImageViewResource(R.id.widgetArt, R.mipmap.ic_launcher);
        }

        v.setImageViewResource(R.id.widgetPlay, playing
            ? android.R.drawable.ic_media_pause
            : android.R.drawable.ic_media_play);

        // Tapping the art or the words always opens the app; that works
        // whether or not anything is running.
        v.setOnClickPendingIntent(R.id.widgetArt, openApp(ctx));
        v.setOnClickPendingIntent(R.id.widgetTitle, openApp(ctx));
        v.setOnClickPendingIntent(R.id.widgetArtist, openApp(ctx));

        if (live) {
            v.setOnClickPendingIntent(R.id.widgetPrev, broadcast(ctx, ACTION_PREV, 2001));
            v.setOnClickPendingIntent(R.id.widgetPlay, broadcast(ctx, ACTION_PLAY_PAUSE, 2002));
            v.setOnClickPendingIntent(R.id.widgetNext, broadcast(ctx, ACTION_NEXT, 2003));
        } else {
            // Nothing is listening for the broadcasts, so these open the app
            // instead of being three buttons that do nothing.
            v.setOnClickPendingIntent(R.id.widgetPrev, openApp(ctx));
            v.setOnClickPendingIntent(R.id.widgetPlay, openApp(ctx));
            v.setOnClickPendingIntent(R.id.widgetNext, openApp(ctx));
        }
        return v;
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        // Fires when one is added, after a reboot, and when the launcher asks.
        // Drawn from the remembered state, which is the idle face unless the
        // service is up and has pushed since.
        for (int id : ids) {
            try { mgr.updateAppWidget(id, build(ctx)); }
            catch (Exception e) { Log.w(TAG, "onUpdate: " + e.getMessage()); }
        }
    }

    @Override
    public void onEnabled(Context ctx) {
        // The first one has just been added. Nothing has pushed yet, so make
        // sure it does not inherit a stale "live" from a previous install.
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(K_LIVE, false).apply();
    }

    @Override
    public void onDisabled(Context ctx) {
        lastArt = null;
    }
}
