package io.github.dathaze20.mymusic;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.media.MediaScannerConnection;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import org.json.JSONObject;

import org.jaudiotagger.audio.AudioFile;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.tag.FieldKey;
import org.jaudiotagger.tag.Tag;
import org.jaudiotagger.tag.images.Artwork;
import org.jaudiotagger.tag.images.ArtworkFactory;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import android.speech.RecognizerIntent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

@CapacitorPlugin(
    name = "MediaStore",
    // Capacitor routes an activity result to a plugin by looking the request code up in
    // this list (Bridge.getPluginWithRequestCode). It defaults to empty, so without these
    // entries handleOnActivityResult below was never called: every flow that shows a
    // system dialog — deleting a file, granting tag-write access, picking the SD card —
    // left its PluginCall alive and unanswered, and the JS promise waited for ever.
    // Must stay in sync with the request code constants declared below.
    // 9006 was missing: the ringtone picker sets keepAlive and waits for a
    // result that Capacitor had nowhere to route, so choosing a ringtone from
    // the system picker left the promise unanswered for ever. 9007 is speech.
    requestCodes = { 9001, 9002, 9003, 9005, 9006, 9007 },
    permissions = {
        @Permission(alias = "audioApi33",       strings = { "android.permission.READ_MEDIA_AUDIO" }),
        @Permission(alias = "audioLegacy",      strings = { "android.permission.READ_EXTERNAL_STORAGE" }),
        @Permission(alias = "writeStorage",     strings = { "android.permission.WRITE_EXTERNAL_STORAGE" }),
        @Permission(alias = "postNotifications",strings = { "android.permission.POST_NOTIFICATIONS" })
    }
)
public class MediaStorePlugin extends Plugin {

    private static final String TAG                    = "MediaStorePlugin";
    private static final int    WRITE_REQUEST_CODE        = 9001;
    private static final int    SAF_REQUEST_CODE          = 9002;
    private static final int    WRITE_ACCESS_REQUEST_CODE = 9003;
    private static final int    DELETE_REQUEST_CODE       = 9005;
    private static final int    RINGTONE_PICK_REQUEST_CODE = 9006;
    private static final int    SPEECH_REQUEST_CODE        = 9007;
    private static final String PREFS_NAME             = "muzio_prefs";
    private static final String PREF_SAF_URI           = "saf_tree_uri";

    // Broadcast actions — must match PlaybackService constants
    private static final String ACTION_PREV       = "io.github.dathaze20.mymusic.ACTION_PREV";
    private static final String ACTION_PLAY_PAUSE = "io.github.dathaze20.mymusic.ACTION_PLAY_PAUSE";
    private static final String ACTION_NEXT       = "io.github.dathaze20.mymusic.ACTION_NEXT";
    private static final String ACTION_CLOSE      = "io.github.dathaze20.mymusic.ACTION_CLOSE";
    private static final String ACTION_SEEK       = "io.github.dathaze20.mymusic.ACTION_SEEK";
    private static final String ACTION_VOICE_SEARCH = "io.github.dathaze20.mymusic.ACTION_VOICE_SEARCH";
    private static final String ACTION_RESUME     = "io.github.dathaze20.mymusic.ACTION_RESUME";
    private static final String ACTION_NOISY_PAUSE = "io.github.dathaze20.mymusic.ACTION_NOISY_PAUSE";

    // Saved state for async activity callbacks
    private PluginCall savedWriteCall;
    private Uri        pendingWriteUri;
    private PluginCall savedSafCall;
    private PluginCall savedWriteAccessCall;
    private PluginCall savedDeleteCall;
    private PluginCall savedRingtonePickCall;
    private int        pendingRingtoneType = RingtoneManager.TYPE_RINGTONE;
    private List<Uri>  pendingDeleteUris;
    // Deleted before the consent dialog appeared, on Android 10. Carried across
    // it so the retry does not mistake an already-deleted file for a failure.
    private List<String> pendingDeletedUris;
    // Android 10 only: the consent dialog grants permission but does not delete,
    // so the delete has to be retried once the user has approved it.
    private boolean    pendingDeleteNeedsRetry = false;

    // WiFi file-share server state
    private ServerSocket fileServer;
    private volatile boolean fileServerActive = false;

    // ─── Notification button receiver ─────────────────────────────────────────
    // Receives ACTION_PREV/PLAY_PAUSE/NEXT/CLOSE from PlaybackService
    // and dispatches the corresponding JS event to the WebView.
    private BroadcastReceiver notifReceiver;
    private boolean           receiverRegistered = false;

    // Silence jaudiotagger's overly verbose logging
    static {
        Logger.getLogger("org.jaudiotagger").setLevel(Level.SEVERE);
    }

    // ─── Read permission helpers ───────────────────────────────────────────────

