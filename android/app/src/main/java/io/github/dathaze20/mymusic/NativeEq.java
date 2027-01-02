package io.github.dathaze20.mymusic;

import android.media.audiofx.Equalizer;
import android.media.audiofx.LoudnessEnhancer;
import android.util.Log;

/**
 * The equaliser and the volume boost, done with Android's own audio effects.
 *
 * The web player built these out of Web Audio nodes, which can only be attached
 * to an &lt;audio&gt; element. Once the sound comes from Android's player there
 * is no element to attach to, so they have to be rebuilt on what Android
 * provides. Without this the native engine plays music and sounds flat.
 *
 * The five bands turned out to be a gift. app.js uses
 *
 *     60, 230, 910, 3600, 14000 Hz
 *
 * which is exactly the band layout of Android's stock five-band equaliser —
 * whoever wrote the web version copied it. So this is a close match rather than
 * an approximation, and it needs nothing newer than Android 2.3 to work.
 *
 * Bands are still looked up by frequency rather than assumed, because the
 * layout is the device's to choose and a phone with a different one would
 * otherwise have its bass slider move its treble.
 *
 * Audio effects are attached to an audio session, not to a player, and any of
 * them can be refused by the device or taken away by another app. Every call
 * here is therefore allowed to fail quietly: an equaliser that cannot be
 * created must not stop the music from playing.
 */
public class NativeEq {

    private static final String TAG = "NativeEq";

    /** What the sliders in the app mean, in decibels. */
    private static final int APP_MIN_DB = -12;
    private static final int APP_MAX_DB = 12;

    /** The frequencies app.js uses, in Hz. */
    private static final int[] FREQS = { 60, 230, 910, 3600, 14000 };

    private Equalizer equalizer;
    private LoudnessEnhancer booster;
    private int sessionId;

    /** Remembered so a new session can be set up the way the last one was. */
    private final double[] gains = new double[FREQS.length];
    private double boostDb = 0;

    /**
     * Point the effects at an audio session, releasing any previous ones.
     *
     * Called when the player is built and again if its session changes, which
     * happens on some devices when the output route changes. The remembered
     * settings are re-applied, because from the outside the equaliser is a
     * setting and not something that should quietly reset itself.
     */
    public synchronized void attach(int sessionId) {
        if (this.sessionId == sessionId && equalizer != null) return;
        release();
        this.sessionId = sessionId;

        try {
            equalizer = new Equalizer(0, sessionId);
            equalizer.setEnabled(true);
        } catch (Exception | UnsatisfiedLinkError e) {
            // A device may simply not offer one. The music still plays.
            Log.w(TAG, "no equaliser on this device: " + e);
            equalizer = null;
        }

        try {
            booster = new LoudnessEnhancer(sessionId);
            booster.setEnabled(true);
        } catch (Exception | UnsatisfiedLinkError e) {
            Log.w(TAG, "no loudness enhancer on this device: " + e);
            booster = null;
        }

        applyGains();
        applyBoost();
    }

    /** Gains in decibels, one per band, in the order app.js keeps them. */
    public synchronized void setGains(double[] g) {
        if (g == null) return;
        for (int i = 0; i < gains.length && i < g.length; i++) gains[i] = g[i];
        applyGains();
    }

    /** The volume lift, in decibels. Zero means leave it alone. */
    public synchronized void setBoost(double db) {
        boostDb = db;
        applyBoost();
    }

    private void applyGains() {
        Equalizer eq = equalizer;
        if (eq == null) return;
        try {
            short[] range = eq.getBandLevelRange();   // millibels: [min, max]
            short devMin = range[0], devMax = range[1];
            short bandCount = eq.getNumberOfBands();
            if (bandCount <= 0) return;

            // Two of our frequencies can land on the same band of the device.
            // Five bands is the usual layout and the one these frequencies come
            // from, but a phone is free to offer three, and then 60 Hz and
            // 230 Hz both resolve to its lowest band. Setting each in turn
            // would leave whichever came last, so Deep bass would quietly lose
            // to Bass and moving it would appear to do nothing.
            //
            // Summed and averaged instead: a band carrying two of our controls
            // gets what they asked for between them.
            double[] sum = new double[bandCount];
            int[] count = new int[bandCount];

            for (int i = 0; i < FREQS.length; i++) {
                // Ask the device which band covers this frequency rather than
                // assuming band i is the one we mean. getBand wants milliHertz.
                short band;
                try {
                    band = eq.getBand(FREQS[i] * 1000);
                } catch (Exception e) {
                    continue;
                }
                if (band < 0 || band >= bandCount) continue;
                sum[band] += clampDb(gains[i]);
                count[band]++;
            }

            for (short band = 0; band < bandCount; band++) {
                if (count[band] == 0) continue;     // a band we do not control
                double db = sum[band] / count[band];
                int millibels = (int) Math.round(db * 100);
                if (millibels < devMin) millibels = devMin;
                if (millibels > devMax) millibels = devMax;
                eq.setBandLevel(band, (short) millibels);
            }
        } catch (Exception e) {
            Log.w(TAG, "could not set band levels: " + e);
        }
    }

    private void applyBoost() {
        LoudnessEnhancer b = booster;
        if (b == null) return;
        try {
            // LoudnessEnhancer takes millibels and only lifts, never cuts.
            // Bounded at both ends: the app offers 0, 4, 8 and 12 dB, and a
            // value from anywhere else must not be handed to the hardware.
            double db = Math.max(0, Math.min(APP_MAX_DB, boostDb));
            b.setTargetGain((int) Math.round(db * 100));
        } catch (Exception e) {
            Log.w(TAG, "could not set boost: " + e);
        }
    }

    private static double clampDb(double db) {
        if (db < APP_MIN_DB) return APP_MIN_DB;
        if (db > APP_MAX_DB) return APP_MAX_DB;
        return db;
    }

    /** Whether an equaliser actually exists, so the app can say so honestly. */
    public synchronized boolean hasEqualizer() { return equalizer != null; }

    /** Whether a boost actually exists. */
    public synchronized boolean hasBooster() { return booster != null; }

    public synchronized void release() {
        if (equalizer != null) {
            try { equalizer.release(); } catch (Exception ignored) {}
            equalizer = null;
        }
        if (booster != null) {
            try { booster.release(); } catch (Exception ignored) {}
            booster = null;
        }
        sessionId = 0;
    }
}
