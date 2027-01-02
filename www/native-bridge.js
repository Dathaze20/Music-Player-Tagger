// Native bridge — Capacitor APK only
// Uses Android MediaStore (same database as Spotify) for instant all-library scanning

var NativeBridge = (function() {

  function isNative() {
    try {
      if (!window.Capacitor) return false;
      if (typeof window.Capacitor.isNativePlatform === 'function') return window.Capacitor.isNativePlatform();
      if (window.Capacitor.isNative === true) return true;
      if (typeof window.Capacitor.getPlatform === 'function') {
        var p = window.Capacitor.getPlatform();
        return p === 'android' || p === 'ios';
      }
      return false;
    } catch(e) { return false; }
  }

  function getPlugin(name) {
    try { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]; }
    catch(e) { return null; }
  }

  // MediaStore: queries Android's music database directly
  // Covers internal storage + SD card, uses real ID3 metadata, instant results
  function scanWithMediaStore(onProgress) {
    var plugin = getPlugin('MediaStore');
    if (!plugin) return Promise.reject(new Error('MediaStore plugin not available'));

    return plugin.getAllAudioFiles().then(function(result) {
      var files = result.files || [];
      if (onProgress) onProgress(files.length);
      return files.map(function(f) {
        // Convert album art content:// URI to WebView-playable URL
        var artUrl = '';
        if (f.albumArtUri) {
          try { artUrl = window.Capacitor.convertFileSrc(f.albumArtUri); } catch(e) {}
        }
        return {
          name:        f.name,
          contentUri:  f.contentUri,
          nativePath:  f.path ? 'file://' + f.path : '',
          albumArtUri: f.albumArtUri || '',
          albumArtist: f.albumArtist || '',
          art:         artUrl,
          title:       f.title  || '',
          artist:      f.artist || 'Unknown Artist',
          album:       f.album  || 'Unknown Album',
          disc:        f.disc   || 1,
          track:       f.track  || 0,
          year:        f.year   || '',
          genre:       canonicalGenre(f.genre),
          dur:         f.dur    || 0,
          size:        typeof f.size === 'number' ? f.size : -1,
          // When Android first saw the file. This was being dropped here —
          // the plugin has always sent it and toSong() has always looked for
          // it, but this mapping in between never copied it across, so every
          // song was stored with a date of zero and "Date added" sorted a list
          // in which every entry tied. It looked like a working sort that
          // simply never moved anything, and a mixtape downloaded an hour ago
          // sat wherever it happened to land.
          //
          // MediaStore counts in seconds; everything else here is milliseconds.
          dateAdded:   (typeof f.dateAdded === 'number' ? f.dateAdded : 0) * 1000,
        };
      });
    });
  }

  function requestPermissions() {
    // Must request READ_MEDIA_AUDIO (Android 13+) via the MediaStore plugin — NOT Filesystem
    var plugin = getPlugin('MediaStore');
    if (plugin && plugin.requestPermissions) {
      return plugin.requestPermissions().catch(function() {});
    }
    return Promise.resolve();
  }

  function openAppSettings() {
    var plugin = getPlugin('MediaStore');
    if (plugin && plugin.openAppSettings) {
      plugin.openAppSettings();
    }
  }

  function scanAllMusic(onProgress) {
    if (!isNative()) return Promise.resolve([]);

    var plugin = getPlugin('MediaStore');
    if (!plugin) {
      return Promise.reject(new Error(
        'Native music plugin not found. Uninstall the app completely, then reinstall the APK.'
      ));
    }

    // Request audio permission first — this triggers the Android system dialog
    return requestPermissions().then(function() {
      return scanWithMediaStore(onProgress);
      // No silent filesystem fallback — it doesn't work on Android 13+ (scoped storage)
      // and would hide the real error from the user
    });
  }

  function toSong(fileInfo) {
    // If we have real metadata from MediaStore, use it directly
    // Otherwise parse the filename
    var title  = fileInfo.title;
    var artist = fileInfo.artist;
    var feat   = '';

    if (!title) {
      var parsed = typeof parseFileName === 'function'
        ? parseFileName(fileInfo.name)
        : { title: fileInfo.name.replace(/\.[^/.]+$/, ''), artist: 'Unknown Artist', feat: '' };
      title  = parsed.title;
      artist = parsed.artist || 'Unknown Artist';
      feat   = parsed.feat   || '';
    }

    // playable URL: content:// URI converted to localhost HTTP via Capacitor bridge
    var playUrl = '';
    if (fileInfo.contentUri) {
      try { playUrl = window.Capacitor.convertFileSrc(fileInfo.contentUri); } catch(e) {}
    }
    if (!playUrl && fileInfo.nativePath) {
      try { playUrl = window.Capacitor.convertFileSrc(fileInfo.nativePath.replace('file://', '')); } catch(e) {}
    }

    return {
      id:          (typeof genId === 'function') ? genId() : Date.now().toString(36) + Math.random().toString(36).slice(2,8),
      fn:          fileInfo.name,
      url:         playUrl,
      nativePath:  fileInfo.nativePath || '',
      contentUri:  fileInfo.contentUri || '',
      albumArtUri: fileInfo.albumArtUri || '',
      albumArtist: fileInfo.albumArtist || '',
      title:       title  || fileInfo.name.replace(/\.[^/.]+$/, ''),
      artist:      artist || 'Unknown Artist',
      album:       fileInfo.album || 'Unknown Album',
      disc:        fileInfo.disc  || 1,
      track:       fileInfo.track || 0,
      year:        fileInfo.year  || '',
      genre:       canonicalGenre(fileInfo.genre),
      art:         fileInfo.art   || '',   // album art URL from MediaStore
      lyrics: '', syncedLyrics: '',
      dur:         fileInfo.dur || 0,
      size:        typeof fileInfo.size === 'number' ? fileInfo.size : -1,
      dateAdded:   fileInfo.dateAdded || 0,
      tagging:     false, fav: false, type: '', feat: feat,
    };
  }

  function readAlbumArt(uri, size) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !uri) return Promise.resolve('');
    var params = { uri: uri };
    if (size) params.size = size;
    return plugin.readAlbumArt(params).then(function(r) {
      return (r && r.data) ? r.data : '';
    }).catch(function() { return ''; });
  }

  // Write tags to a physical music file on the device.
  // Supports MP3, FLAC, M4A/AAC, OGG via jaudiotagger.
  // For SD card files, requestSdCardAccess() must be called first.
  // Returns a promise that resolves to { success, fileWritten }.
  function writeFileTags(params) {
    var plugin = getPlugin('MediaStore');
    if (!plugin) return Promise.reject(new Error('MediaStore plugin not available'));
    if (!params || !params.contentUri) return Promise.reject(new Error('contentUri required'));
    return plugin.writeFileTags({
      contentUri:  String(params.contentUri  || ''),
      title:       String(params.title       || ''),
      artist:      String(params.artist      || ''),
      album:       String(params.album       || ''),
      year:        String(params.year        || ''),
      genre:       String(params.genre       || ''),
      albumArtist: String(params.albumArtist || ''),
      track:       String(params.track != null ? params.track : ''),
      lyrics:      String(params.lyrics      || ''),
      artBase64:   String(params.artBase64   || ''),
    });
  }

  // Ask the user ONCE for write access to a batch of MediaStore URIs
  // (Android 11+ MediaStore.createWriteRequest — one dialog for the whole batch).
  // Resolves { granted: true|false }. On old plugin builds / Android < 11 it
  // resolves granted:true and the per-file consent flow takes over.
  function requestWriteAccess(uris) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.requestWriteAccess) return Promise.resolve({ granted: true });
    return plugin.requestWriteAccess({ uris: uris })
      .catch(function() { return { granted: false }; });
  }

  // Download a cover image and get it back as a data URL. Done natively
  // because the Cover Art Archive redirects to archive.org and on to whichever
  // numbered node holds the file, which a WebView fetch would need CORS for at
  // every hop. Resolves { found:false } when there is simply no cover, and
  // rejects only when something actually went wrong.
  function fetchImage(url, size) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.fetchImage) {
      return Promise.reject(new Error('fetchImage not available'));
    }
    return plugin.fetchImage({ url: url, size: size || 600 });
  }

  // Request persistent write access to the SD card via SAF folder picker.
  // Must be called once; the chosen folder is remembered across app restarts.
  // Returns a promise resolving to { success, treeUri }.
  function requestSdCardAccess() {
    var plugin = getPlugin('MediaStore');
    if (!plugin) return Promise.reject(new Error('MediaStore plugin not available'));
    if (!plugin.requestSdCardAccess) return Promise.reject(new Error('requestSdCardAccess not available'));
    return plugin.requestSdCardAccess();
  }

  // Returns the stored SAF tree URI if SD card access was previously granted.
  function getSdCardTreeUri() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getSdCardTreeUri) return Promise.resolve({ treeUri: '' });
    return plugin.getSdCardTreeUri();
  }

  // Show / update the native Android media notification in the notification shade and lock screen.
  // Passes current song metadata and playback state to the Java-side NotificationCompat builder.
  function updateMediaNotification(params) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.updateMediaNotification) return Promise.resolve();
    return plugin.updateMediaNotification({
      title:    String(params.title   || ''),
      artist:   String(params.artist  || ''),
      album:    String(params.album   || ''),
      art:      String(params.art     || ''),
      playing:  !!params.playing,
      position: Number(params.position || 0),
      duration: Number(params.duration || 0),
    }).catch(function(e) { console.warn('updateMediaNotification:', e); });
  }

  // Remove the media notification (e.g. when the user taps close or playback stops).
  function hideMediaNotification() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.hideMediaNotification) return;
    plugin.hideMediaNotification().catch(function() {});
  }

  // Ask Android for POST_NOTIFICATIONS permission (API 33+) before the first song plays.
  // Safe to call on older Android — the Java side no-ops if permission is not needed.
  function requestNotificationPermission() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.requestNotificationPermission) return Promise.resolve();
    return plugin.requestNotificationPermission().catch(function() {});
  }

  // Trigger a haptic vibration directly via Android's Vibrator API.
  // More reliable than navigator.vibrate inside a Capacitor WebView.
  function vibrate(duration) {
    var plugin = getPlugin('MediaStore');
    if (plugin && plugin.vibrate) {
      plugin.vibrate({ duration: duration || 50 }).catch(function() {});
    } else if (navigator.vibrate) {
      navigator.vibrate(duration || 50);
    }
  }

  // Open the Android share sheet for one or more audio content URIs.
  // The system chooser shows Quick Share, Bluetooth, and any installed app that handles audio.
  function shareFiles(uris, title) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.shareFiles) return Promise.reject(new Error('shareFiles not available'));
    return plugin.shareFiles({ uris: uris, title: title || 'Share Music' });
  }

  // Generate a QR code for the given text string, returned as a base64 PNG data URL.
  // Fully offline — generated natively by ZXing on the device.
  function generateQrCode(text, size) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.generateQrCode) return Promise.reject(new Error('generateQrCode not available'));
    return plugin.generateQrCode({ text: text, size: size || 300 }).then(function(r) { return r.data; });
  }

  // Start a temporary local WiFi HTTP server to share audio files via QR code.
  // songs: [{contentUri, fileName}]
  // Resolves { url } — the URL to encode in the QR code (requires both phones on same WiFi).
  function startShareServer(songs) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.startShareServer) return Promise.reject(new Error('startShareServer not available'));
    return plugin.startShareServer({ songs: songs });
  }

  // Stop the local WiFi share server.
  function stopShareServer() {
    var plugin = getPlugin('MediaStore');
    if (plugin && plugin.stopShareServer) plugin.stopShareServer({}).catch(function() {});
  }

  // Permanently delete audio files from the device by their MediaStore content URIs.
  // Android 10+: shows a system confirmation dialog. Android < 10: deletes directly.
  // Resolves { deleted: N } or rejects if cancelled.
  function deleteFiles(uris) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.deleteFiles) return Promise.reject(new Error('deleteFiles not available'));
    return plugin.deleteFiles({ uris: uris });
  }

  // Returns { exempt: boolean } — whether the app is already whitelisted from battery optimization.
  // The pre-1.9.0 copy of this app, which no update of this one can reach.
  // An older build of the plugin has no such method, so "not installed" is the
  // answer there — it simply means no banner on a build that predates this.
  function isLegacyAppInstalled(packageId) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.isLegacyAppInstalled) return Promise.resolve({ installed: false });
    return plugin.isLegacyAppInstalled({ packageId: packageId })
      .catch(function() { return { installed: false }; });
  }

  function uninstallPackage(packageId) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.uninstallPackage) return Promise.reject(new Error('not available'));
    return plugin.uninstallPackage({ packageId: packageId });
  }

  function isBatteryOptimizationExempt() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.isBatteryOptimizationExempt) return Promise.resolve({ exempt: true });
    return plugin.isBatteryOptimizationExempt().catch(function() { return { exempt: true }; });
  }

  // Opens the system dialog to whitelist the app from battery optimization.
  function requestBatteryOptimizationExemption() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.requestBatteryOptimizationExemption) return Promise.resolve();
    return plugin.requestBatteryOptimizationExemption().catch(function() {});
  }

  // Write a text file to the public Downloads folder (backups, playlist exports).
  function saveToDownloads(fileName, text, mimeType) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.saveToDownloads) return Promise.reject(new Error('saveToDownloads not available'));
    return plugin.saveToDownloads({ fileName: fileName, text: text, mimeType: mimeType || 'text/plain' });
  }

  /**
   * The same file, written in pieces rather than handed over whole.
   *
   * saveToDownloads takes the finished text in one call, and a backup of a
   * large library exists four times over at the peak: the string here, the
   * escaped copy made to carry it across, the Java String that arrives at two
   * bytes a character, and the byte array written out. A few megabytes becomes
   * tens of megabytes of live allocation, and on a phone already holding the
   * library it does not fail cleanly -- the app stops responding and Android
   * takes it away. Opened once, written in pieces, closed.
   */
  function fileBegin(fileName, mimeType) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.fileBegin) return Promise.reject(new Error('fileBegin not available'));
    return plugin.fileBegin({ fileName: fileName, mimeType: mimeType || 'text/plain' });
  }
  function fileChunk(token, text) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.fileChunk) return Promise.reject(new Error('fileChunk not available'));
    return plugin.fileChunk({ token: token, text: text });
  }
  function fileEnd(token) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.fileEnd) return Promise.reject(new Error('fileEnd not available'));
    return plugin.fileEnd({ token: token });
  }
  function fileAbort(token) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.fileAbort) return Promise.resolve();
    return plugin.fileAbort({ token: token }).catch(function() {});
  }

  // What the Android player already has loaded, or ''. Used once at startup
  // to tell walking in on music from starting it again.
  function getEngagedUri() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getEngagedUri) return Promise.resolve('');
    return plugin.getEngagedUri()
      .then(function(r) { return (r && r.uri) || ''; })
      .catch(function() { return ''; });
  }

  // Ask Android to listen and hand back what it heard. Resolves with
  // heard:false where there is no recogniser, rather than throwing.
  function listen(prompt) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.listen) {
      return Promise.resolve({ heard: false, unavailable: true, text: '' });
    }
    return plugin.listen({ prompt: prompt || '' })
      .catch(function() { return { heard: false, unavailable: true, text: '' }; });
  }

  // Whether the app came back from a WebView crash. Reported once, then
  // forgotten on the Android side.
  function getLastWebViewCrash() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getLastWebViewCrash) return Promise.resolve(null);
    return plugin.getLastWebViewCrash().catch(function() { return null; });
  }

  // Installed version, used to tell whether a published release is newer.
  function getAppVersion() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getAppVersion) return Promise.resolve(null);
    return plugin.getAppVersion().catch(function() { return null; });
  }

  // Open a link in the browser. An APK link opened inside the WebView does nothing.
  // `prefer` names a browser package to open it in — CHROME below — and is
  // ignored by older plugin builds and when that browser is not installed, in
  // which case the link opens the usual way.
  function openExternal(url, prefer) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.openExternal) return Promise.reject(new Error('openExternal not available'));
    return plugin.openExternal(prefer ? { url: url, prefer: prefer } : { url: url });
  }

  // What is on the clipboard. navigator.clipboard.readText() is not implemented
  // in an Android WebView, so Android has to be asked directly.
  function readClipboard() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.readClipboard) return Promise.reject(new Error('readClipboard not available'));
    return plugin.readClipboard().then(function(r) { return (r && r.text) || ''; });
  }

  // Position-only refresh for the lock-screen scrubber. Cheap by design: no
  // artwork crosses the bridge, so it is safe to call every couple of seconds.
  function updatePlaybackPosition(opts) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.updatePlaybackPosition) return Promise.resolve();
    return plugin.updatePlaybackPosition(opts).catch(function() {});
  }

  // Check a batch of songs and report which files cannot be opened at all.
  function findDeadFiles(items) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.findDeadFiles) return Promise.resolve({ dead: [] });
    return plugin.findDeadFiles({ items: items }).catch(function() { return { dead: [] }; });
  }

  // Find out what a file that will not play actually is. Read-only.
  function inspectAudioFile(contentUri, path) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.inspectAudioFile) return Promise.resolve(null);
    return plugin.inspectAudioFile({ contentUri: contentUri || '', path: path || '' })
      .catch(function() { return null; });
  }

  // Set a song as the phone's ringtone, notification sound or alarm.
  // Resolves {success, needsPermission} — needsPermission means Android's
  // "modify system settings" switch is still off for this app.
  function setAsRingtone(contentUri, type) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.setAsRingtone) {
      return Promise.reject(new Error('setAsRingtone not available'));
    }
    return plugin.setAsRingtone({ contentUri: contentUri, type: type });
  }

  // Writes a trimmed clip as its own file and points Android at it. The clip
  // is a new file, so unlike setAsRingtone above it is safe to flag as a
  // ringtone: flagging the user's own song would hide it from the library
  // scan and it would vanish from My Music.
  function saveRingtoneClip(base64Wav, name, type, sourceUri) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.saveRingtoneClip) {
      return Promise.reject(new Error('saveRingtoneClip not available'));
    }
    return plugin.saveRingtoneClip({ data: base64Wav, name: name, type: type,
                                     sourceUri: sourceUri || '' });
  }

  // Put back whatever was set before My Music first changed it. Resolves
  // { restored: false } when there is nothing to put back.
  function resetRingtone(type) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.resetRingtone) {
      return Promise.reject(new Error('resetRingtone not available'));
    }
    return plugin.resetRingtone({ type: type });
  }

  // Which song, if any, each of the three sounds is currently using.
  // Resolves { ringtone, notification, alarm } of source content URIs, empty
  // where this app did not set it or the setting has since been changed.
  function getRingtoneStatus() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getRingtoneStatus) {
      return Promise.resolve({ ringtone: '', notification: '', alarm: '' });
    }
    return plugin.getRingtoneStatus();
  }

  function setRingtoneSilent(type) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.setRingtoneSilent) {
      return Promise.reject(new Error('setRingtoneSilent not available'));
    }
    return plugin.setRingtoneSilent({ type: type });
  }

  // Collect a spoken request the native side parked for us. Resolves
  // { query, had } — had is false when there was nothing waiting.
  function getPendingVoiceSearch() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.getPendingVoiceSearch) {
      return Promise.resolve({ query: '', had: false });
    }
    return plugin.getPendingVoiceSearch();
  }

  // Android's own ringtone picker, including its Default and Silent rows.
  function pickRingtone(type) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.pickRingtone) {
      return Promise.reject(new Error('pickRingtone not available'));
    }
    return plugin.pickRingtone({ type: type });
  }

  function openWriteSettingsScreen() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.openWriteSettingsScreen) return Promise.resolve();
    return plugin.openWriteSettingsScreen().catch(function() {});
  }

  // Ask Android to tell us when an interruption is over, so a song paused by a
  // call or another app can pick itself back up without the app being reopened.
  function watchForResume(watch) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.watchForResume) return Promise.resolve();
    return plugin.watchForResume({ watch: !!watch }).catch(function() {});
  }

  // Fetch an update and hand it to Android's installer, without going out to a
  // browser. onProgress receives {percent, bytes, total} as it downloads.
  function downloadAndInstallApk(url, fileName, onProgress) {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.downloadAndInstallApk) {
      return Promise.reject(new Error('downloadAndInstallApk not available'));
    }
    var handle = null;
    if (onProgress && plugin.addListener) {
      try { handle = plugin.addListener('apkDownloadProgress', onProgress); } catch (e) {}
    }
    function done() {
      if (!handle) return;
      Promise.resolve(handle).then(function(h) {
        if (h && h.remove) h.remove();
      }).catch(function() {});
      handle = null;
    }
    return plugin.downloadAndInstallApk({ url: url, fileName: fileName })
      .then(function(r) { done(); return r; }, function(e) { done(); throw e; });
  }

  function openInstallPermissionSettings() {
    var plugin = getPlugin('MediaStore');
    if (!plugin || !plugin.openInstallPermissionSettings) return Promise.resolve();
    return plugin.openInstallPermissionSettings().catch(function() {});
  }

  return { isNative: isNative, scanAllMusic: scanAllMusic, toSong: toSong,
           downloadAndInstallApk: downloadAndInstallApk,
           openInstallPermissionSettings: openInstallPermissionSettings,
           updatePlaybackPosition: updatePlaybackPosition,
           watchForResume: watchForResume,
           inspectAudioFile: inspectAudioFile,
           findDeadFiles: findDeadFiles,
           setAsRingtone: setAsRingtone,
           saveRingtoneClip: saveRingtoneClip,
           resetRingtone: resetRingtone,
           pickRingtone: pickRingtone,
           getPendingVoiceSearch: getPendingVoiceSearch,
           getRingtoneStatus: getRingtoneStatus,
           setRingtoneSilent: setRingtoneSilent,
           openWriteSettingsScreen: openWriteSettingsScreen,
           saveToDownloads: saveToDownloads, readClipboard: readClipboard,
           fileBegin: fileBegin, fileChunk: fileChunk,
           fileEnd: fileEnd, fileAbort: fileAbort,
           getAppVersion: getAppVersion, openExternal: openExternal,
           getLastWebViewCrash: getLastWebViewCrash, listen: listen,
           getEngagedUri: getEngagedUri,
           // The package name Android knows Chrome by, so callers naming it do
           // not each spell it out and drift apart.
           CHROME: 'com.android.chrome',
           requestPermissions: requestPermissions, openAppSettings: openAppSettings,
           readAlbumArt: readAlbumArt, writeFileTags: writeFileTags,
           fetchImage: fetchImage,
           vibrate: vibrate,
           requestWriteAccess: requestWriteAccess,
           requestSdCardAccess: requestSdCardAccess, getSdCardTreeUri: getSdCardTreeUri,
           updateMediaNotification: updateMediaNotification,
           hideMediaNotification: hideMediaNotification,
           requestNotificationPermission: requestNotificationPermission,
           isLegacyAppInstalled: isLegacyAppInstalled, uninstallPackage: uninstallPackage,
           isBatteryOptimizationExempt: isBatteryOptimizationExempt,
           requestBatteryOptimizationExemption: requestBatteryOptimizationExemption,
           deleteFiles: deleteFiles,
           shareFiles: shareFiles, generateQrCode: generateQrCode,
           startShareServer: startShareServer, stopShareServer: stopShareServer };
})();