    private boolean hasAudioPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            return getPermissionState("audioApi33") == PermissionState.GRANTED;
        } else {
            return getPermissionState("audioLegacy") == PermissionState.GRANTED;
        }
    }

    @PluginMethod
    public void getAllAudioFiles(PluginCall call) {
        if (!hasAudioPermission()) {
            if (Build.VERSION.SDK_INT >= 33) {
                requestPermissionForAlias("audioApi33", call, "audioPermissionCallback");
            } else {
                requestPermissionForAlias("audioLegacy", call, "audioPermissionCallback");
            }
            return;
        }
        doQuery(call);
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        if (hasAudioPermission()) {
            doQuery(call);
        } else {
            call.reject("Permission denied — go to Settings → Apps → My Music → Permissions → Files and media");
        }
    }

    // ─── Utility plugin methods ────────────────────────────────────────────────

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        getActivity().startActivity(intent);
        call.resolve();
    }

    /**
     * Leave the app without destroying it.
     *
     * Back at the top level used to call finishAffinity(), which tears down the
     * whole task — the activity, the WebView, and with it the audio element the
     * music is actually playing from. So Back stopped the music dead and made
     * the next launch a cold start, reloading a library of tens of thousands of
     * songs, for what reads to the user as leaving the app the ordinary way.
     *
     * A music player should behave like Home here: the task goes to the
     * background, the service keeps the notification, and the song keeps
     * playing. Reopening is then instant, because nothing was thrown away.
     *
     * moveTaskToBack returns false when the activity is not the root of its
     * task, which this one is. If that ever changes, do nothing rather than
     * fall back to finishing — Back doing nothing is a smaller fault than Back
     * silently killing playback, and Home still leaves.
     */
    @PluginMethod
    public void exitApp(PluginCall call) {
        call.resolve();
        if (!getActivity().moveTaskToBack(true)) {
            Log.w(TAG, "back: could not background the task, staying put");
        }
    }

    /**
     * Download an update and hand it to Android's installer.
     *
     * Updating used to open the browser. Chrome holds an APK at 100% while it
     * waits on a Safe Browsing verdict, and every new release is by definition
     * a file nothing has seen before, so updates stalled there behind a step no
     * ordinary person would think to go looking for. Fetching it here skips the
     * browser altogether.
     *
     * Progress arrives as apkDownloadProgress events; the call resolves once
     * the installer has been offered.
     */
    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final String url = call.getString("url", "");
        final String fileName = nvl(call.getString("fileName", "update.apk"));
        if (url == null || !url.startsWith("https://")) {
            call.reject("An update must be fetched over https");
            return;
        }
        // Android refuses to let an app install anything until this is granted,
        // and the switch lives in Settings rather than a permission dialog.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
            JSObject r = new JSObject();
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        // No setKeepAlive here: this resolves exactly once, and progress goes
        // out as events rather than as repeated resolves. Keeping it alive
        // would leave the call sitting in the bridge's map after it finished.
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("could not make room for it");
                // Keep only one update on disk, so a half-finished earlier
                // attempt can never be mistaken for a complete file.
                File[] stale = dir.listFiles();
                if (stale != null) {
                    for (File f : stale) {
                        if (!f.delete()) Log.w(TAG, "stale update left behind: " + f.getName());
                    }
                }
                File out = new File(dir, fileName.replaceAll("[^A-Za-z0-9._-]", "_"));

                String current = url;
                int hops = 0;
                while (true) {
                    conn = (HttpURLConnection) new URL(current).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(30000);
                    conn.setReadTimeout(60000);
                    conn.setRequestProperty("Accept", "application/octet-stream, */*");
                    int code = conn.getResponseCode();
                    // GitHub answers with a redirect to its asset host, and
                    // HttpURLConnection will not follow one across hosts itself.
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String next = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (next == null || ++hops > 5) throw new Exception("too many redirects");
                        current = next;
                        continue;
                    }
                    if (code != 200) throw new Exception("the server answered " + code);
                    break;
                }

                long total = conn.getContentLength();
                long done  = 0;
                int lastPct = -1;
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream fos = new FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        fos.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct != lastPct) {
                                lastPct = pct;
                                JSObject ev = new JSObject();
                                ev.put("percent", pct);
                                ev.put("bytes", done);
                                ev.put("total", total);
                                notifyListeners("apkDownloadProgress", ev);
                            }
                        }
                    }
                    fos.flush();
                }
                // A truncated download must never reach the installer.
                if (total > 0 && out.length() != total) {
                    throw new Exception("it arrived cut short, "
                        + out.length() + " of " + total + " bytes");
                }

                Uri apkUri = androidx.core.content.FileProvider.getUriForFile(
                    getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(install);

                JSObject r = new JSObject();
                r.put("installed", true);
                r.put("bytes", out.length());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Update failed \u2014 " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    /** Opens the settings screen where installing from this app is allowed. */
    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            Intent i = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                ? new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()))
                : new Intent(Settings.ACTION_SECURITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings: " + e.getMessage());
        }
    }

    /**
     * The clipboard's text.
     *
     * navigator.clipboard.readText() is not implemented in an Android WebView,
     * so the only way for the app to see what was copied is to ask Android.
     * Reading it is what lets the key setup screen say "what you copied is a
     * link, not the key" instead of leaving someone to paste blind.
     */
    @PluginMethod
    public void readClipboard(PluginCall call) {
        try {
            ClipboardManager cm = (ClipboardManager) getContext()
                .getSystemService(Context.CLIPBOARD_SERVICE);
            String text = "";
            if (cm != null && cm.hasPrimaryClip()) {
                ClipData clip = cm.getPrimaryClip();
                if (clip != null && clip.getItemCount() > 0) {
                    CharSequence cs = clip.getItemAt(0).coerceToText(getContext());
                    if (cs != null) text = cs.toString();
                }
            }
            JSObject r = new JSObject();
            r.put("text", text);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not read the clipboard: " + e.getMessage());
        }
    }

    /** The installed version, so the app can tell whether a release is newer than itself. */
    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            android.content.pm.PackageInfo info = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            long code = (Build.VERSION.SDK_INT >= 28)
                ? info.getLongVersionCode()
                : (long) info.versionCode;
            JSObject r = new JSObject();
            r.put("versionName", info.versionName == null ? "" : info.versionName);
            r.put("versionCode", code);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not read app version: " + e.getMessage());
        }
    }

    /**
     * Hand a URL to the browser. The WebView registers no DownloadListener, so an APK
     * link opened inside it goes nowhere; the browser has to do the downloading.
     */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("Refusing to open a non-http(s) URL");
            return;
        }
        // An optional preferred browser. Asked for by name: the link is a
        // picture search whose results get opened and saved by hand
        // afterwards, and that only works in the browser the person actually
        // uses. Without this the link goes wherever ACTION_VIEW happens to
        // lead, which on a phone with several browsers is a chooser or the
        // wrong one entirely.
        String prefer = call.getString("prefer", "");
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (prefer != null && !prefer.isEmpty()) {
                try {
                    Intent pinned = new Intent(i);
                    pinned.setPackage(prefer);
                    getContext().startActivity(pinned);
                    JSObject okPinned = new JSObject();
                    okPinned.put("openedIn", prefer);
                    call.resolve(okPinned);
                    return;
                } catch (android.content.ActivityNotFoundException nf) {
                    // That browser is not installed, or is disabled. Falling
                    // through is better than failing: the search still has to
                    // happen, just somewhere else.
                }
            }
            getContext().startActivity(i);
            JSObject ok = new JSObject();
            ok.put("openedIn", "");
            call.resolve(ok);
        } catch (Exception e) {
            call.reject("Could not open the link: " + e.getMessage());
        }
    }

    /**
     * Writes a text file into the public Downloads folder.
     *
     * The WebView has no DownloadListener, so an <a download> pointing at a blob
     * URL is silently discarded — backups and playlist exports never reached the
     * filesystem. Writing through MediaStore puts the file somewhere the user can
     * actually find it, and returns the path so the UI can say where it went.
     */
    @PluginMethod
    /**
     * Writing a large file without ever holding it whole.
     *
     * saveToDownloads below takes the finished text in one call, and for a
     * backup of a large library that is the wrong shape. The same content
     * exists four times over at the peak: the string in the web layer, the
     * escaped copy Capacitor makes to carry it across, the Java String that
     * arrives (two bytes a character, so double again), and the byte array
     * getBytes() returns. A few megabytes of backup becomes tens of megabytes
     * of live allocation on a phone that may have four gigabytes in total and
     * is already holding the library. It does not fail cleanly when it fails:
     * the app stops responding and Android takes it away.
     *
     * So the file is opened once, written in pieces, and closed. No piece is
     * large, nothing is held, and the size of the backup stops mattering.
     */
    private static final java.util.Map<String, OutputStream> OPEN_FILES =
        java.util.Collections.synchronizedMap(new java.util.HashMap<String, OutputStream>());
    private static final java.util.Map<String, Uri> OPEN_URIS =
        java.util.Collections.synchronizedMap(new java.util.HashMap<String, Uri>());
    private static final java.util.Map<String, String> OPEN_PATHS =
        java.util.Collections.synchronizedMap(new java.util.HashMap<String, String>());
    private static int fileTokenSeq = 0;

    /**
     * Whether the app came back from a WebView crash, then forget it.
     *
     * Recovering silently would hide the thing worth knowing: that the
     * component underneath the app is failing, and that a Play Store update
     * is the likely reason. Read once and cleared, so it reports a return
     * rather than nagging forever.
     */
    @PluginMethod
    public void getLastWebViewCrash(PluginCall call) {
        JSObject r = new JSObject();
        try {
            SharedPreferences prefs = getContext()
                .getSharedPreferences(MainActivity.CRASH_PREFS, Context.MODE_PRIVATE);
            long at = prefs.getLong("webview_crash_at", 0);
            r.put("at", at);
            r.put("didCrash", prefs.getBoolean("webview_crash_did_crash", true));
            if (at > 0) {
                prefs.edit().remove("webview_crash_at")
                     .remove("webview_crash_did_crash").apply();
            }
        } catch (Exception e) {
            r.put("at", 0);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void fileBegin(PluginCall call) {
        String fileName = call.getString("fileName", "");
        String mime     = call.getString("mimeType", "text/plain");
        if (fileName == null || fileName.isEmpty()) { call.reject("No fileName"); return; }
        if (mime == null || mime.isEmpty()) mime = "text/plain";
        try {
            ContentResolver cr = getContext().getContentResolver();
            String token = "f" + (++fileTokenSeq) + "_" + System.currentTimeMillis();
            String shownPath;
            OutputStream os;

            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                cv.put(MediaStore.Downloads.MIME_TYPE,    mime);
                // Stays pending until fileEnd, so a write cut short never
                // leaves a half-written backup looking like a whole one.
                cv.put(MediaStore.Downloads.IS_PENDING,   1);
                Uri outUri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (outUri == null) { call.reject("Could not create file in Downloads"); return; }
                os = cr.openOutputStream(outUri);
                if (os == null) { call.reject("Could not open Downloads file"); return; }
                OPEN_URIS.put(token, outUri);
                shownPath = "Downloads/" + fileName;
            } else {
                File dir = android.os.Environment.getExternalStoragePublicDirectory(
                    android.os.Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists() && !dir.mkdirs()) { call.reject("Could not open Downloads folder"); return; }
                File out = new File(dir, fileName);
                os = new FileOutputStream(out);
                shownPath = out.getAbsolutePath();
            }

            OPEN_FILES.put(token, os);
            OPEN_PATHS.put(token, shownPath);
            JSObject r = new JSObject();
            r.put("token", token);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not start file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fileChunk(PluginCall call) {
        String token = call.getString("token", "");
        String text  = call.getString("text", "");
        if (text == null) text = "";
        OutputStream os = OPEN_FILES.get(token);
        if (os == null) { call.reject("No open file"); return; }
        try {
            os.write(text.getBytes(StandardCharsets.UTF_8));
            call.resolve();
        } catch (Exception e) {
            closeFile(token, false);
            call.reject("Could not write: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fileEnd(PluginCall call) {
        String token = call.getString("token", "");
        String path  = OPEN_PATHS.get(token);
        if (OPEN_FILES.get(token) == null) { call.reject("No open file"); return; }
        try {
            closeFile(token, true);
            JSObject r = new JSObject();
            r.put("path", path == null ? "Downloads" : path);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Could not finish file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fileAbort(PluginCall call) {
        closeFile(call.getString("token", ""), false);
        call.resolve();
    }

    /** Close and either publish or remove. Never throws. */
    private void closeFile(String token, boolean keep) {
        OutputStream os = OPEN_FILES.remove(token);
        Uri uri = OPEN_URIS.remove(token);
        OPEN_PATHS.remove(token);
        try { if (os != null) { os.flush(); os.close(); } } catch (Exception ignored) {}
        try {
            ContentResolver cr = getContext().getContentResolver();
            if (uri != null) {
                if (keep) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.IS_PENDING, 0);
                    cr.update(uri, cv, null, null);
                } else {
                    // A backup that was never finished is worse than none: it
                    // would restore quietly and leave out whatever came after
                    // the failure.
                    cr.delete(uri, null, null);
                }
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String fileName = call.getString("fileName", "");
        String text     = call.getString("text", "");
        String mime     = call.getString("mimeType", "text/plain");
        if (fileName == null || fileName.isEmpty()) { call.reject("No fileName"); return; }
        if (text == null) text = "";
        if (mime == null || mime.isEmpty()) mime = "text/plain";

        try {
            byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
            ContentResolver cr = getContext().getContentResolver();
            String shownPath = "Downloads/" + fileName;

            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                cv.put(MediaStore.Downloads.MIME_TYPE,    mime);
                cv.put(MediaStore.Downloads.IS_PENDING,   1);
                Uri outUri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (outUri == null) { call.reject("Could not create file in Downloads"); return; }
                try (OutputStream os = cr.openOutputStream(outUri)) {
                    if (os == null) { call.reject("Could not open Downloads file"); return; }
                    os.write(bytes);
                }
                cv.clear();
                cv.put(MediaStore.Downloads.IS_PENDING, 0);
                cr.update(outUri, cv, null, null);
            } else {
                File dir = android.os.Environment.getExternalStoragePublicDirectory(
                    android.os.Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists() && !dir.mkdirs()) { call.reject("Could not open Downloads folder"); return; }
                File out = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(out)) { fos.write(bytes); }
                // Make it visible to file managers straight away
                MediaScannerConnection.scanFile(
                    getContext(), new String[]{ out.getAbsolutePath() }, new String[]{ mime }, null);
                shownPath = out.getAbsolutePath();
            }

            JSObject r = new JSObject();
            r.put("path", shownPath);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Save failed: " + e.getMessage());
        }
    }

    // ─── Album art reading ─────────────────────────────────────────────────────

    @PluginMethod
    public void readAlbumArt(PluginCall call) {
        String uriStr = call.getString("uri", "");
        int reqSize = call.getInt("size", 192);
        if (reqSize < 48)   reqSize = 48;
        if (reqSize > 1200) reqSize = 1200;
        if (uriStr == null || uriStr.isEmpty()) { call.reject("No uri"); return; }
        try {
            Uri artUri = Uri.parse(uriStr);
            InputStream is = getContext().getContentResolver().openInputStream(artUri);
            if (is == null) { call.reject("null stream"); return; }
            android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
            opts.inSampleSize = 1; // avoid upscaling blur from premature sub-sampling
            android.graphics.Bitmap bmp;
            try {
                bmp = android.graphics.BitmapFactory.decodeStream(is, null, opts);
            } finally {
                try { is.close(); } catch (Exception ignored) {}
            }
            if (bmp == null) { call.reject("decode failed"); return; }
            // Crop to square before scaling. Scaling straight to reqSize x
            // reqSize stretches anything that is not already square, which is
            // why a cover that was wider than it was tall came out looking
            // squeezed upwards and soft rather than simply cropped. Art
            // embedded by other taggers is not always square either, so this
            // is not only about covers this app fetched.
            android.graphics.Bitmap scaled;
            try {
                int bw = bmp.getWidth(), bh = bmp.getHeight();
                int bLong = Math.max(bw, bh), bShort = Math.min(bw, bh);
                android.graphics.Bitmap sq = bmp;
                // The same rule fetchImage uses: a little out of square is
                // stretched closed, a lot is cropped. Art embedded by other
                // taggers is not always square, and this is the path all of it
                // takes on its way to the screen.
                if (bw != bh && bLong - bShort > bLong * 0.15f) {
                    sq = android.graphics.Bitmap.createBitmap(
                        bmp, (bw - bShort) / 2, (bh - bShort) / 2, bShort, bShort);
                    if (sq != bmp) bmp.recycle();
                }
                scaled = android.graphics.Bitmap.createScaledBitmap(sq, reqSize, reqSize, true);
                if (scaled != sq) sq.recycle();
            } catch (OutOfMemoryError oom) {
                bmp.recycle();
                call.reject("OOM scaling bitmap");
                return;
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            int quality = reqSize <= 256 ? 78 : 90;
            scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, quality, baos);
            scaled.recycle();
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            JSObject ret = new JSObject();
            ret.put("data", "data:image/jpeg;base64," + b64);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("readAlbumArt: " + e.getMessage());
        }
    }

    // ─── Fetching a cover from the web ────────────────────────────────────────

    /**
     * How this app introduces itself to MusicBrainz and the Cover Art Archive,
     * both of which ask applications to say who they are and answer poorly to
     * anything that does not. Read from the package so it cannot drift from
     * the version actually installed.
     */
    private String userAgent() {
        String v = "";
        try {
            android.content.pm.PackageInfo info = getContext().getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0);
            if (info.versionName != null) v = info.versionName;
        } catch (Exception ignored) {}
        return "MyMusic/" + (v.isEmpty() ? "1.0" : v)
             + " ( https://github.com/Dathaze20/Music-Player-Tagger )";
    }

    /** Refuse anything that is not plainly an image, however it is labelled. */
    private static boolean looksLikeImage(byte[] b, int n) {
        if (n >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8
                   && (b[2] & 0xFF) == 0xFF) return true;                    // JPEG
        if (n >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P'
                   && b[2] == 'N' && b[3] == 'G')  return true;              // PNG
        if (n >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return true; // GIF
        if (n >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F'
                    && b[8] == 'W' && b[9] == 'E') return true;              // WEBP
        return false;
    }

    /**
     * Download a cover image and hand it back as a data URL.
     *
     * Done here rather than with fetch() in the WebView for two reasons. The
     * Cover Art Archive answers with a redirect to archive.org and archive.org
     * redirects again to whichever numbered node holds the file, so the bytes
     * come from a host that cannot be known in advance; and a WebView fetch
     * would have to be allowed by CORS at every one of those hops. Here there
     * is no such policy to satisfy, and the redirect loop is the one already
     * proven on the update download, which crosses hosts the same way.
     *
     * The result is re-encoded to a sane size: album art is stored as a data
     * URL inside the library, so a four-megabyte original would bloat every
     * save. Size is capped before decoding too — a decode is where a hostile
     * or simply enormous file would do its damage.
     */
    @PluginMethod
    public void fetchImage(PluginCall call) {
        final String url = call.getString("url", "");
        final int reqSize = Math.max(96, Math.min(1200, call.getInt("size", 1200)));
        if (url == null || !url.startsWith("https://")) {
            call.reject("Refusing to fetch a non-https URL");
            return;
        }
        call.setKeepAlive(true);
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                String current = url;
                int hops = 0;
                while (true) {
                    conn = (HttpURLConnection) new URL(current).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(40000);
                    conn.setRequestProperty("Accept", "image/*");
                    // The Cover Art Archive asks that applications identify
                    // themselves, the same as MusicBrainz does. The version
                    // comes from the package rather than BuildConfig, which
                    // this build does not generate.
                    conn.setRequestProperty("User-Agent", userAgent());
                    int code = conn.getResponseCode();
                    if (code == 301 || code == 302 || code == 303
                            || code == 307 || code == 308) {
                        String next = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (next == null || ++hops > 5) throw new Exception("too many redirects");
                        if (!next.startsWith("https://")) throw new Exception("redirected off https");
                        current = next;
                        continue;
                    }
                    // 404 is the ordinary answer for "no cover for this one",
                    // so it is reported plainly rather than as a failure.
                    if (code == 404) {
                        conn.disconnect();
                        JSObject none = new JSObject();
                        none.put("found", false);
                        call.setKeepAlive(false);
                        call.resolve(none);
                        return;
                    }
                    if (code != 200) throw new Exception("the server answered " + code);
                    break;
                }

                final int MAX_BYTES = 8 * 1024 * 1024;
                long declared = conn.getContentLength();
                if (declared > MAX_BYTES) throw new Exception("that image is too large");

                ByteArrayOutputStream raw = new ByteArrayOutputStream();
                try (InputStream in = new BufferedInputStream(conn.getInputStream())) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        raw.write(buf, 0, n);
                        if (raw.size() > MAX_BYTES) throw new Exception("that image is too large");
                    }
                }
                byte[] bytes = raw.toByteArray();
                if (bytes.length == 0) throw new Exception("it arrived empty");
                if (!looksLikeImage(bytes, bytes.length)) throw new Exception("that was not an image");

                // Measure before decoding. An uploaded scan can be several
                // thousand pixels square, and decoding one in full only to
                // throw most of it away is how this would run a phone out of
                // memory on the original-file fallback.
                android.graphics.BitmapFactory.Options bounds =
                    new android.graphics.BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                    throw new Exception("could not read that image");
                }

                android.graphics.BitmapFactory.Options opts =
                    new android.graphics.BitmapFactory.Options();
                opts.inSampleSize = 1;
                // Halve while the shorter side would still cover what we want,
                // so the decode never lands below the target and never has to
                // be scaled back up.
                int shorter = Math.min(bounds.outWidth, bounds.outHeight);
                while (shorter / (opts.inSampleSize * 2) >= reqSize) opts.inSampleSize *= 2;

                android.graphics.Bitmap bmp =
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
                if (bmp == null) throw new Exception("could not read that image");

                int w = bmp.getWidth(), h = bmp.getHeight();
                int longest = Math.max(w, h), shortest = Math.min(w, h);

                // Make it square without asking anybody anything.
                //
                // A cover is square; the archive's copy often is not, because
                // it is somebody's scan. There are only two ways to square a
                // picture — cut the long sides off, or stretch the short one —
                // and which is right depends on how far out it is.
                //
                // Most are barely out: the album this was reported against is
                // 600 by 550. Cutting 50 pixels off the sides of that takes
                // the end of the album title with it, and the sides are where
                // a parental advisory mark sits. Stretching it closed is nine
                // percent on one axis, which nobody can see, and loses
                // nothing. So anything within 15% is stretched.
                //
                // Beyond that it is not a cover with scanning slop around it,
                // it is a picture with something else in the frame, and
                // stretching would be plainly wrong. Those are cropped from
                // the middle.
                android.graphics.Bitmap sq = bmp;
                if (w != h && longest - shortest > longest * 0.15f) {
                    sq = android.graphics.Bitmap.createBitmap(
                        bmp, (w - shortest) / 2, (h - shortest) / 2, shortest, shortest);
                    if (sq != bmp) bmp.recycle();
                }

                // Always to exactly the size asked for, enlarging if need be.
                // This is what the phone picker has always done to a chosen
                // picture, and a found cover that stopped short of it came out
                // a different size from a chosen one and looked out of place
                // beside it. Enlarging adds no detail, but it does mean every
                // cover in the library is the same picture size.
                android.graphics.Bitmap scaled =
                    android.graphics.Bitmap.createScaledBitmap(sq, reqSize, reqSize, true);
                if (scaled != sq) sq.recycle();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, out);
                int outW = scaled.getWidth(), outH = scaled.getHeight();
                scaled.recycle();

                JSObject ret = new JSObject();
                ret.put("found", true);
                ret.put("width", outW);
                ret.put("height", outH);
                // The shape it arrived in, before anything was cut off it.
                // Squaring a picture that was not square takes a slice off
                // each side, and the sides of a cover are where the corner
                // marks live — the parental advisory logo above all. The
                // caller needs to know that happened so it can say so.
                ret.put("srcWidth", bounds.outWidth);
                ret.put("srcHeight", bounds.outHeight);
                ret.put("data", "data:image/jpeg;base64,"
                    + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                call.setKeepAlive(false);
                call.resolve(ret);
            } catch (OutOfMemoryError oom) {
                call.setKeepAlive(false);
                call.reject("that image was too big to open");
            } catch (Exception e) {
                call.setKeepAlive(false);
                call.reject("fetchImage: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    // ─── SAF (Storage Access Framework) for portable SD card ──────────────────

    /**
     * Launches the Android folder picker so the user can grant persistent write
     * access to their portable SD card.  The chosen tree URI is stored in
     * SharedPreferences and reused for all subsequent SD card writes.
     */
    @PluginMethod
    public void requestSdCardAccess(PluginCall call) {
        savedSafCall = call;
        call.setKeepAlive(true);
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION  |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        getActivity().startActivityForResult(intent, SAF_REQUEST_CODE);
    }

    /** Returns the stored SAF tree URI string, or null if not yet granted. */
    @PluginMethod
    public void getSdCardTreeUri(PluginCall call) {
        String uri = getContext()
                       .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                       .getString(PREF_SAF_URI, null);
        JSObject result = new JSObject();
        result.put("treeUri", uri != null ? uri : "");
        call.resolve(result);
    }

    // ─── Batch write consent (Android 11+) ────────────────────────────────────

    /**
     * Asks the user ONCE for write access to a whole batch of MediaStore audio
     * URIs via MediaStore.createWriteRequest, instead of one system dialog per
     * file from the RecoverableSecurityException path in writeFileTags.
     * Resolves { granted: true|false }. On Android < 11 (no batch API) it
     * resolves granted=true and the legacy per-file flow handles consent.
     */
    @PluginMethod
    public void requestWriteAccess(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
            return;
        }
        JSArray arr = call.getArray("uris");
        if (arr == null || arr.length() == 0) { call.reject("No uris"); return; }
        List<Uri> uris = new ArrayList<>();
        try {
            for (int i = 0; i < arr.length(); i++) {
                String u = arr.getString(i);
                if (u != null && !u.isEmpty()) uris.add(Uri.parse(u));
            }
        } catch (Exception e) {
            call.reject("Bad uris: " + e.getMessage());
            return;
        }
        if (uris.isEmpty()) { call.reject("No uris"); return; }
        try {
            PendingIntent pi = MediaStore.createWriteRequest(getContext().getContentResolver(), uris);
            if (savedWriteAccessCall != null) {
                savedWriteAccessCall.setKeepAlive(false);
                savedWriteAccessCall.reject("Superseded by a newer request");
            }
            savedWriteAccessCall = call;
            call.setKeepAlive(true);
            getActivity().startIntentSenderForResult(
                pi.getIntentSender(), WRITE_ACCESS_REQUEST_CODE, null, 0, 0, 0, null);
        } catch (Exception e) {
            call.reject("createWriteRequest: " + e.getMessage());
        }
    }

    // ─── Haptic vibration ─────────────────────────────────────────────────────

    @PluginMethod
    public void vibrate(PluginCall call) {
        int duration = call.getInt("duration", 50);
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                android.os.VibratorManager vm = (android.os.VibratorManager)
                    getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    android.os.Vibrator v = vm.getDefaultVibrator();
                    v.vibrate(android.os.VibrationEffect.createOneShot(duration, 255));
                }
            } else if (Build.VERSION.SDK_INT >= 26) {
                android.os.Vibrator v = (android.os.Vibrator)
                    getContext().getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.vibrate(android.os.VibrationEffect.createOneShot(duration, 255));
            } else {
                android.os.Vibrator v = (android.os.Vibrator)
                    getContext().getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.vibrate(duration);
            }
            call.resolve();
        } catch (Exception e) {
            call.resolve(); // vibration is best-effort
        }
    }

    // ─── Tag writing ──────────────────────────────────────────────────────────

    @PluginMethod
    public void writeFileTags(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        if (uriStr == null || uriStr.isEmpty()) { call.reject("No contentUri"); return; }
        Uri uri = Uri.parse(uriStr);

        // Android < 10: need legacy WRITE_EXTERNAL_STORAGE
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    && getPermissionState("writeStorage") != PermissionState.GRANTED) {
                requestPermissionForAlias("writeStorage", call, "writeStoragePermissionCallback");
                return;
            }
            try {
                doWriteFileTags(call, uri);
            } catch (Exception e) {
                call.reject("writeFileTags: " + e.getMessage());
            }
            return;
        }

        // Android 10+: try directly; catch RecoverableSecurityException for internal storage
        call.setKeepAlive(true);
        try {
            doWriteFileTags(call, uri);
        } catch (android.app.RecoverableSecurityException rse) {
            if (savedWriteCall != null) {
                savedWriteCall.setKeepAlive(false);
                savedWriteCall.reject("Cancelled by concurrent write");
            }
            savedWriteCall = call;
            pendingWriteUri = uri;
            try {
                getActivity().startIntentSenderForResult(
                    rse.getUserAction().getActionIntent().getIntentSender(),
                    WRITE_REQUEST_CODE, null, 0, 0, 0, null);
            } catch (Exception e) {
                call.setKeepAlive(false);
                call.reject("Could not launch permission dialog: " + e.getMessage());
            }
        } catch (Exception e) {
            call.setKeepAlive(false);
            call.reject("writeFileTags: " + e.getMessage());
        }
    }

    @PermissionCallback
    private void writeStoragePermissionCallback(PluginCall call) {
        if (getPermissionState("writeStorage") != PermissionState.GRANTED) {
            call.reject("Write permission denied");
            return;
        }
        String uriStr = call.getString("contentUri", "");
        if (uriStr == null || uriStr.isEmpty()) { call.reject("No contentUri"); return; }
        try {
            doWriteFileTags(call, Uri.parse(uriStr));
        } catch (Exception e) {
            call.reject("writeFileTags: " + e.getMessage());
        }
    }

    // ─── Share audio files ─────────────────────────────────────────────────────

    /**
     * Opens the Android share sheet for one or more audio files by content URI.
     * Quick Share, Bluetooth, and any installed app that handles audio/* appear in the sheet.
     */
    @PluginMethod
    public void shareFiles(PluginCall call) {
        JSArray urisArr = call.getArray("uris");
        String chooserTitle = call.getString("title", "Share Music");
        if (urisArr == null || urisArr.length() == 0) { call.reject("No uris"); return; }
        ArrayList<Uri> uris = new ArrayList<>();
        try {
            for (int i = 0; i < urisArr.length(); i++) {
                String u = urisArr.getString(i);
                if (u != null && !u.isEmpty()) uris.add(Uri.parse(u));
            }
        } catch (Exception e) { call.reject("Bad uris: " + e.getMessage()); return; }
        if (uris.isEmpty()) { call.reject("No uris"); return; }

        Intent shareIntent;
        if (uris.size() == 1) {
            shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType("audio/*");
            shareIntent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else {
            shareIntent = new Intent(Intent.ACTION_SEND_MULTIPLE);
            shareIntent.setType("audio/*");
            shareIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        }
        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            getActivity().startActivity(Intent.createChooser(shareIntent, chooserTitle));
            call.resolve();
        } catch (Exception e) {
            call.reject("Share failed: " + e.getMessage());
        }
    }

    // ─── QR code generation ────────────────────────────────────────────────────

    /**
     * Generates a QR code for the given text and returns it as a base64 PNG data URL.
     * Works fully offline — uses ZXing, no network required.
     */
    @PluginMethod
    public void generateQrCode(PluginCall call) {
        String text = call.getString("text", "");
        int size = call.getInt("size", 300);
        if (text == null || text.isEmpty()) { call.reject("No text"); return; }
        try {
            QRCodeWriter writer = new QRCodeWriter();
            BitMatrix matrix = writer.encode(text, BarcodeFormat.QR_CODE, size, size);
            Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            for (int x = 0; x < size; x++) {
                for (int y = 0; y < size; y++) {
                    bmp.setPixel(x, y, matrix.get(x, y) ? Color.BLACK : Color.WHITE);
                }
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 100, baos);
            bmp.recycle();
            JSObject r = new JSObject();
            r.put("data", "data:image/png;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("QR generation failed: " + e.getMessage());
        }
    }

    // ─── Local WiFi file-share server ─────────────────────────────────────────
    /**
     * Starts a temporary HTTP server on the local WiFi so another device on the same
     * network can download the song(s) by scanning a QR code.
     *
     * Accepts: { songs: [{contentUri, fileName}] }
     * Returns: { url: "http://192.168.x.x:PORT/" } or rejects if not on WiFi.
     *
     * Single song  → GET /fileName    → downloads the audio file.
     * Multiple songs → GET /          → HTML download index; each file served at /fileName.
     */
    @PluginMethod
    public void startShareServer(PluginCall call) {
        JSArray arr = call.getArray("songs");
        if (arr == null || arr.length() == 0) { call.reject("No songs"); return; }

        // Build list of {uri, name} pairs
        final List<Uri>    uris  = new ArrayList<>();
        final List<String> names = new ArrayList<>();
        try {
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject obj = arr.getJSONObject(i);
                uris.add(Uri.parse(obj.getString("contentUri")));
                names.add(sanitizeName(obj.getString("fileName")));
            }
        } catch (Exception e) { call.reject("Bad songs array: " + e.getMessage()); return; }

        String ip = getLocalIpAddress();
        if (ip == null) { call.reject("Not connected to WiFi"); return; }

        stopFileServerInternal();

        try {
            fileServer = new ServerSocket(0);
            int port = fileServer.getLocalPort();
            fileServerActive = true;

            final boolean single = uris.size() == 1;

            Thread t = new Thread(() -> {
                ServerSocket srv = fileServer; // local copy — avoids NPE if stopFileServerInternal races
                if (srv == null) return;
                try {
                    srv.setSoTimeout(600000); // 10-min window
                    while (fileServerActive && !srv.isClosed()) {
                        try {
                            Socket client = srv.accept();
                            serveClient(client, uris, names, single);
                        } catch (SocketTimeoutException ignored) {
                            break;
                        } catch (Exception e) {
                            if (!fileServerActive || srv.isClosed()) break;
                        }
                    }
                } catch (Exception ignored) {
                } finally { stopFileServerInternal(); }
            });
            t.setDaemon(true);
            t.start();

            String rootUrl = "http://" + ip + ":" + port + "/" + (single ? Uri.encode(names.get(0)) : "");
            JSObject r = new JSObject();
            r.put("url", rootUrl);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Server start failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stopShareServer(PluginCall call) {
        stopFileServerInternal();
        if (call != null) call.resolve();
    }

    private void stopFileServerInternal() {
        fileServerActive = false;
        if (fileServer != null) {
            try { fileServer.close(); } catch (Exception ignored) {}
            fileServer = null;
        }
    }

    private void serveClient(Socket client, List<Uri> uris, List<String> names, boolean single) {
        try {
            client.setSoTimeout(30000);
            BufferedInputStream req = new BufferedInputStream(client.getInputStream());
            // Read the request line (first line only)
            StringBuilder requestLine = new StringBuilder();
            int b;
            while ((b = req.read()) != -1 && b != '\r' && b != '\n') requestLine.append((char) b);
            // Drain remaining headers
            int prev = -1;
            while ((b = req.read()) != -1) {
                if (prev == '\n' && b == '\r') { req.read(); break; } // \n\r\n → end of headers
                prev = b;
            }

            String path = "";
            String[] parts = requestLine.toString().split(" ");
            if (parts.length >= 2) path = parts[1].replaceFirst("^/", "");
            path = java.net.URLDecoder.decode(path, "UTF-8");

            OutputStream out = new BufferedOutputStream(client.getOutputStream(), 65536);
            ContentResolver cr = getContext().getContentResolver();

            if (single || !path.isEmpty()) {
                // Serve specific file
                int idx = names.indexOf(path);
                Uri uri = idx >= 0 ? uris.get(idx) : (single ? uris.get(0) : null);
                String name = idx >= 0 ? names.get(idx) : (single ? names.get(0) : null);
                if (uri == null) {
                    out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".getBytes());
                    out.flush(); return;
                }
                long size = getContentLength(cr, uri);
                String headers = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: " + mimeFromName(name) + "\r\n"
                    + (size > 0 ? "Content-Length: " + size + "\r\n" : "")
                    + "Content-Disposition: attachment; filename=\"" + name + "\"\r\n"
                    + "Connection: close\r\n\r\n";
                out.write(headers.getBytes(StandardCharsets.UTF_8));
                InputStream fis = cr.openInputStream(uri);
                if (fis != null) {
                    byte[] buf = new byte[65536];
                    int read;
                    while ((read = fis.read(buf)) != -1) out.write(buf, 0, read);
                    fis.close();
                }
            } else {
                // Serve all songs as a single ZIP download
                String zipHeaders = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: application/zip\r\n"
                    + "Content-Disposition: attachment; filename=\"MyMusic-Album.zip\"\r\n"
                    + "Connection: close\r\n\r\n";
                out.write(zipHeaders.getBytes(StandardCharsets.UTF_8));
                out.flush();
                ZipOutputStream zos = new ZipOutputStream(out);
                byte[] buf = new byte[65536];
                for (int i = 0; i < uris.size(); i++) {
                    try {
                        InputStream fis = cr.openInputStream(uris.get(i));
                        if (fis == null) continue;
                        zos.putNextEntry(new ZipEntry(names.get(i)));
                        try {
                            int read;
                            while ((read = fis.read(buf)) != -1) zos.write(buf, 0, read);
                        } finally {
                            fis.close();
                            zos.closeEntry(); // always close entry so ZIP central directory stays consistent
                        }
                    } catch (Exception e) {
                        Log.w(TAG, "ZIP entry failed: " + e.getMessage());
                    }
                }
                zos.finish();
            }
            out.flush();
        } catch (Exception e) {
            Log.w(TAG, "serveClient: " + e.getMessage());
        } finally {
            try { client.close(); } catch (Exception ignored) {}
        }
    }

    private long getContentLength(ContentResolver cr, Uri uri) {
        try (android.database.Cursor c = cr.query(uri,
                new String[]{MediaStore.Audio.Media.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getLong(0);
        } catch (Exception ignored) {}
        return -1;
    }

    private String sanitizeName(String name) {
        return name.replaceAll("[^a-zA-Z0-9._\\- ]", "_");
    }

    private String getLocalIpAddress() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return null;
            while (ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip != null && (ip.startsWith("192.168.") || ip.startsWith("10.") || isPrivate172(ip)))
                            return ip;
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private boolean isPrivate172(String ip) {
        if (!ip.startsWith("172.")) return false;
        try {
            int second = Integer.parseInt(ip.split("\\.")[1]);
            return second >= 16 && second <= 31;
        } catch (Exception e) { return false; }
    }

    private String mimeFromName(String name) {
        if (name == null) return "audio/mpeg";
        String lower = name.toLowerCase();
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".m4a") || lower.endsWith(".aac")) return "audio/mp4";
        if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return "audio/ogg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".wma")) return "audio/x-ms-wma";
        return "audio/mpeg";
    }

    // ─── Permanent file deletion ───────────────────────────────────────────────

    /**
     * Permanently deletes audio files from the device by their MediaStore content URIs.
     * Android 10+: shows a system confirmation dialog via MediaStore.createDeleteRequest.
     * Android < 10: deletes directly (requires WRITE_EXTERNAL_STORAGE permission).
     * Resolves { deleted: N } or rejects on cancellation / error.
     */
    @PluginMethod
    public void deleteFiles(PluginCall call) {
        JSArray arr = call.getArray("uris");
        if (arr == null || arr.length() == 0) { call.reject("No uris"); return; }
        List<Uri> uris = new ArrayList<>();
        try {
            for (int i = 0; i < arr.length(); i++) {
                String u = arr.getString(i);
                if (u != null && !u.isEmpty()) uris.add(Uri.parse(u));
            }
        } catch (Exception e) {
            call.reject("Bad uris: " + e.getMessage());
            return;
        }
        if (uris.isEmpty()) { call.reject("No uris"); return; }

        ContentResolver cr = getContext().getContentResolver();

        // createDeleteRequest is API 30, not 29 — guarding on Q called a method that
        // does not exist on Android 10 and threw NoSuchMethodError, which is an Error
        // and so slipped past the catch below.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Android 11+: one system confirmation dialog deletes the whole batch
            try {
                PendingIntent pi = MediaStore.createDeleteRequest(cr, uris);
                if (savedDeleteCall != null) {
                    savedDeleteCall.setKeepAlive(false);
                    savedDeleteCall.reject("Superseded by newer delete");
                }
                savedDeleteCall = call;
                pendingDeleteUris = uris;
                pendingDeleteNeedsRetry = false; // the system performs the delete itself
                call.setKeepAlive(true);
                getActivity().startIntentSenderForResult(
                    pi.getIntentSender(), DELETE_REQUEST_CODE, null, 0, 0, 0, null);
            } catch (Exception e) {
                call.reject("createDeleteRequest: " + e.getMessage());
            }
            return;
        }

        if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q) {
            deleteWithConsentQ(call, cr, uris);
            return;
        }

        // Android 9 and below: WRITE_EXTERNAL_STORAGE covers it
        List<String> done = new ArrayList<>();
        for (Uri uri : uris) {
            try { if (cr.delete(uri, null, null) > 0) done.add(uri.toString()); } catch (Exception ignored) {}
        }
        finishDelete(call, done);
    }

    /**
     * Android 10 delete path, kept in its own method so RecoverableSecurityException
     * (API 29) is never referenced by a method that also runs on older devices.
     *
     * Files owned by another app throw RecoverableSecurityException, which carries a
     * consent dialog. Showing it only grants permission, so the delete is retried in
     * handleOnActivityResult once the user approves.
     */
    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private void deleteWithConsentQ(PluginCall call, ContentResolver cr, List<Uri> uris) {
        List<String> done = new ArrayList<>();
        android.app.RecoverableSecurityException needsConsent = null;
        for (Uri uri : uris) {
            try {
                if (cr.delete(uri, null, null) > 0) done.add(uri.toString());
            } catch (android.app.RecoverableSecurityException rse) {
                if (needsConsent == null) needsConsent = rse;
            } catch (Exception ignored) {}
        }
        if (needsConsent == null) { finishDelete(call, done); return; }
        // Carried across the consent dialog: these are already gone, and the
        // retry below cannot tell a file it deleted a moment ago from one that
        // was never there.
        pendingDeletedUris = done;
        try {
            if (savedDeleteCall != null) {
                savedDeleteCall.setKeepAlive(false);
                savedDeleteCall.reject("Superseded by newer delete");
            }
            savedDeleteCall = call;
            pendingDeleteUris = uris;
            pendingDeleteNeedsRetry = true; // consent alone does not delete anything
            call.setKeepAlive(true);
            getActivity().startIntentSenderForResult(
                needsConsent.getUserAction().getActionIntent().getIntentSender(),
                DELETE_REQUEST_CODE, null, 0, 0, 0, null);
        } catch (Exception e) {
            call.reject("Delete permission request failed: " + e.getMessage());
        }
    }

    /**
     * Report the real count. Claiming success on a failed delete would strand the file
     * on disk while the library forgot about it, and the next scan would bring it
     * straight back as a ghost entry.
     */
    private void finishDelete(PluginCall call, List<String> deletedUris) {
        if (deletedUris == null || deletedUris.isEmpty()) {
            call.reject("Could not delete the file");
            return;
        }
        JSObject r = new JSObject();
        r.put("deleted", deletedUris.size());
        // Which ones, not just how many. A batch where some deletes fail used
        // to come back as a bare count, and the library had no way to tell
        // which songs were actually gone — so it dropped all of them, taking
        // the manual edits of the files still sitting on disk with it.
        JSArray list = new JSArray();
        for (String u : deletedUris) list.put(u);
        r.put("deletedUris", list);
        call.resolve(r);
    }

    /**
     * Whether a MediaStore row is no longer there.
     *
     * Android 11+ hands the whole batch to the system, which reports only that
     * the user confirmed — not which rows it managed to remove. Asking for each
     * one is the only way to be sure. An error answering is treated as "still
     * there": leaving a song in the library costs a stale row until the next
     * scan, while wrongly dropping one destroys the tags the user set on it.
     */
    private boolean mediaRowGone(ContentResolver cr, Uri uri) {
        try (android.database.Cursor c = cr.query(
                uri, new String[]{ MediaStore.Audio.Media._ID }, null, null, null)) {
            return c == null || !c.moveToFirst();
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        super.handleOnActivityResult(requestCode, resultCode, data);

        if (requestCode == SPEECH_REQUEST_CODE) {
            PluginCall call = savedSpeechCall;
            savedSpeechCall = null;
            if (call == null) return;
            call.setKeepAlive(false);
            JSObject r = new JSObject();
            String heard = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                ArrayList<String> said =
                    data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (said != null && !said.isEmpty()) heard = said.get(0);
            }
            // Cancelling, or saying nothing it could make out, is not an
            // error: the page just carries on with the box the way it was.
            r.put("heard", heard != null && !heard.trim().isEmpty());
            r.put("text", heard == null ? "" : heard.trim());
            call.resolve(r);
            return;
        }

        if (requestCode == RINGTONE_PICK_REQUEST_CODE) {
            PluginCall call = savedRingtonePickCall;
            int        type = pendingRingtoneType;
            savedRingtonePickCall = null;
            if (call == null) return;
            call.setKeepAlive(false);
            JSObject r = new JSObject();
            if (resultCode != Activity.RESULT_OK) {
                r.put("picked", false);
                call.resolve(r);
                return;
            }
            try {
                Uri picked = data == null ? null
                    : data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
                // A null URI here is the Silent row, not a failure.
                rememberRingtone(getContext(), type);
                RingtoneManager.setActualDefaultRingtoneUri(getContext(), type, picked);
                forgetRingtoneSet(getContext(), type);
                r.put("picked", true);
                r.put("silent", picked == null);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("pickRingtone: " + e.getMessage());
            }
            return;
        }

        if (requestCode == WRITE_ACCESS_REQUEST_CODE) {
            PluginCall call = savedWriteAccessCall;
            savedWriteAccessCall = null;
            if (call == null) return;
            call.setKeepAlive(false);
            JSObject r = new JSObject();
            r.put("granted", resultCode == Activity.RESULT_OK);
            call.resolve(r);
            return;
        }

        if (requestCode == DELETE_REQUEST_CODE) {
            PluginCall   call    = savedDeleteCall;
            List<Uri>    uris    = pendingDeleteUris;
            boolean      retry   = pendingDeleteNeedsRetry;
            List<String> carried = pendingDeletedUris;
            savedDeleteCall = null;
            pendingDeleteUris = null;
            pendingDeleteNeedsRetry = false;
            pendingDeletedUris = null;
            if (call == null) return;
            call.setKeepAlive(false);
            if (resultCode != Activity.RESULT_OK) { call.reject("Delete cancelled"); return; }

            ContentResolver cr2 = getContext().getContentResolver();
            List<String> done = new ArrayList<>();
            if (retry) {
                // Android 10: consent granted, now actually delete. Anything the
                // first pass managed before it hit the dialog is already gone and
                // would look like a failure here, so it is carried in.
                if (carried != null) done.addAll(carried);
                if (uris != null) {
                    for (Uri uri : uris) {
                        if (done.contains(uri.toString())) continue;
                        try { if (cr2.delete(uri, null, null) > 0) done.add(uri.toString()); }
                        catch (Exception ignored) {}
                    }
                }
            } else {
                // Android 11+: the system did the deleting and tells us only that
                // the user agreed. Ask which rows are actually gone rather than
                // assuming the whole batch went.
                if (uris != null) {
                    for (Uri uri : uris) {
                        if (mediaRowGone(cr2, uri)) done.add(uri.toString());
                    }
                }
            }
            finishDelete(call, done);
            return;
        }

        if (requestCode == SAF_REQUEST_CODE) {
            PluginCall safCall = savedSafCall;
            savedSafCall = null;
            if (safCall == null) return;
            safCall.setKeepAlive(false);

            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                Uri treeUri = data.getData();
                int flags = Intent.FLAG_GRANT_READ_URI_PERMISSION
                          | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
                try {
                    getContext().getContentResolver().takePersistableUriPermission(treeUri, flags);
                } catch (Exception e) {
                    Log.w(TAG, "takePersistableUriPermission: " + e.getMessage());
                }
                getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putString(PREF_SAF_URI, treeUri.toString())
                            .apply();
                JSObject result = new JSObject();
                result.put("success", true);
                result.put("treeUri", treeUri.toString());
                safCall.resolve(result);
            } else {
                safCall.reject("SD card access denied or cancelled");
            }
            return;
        }

        if (requestCode == WRITE_REQUEST_CODE) {
            PluginCall call = savedWriteCall;
            Uri uri = pendingWriteUri;
            savedWriteCall = null;
            pendingWriteUri = null;
            if (call == null) return;
            call.setKeepAlive(false);
            if (resultCode == Activity.RESULT_OK) {
                try {
                    doWriteFileTags(call, uri);
                } catch (Exception e) {
                    call.reject("writeFileTags (post-permission): " + e.getMessage());
                }
            } else {
                call.reject("User denied write permission");
            }
        }
    }

    // ─── Core tag-write logic (jaudiotagger) ──────────────────────────────────

    /**
     * Writes tags to a music file using jaudiotagger.
     * Supports MP3, FLAC, M4A/AAC, OGG, and WAV.
     * Uses SAF for portable SD card files; MediaStore URI for internal storage.
     */
    private void doWriteFileTags(PluginCall call, Uri mediaUri) throws Exception {
        Context ctx = getContext();
        ContentResolver resolver = ctx.getContentResolver();

        String title       = nvl(call.getString("title",       ""));
        String artist      = nvl(call.getString("artist",      ""));
        String album       = nvl(call.getString("album",       ""));
        String year        = nvl(call.getString("year",        ""));
        String genre       = nvl(call.getString("genre",       ""));
        String albumArtist = nvl(call.getString("albumArtist", ""));
        String track       = nvl(call.getString("track",       ""));
        String lyrics      = nvl(call.getString("lyrics",      ""));
        String artBase64   = nvl(call.getString("artBase64",   ""));

        String artMimeType = "image/jpeg";
        byte[] artBytes = null;
        if (!artBase64.isEmpty()) {
            int comma = artBase64.indexOf(',');
            String b64 = comma >= 0 ? artBase64.substring(comma + 1) : artBase64;
            if (artBase64.startsWith("data:") && artBase64.contains(";")) {
                artMimeType = artBase64.substring(5, artBase64.indexOf(';'));
            }
            try { artBytes = Base64.decode(b64, Base64.DEFAULT); } catch (Exception ignored) {}
        }

        // Get real file path (for format detection and SD card check)
        String filePath = getFilePath(mediaUri);
        String ext = "";
        if (!filePath.isEmpty() && filePath.contains(".")) {
            ext = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase();
        }
        if (ext.isEmpty()) {
            // Android 10+: DATA column may be null; fall back to DISPLAY_NAME for extension
            String[] proj2 = { MediaStore.Audio.Media.DISPLAY_NAME };
            try (Cursor dc = getContext().getContentResolver().query(mediaUri, proj2, null, null, null)) {
                if (dc != null && dc.moveToFirst()) {
                    String name = dc.getString(0);
                    if (name != null && name.contains(".")) {
                        ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
                    }
                }
            } catch (Exception ignored) {}
        }
        if (ext.isEmpty()) ext = "mp3"; // last-resort fallback

        boolean isSdCard = isPortableSdCard(filePath);

        // Copy the source file to a temp file so jaudiotagger has a real File to work with.
        // Use a unique name per call to prevent concurrent writes corrupting each other.
        File tempFile = new File(ctx.getCacheDir(), "muzio_tag_edit_" + java.util.UUID.randomUUID() + "." + ext);
        try {
            // --- Phase 1: Read source → temp file ---
            try (InputStream is = resolver.openInputStream(mediaUri);
                 FileOutputStream fos = new FileOutputStream(tempFile)) {
                if (is == null) throw new Exception("Cannot open source: " + mediaUri);
                pipe(is, fos);
            }

            // --- Phase 2: Modify tags with jaudiotagger ---
            AudioFile audioFile = AudioFileIO.read(tempFile);
            Tag tag = audioFile.getTagOrCreateAndSetDefault();

            if (!title.isEmpty())       tag.setField(FieldKey.TITLE,        title);
            if (!artist.isEmpty())      tag.setField(FieldKey.ARTIST,       artist);
            if (!album.isEmpty())       tag.setField(FieldKey.ALBUM,        album);
            if (!year.isEmpty())        tag.setField(FieldKey.YEAR,         year);
            if (!genre.isEmpty())       tag.setField(FieldKey.GENRE,        genre);
            if (!albumArtist.isEmpty()) tag.setField(FieldKey.ALBUM_ARTIST, albumArtist);
            if (!track.isEmpty())       tag.setField(FieldKey.TRACK,        track);
            if (!lyrics.isEmpty())      tag.setField(FieldKey.LYRICS,       lyrics);

            if (artBytes != null && artBytes.length > 0) {
                Artwork artwork = ArtworkFactory.getNew();
                artwork.setBinaryData(artBytes);
                artwork.setMimeType(artMimeType);
                artwork.setPictureType(3); // front cover
                tag.deleteArtworkField();
                tag.setField(artwork);
            }

            AudioFileIO.write(audioFile); // modifies tempFile in-place

            // --- Phase 3: Write modified temp file back to target ---
            if (isSdCard) {
                writeTempToSdCard(ctx, tempFile, filePath);
            } else {
                // Internal storage: write via MediaStore URI (may throw RecoverableSecurityException)
                // "rwt" = read-write-truncate: opens for writing and truncates to 0 first
                try (FileInputStream fis = new FileInputStream(tempFile);
                     ParcelFileDescriptor pfd = resolver.openFileDescriptor(mediaUri, "rwt")) {
                    if (pfd == null) throw new Exception("Cannot open output descriptor");
                    try (FileOutputStream fos = new FileOutputStream(pfd.getFileDescriptor())) {
                        pipe(fis, fos);
                        fos.getFD().sync();
                    }
                }
            }

            // --- Phase 4: Update MediaStore metadata cache ---
            updateMediaStore(resolver, mediaUri, title, artist, album, year, genre, albumArtist, track);

            // --- Phase 5: Trigger media scanner so all apps see changes ---
            resolver.notifyChange(mediaUri, null);
            if (!filePath.isEmpty()) {
                MediaScannerConnection.scanFile(ctx, new String[]{filePath}, null, null);
            }

            JSObject result = new JSObject();
            result.put("success",     true);
            result.put("fileWritten", true);
            call.setKeepAlive(false);
            call.resolve(result);

        } finally {
            if (tempFile.exists()) tempFile.delete();
        }
    }

    /** Write temp file to SD card using the persisted SAF tree URI. */
    private void writeTempToSdCard(Context ctx, File tempFile, String filePath) throws Exception {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String treeUriStr = prefs.getString(PREF_SAF_URI, null);
        if (treeUriStr == null) {
            throw new Exception("SD_CARD_ACCESS_REQUIRED");
        }
        Uri treeUri = Uri.parse(treeUriStr);

        // Build document URI from file path
        // filePath = "/storage/XXXX-XXXX/Music/Artist/song.mp3"
        // docId    = "XXXX-XXXX:Music/Artist/song.mp3"
        String[] parts = filePath.split("/", 4);
        if (parts.length < 4) throw new Exception("Cannot parse SD card path: " + filePath);
        String volumeId    = parts[2];
        String relativePath = parts[3];
        String docId = volumeId + ":" + relativePath;

        Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);

        ContentResolver resolver = ctx.getContentResolver();
        try (FileInputStream fis = new FileInputStream(tempFile);
             OutputStream os = resolver.openOutputStream(docUri, "wt")) {
            if (os == null) throw new Exception("Cannot open SAF output stream for: " + filePath);
            pipe(fis, os);
        }
    }

    /** Update MediaStore's cached metadata columns. */
    private void updateMediaStore(ContentResolver resolver, Uri mediaUri,
            String title, String artist, String album, String year,
            String genre, String albumArtist, String track) {
        ContentValues cv = new ContentValues();
        if (!title.isEmpty())  cv.put(MediaStore.Audio.Media.TITLE,  title);
        if (!artist.isEmpty()) cv.put(MediaStore.Audio.Media.ARTIST, artist);
        if (!album.isEmpty())  cv.put(MediaStore.Audio.Media.ALBUM,  album);
        if (!year.isEmpty()) {
            try { cv.put(MediaStore.Audio.Media.YEAR, Integer.parseInt(year)); }
            catch (NumberFormatException ignored) {}
        }
        if (!track.isEmpty()) {
            try { cv.put(MediaStore.Audio.Media.TRACK, Integer.parseInt(track)); }
            catch (NumberFormatException ignored) {}
        }
        if (Build.VERSION.SDK_INT >= 30) {
            if (!genre.isEmpty())       cv.put("genre",        genre);
            if (!albumArtist.isEmpty()) cv.put("album_artist", albumArtist);
        }
        if (cv.size() > 0) {
            try { resolver.update(mediaUri, cv, null, null); } catch (Exception ignored) {}
        }
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    /** Returns the real file path for a MediaStore content URI. */
    private String getFilePath(Uri mediaUri) {
        String[] proj = { MediaStore.Audio.Media.DATA };
        try (Cursor c = getContext().getContentResolver().query(mediaUri, proj, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String path = c.getString(0);
                return path != null ? path : "";
            }
        } catch (Exception ignored) {}
        return "";
    }

    /**
     * Returns true when the file lives on portable SD card storage.
     * Internal storage paths start with /storage/emulated/; SD card paths don't.
     */
    private boolean isPortableSdCard(String filePath) {
        return filePath != null
            && filePath.startsWith("/storage/")
            && !filePath.startsWith("/storage/emulated/");
    }

    /** Copies all bytes from in to out. */
    private void pipe(java.io.InputStream in, java.io.OutputStream out) throws Exception {
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
    }

    private String nvl(String s) { return s == null ? "" : s; }

    // ─── Media notification — delegated to PlaybackService ──────────────

    /**
     * Ensures the local broadcast receiver is registered so that button presses
     * from the notification (and hardware buttons routed via MediaSession.Callback)
     * are forwarded to the WebView as 'muzioMediaAction' JS events.
     * Registered on the Application context so it survives Activity rotation/pause.
     */
    private void ensureReceiver() {
        if (receiverRegistered) return;
        notifReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                String action = intent.getAction();
                if (action == null) return;
                final String ev;
                final long seekMs;
                if      (ACTION_PREV.equals(action))       { ev = "prev";      seekMs = -1; }
                else if (ACTION_PLAY_PAUSE.equals(action)) { ev = "playPause"; seekMs = -1; }
                else if (ACTION_NEXT.equals(action))       { ev = "next";      seekMs = -1; }
                else if (ACTION_CLOSE.equals(action)) {
                    stopService();
                    ev = "close"; seekMs = -1;
                } else if (ACTION_SEEK.equals(action)) {
                    ev = "seekTo";
                    seekMs = intent.getLongExtra(PlaybackService.EXTRA_SEEK_MS, 0L);
                } else if (ACTION_VOICE_SEARCH.equals(action)) {
                    // A spoken request that reached the playing session. The
                    // words are already parked; this only says to go and get
                    // them, through the same door a cold start uses.
                    if (getBridge() == null || getBridge().getWebView() == null) return;
                    getBridge().getActivity().runOnUiThread(new Runnable() {
                        @Override public void run() {
                            if (getBridge() == null || getBridge().getWebView() == null) return;
                            getBridge().getWebView().evaluateJavascript(
                                "document.dispatchEvent(new Event('mymusicVoiceSearch'));", null);
                        }
                    });
                    return;
                } else if (ACTION_RESUME.equals(action)) { ev = "resume"; seekMs = -1; }
                else if (ACTION_NOISY_PAUSE.equals(action)) { ev = "noisyPause"; seekMs = -1; }
                else return;
                if (getBridge() == null || getBridge().getWebView() == null) return;
                getBridge().getActivity().runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (getBridge() == null || getBridge().getWebView() == null) return;
                        String js = seekMs >= 0
                            ? "document.dispatchEvent(new CustomEvent('muzioMediaAction'," +
                              "{detail:{action:'seekTo',positionMs:" + seekMs + "}}));"
                            : "document.dispatchEvent(new CustomEvent('muzioMediaAction'," +
                              "{detail:{action:'" + ev + "'}}));";
                        getBridge().getWebView().evaluateJavascript(js, null);
                    }
                });
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_PREV);
        filter.addAction(ACTION_PLAY_PAUSE);
        filter.addAction(ACTION_NEXT);
        filter.addAction(ACTION_CLOSE);
        filter.addAction(ACTION_SEEK);
        filter.addAction(ACTION_VOICE_SEARCH);
        filter.addAction(ACTION_RESUME);
        filter.addAction(ACTION_NOISY_PAUSE);
        // Use Application context — receiver must outlive Activity (service stays alive)
        Context appCtx = getContext().getApplicationContext();
        if (Build.VERSION.SDK_INT >= 33) {
            appCtx.registerReceiver(notifReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            appCtx.registerReceiver(notifReceiver, filter);
        }
        receiverRegistered = true;
    }

    // ─── Why won't this play? ────────────────────────────────────────────────

    /**
     * What a file actually is, for a song the player has refused.
     *
     * The WebView reports one error code for everything it could not start, and
     * the app was turning that into "format not supported" — which is actively
     * misleading when the file is an .mp3, a format it plays thousands of. The
     * real answer is one of several very different things: the file is gone,
     * the file cannot be read, or the file is not audio at all despite its name
     * (a failed download often saves the error page under the name you asked
     * for). Guessing between those from a single error code is not possible.
     *
     * So look. Read-only, and nothing here touches playback.
     */
    @PluginMethod
    public void inspectAudioFile(final PluginCall call) {
        final String uriStr = String.valueOf(call.getString("contentUri", ""));
        final String rawPath = String.valueOf(call.getString("path", ""));
        call.setKeepAlive(true);

        new Thread(new Runnable() {
            @Override
            public void run() {
                JSObject r = new JSObject();
                Context ctx = getContext();

                // The file itself, if we can see it by path at all.
                // pathChecked says whether this check means anything. With no
                // path there is nothing to look at, and under scoped storage a
                // path we do have is often unreadable even though the file is
                // perfectly fine — so pathExists false on its own is not
                // evidence that a file is gone, and must not be read as such.
                try {
                    String p = rawPath.replace("file://", "");
                    if (!p.isEmpty()) {
                        File f = new File(p);
                        boolean exists = f.exists();
                        r.put("pathChecked",  true);
                        r.put("pathExists",   exists);
                        r.put("pathReadable", f.canRead());
                        r.put("pathSize",     exists ? f.length() : -1L);
                    } else {
                        r.put("pathChecked", false);
                        r.put("pathExists", false);
                        r.put("pathReadable", false);
                        r.put("pathSize", -1L);
                    }
                } catch (Exception e) {
                    r.put("pathChecked", false);
                    r.put("pathError", String.valueOf(e.getMessage()));
                }

                // Whether the content URI opens, and what the first bytes say it is.
                byte[] head = new byte[16];
                int got = -1;
                try {
                    InputStream is = ctx.getContentResolver().openInputStream(Uri.parse(uriStr));
                    if (is == null) {
                        r.put("opens", false);
                        r.put("openError", "MediaStore returned nothing for this song");
                    } else {
                        r.put("opens", true);
                        try { got = is.read(head); } finally { is.close(); }
                    }
                } catch (Exception e) {
                    // The class is the part worth keeping. Only a
                    // FileNotFoundException actually means the file behind the
                    // MediaStore row is gone; a SecurityException or an I/O
                    // error means something else entirely, and the message
                    // text alone cannot be told apart reliably.
                    r.put("opens", false);
                    r.put("openErrorType", e.getClass().getSimpleName());
                    r.put("openError", String.valueOf(e.getMessage()));
                }
                r.put("headBytes", got);
                r.put("signature", got > 0 ? signatureOf(head, got) : "");

                // What Android's own extractor makes of it — the thing every
                // other music player on the phone relies on.
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                try {
                    mmr.setDataSource(ctx, Uri.parse(uriStr));
                    r.put("androidMime",     String.valueOf(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE)));
                    r.put("androidDuration", String.valueOf(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)));
                    r.put("androidHasAudio", String.valueOf(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)));
                } catch (Exception e) {
                    r.put("androidError", String.valueOf(e.getMessage()));
                } finally {
                    try { mmr.release(); } catch (Exception ignored) {}
                }

                call.setKeepAlive(false);
                call.resolve(r);
            }
        }).start();
    }

    /**
     * Check a batch of songs and report which ones cannot be played by anything.
     *
     * A library filled from downloaders collects corpses: files the download
     * never wrote a byte into, files cut off half way, and error pages saved
     * under the name that was asked for. They sit in the library looking like
     * songs waiting to be tagged, which is worse than useless.
     *
     * Deliberately cautious, because the caller offers to delete what this
     * returns. A file is only condemned on proof:
     *
     *   - nothing opens it, or it has no bytes
     *   - it starts with HTML, JSON or a shell script, which no audio file does
     *   - nothing anywhere has ever worked out a duration for it, including
     *     Android's own extractor
     *
     * A signature this does not recognise is NOT proof. Plenty of real
     * containers are missing from the list, so an unknown one is handed to the
     * extractor to decide rather than condemned on the spot.
     */
    @PluginMethod
    public void findDeadFiles(final PluginCall call) {
        final JSArray items = call.getArray("items");
        if (items == null) { call.reject("findDeadFiles: nothing to check"); return; }
        call.setKeepAlive(true);

        new Thread(new Runnable() {
            @Override
            public void run() {
                JSArray dead = new JSArray();
                Context ctx = getContext();
                for (int i = 0; i < items.length(); i++) {
                    String id, uri, path;
                    long knownDur;
                    try {
                        JSONObject o = items.getJSONObject(i);
                        id       = o.optString("id", "");
                        uri      = o.optString("uri", "");
                        path     = o.optString("path", "").replace("file://", "");
                        knownDur = o.optLong("dur", -1);
                    } catch (Exception e) { continue; }

                    String reason = deadReason(ctx, uri, path, knownDur);
                    if (reason != null) {
                        JSObject row = new JSObject();
                        row.put("id", id);
                        row.put("reason", reason);
                        dead.put(row);
                    }
                }
                JSObject res = new JSObject();
                res.put("dead", dead);
                call.setKeepAlive(false);
                call.resolve(res);
            }
        }).start();
    }

    /** Why a file is unplayable, or null when there is no reason to think it is. */
    private static String deadReason(Context ctx, String uri, String path, long knownDur) {
        if (!path.isEmpty()) {
            try {
                File f = new File(path);
                if (f.exists() && f.length() == 0) return "empty";
            } catch (Exception ignored) {}
        }

        byte[] head = new byte[16];
        int got;
        try {
            InputStream is = ctx.getContentResolver().openInputStream(Uri.parse(uri));
            if (is == null) return "missing";
            try { got = is.read(head); } finally { is.close(); }
        } catch (java.io.FileNotFoundException e) {
            // The row outlived the file. This one is genuinely dead.
            return "missing";
        } catch (Exception e) {
            // Anything else — a SecurityException, an unmounted card, a passing
            // I/O error — says nothing about whether the file is there, and the
            // sweep offers to delete whatever it condemns. Deleting takes the
            // song's saved tag edits with it, so a file that merely would not
            // open this once must not be called dead.
            return null;
        }
        if (got <= 0) return "empty";

        // Only the certain signatures condemn a file here. "unrecognised" falls
        // through to the extractor below.
        if (signatureOf(head, got).contains("not audio")) return "notaudio";

        // Something already read a length out of it, so it is real audio.
        if (knownDur > 0) return null;

        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        try {
            mmr.setDataSource(ctx, Uri.parse(uri));
            long ms = 0;
            try {
                ms = Long.parseLong(String.valueOf(
                        mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)));
            } catch (Exception ignored) {}
            if (ms <= 0) return "damaged";
        } catch (Exception e) {
            return "damaged";
        } finally {
            try { mmr.release(); } catch (Exception ignored) {}
        }
        return null;
    }

    /** What the first bytes of a file say it really is, whatever it is named. */
    private static String signatureOf(byte[] b, int n) {
        if (n >= 3 && b[0] == 'I' && b[1] == 'D' && b[2] == '3')                       return "MP3";
        if (n >= 2 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xE0) == 0xE0)                  return "MP3";
        if (n >= 4 && b[0] == 'f' && b[1] == 'L' && b[2] == 'a' && b[3] == 'C')        return "FLAC";
        if (n >= 4 && b[0] == 'O' && b[1] == 'g' && b[2] == 'g' && b[3] == 'S')        return "OGG/Opus";
        if (n >= 4 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F')        return "WAV";
        if (n >= 8 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p')        return "MP4/M4A";
        if (n >= 4 && (b[0] & 0xFF) == 0x30 && (b[1] & 0xFF) == 0x26
                   && (b[2] & 0xFF) == 0xB2 && (b[3] & 0xFF) == 0x75)                  return "WMA";
        if (n >= 4 && b[0] == 'M' && b[1] == 'A' && b[2] == 'C' && b[3] == ' ')        return "APE";
        if (n >= 4 && b[0] == 'F' && b[1] == 'O' && b[2] == 'R' && b[3] == 'M')        return "AIFF";
        if (n >= 4 && (b[0] & 0xFF) == 0x1A && (b[1] & 0xFF) == 0x45
                   && (b[2] & 0xFF) == 0xDF && (b[3] & 0xFF) == 0xA3)                  return "WebM/Matroska";
        if (n >= 4 && b[0] == 'M' && b[1] == 'T' && b[2] == 'h' && b[3] == 'd')        return "MIDI";
        if (n >= 4 && b[0] == 'D' && b[1] == 'S' && b[2] == 'D' && b[3] == ' ')        return "DSD";
        if (n >= 4 && b[0] == 'w' && b[1] == 'v' && b[2] == 'p' && b[3] == 'k')        return "WavPack";
        if (n >= 4 && b[0] == 'M' && b[1] == 'P' && b[2] == 'C' && b[3] == 'K')        return "Musepack";
        if (n >= 4 && b[0] == 'T' && b[1] == 'T' && b[2] == 'A' && b[3] == '1')        return "TTA";
        if (n >= 4 && b[0] == '.' && b[1] == 's' && b[2] == 'n' && b[3] == 'd')        return "AU";
        if (n >= 5 && b[0] == '#' && b[1] == '!' && b[2] == 'A' && b[3] == 'M' && b[4] == 'R')
                                                                                       return "AMR voice recording";
        // Must come after AMR: an AMR file starts "#!AMR", which is also how a
        // shell script starts, and a voice message is not a script.
        if (n >= 4 && b[0] == '#' && b[1] == '!' )                                     return "a script, not audio";
        String s = new String(b, 0, Math.min(n, 12)).trim().toLowerCase();
        if (s.startsWith("<!do") || s.startsWith("<htm") || s.startsWith("<?xm")
                || s.startsWith("<bod"))                                               return "a web page, not audio";
        if (s.startsWith("{") || s.startsWith("["))                                    return "text, not audio";
        return "unrecognised";
    }

    // ─── Ringtone / notification / alarm ─────────────────────────────────────

    /**
     * Make a song the phone's default ringtone, notification sound or alarm.
     *
     * Changing any of those writes to Settings.System, which Android guards with
     * WRITE_SETTINGS — a special permission that no runtime prompt can grant.
     * The user has to turn it on in a system screen, so a missing grant comes
     * back as its own result rather than an error: the caller explains what the
     * screen is for before sending anyone to it.
     */
    /**
     * Write a trimmed clip as its own file and make it the ringtone,
     * notification sound or alarm.
     *
     * Unlike setAsRingtone, which points Settings at the user's own song, this
     * creates a new file — and that difference is what makes it safe to set
     * MediaStore's IS_RINGTONE / IS_NOTIFICATION / IS_ALARM flag here. The
     * library scan excludes those three flags, so flagging the song itself
     * would delete it from My Music on the next scan. A clip is not the song,
     * so it can carry the flag, which is what puts it in Android's own picker
     * under a name rather than as an anonymous URI.
     *
     * The bytes arrive as base64 WAV. Cutting the audio is done in the page,
     * where the file is already decoded to draw the waveform being dragged
     * over; doing it again here would mean decoding it twice.
     */
    @PluginMethod
    public void saveRingtoneClip(PluginCall call) {
        String b64  = call.getString("data", "");
        String name = call.getString("name", "Clip");
        String kind = String.valueOf(call.getString("type", "ringtone")).toLowerCase();

        if (b64 == null || b64.isEmpty()) {
            call.reject("saveRingtoneClip: no audio");
            return;
        }

        int    type;
        String dir;
        String flag;
        if ("notification".equals(kind)) {
            type = RingtoneManager.TYPE_NOTIFICATION;
            dir  = Environment.DIRECTORY_NOTIFICATIONS;
            flag = MediaStore.Audio.Media.IS_NOTIFICATION;
        } else if ("alarm".equals(kind)) {
            type = RingtoneManager.TYPE_ALARM;
            dir  = Environment.DIRECTORY_ALARMS;
            flag = MediaStore.Audio.Media.IS_ALARM;
        } else {
            type = RingtoneManager.TYPE_RINGTONE;
            dir  = Environment.DIRECTORY_RINGTONES;
            flag = MediaStore.Audio.Media.IS_RINGTONE;
        }

        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) {
            JSObject res = new JSObject();
            res.put("success", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            if (bytes.length == 0) throw new Exception("empty clip");

            // Keep the name recognisable in Android's picker, and keep it a
            // legal file name on every filesystem Android has shipped.
            String safe = name.replaceAll("[^A-Za-z0-9 _-]", "").trim();
            if (safe.isEmpty()) safe = "Clip";
            if (safe.length() > 40) safe = safe.substring(0, 40).trim();
            String fileName = safe + " (My Music).wav";

            ContentResolver resolver = ctx.getContentResolver();
            Uri collection = (Build.VERSION.SDK_INT >= 29)
                ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

            // Trimming the same song twice should replace the clip, not leave
            // a drawerful of near-identical ringtones behind.
            try {
                resolver.delete(collection,
                    MediaStore.MediaColumns.DISPLAY_NAME + "=?",
                    new String[]{ fileName });
            } catch (Exception ignored) {}

            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, "audio/x-wav");
            cv.put(MediaStore.Audio.Media.TITLE, safe);
            cv.put(flag, 1);
            cv.put(MediaStore.Audio.Media.IS_MUSIC, 0);
            if (Build.VERSION.SDK_INT >= 29) {
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, dir);
                // Hidden from other apps until the bytes are actually there,
                // so nothing can read a half-written ringtone.
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
            } else {
                File folder = Environment.getExternalStoragePublicDirectory(dir);
                if (!folder.exists()) folder.mkdirs();
                cv.put(MediaStore.MediaColumns.DATA, new File(folder, fileName).getAbsolutePath());
            }

            Uri item = resolver.insert(collection, cv);
            if (item == null) throw new Exception("could not create the file");

            OutputStream out = resolver.openOutputStream(item);
            if (out == null) throw new Exception("could not write the file");
            try { out.write(bytes); } finally { out.close(); }

            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(item, done, null, null);
            }

            rememberRingtone(ctx, type);
            RingtoneManager.setActualDefaultRingtoneUri(ctx, type, item);
            boolean took = noteRingtoneSet(ctx, type, item, call.getString("sourceUri", ""));

            JSObject res = new JSObject();
            res.put("success", true);
            // setActualDefaultRingtoneUri reports nothing when it declines —
            // it logs and returns. Reading it back is the only way to know,
            // and saying "done" when it is not is worse than saying nothing.
            res.put("verified", took);
            res.put("uri", item.toString());
            res.put("bytes", bytes.length);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("saveRingtoneClip: " + e.getMessage());
        }
    }

    /**
     * Hand over a spoken request, once.
     *
     * The page asks for this when it has finished loading the library, and
     * again whenever the activity nudges it. Taking it clears it, so a
     * request cannot be played twice by two asks arriving together.
     */
    @PluginMethod
    public void getPendingVoiceSearch(PluginCall call) {
        String q = VoiceSearch.take();
        JSObject res = new JSObject();
        res.put("query", q == null ? "" : q);
        res.put("had", q != null);
        call.resolve(res);
    }

    // ─── Putting a ringtone back ────────────────────────────────────────────
    //
    // Setting a ringtone is one tap and is easy to do by accident — the "whole
    // song" button sits next to the trimmer's save. Undoing it was impossible
    // from inside the app, which is the worse half of that trade.
    //
    // There is no public API for "the ringtone this phone shipped with", so
    // the only honest way to offer an undo is to remember what was there
    // before touching it. Written once, on the first change of each kind, so
    // that setting three songs in a row and then asking for it back returns
    // the one that was there at the start rather than the second-to-last
    // thing My Music did.
    private static String prevRingtoneKey(int type) {
        return "prev_ringtone_" + type;
    }

    private static String setUriKey(int type)    { return "set_ringtone_" + type; }
    private static String setSourceKey(int type) { return "set_ringtone_src_" + type; }
    private static String setIdKey(int type)     { return "set_ringtone_id_" + type; }
    private static String setNameKey(int type)   { return "set_ringtone_name_" + type; }

    /**
     * Note what we set and which song it came from, so the menu can show a
     * song as being in use.
     *
     * The clip the trimmer writes is its own file, so the ringtone's URI is
     * never the song's and comparing them would always say no. The source is
     * carried separately for that reason.
     *
     * What gets stored as "the URI we set" is deliberately NOT the URI we
     * handed to Android. It is the one Android reports back afterwards.
     *
     * This is the whole bug that made the in-use mark never appear. Setting a
     * trimmed clip hands over
     *   content://media/external_primary/audio/media/123
     * because that is the volume the clip is inserted into, while
     * setActualDefaultRingtoneUri stores it through maybeAddUserId and the
     * device may hand it back as
     *   content://0@media/external_primary/audio/media/123
     * or as .../external/... — the same sound under three spellings. Comparing
     * the string we sent against the string we get back then always said "not
     * ours", the note was thrown away as stale on the very next read, and the
     * song never showed as in use. Recording Android's own answer compares
     * like with like however this phone chooses to write it down.
     *
     * Returns false when Android did not take the change at all —
     * setActualDefaultRingtoneUri gives no error, it just logs and returns, so
     * a read-back is the only way to know.
     */
    private boolean noteRingtoneSet(Context ctx, int type, Uri set, String sourceUri) {
        String asStored = "";
        long   id       = ringtoneId(set);
        String name     = "";
        boolean took    = false;
        try {
            Uri now = RingtoneManager.getActualDefaultRingtoneUri(ctx, type);
            took = ringtoneSameSound(ctx, set, now, "");
            // Android's spelling wins where it agrees this is the right sound;
            // ours is the fallback when it will not answer.
            asStored = (took && now != null) ? now.toString() : (set == null ? "" : set.toString());
            if (took && now != null && id < 0) id = ringtoneId(now);
            name = displayNameOf(ctx, now != null ? now : set);
        } catch (Exception ignored) {
            asStored = set == null ? "" : set.toString();
        }
        try {
            SharedPreferences.Editor e = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
            e.putString(setUriKey(type), asStored);
            e.putString(setSourceKey(type), sourceUri == null ? "" : sourceUri);
            e.putLong(setIdKey(type), id);
            e.putString(setNameKey(type), name == null ? "" : name);
            e.apply();
        } catch (Exception ignored) {}
        return took;
    }

    private void forgetRingtoneSet(Context ctx, int type) {
        try {
            ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
               .remove(setUriKey(type)).remove(setSourceKey(type))
               .remove(setIdKey(type)).remove(setNameKey(type)).apply();
        } catch (Exception ignored) {}
    }

    /**
     * The row id at the end of a MediaStore URI, or -1 for anything else —
     * a built-in ringtone under content://settings, say.
     */
    private static long ringtoneId(Uri uri) {
        if (uri == null) return -1;
        try {
            String last = uri.getLastPathSegment();
            return last == null ? -1 : Long.parseLong(last);
        } catch (Exception e) { return -1; }
    }

    /**
     * Two URIs can name one sound and still differ character for character:
     * the user can be on the authority ("content://0@media/…") and MediaStore
     * answers to both "external" and "external_primary" for the one volume.
     * Reduce a URI to what actually identifies the row.
     */
    private static String ringtoneKey(Uri uri) {
        if (uri == null) return "";
        String auth = uri.getAuthority();
        if (auth == null) auth = "";
        int at = auth.indexOf('@');
        if (at >= 0) auth = auth.substring(at + 1);
        StringBuilder sb = new StringBuilder(auth);
        java.util.List<String> seg = uri.getPathSegments();
        for (int i = 0; i < seg.size(); i++) {
            String s = seg.get(i);
            if (i == 0 && "media".equals(auth) && "external_primary".equals(s)) s = "external";
            sb.append('/').append(s);
        }
        return sb.toString();
    }

    private String displayNameOf(Context ctx, Uri uri) {
        if (uri == null) return "";
        try (android.database.Cursor c = ctx.getContentResolver().query(
                uri, new String[]{ MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                return n == null ? "" : n;
            }
        } catch (Exception ignored) {}
        return "";
    }

    /**
     * Is `now` the same sound as `set`? Three independent ways of saying yes,
     * because one phone's spelling of a URI is not another's: the MediaStore
     * row id, the reduced URI, and the file name on disk. Any one is enough.
     */
    private boolean ringtoneSameSound(Context ctx, Uri set, Uri now, String knownName) {
        if (set == null || now == null) return false;
        long a = ringtoneId(set), b = ringtoneId(now);
        if (a >= 0 && a == b) return true;
        String ka = ringtoneKey(set), kb = ringtoneKey(now);
        if (!ka.isEmpty() && ka.equals(kb)) return true;
        String want = (knownName == null || knownName.isEmpty())
            ? displayNameOf(ctx, set) : knownName;
        return !want.isEmpty() && want.equals(displayNameOf(ctx, now));
    }

    private void rememberRingtone(Context ctx, int type) {
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String key = prevRingtoneKey(type);
            if (prefs.contains(key)) return;        // the first one is the one worth keeping
            Uri now = RingtoneManager.getActualDefaultRingtoneUri(ctx, type);
            // An empty string is a real answer: silent. Storing it as "" and
            // reading it back restores silence rather than quietly doing
            // nothing, which is what a null here would mean.
            prefs.edit().putString(key, now == null ? "" : now.toString()).apply();
        } catch (Exception ignored) {}
    }

    private static int ringtoneType(String kind) {
        String k = String.valueOf(kind).toLowerCase();
        if ("notification".equals(k)) return RingtoneManager.TYPE_NOTIFICATION;
        if ("alarm".equals(k))        return RingtoneManager.TYPE_ALARM;
        return RingtoneManager.TYPE_RINGTONE;
    }

    /**
     * Which song, if any, is each of the three sounds right now.
     *
     * Only answers for sounds this app set and that are still in place: the
     * URI we set is checked against what Android currently reports, so a
     * ringtone changed in Android's own settings afterwards stops being
     * claimed rather than being reported for ever from a stale note.
     */
    @PluginMethod
    public void getRingtoneStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        int[] types = { RingtoneManager.TYPE_RINGTONE,
                        RingtoneManager.TYPE_NOTIFICATION,
                        RingtoneManager.TYPE_ALARM };
        String[] names = { "ringtone", "notification", "alarm" };
        for (int i = 0; i < types.length; i++) {
            String src = "", state = "none", setStr = "", nowStr = "";
            try {
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                setStr = prefs.getString(setUriKey(types[i]), "");
                if (setStr == null) setStr = "";
                Uri now = RingtoneManager.getActualDefaultRingtoneUri(ctx, types[i]);
                nowStr = now == null ? "" : now.toString();

                if (setStr.isEmpty()) {
                    state = "none";
                } else {
                    Uri  set    = Uri.parse(setStr);
                    long setId  = prefs.getLong(setIdKey(types[i]), -1);
                    String want = prefs.getString(setNameKey(types[i]), "");
                    boolean ours = ringtoneSameSound(ctx, set, now, want);
                    // The row id recorded at set time is the last word: a phone
                    // that rewrites the URI between setting and reading still
                    // points at the same row.
                    if (!ours && setId >= 0 && ringtoneId(now) == setId) ours = true;
                    if (ours) {
                        state = "ours";
                        src   = prefs.getString(setSourceKey(types[i]), "");
                    } else {
                        // Something else holds it now. Say so, and stop
                        // claiming it — but only here, where we positively
                        // identified a different sound.
                        state = "replaced";
                        forgetRingtoneSet(ctx, types[i]);
                    }
                }
            } catch (Exception e) {
                // Could not read the setting at all. "I don't know" is not
                // "no", so the page keeps whatever it already believed
                // instead of wiping the mark on a failed read.
                state = "unreadable";
            }
            res.put(names[i], src);
            res.put(names[i] + "State", state);
            // What the two sides actually hold, so a phone that still gets
            // this wrong can be asked rather than guessed at.
            res.put(names[i] + "Set", setStr);
            res.put(names[i] + "Now", nowStr);
        }
        call.resolve(res);
    }

    /** Silence one of the three outright. */
    @PluginMethod
    public void setRingtoneSilent(PluginCall call) {
        int type = ringtoneType(call.getString("type", "ringtone"));
        Context ctx = getContext();

        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) {
            JSObject res = new JSObject();
            res.put("success", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }
        try {
            rememberRingtone(ctx, type);
            RingtoneManager.setActualDefaultRingtoneUri(ctx, type, null);
            forgetRingtoneSet(ctx, type);
            JSObject res = new JSObject();
            res.put("success", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("setRingtoneSilent: " + e.getMessage());
        }
    }

    /**
     * Put back whatever was set before My Music first changed it. Resolves
     * { restored: false } when there is nothing remembered, so the page can
     * offer the system picker instead of claiming to have done something.
     */
    @PluginMethod
    public void resetRingtone(PluginCall call) {
        int type = ringtoneType(call.getString("type", "ringtone"));
        Context ctx = getContext();

        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) {
            JSObject res = new JSObject();
            res.put("restored", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String key = prevRingtoneKey(type);
            if (!prefs.contains(key)) {
                JSObject res = new JSObject();
                res.put("restored", false);
                call.resolve(res);
                return;
            }
            String prev = prefs.getString(key, "");
            RingtoneManager.setActualDefaultRingtoneUri(
                ctx, type, (prev == null || prev.isEmpty()) ? null : Uri.parse(prev));
            forgetRingtoneSet(ctx, type);
            // Forget it now, so the next thing they set becomes the new
            // "before" rather than this one being handed back for ever.
            prefs.edit().remove(key).apply();

            JSObject res = new JSObject();
            res.put("restored", true);
            res.put("silent", prev == null || prev.isEmpty());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("resetRingtone: " + e.getMessage());
        }
    }

    /** Open Android's own ringtone picker and apply whatever comes back. */
    @PluginMethod
    public void pickRingtone(PluginCall call) {
        int type = ringtoneType(call.getString("type", "ringtone"));
        Context ctx = getContext();

        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) {
            JSObject res = new JSObject();
            res.put("picked", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        try {
            Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, type);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, true);
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI,
                            RingtoneManager.getActualDefaultRingtoneUri(ctx, type));
            savedRingtonePickCall = call;
            pendingRingtoneType   = type;
            call.setKeepAlive(true);
            getActivity().startActivityForResult(intent, RINGTONE_PICK_REQUEST_CODE);
        } catch (Exception e) {
            savedRingtonePickCall = null;
            call.reject("pickRingtone: " + e.getMessage());
        }
    }

    private PluginCall savedSpeechCall;

    /**
     * Ask Android to listen, and hand back what it heard.
     *
     * Android's own recogniser rather than the browser's: the Web Speech API
     * in a WebView depends on which Chrome is installed and silently does
     * nothing where it is not, which is the worst way for a microphone button
     * to fail. This shows the system's listening dialog, the one people
     * already know, and needs no microphone permission of its own because the
     * recogniser app holds it.
     *
     * Resolves with heard:false rather than rejecting when there is no
     * recogniser on the phone, so the page can hide the button instead of
     * showing one that cannot work.
     */
    @PluginMethod
    public void listen(PluginCall call) {
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                            RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT,
                            call.getString("prompt", "Say a song, artist or album"));
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            if (intent.resolveActivity(getContext().getPackageManager()) == null) {
                JSObject r = new JSObject();
                r.put("heard", false);
                r.put("unavailable", true);
                call.resolve(r);
                return;
            }
            savedSpeechCall = call;
            call.setKeepAlive(true);
            getActivity().startActivityForResult(intent, SPEECH_REQUEST_CODE);
        } catch (Exception e) {
            savedSpeechCall = null;
            JSObject r = new JSObject();
            r.put("heard", false);
            r.put("unavailable", true);
            call.resolve(r);
        }
    }

    @PluginMethod
    public void setAsRingtone(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        String kind   = String.valueOf(call.getString("type", "ringtone")).toLowerCase();
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("setAsRingtone: no file");
            return;
        }

        int type;
        if ("notification".equals(kind))  type = RingtoneManager.TYPE_NOTIFICATION;
        else if ("alarm".equals(kind))    type = RingtoneManager.TYPE_ALARM;
        else                              type = RingtoneManager.TYPE_RINGTONE;

        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(ctx)) {
            JSObject res = new JSObject();
            res.put("success", false);
            res.put("needsPermission", true);
            call.resolve(res);
            return;
        }

        try {
            Uri uri = Uri.parse(uriStr);

            // Deliberately NOT setting MediaStore's IS_RINGTONE / IS_NOTIFICATION
            // / IS_ALARM flag on the file.
            //
            // The obvious reason to set it is so the song also shows up in
            // Android's own ringtone picker. The reason not to is that the
            // library scan excludes those three flags — that is how system beeps
            // are kept out of a music library — so flagging a song would delete
            // it from My Music on the next scan. Someone setting their favourite
            // track as their ringtone would watch it disappear.
            //
            // Settings stores the URI, so the ringtone plays either way. It may
            // show under a plain name in Android's settings. That is the whole
            // cost, and it is much the cheaper of the two.
            rememberRingtone(ctx, type);
            RingtoneManager.setActualDefaultRingtoneUri(ctx, type, uri);
            boolean took = noteRingtoneSet(ctx, type, uri, uriStr);

            JSObject res = new JSObject();
            res.put("success", true);
            res.put("verified", took);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("setAsRingtone: " + e.getMessage());
        }
    }

    /** Open the system screen where WRITE_SETTINGS is granted. */
    @PluginMethod
    public void openWriteSettingsScreen(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS,
                                  Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            // Not every device exposes the per-app screen; the general one will do.
            try {
                Intent i2 = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS);
                i2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i2);
            } catch (Exception e2) {
                call.reject("Could not open the permission screen: " + e2.getMessage());
                return;
            }
        }
        call.resolve();
    }

    /**
     * Ask the service to watch for the end of an interruption, or to stop
     * watching. Called when playback is paused by something other than the user
     * and again as soon as the user takes control back.
     */
    @PluginMethod
    public void watchForResume(PluginCall call) {
        if (!PlaybackService.isRunning) { call.resolve(); return; }
        Intent i = new Intent(getContext(), PlaybackService.class);
        i.setAction(PlaybackService.ACTION_WATCH_RESUME);
        i.putExtra("watch", Boolean.TRUE.equals(call.getBoolean("watch", false)));
        try {
            getContext().startService(i);
        } catch (Exception e) {
            Log.w(TAG, "watchForResume: " + e.getMessage());
        }
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33
                && getPermissionState("postNotifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("postNotifications", call, "proactiveNotifPermCallback");
        } else {
            call.resolve();
        }
    }

    @PermissionCallback
    private void proactiveNotifPermCallback(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void updateMediaNotification(PluginCall call) {
        // Android 13+: need POST_NOTIFICATIONS before the service can post
        if (Build.VERSION.SDK_INT >= 33
                && getPermissionState("postNotifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("postNotifications", call, "notifPermissionCallback");
            return;
        }
        ensureReceiver();
        sendToService(call);
        call.resolve();
    }

    /**
     * Refresh only where the track is, without touching the artwork.
     *
     * This runs every couple of seconds while playing, so it deliberately does
     * not go through updateMediaNotification: that one carries base64 artwork
     * and decodes a bitmap, which is far too much work to repeat just to move
     * a progress bar.
     */
    @PluginMethod
    public void updatePlaybackPosition(PluginCall call) {
        if (!PlaybackService.isRunning) { call.resolve(); return; }
        Double posD = call.getDouble("position", 0.0);
        Double durD = call.getDouble("duration", 0.0);
        Double spdD = call.getDouble("speed", 1.0);
        Intent i = new Intent(getContext(), PlaybackService.class);
        i.setAction(PlaybackService.ACTION_POSITION);
        i.putExtra("playing",  Boolean.TRUE.equals(call.getBoolean("playing", false)));
        i.putExtra("position", posD != null ? posD.longValue() : 0L);
        i.putExtra("duration", durD != null ? durD.longValue() : 0L);
        i.putExtra("speed",    spdD != null ? spdD.floatValue() : 1.0f);
        try {
            getContext().startService(i);
        } catch (Exception e) {
            Log.w(TAG, "position update: " + e.getMessage());
        }
        call.resolve();
    }

    @PermissionCallback
    private void notifPermissionCallback(PluginCall call) {
        // Proceed regardless — if denied, the service's startForeground() silently no-ops
        ensureReceiver();
        sendToService(call);
        call.resolve();
    }

    /** Packages the call params into an Intent and starts/updates PlaybackService. */
    private void sendToService(PluginCall call) {
        String  title   = nvl(call.getString("title",   ""));
        String  artist  = nvl(call.getString("artist",  ""));
        String  album   = nvl(call.getString("album",   ""));
        String  art     = nvl(call.getString("art",     ""));
        boolean playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        // JS sends position/duration as milliseconds (integer)
        Double posD = call.getDouble("position", 0.0);
        Double durD = call.getDouble("duration", 0.0);
        long position = posD != null ? posD.longValue() : 0L;
        long duration = durD != null ? durD.longValue() : 0L;

        Intent intent = new Intent(getContext(), PlaybackService.class);
        intent.setAction(PlaybackService.ACTION_UPDATE);
        intent.putExtra("title",    title);
        intent.putExtra("artist",   artist);
        intent.putExtra("album",    album);
        intent.putExtra("art",      art);
        intent.putExtra("playing",  playing);
        intent.putExtra("position", position);
        intent.putExtra("duration", duration);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !PlaybackService.isRunning) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
        } catch (Exception e) {
            Log.e(TAG, "sendToService: " + e.getMessage(), e);
        }
    }

    /**
     * What the Android player is holding, if anything.
     *
     * A page can start onto music that is already going: the media browser
     * service plays a spoken request with the app closed, and the player
     * also survives the WebView being reclaimed or crashing. Without this
     * the page would show an empty Now Playing over audible music, and
     * reaching that song would restart it from the beginning.
     */
    @PluginMethod
    public void getEngagedUri(PluginCall call) {
        JSObject r = new JSObject();
        String uri = null;
        try { uri = NativeAudioPlugin.engagedUri(); } catch (Exception ignored) {}
        r.put("uri", uri == null ? "" : uri);
        call.resolve(r);
    }

    @PluginMethod
    public void hideMediaNotification(PluginCall call) {
        stopService();
        call.resolve();
    }

    /** Reports whether the pre-1.9.0 copy of this app is still installed. */
    @PluginMethod
    public void isLegacyAppInstalled(PluginCall call) {
        // The app's identity changed in 1.9.0, from com.muzioai.app to this one,
        // because the old name leaned on an unrelated player with a hundred
        // million installs and Play will not take that. Android treats a
        // different applicationId as a different app, so the old copy is still
        // sitting there, cannot be updated by anything this one installs, and
        // carries the same name and icon — which is how someone ends up opening
        // it, finding an old version, updating, and finding the old version
        // again next time.
        JSObject ret = new JSObject();
        String legacy = call.getString("packageId", "");
        boolean present = false;
        if (legacy != null && !legacy.isEmpty()) {
            try {
                getContext().getPackageManager().getPackageInfo(legacy, 0);
                present = true;
            } catch (Exception e) {
                present = false;   // not installed, or not visible to us
            }
        }
        ret.put("installed", present);
        call.resolve(ret);
    }

    /** Opens Android's own uninstall dialog for a package. The user confirms it. */
    @PluginMethod
    public void uninstallPackage(PluginCall call) {
        String pkg = call.getString("packageId", "");
        if (pkg == null || pkg.isEmpty()) { call.reject("No package given"); return; }
        if (pkg.equals(getContext().getPackageName())) {
            call.reject("Refusing to uninstall the running app");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE);
            intent.setData(Uri.parse("package:" + pkg));
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the uninstall screen: " + e.getMessage());
        }
    }

    /** Returns whether the app is already exempt from battery optimizations. */
    @PluginMethod
    public void isBatteryOptimizationExempt(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            ret.put("exempt", pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        } else {
            ret.put("exempt", true); // pre-M doesn't have Doze
        }
        call.resolve(ret);
    }

    /** Launches the system dialog asking the user to whitelist this app from battery optimization. */
    @PluginMethod
    public void requestBatteryOptimizationExemption(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(intent);
        } catch (Exception e) {
            // Fallback: open the app's battery settings page
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(fallback);
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    private void stopService() {
        try {
            Intent intent = new Intent(getContext(), PlaybackService.class);
            intent.setAction(PlaybackService.ACTION_HIDE);
            getContext().startService(intent);
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        // Unregister the broadcast receiver when the plugin is torn down.
        // The service (if running) handles its own lifecycle independently.
        if (receiverRegistered && notifReceiver != null) {
            try {
                getContext().getApplicationContext().unregisterReceiver(notifReceiver);
            } catch (Exception ignored) {}
            notifReceiver = null;
            receiverRegistered = false;
        }
    }

    // ─── MediaStore query ─────────────────────────────────────────────────────

    private void doQuery(PluginCall call) {
        Context ctx = getContext();
        JSArray files = new JSArray();

        String[] projection = {
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.DATA,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.YEAR,
            MediaStore.Audio.Media.DATE_ADDED,
            MediaStore.Audio.Media.SIZE,
            "album_artist",
            "genre",
        };

        // Include every audio file that isn't a system sound. IS_MUSIC misses downloaded
        // songs (YouTube, SoundCloud, etc.) that Android stores with IS_MUSIC=0, and a
        // DURATION filter would drop files MediaStore failed to probe (DURATION=0) —
        // exactly the ones we now recover with the native player.
        String selection = MediaStore.Audio.Media.MIME_TYPE + " LIKE 'audio/%'"
            + " AND " + MediaStore.Audio.Media.IS_RINGTONE     + " = 0"
            + " AND " + MediaStore.Audio.Media.IS_NOTIFICATION + " = 0"
            + " AND " + MediaStore.Audio.Media.IS_ALARM        + " = 0";
        String sortOrder = MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC";
        Uri uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

        try (Cursor cursor = ctx.getContentResolver().query(uri, projection, selection, null, sortOrder)) {
            if (cursor != null) {
                int idCol     = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                int nameCol   = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
                int pathCol   = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA);
                int durCol    = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
                int titleCol  = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
                int artCol    = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
                int albCol    = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
                int albIdCol  = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID);
                int trkCol    = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK);
                int yrCol     = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR);
                int albArtCol  = cursor.getColumnIndex("album_artist");
                int genreCol   = cursor.getColumnIndex("genre");
                int dateAddCol = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_ADDED);
                int sizeCol    = cursor.getColumnIndex(MediaStore.Audio.Media.SIZE);

                while (cursor.moveToNext()) {
                    long   id      = cursor.getLong(idCol);
                    String name    = cursor.getString(nameCol);
                    String path    = cursor.getString(pathCol);
                    long   durMs   = cursor.getLong(durCol);
                    String title   = cursor.getString(titleCol);
                    String artist  = cursor.getString(artCol);
                    String album   = cursor.getString(albCol);
                    long   albumId = cursor.getLong(albIdCol);
                    int    trackRaw = cursor.getInt(trkCol);
                    int    year    = cursor.getInt(yrCol);
                    String albumArtist = (albArtCol  >= 0) ? cursor.getString(albArtCol)  : null;
                    String genre       = (genreCol   >= 0) ? cursor.getString(genreCol)   : null;
                    long   dateAdded   = (dateAddCol >= 0) ? cursor.getLong(dateAddCol)   : 0;
                    long   size        = (sizeCol    >= 0) ? cursor.getLong(sizeCol)      : -1;

                    // MediaStore encodes disc as disc*1000 + track
                    int discNum  = trackRaw > 999 ? trackRaw / 1000 : 1;
                    int trackNum = trackRaw > 999 ? trackRaw % 1000 : trackRaw;

                    Uri contentUri = Uri.withAppendedPath(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, String.valueOf(id));

                    if (name   == null) name   = "";
                    if (path   == null) path   = "";
                    if (title  == null || title.isEmpty())            title  = name.replaceAll("\\.[^.]+$", "");
                    if (artist == null || artist.equals("<unknown>")) artist = "Unknown Artist";
                    if (album  == null || album.isEmpty())            album  = "Unknown Album";
                    if (albumArtist == null || albumArtist.equals("<unknown>")) albumArtist = "";
                    if (genre  == null) genre  = "";

                    String albumArtUri = albumId > 0
                        ? "content://media/external/audio/albumart/" + albumId : "";

                    JSObject file = new JSObject();
                    file.put("id",          id);
                    file.put("name",        name);
                    file.put("path",        path);
                    file.put("contentUri",  contentUri.toString());
                    file.put("albumArtUri", albumArtUri);
                    file.put("albumArtist", albumArtist);
                    file.put("dur",         durMs / 1000.0);
                    file.put("title",       title);
                    file.put("artist",      artist);
                    file.put("album",       album);
                    file.put("disc",        discNum);
                    file.put("track",       trackNum);
                    file.put("year",        (year > 0 && year != 1970) ? String.valueOf(year) : "");
                    file.put("genre",       genre);
                    file.put("dateAdded",   dateAdded);
                    file.put("size",        size);
                    files.put(file);
                }
            }
        } catch (Exception e) {
            call.reject("MediaStore error: " + e.getMessage());
            return;
        }

        JSObject result = new JSObject();
        result.put("files", files);
        result.put("count", files.length());
        call.resolve(result);
    }
}
