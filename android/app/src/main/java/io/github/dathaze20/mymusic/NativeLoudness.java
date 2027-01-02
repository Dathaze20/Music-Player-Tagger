package io.github.dathaze20.mymusic;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;

/**
 * The volume boost, reproduced as it has always sounded.
 *
 * The web engine never did this with a single gain. It is three things in a
 * row, and the app's own names for them say what each is for:
 *
 *     _loudGain   the lift
 *     _loudCap    the limiter that rides the lift down
 *     _loudShape  the hard ceiling the limiter cannot provide
 *
 * Android offers LoudnessEnhancer, which is the lift and nothing else. Used on
 * its own it would raise a loud track straight into the top of the scale with
 * nothing holding it back, and clip -- audibly, on exactly the loud music the
 * boost is for. That is not the feature being carried across, it is a louder
 * and worse version of it. So the chain is done here instead, on the samples,
 * with the settings read from the web implementation:
 *
 *     gain        10^(db/20), for 0, 4, 8 or 12 dB
 *     limiter     threshold -4 dB, ratio 20, attack 2 ms, release 120 ms
 *     ceiling     tanh above 0.75, approaching 0.96
 *
 * This is the same arrangement and the same numbers, not a copy of Chromium's
 * compressor internals -- that one has its own lookahead and curve shaping, so
 * the two will not be sample-identical. What they share is the behaviour:
 * peaks above the threshold pulled down quickly and let back up slowly, and a
 * ceiling nothing gets past.
 *
 * Off means off. At 0 dB isActive() is false and the player drops this out of
 * the chain entirely, so nothing is touched -- the same property the web
 * version was careful about, where a limiter left in circuit would have gone
 * on squashing peaks with the feature apparently switched off.
 */
@OptIn(markerClass = UnstableApi.class)
public final class NativeLoudness extends BaseAudioProcessor {

    /** Matches LOUD_KNEE and LOUD_CEIL in the web implementation. */
    private static final float KNEE = 0.75f;
    private static final float CEIL = 0.96f;
    private static final float SPAN = CEIL - KNEE;

    /** Matches _loudSetChain: threshold -4 dB, ratio 20, knee 0. */
    private static final float THRESHOLD_DB = -4.0f;
    private static final float RATIO        = 20.0f;
    private static final float ATTACK_S     = 0.002f;
    private static final float RELEASE_S    = 0.12f;

    /** How much of an overshoot the limiter removes, at ratio 20. */
    private static final float REDUCTION_SHARE = 1.0f - (1.0f / RATIO);

    private volatile float gain = 1.0f;     // the lift, as an amplitude
    private volatile double boostDb = 0;

    // Envelope state. Touched only on the audio thread.
    private float reductionDb = 0;
    private float attackCoef  = 0;
    private float releaseCoef = 0;

    /** Set the boost in decibels, as the app's levels give it: 0, 4, 8 or 12. */
    public void setBoostDb(double db) {
        double d = Math.max(0, Math.min(24, db));
        boostDb = d;
        gain = (float) Math.pow(10, d / 20.0);
    }

    public double getBoostDb() { return boostDb; }

    /**
     * Out of the chain entirely when there is no boost, so that off is off
     * rather than a limiter quietly working on every peak.
     */
    @Override
    public boolean isActive() {
        return boostDb > 0 && super.isActive();
    }

    @Override
    protected AudioFormat onConfigure(AudioFormat inputAudioFormat)
            throws UnhandledAudioFormatException {
        // 16-bit PCM is what the sink hands over by default. Anything else is
        // refused rather than quietly mangled; the player then leaves this out
        // and plays unboosted, which is the right way to fail.
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT) {
            throw new UnhandledAudioFormatException(inputAudioFormat);
        }
        float rate = inputAudioFormat.sampleRate;
        attackCoef  = (float) Math.exp(-1.0 / (ATTACK_S  * rate));
        releaseCoef = (float) Math.exp(-1.0 / (RELEASE_S * rate));
        return inputAudioFormat;
    }

    @Override
    public void queueInput(ByteBuffer inputBuffer) {
        int pos = inputBuffer.position();
        int limit = inputBuffer.limit();
        int frames = (limit - pos) / 2;
        if (frames <= 0) return;

        ByteBuffer out = replaceOutputBuffer(limit - pos);
        final float g = gain;

        for (int i = 0; i < frames; i++) {
            float x = inputBuffer.getShort() / 32768.0f;
            x *= g;

            // Limiter: how far above the threshold this sample reaches, turned
            // into a reduction that moves quickly up and slowly back down.
            float a = Math.abs(x);
            float targetDb = 0;
            if (a > 1e-6f) {
                float db = (float) (20.0 * Math.log10(a));
                if (db > THRESHOLD_DB) targetDb = (db - THRESHOLD_DB) * REDUCTION_SHARE;
            }
            float coef = targetDb > reductionDb ? attackCoef : releaseCoef;
            reductionDb = targetDb + (reductionDb - targetDb) * coef;
            if (reductionDb > 0) x *= (float) Math.pow(10, -reductionDb / 20.0);

            // Ceiling: linear up to the knee, then bending towards it and never
            // reaching it, so nothing can arrive at the top of the scale.
            a = Math.abs(x);
            if (a > KNEE) {
                float s = x < 0 ? -1f : 1f;
                x = s * (KNEE + SPAN * (float) Math.tanh((a - KNEE) / SPAN));
            }

            if (x >  1f) x =  1f;
            if (x < -1f) x = -1f;
            out.putShort((short) Math.round(x * 32767.0f));
        }

        inputBuffer.position(limit);
        out.flip();
    }

    @Override
    protected void onFlush() {
        reductionDb = 0;
    }

    @Override
    protected void onReset() {
        reductionDb = 0;
    }
}
