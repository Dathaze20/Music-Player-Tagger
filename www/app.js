// ═══════════════════════════════════════════════════════
// My Music - Smart Music Player
// Pure HTML/CSS/JS - No build tools needed
// Open index.html in any browser or Web Code on Android
// ═══════════════════════════════════════════════════════

// ─── Utilities ───

// Haptic feedback — uses Capacitor Haptics plugin when available, falls back to Web Vibration API.
// Requires android.permission.VIBRATE in the manifest for navigator.vibrate() to work.
function _haptic(pattern) {
  try {
    var dur = Array.isArray(pattern) ? pattern[0] : (pattern || 40);
    // Use NativeBridge (direct Android Vibrator) first — most reliable in Capacitor WebView
    if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative && NativeBridge.isNative()) {
      NativeBridge.vibrate(dur);
      return;
    }
    var cap = window.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.Haptics) {
      cap.Plugins.Haptics.vibrate({ duration: dur });
    } else if (navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  } catch(e) {}
}

// Find the song a row is pointing at. By id first; by the file's own key when
// that misses, which happens to every row on screen the moment the library
// finishes loading and every id is reissued. Tapping ⋮ or the tag editor in
// that window used to do nothing at all, with no sign why.
function songFromRow(id, key) {
  if (id && songMap[id]) return songMap[id];
  if (!key) return null;
  // The key may be a single string, as the row markup carries it, or the song
  // object itself. Given the object both of its stable identifiers are tried,
  // because a content URI can go stale on its own — MediaStore re-indexes a
  // file and issues a new one — and a key of "contentUri or else filename"
  // then picks the one value that cannot match and never reaches the filename
  // that would have found it.
  var uri, fn;
  if (typeof key === 'string') { uri = key; fn = key; }
  else { uri = key.contentUri || ''; fn = key.fn || ''; }
  for (var i = 0; i < songs.length; i++) {
    var s = songs[i];
    if (!s) continue;
    if ((uri && s.contentUri === uri) || (fn && s.fn === fn)) return s;
  }
  return null;
}

/**
 * Re-point everything that holds a song object at the entries a scan just left
 * in place.
 *
 * A scan matches each file it finds to the library entry it already has, by
 * content URI and then by filename, and reuses that object so ids survive. A
 * file it cannot match becomes a new object with a new id, and the entry it
 * replaced is dropped from `songs`. Anything still holding the dropped object
 * — the queue, the song playing right now, a preloaded next track — is then
 * pointing at something the library no longer contains, and every lookup by
 * id misses: the favourite heart stops working, and asking for the tag editor
 * says the song is no longer in the library while it is audibly playing.
 *
 * The delete path has always done this. The scan never did.
 *
 * A song the scan genuinely did not return is left alone rather than dropped,
 * because playback is running off it and a scan that missed a card once is not
 * evidence the file is gone.
 */
function repointAfterScan() {
  var live = Object.create(null);
  for (var i = 0; i < songs.length; i++) {
    var s = songs[i];
    if (!s) continue;
    if (s.contentUri && !live[s.contentUri]) live[s.contentUri] = s;
    if (s.fn && !live[s.fn]) live[s.fn] = s;
  }
  var again = function(s) {
    if (!s) return s;
    return (s.contentUri && live[s.contentUri]) || (s.fn && live[s.fn]) || s;
  };
  if (typeof queue !== 'undefined' && queue) queue = queue.map(again);
  if (typeof currentSong !== 'undefined') currentSong = again(currentSong);
  if (typeof preloadedSong !== 'undefined' && preloadedSong) preloadedSong = again(preloadedSong);
}

var _idSeq = 0;
function genId() {
  // A counter, because the timestamp is the same for every song in a loop that
  // assigns fifteen thousand of them and six random base-36 characters is not
  // enough to keep them apart at that size — a collision there puts two songs
  // on one key, and the row for the shadowed one reaches the other song's tags.
  // Ids live for the session only; nothing writes them to storage.
  _idSeq++;
  return Date.now().toString(36) + '-' + _idSeq.toString(36) + Math.random().toString(36).slice(2, 6);
}

// fmtTime, escHtml, parseFileName, and parseLRC now live in text-utils.js
// (loaded before this file) so they can be unit tested without the DOM.

var GRADIENTS = [
  ['#667eea','#764ba2'],['#f093fb','#f5576c'],['#4facfe','#00f2fe'],
  ['#43e97b','#38f9d7'],['#fa709a','#fee140'],['#a18cd1','#fbc2eb'],
  ['#fccb90','#d57eeb'],['#e0c3fc','#8ec5fc'],['#f5576c','#ff6a00'],
  ['#667eea','#43e97b'],['#fa709a','#764ba2'],['#4facfe','#f5576c'],
  ['#38f9d7','#fbc2eb'],['#fee140','#d57eeb'],['#ff6a00','#8ec5fc'],
];

function getGrad(str) {
  var h = 0;
  for (var i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return GRADIENTS[Math.abs(h) % GRADIENTS.length];
}

function artHTML(text, size, round, cls) {
  text = String(text == null ? '' : text);
  var g = getGrad(text);
  var init = escHtml(text.split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase());
  var r = round ? 'border-radius:50%;' : 'border-radius:8px;';
  var extra = cls ? ' ' + cls : '';
  return '<div class="art-placeholder' + (round ? ' round' : '') + extra + '" style="width:' + size + 'px;height:' + size + 'px;background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');font-size:' + Math.floor(size * 0.35) + 'px;' + r + '">' + init + '</div>';
}

// External https:// URLs fail silently in the Capacitor Android WebView.
// Return '' for those so callers fall back to gradient placeholder art.
// data: URLs (iTunes enrichment art) are always safe — they render everywhere.
function safeArtUrl(url) {
  if (!url) return '';
  if (url.startsWith('data:')) return url;
  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative() && !url.startsWith('http://localhost')) return '';
  return url;
}

function applyArt(el, dataUrls) {
  var valid = dataUrls.filter(Boolean);
  if (!valid.length || !el.parentNode) return;
  el.dataset.loaded = '1';
  var fill  = el.dataset.fill  === '1';
  var round = el.dataset.round === '1';
  var size  = parseInt(el.dataset.size) || 56;

  if (fill) {
    // Ensure el is a positioning context so absolute children stay contained
    var pos = el.style.position;
    if (pos !== 'absolute' && pos !== 'relative' && pos !== 'fixed') {
      el.style.position = 'relative';
    }
    if (valid.length >= 2 && round) {
      var imgs = valid.slice(0, 4);
      while (imgs.length < 4) imgs.push(imgs[imgs.length % valid.length]);
      el.innerHTML = '<div style="position:absolute;top:0;left:0;right:0;bottom:0;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;">'
        + imgs.map(function(u) {
            return '<img src="' + u + '" style="width:50%;height:50%;object-fit:cover;display:block;">';
          }).join('') + '</div>';
    } else {
      el.innerHTML = '<img src="' + valid[0] + '" style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:cover;display:block;">';
    }
  } else {
    var r = round ? 'border-radius:50%;' : 'border-radius:8px;';
    var wStyle = 'width:' + size + 'px;height:' + size + 'px;' + r + 'overflow:hidden;flex-shrink:0;';
    if (valid.length >= 2 && round) {
      var imgs2 = valid.slice(0, 4);
      while (imgs2.length < 4) imgs2.push(imgs2[imgs2.length % valid.length]);
      el.innerHTML = '<div style="' + wStyle + 'display:-webkit-box;display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;">'
        + imgs2.map(function(u) {
            return '<img src="' + u + '" style="width:50%;height:50%;object-fit:cover;display:block;">';
          }).join('') + '</div>';
    } else {
      el.innerHTML = '<img src="' + valid[0] + '" style="width:' + size + 'px;height:' + size + 'px;' + r + 'object-fit:cover;display:block;flex-shrink:0;">';
    }
  }
}

// Counted rather than measured with Object.keys, which is a walk of the whole
// cache and would be paid on every view-signature check.
var _artCacheCount = 0;

// How much memory the covers are allowed, rather than how many there are.
//
// The cap used to be a count, and two places raised it to fit the whole
// library so that nothing was evicted while scrolling. On a library of 3,500
// albums that turns a cache designed for 25 MB into something around 180 MB,
// held for the lifetime of the app and never given back. An app that size,
// sitting in the background, is the first thing Android takes when it needs
// memory — which is the music stopping in your pocket with nothing touched.
//
// Counting bytes instead means the limit holds whatever the library size and
// whatever the covers weigh. Evicting costs an IndexedDB read of about 5ms,
// not a native decode, so the cost of being wrong here is small and the cost
// of being unbounded is the app being killed.
var _ART_CACHE_BYTES_MAX  = 24 * 1024 * 1024;  // while the app is on screen
var _ART_CACHE_BYTES_IDLE =  3 * 1024 * 1024;  // while it is in the background
var _artCacheBytes = 0;

function _artCacheTrim(budget) {
  if (_artCacheBytes <= budget) return;
  // Object key order is insertion order, and every read promotes by
  // reinserting, so the oldest-used entries are at the front.
  var keys = Object.keys(artCache);
  for (var i = 0; i < keys.length && _artCacheBytes > budget; i++) {
    var v = artCache[keys[i]];
    if (v) _artCacheBytes -= v.length;
    delete artCache[keys[i]];
    _artCacheCount--;
  }
  if (_artCacheCount < 0) _artCacheCount = 0;
}

// Shuffle a list properly.
//
// Three buttons used `list.slice().sort(function() { return Math.random() - 0.5; })`.
// That is not a shuffle. A comparator has to give a consistent answer about
// any two items, and a random one does not, so the result depends on the
// sort's internals rather than on chance. Measured over 200,000 runs on a
// 20-song list, the first song landed in the first three slots 28% of the
// time where an even shuffle gives 15%.
//
// It mattered most exactly where those buttons are used — a playlist, an
// album, one artist — because the bias is strongest on short lists. On a
// whole 15,000-song library it is barely measurable, which is why this is
// about the albums and playlists and not about "Shuffle All".
//
// Fisher-Yates gives every order an equal chance, and is the same algorithm
// the Now Playing shuffle button already used.
function shuffleList(list) {
  var a = list.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function artCacheSet(uri, data) {
  if (!data) return;
  if (artCache[uri]) {                                   // promote to MRU
    _artCacheBytes -= artCache[uri].length;
    delete artCache[uri];
    _artCacheCount--;
  }
  artCache[uri] = data;
  _artCacheBytes += data.length;
  _artCacheCount++;
  _artCacheTrim(_ART_CACHE_BYTES_MAX);
}

var _ART_HD_CACHE_MAX = 80;
function artHdCacheSet(uri, data) {
  if (!data) return;
  if (artCacheHD[uri]) { delete artCacheHD[uri]; artCacheHD[uri] = data; return; }
  var keys = Object.keys(artCacheHD);
  if (keys.length >= _ART_HD_CACHE_MAX) delete artCacheHD[keys[0]];
  artCacheHD[uri] = data;
}

function _applyLazyForUri(uri) {
  document.querySelectorAll('.art-lazy[data-lazy-uri]').forEach(function(lazyEl) {
    var uris = (lazyEl.dataset.lazyUri || '').split('|').filter(Boolean);
    if (uris.indexOf(uri) !== -1 && uris.every(function(u) { return artCache[u]; })) {
      applyArt(lazyEl, uris.map(function(u) { return artCache[u]; }));
    }
  });
}

function fetchThumbnail(uri) {
  // A cover the user chose by hand is already the image. Nothing to fetch, and
  // sending it round the art cache and the native bridge only loses it.
  if (uri && uri.indexOf('data:') === 0) return Promise.resolve(uri);
  if (artCache[uri]) { var d = artCache[uri]; delete artCache[uri]; artCache[uri] = d; return Promise.resolve(d); } // LRU promote
  if (artInFlight[uri]) return artInFlight[uri];
  // Check IDB before the native bridge — IDB reads take ~5 ms vs ~100-200 ms for
  // the Android MediaStore bridge. On a 3000-album library this means art is instant
  // on every session after the first, not just for the 1000 entries that fit in RAM.
  var p = openArtDb().then(function(db) {
    return new Promise(function(resolve) {
      var req = db.transaction(ART_STORE_NAME, 'readonly').objectStore(ART_STORE_NAME).get(uri);
      req.onsuccess = function() { resolve(req.result || null); };
      req.onerror   = function() { resolve(null); };
    });
  }).then(function(stored) {
    if (stored) {
      delete artInFlight[uri];
      artCacheSet(uri, stored);
      _applyLazyForUri(uri);
      return stored;
    }
    // Not in IDB yet — hit the native bridge and persist the result
    return NativeBridge.readAlbumArt(uri).then(function(data) {
      delete artInFlight[uri];
      if (data) {
        artCacheSet(uri, data);
        persistArt(uri, data);
        _applyLazyForUri(uri);
      }
      return data || '';
    });
  }).catch(function() { delete artInFlight[uri]; return ''; });
  artInFlight[uri] = p;
  return p;
}

// Pre-warm the art cache for all songs so scrolling is always instant.
// Loads 4 thumbnails at a time in the background — won't block playback.
function backgroundLoadAllArt() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  if (_artBgLoading) return;
  _artBgLoading = true;

  var seen = {};
  var uris = [];
  songs.forEach(function(s) {
    if (s.albumArtUri && !seen[s.albumArtUri]) {
      seen[s.albumArtUri] = true;
      uris.push(s.albumArtUri);
    }
  });
  // This used to raise the cap to fit every unique cover, so that none were
  // evicted while loading. That is what made the cache unbounded: on a big
  // library it holds every cover for the life of the app. Scrolling back now
  // re-reads an evicted cover from IndexedDB in about 5ms, which is a far
  // better trade than being the largest app on the phone when Android starts
  // reclaiming memory.
  var idx = 0;
  var active = 0;
  var MAX = 4; // 4 concurrent reads avoids memory spike on low-end devices

  function finish() { active--; pump(); }
  function pump() {
    while (active < MAX && idx < uris.length) {
      var uri = uris[idx++];
      if (artCache[uri] || artInFlight[uri]) continue;
      active++;
      fetchThumbnail(uri).then(finish, finish);
    }
    if (active === 0) _artBgLoading = false;
  }
  pump();
}

// Batch-fetch all missing arts for a VS window in a SINGLE IDB transaction.
// Covers both the visible window [start, end) and an optional read-ahead range
// [end, readAheadEnd) so one transaction serves both — ~5ms total vs N×5ms.
// After the sync URI collection, data/seen fall out of scope before IDB starts.
function batchPrefetchWindowArt(data, start, end, rowsId, readAheadEnd) {
  var missing = [];
  var seen = {};
  var limit = (readAheadEnd !== undefined) ? readAheadEnd : end;
  for (var i = start; i < limit; i++) {
    var item = data[i];
    if (!item) continue;
    var uris = item.albumArtUris ? item.albumArtUris : (item.albumArtUri ? [item.albumArtUri] : []);
    for (var j = 0; j < uris.length; j++) {
      var uri = uris[j];
      // A data: cover is already in hand — there is nothing to look up.
      if (uri && uri.indexOf('data:') === 0) continue;
      if (uri && !seen[uri] && !artCache[uri] && !artInFlight[uri]) {
        seen[uri] = true;
        missing.push(uri);
      }
    }
  }
  // data, seen, start, end freed here — only missing[] enters the async closure
  if (missing.length) _fetchMissingArt(missing, rowsId);
}

// Separate function so the large data array isn't kept alive by the IDB closure.
function _fetchMissingArt(missing, rowsId) {
  openArtDb().then(function(db) {
    var tx = db.transaction(ART_STORE_NAME, 'readonly');
    var store = tx.objectStore(ART_STORE_NAME);
    var pending = missing.length;
    missing.forEach(function(uri) {
      var req = store.get(uri);
      req.onsuccess = function() {
        if (req.result) artCacheSet(uri, req.result);
        if (!--pending && rowsId) _scheduleApplyArt(rowsId);
      };
      req.onerror = function() {
        if (!--pending && rowsId) _scheduleApplyArt(rowsId);
      };
    });
  }).catch(function() {});
}

// Debounce DOM art-application to one pass per animation frame — multiple
// concurrent batch completions collapse into a single querySelectorAll scan.
var _applyArtScheduled = Object.create(null);
function _scheduleApplyArt(rowsId) {
  if (_applyArtScheduled[rowsId]) return;
  _applyArtScheduled[rowsId] = true;
  requestAnimationFrame(function() {
    _applyArtScheduled[rowsId] = false;
    _applyArtToRows(document.getElementById(rowsId));
  });
}

function _applyArtToRows(rows) {
  if (!rows) return;
  rows.querySelectorAll('.art-lazy[data-lazy-uri]').forEach(function(el) {
    if (el.dataset.loaded) return;
    var uris = (el.dataset.lazyUri || '').split('|').filter(Boolean);
    if (uris.length && uris.every(function(u) { return artCache[u]; })) {
      applyArt(el, uris.map(function(u) { return artCache[u]; }));
    }
  });
}

function loadLazyEl(el) {
  var urisStr = el.dataset.lazyUri || '';
  var uris = urisStr.split('|').filter(Boolean);
  if (!uris.length) return;
  if (uris.every(function(u) { return artCache[u]; })) {
    applyArt(el, uris.map(function(u) { return artCache[u]; }));
    return;
  }
  Promise.all(uris.map(fetchThumbnail)).then(function(dataUrls) {
    if (!el.dataset.loaded) applyArt(el, dataUrls);
  });
}

function initLazyArt(container) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;

  var lazies = container.querySelectorAll('.art-lazy[data-lazy-uri]');
  if (!lazies.length) return;

  if (!window.IntersectionObserver) {
    lazies.forEach(loadLazyEl);
    return;
  }

  // Disconnect any previous observer on this container before creating a new one
  if (container._lazyObs) { container._lazyObs.disconnect(); container._lazyObs = null; }

  var obs = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (entry.isIntersecting) { obs.unobserve(entry.target); loadLazyEl(entry.target); }
    });
  }, { rootMargin: '4000px' });
  container._lazyObs = obs;

  lazies.forEach(function(el) {
    var uris = (el.dataset.lazyUri || '').split('|').filter(Boolean);
    if (uris.length && uris.every(function(u) { return artCache[u]; })) {
      applyArt(el, uris.map(function(u) { return artCache[u]; }));
    } else {
      obs.observe(el);
    }
  });
}

// ─── Virtual Scroll (Songs Tab) ───
// Only renders the visible window (~60 rows) to keep 15k song lists instant.

var VS_ROW_H = 73;        // px per song row — padding(12+12) + art(48) + border-bottom(1)
var VS_ARTIST_ROW_H = 80; // px per artist row (56px art + 12+12 padding)
var VS_BUFFER = 25;  // extra rows rendered above and below the viewport
var _vsData = null;
var _vsRenderedStart = 0;
var _vsScrollFn = null;

// Artist list virtual scroll state
var _vsArtistData    = null;
var _vsArtistStart   = -9999;
var _vsArtistScrollFn = null;
var _vsArtistLetterIdx = null; // letter → first row index for alphabet jump
var _savedArtistScroll = 0;   // restored when returning from artist detail

function cleanupVirtualScroll() {
  if (_vsScrollFn) {
    var mc = document.getElementById('mainContent');
    if (mc) mc.removeEventListener('scroll', _vsScrollFn);
    _vsScrollFn = null;
  }
  _vsData = null;
}

function cleanupArtistVS() {
  if (_vsArtistScrollFn) {
    var mc = document.getElementById('mainContent');
    if (mc) mc.removeEventListener('scroll', _vsArtistScrollFn);
    _vsArtistScrollFn = null;
  }
  _vsArtistData = null;
  _vsArtistLetterIdx = null;
}

// Which window one of these lists should draw first.
//
// They all used to start at row 0 whatever the container was doing. Switching
// tabs does not reset the scroll position, so a new list rendered into a
// container still carrying the offset of the tab before it drew its first rows
// thousands of pixels above the view — and nothing redrew until something
// scrolled, because only a scroll event asks for a new window. On a library
// big enough for that offset to be real the screen simply sat blank, and the
// way out was to switch away and come back.
//
// The resize handlers already worked the window out from the live offset. This
// is the same sum, done once more at the start.
function _vsFirstStart(outerId, rowH) {
  var main = document.getElementById('mainContent');
  var outer = document.getElementById(outerId);
  if (!main || !outer || !rowH) return 0;
  return Math.max(0, Math.floor((main.scrollTop - outer.offsetTop) / rowH) - VS_BUFFER);
}

function initVirtualScroll(vsRows, sorted) {
  _vsData = sorted;
  _vsRenderedStart = -9999;
  var main = document.getElementById('mainContent');
  _vsScrollFn = function() {
    var vsOuter = document.getElementById('vsOuter');
    if (!vsOuter) { cleanupVirtualScroll(); return; }
    var relScroll = main.scrollTop - vsOuter.offsetTop;
    var newStart = Math.max(0, Math.floor(relScroll / VS_ROW_H) - VS_BUFFER);
    if (newStart > 0 && Math.abs(newStart - _vsRenderedStart) < Math.floor(VS_BUFFER / 2)) return;
    _vsRenderedStart = newStart;
    renderVsWindow(newStart);
  };
  main.addEventListener('scroll', _vsScrollFn, { passive: true });
  _vsRenderedStart = _vsFirstStart('vsOuter', VS_ROW_H);
  renderVsWindow(_vsRenderedStart);
}

function renderVsWindow(start) {
  if (!_vsData) return;
  var rows = document.getElementById('vsRows');
  if (!rows) { cleanupVirtualScroll(); return; }
  var end = Math.min(_vsData.length, start + VS_BUFFER * 2 + 20);
  var parts = [];
  for (var i = start; i < end; i++) {
    parts.push(songRowHTML(_vsData[i], currentSong && currentSong.id === _vsData[i].id, true));
  }
  rows.innerHTML = parts.join('');
  rows.style.top = (start * VS_ROW_H) + 'px';
  initLazyArt(rows);
  if (_msMode) _msRefreshUI();   // re-tick rows that have just been rebuilt
  // One IDB transaction covers visible window + read-ahead range
  var naEnd = Math.min(_vsData.length, end + VS_BUFFER * 2 + 20);
  batchPrefetchWindowArt(_vsData, start, end, 'vsRows', naEnd);
}

function artistRowHTML(a) {
  var artEl = (a.albumArtUris && a.albumArtUris.length > 0)
    ? '<div class="art-lazy" data-lazy-uri="' + escHtml(a.albumArtUris.join('|')) + '" data-size="56" data-round="1" style="width:56px;height:56px;flex-shrink:0;border-radius:50%;overflow:hidden;">' + artHTML(a.name, 56, true) + '</div>'
    : artHTML(a.name, 56, true);
  var menuBtn = '<button class="artist-menu-btn" data-artist-menu="' + escHtml(a.name) + '">&#8942;</button>';
  return '<div class="artist-row" data-artist="' + escHtml(a.name) + '">'
    + artEl
    + '<div class="song-info">'
    + '<div class="artist-name">' + escHtml(a.name) + '</div>'
    + '<div class="artist-meta">' + a.albumCount + ' ' + (a.albumCount === 1 ? 'Album' : 'Albums') + ' &bull; ' + a.songCount + ' ' + (a.songCount === 1 ? 'Song' : 'Songs') + '</div>'
    + '</div>'
    + menuBtn
    + '</div>';
}

function initArtistVS(container, artists) {
  _vsArtistData  = artists;
  _vsArtistStart = -9999;
  var main = document.getElementById('mainContent');
  _vsArtistScrollFn = function() {
    var outer = document.getElementById('vsArtistOuter');
    if (!outer) { cleanupArtistVS(); return; }
    var relScroll = main.scrollTop - outer.offsetTop;
    var newStart = Math.max(0, Math.floor(relScroll / VS_ARTIST_ROW_H) - VS_BUFFER);
    if (newStart > 0 && Math.abs(newStart - _vsArtistStart) < Math.floor(VS_BUFFER / 2)) return;
    _vsArtistStart = newStart;
    renderArtistVsWindow(newStart);
  };
  main.addEventListener('scroll', _vsArtistScrollFn, { passive: true });
  _vsArtistStart = _vsFirstStart('vsArtistOuter', VS_ARTIST_ROW_H);
  renderArtistVsWindow(_vsArtistStart);
}

function renderArtistVsWindow(start) {
  if (!_vsArtistData) return;
  var rows = document.getElementById('vsArtistRows');
  if (!rows) { cleanupArtistVS(); return; }
  var end = Math.min(_vsArtistData.length, start + VS_BUFFER * 2 + 20);
  var parts = [];
  for (var i = start; i < end; i++) parts.push(artistRowHTML(_vsArtistData[i]));
  rows.innerHTML = parts.join('');
  rows.style.top = (start * VS_ARTIST_ROW_H) + 'px';
  initLazyArt(rows);
  // One IDB transaction covers visible window + read-ahead range
  var naEnd = Math.min(_vsArtistData.length, end + VS_BUFFER * 2 + 20);
  batchPrefetchWindowArt(_vsArtistData, start, end, 'vsArtistRows', naEnd);
}

// ─── Swipe Gestures (song rows) ───
// Swipe right → add to queue  |  swipe left → toggle favorite

var _swipeGestureEls = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
function initSwipeGestures(el) {
  if (_swipeGestureEls) {
    if (_swipeGestureEls.has(el)) return;
    _swipeGestureEls.add(el);
  }
  var startX = 0, startY = 0, activeEl = null, decided = false, swipeDx = 0;

  el.addEventListener('touchstart', function(e) {
    var row = e.target.closest('.song-row[data-id]');
    if (!row) return;
    activeEl = row;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    decided = false;
    swipeDx = 0;
    row.style.transition = '';
  }, { passive: true });

  el.addEventListener('touchmove', function(e) {
    if (!activeEl) return;
    if (activeEl.isConnected === false) { activeEl = null; return; }
    var tdx = e.touches[0].clientX - startX;
    var tdy = e.touches[0].clientY - startY;
    if (!decided) {
      if (Math.abs(tdx) < 8 && Math.abs(tdy) < 8) return;
      decided = true;
      if (Math.abs(tdy) >= Math.abs(tdx)) { activeEl = null; return; }
    }
    e.preventDefault();
    swipeDx = Math.max(-110, Math.min(110, tdx));
    activeEl.style.transform = 'translateX(' + swipeDx + 'px)';
    if (swipeDx > 30) activeEl.style.background = 'rgba(76,175,80,0.15)';
    else if (swipeDx < -30) activeEl.style.background = 'rgba(0,168,158,0.15)';
    else activeEl.style.background = '';
  }, { passive: false });

  el.addEventListener('touchend', function() {
    if (!activeEl || !decided) { activeEl = null; return; }
    var row = activeEl;
    var finalDx = swipeDx;
    activeEl = null;
    row.style.transition = 'transform 0.22s ease, background 0.22s';
    row.style.transform = '';
    row.style.background = '';
    if (finalDx > 60) {
      var s = songMap[row.dataset.id];
      if (s) {
        if (!currentSong) { playSong(s, _vsData || [s]); }
        else { addToQueue([s]); showToast('+ Added to queue'); }
      }
    } else if (finalDx < -60) {
      var s = songMap[row.dataset.id];
      if (s) {
        s.fav = !s.fav; _countsCache = null; saveLibraryLater();
        showToast(s.fav ? '❤ Favorited' : 'Removed from favorites');
        var favBtn = row.querySelector('[data-fav]');
        if (favBtn) { favBtn.innerHTML = heartSvg(s.fav, 20); favBtn.className = 'song-fav' + (s.fav ? ' active' : ''); }
      }
    }
  }, { passive: true });

  el.addEventListener('touchcancel', function() {
    if (activeEl) {
      activeEl.style.transition = 'transform 0.22s ease';
      activeEl.style.transform = '';
      activeEl.style.background = '';
      activeEl = null;
    }
  }, { passive: true });
}

// Deduplicated 600px HD art fetch — ensures only one native read fires per URI
// even when playSong() and renderNowPlaying() both request art at the same time.
var _artHdInFlight = {};

function fetchHdArt(uri) {
  if (!uri || typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return Promise.resolve('');
  if (artCacheHD[uri]) return Promise.resolve(artCacheHD[uri]);
  if (_artHdInFlight[uri]) return _artHdInFlight[uri];
  var p = NativeBridge.readAlbumArt(uri, 600).then(function(data) {
    delete _artHdInFlight[uri];
    if (data) artHdCacheSet(uri, data);
    return data || '';
  }).catch(function() { delete _artHdInFlight[uri]; return ''; });
  _artHdInFlight[uri] = p;
  return p;
}

function extractArtColors(imgEl) {
  try {
    var canvas = document.createElement('canvas');
    var sz = 64;
    canvas.width = sz; canvas.height = sz;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(imgEl, 0, 0, sz, sz);
    var px = ctx.getImageData(0, 0, sz, sz).data;
    var buckets = {};
    for (var i = 0; i < px.length; i += 4) {
      var r = Math.round(px[i] / 32) * 32;
      var g = Math.round(px[i + 1] / 32) * 32;
      var b = Math.round(px[i + 2] / 32) * 32;
      var lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      if (hi < 40 || lo > 215 || hi - lo < 35) continue;
      var k = r + ',' + g + ',' + b;
      buckets[k] = (buckets[k] || 0) + 1;
    }
    var keys = Object.keys(buckets).sort(function(a, b) { return buckets[b] - buckets[a]; });
    var out = [];
    for (var j = 0; j < keys.length && out.length < 2; j++) {
      var c = keys[j].split(',').map(Number);
      if (out.length === 0) { out.push(c); continue; }
      var d = out[0];
      var dist = Math.sqrt(Math.pow(c[0]-d[0],2)+Math.pow(c[1]-d[1],2)+Math.pow(c[2]-d[2],2));
      if (dist > 70) out.push(c);
    }
    if (out.length === 0) out = [[0,168,158],[0,200,190]];
    if (out.length === 1) out.push([Math.min(out[0][0]+40,255), out[0][1], Math.max(out[0][2]-20,0)]);
    return out;
  } catch(e) {
    return [[0,168,158],[0,200,190]];
  }
}

function applyArtColors(colors) {
  var np = document.getElementById('nowPlaying');
  if (!np) return;
  var c1 = colors[0], c2 = colors[1];
  np.style.setProperty('--art-c1-glow', 'rgba('+c1[0]+','+c1[1]+','+c1[2]+',0.55)');
  np.style.setProperty('--art-c2-glow', 'rgba('+c2[0]+','+c2[1]+','+c2[2]+',0.28)');
}

function sampleAndApplyArtColors(dataSrc) {
  var img = new Image();
  img.onload = function() { applyArtColors(extractArtColors(img)); img = null; };
  img.src = dataSrc;
}

// Apply HD art to the Now Playing panel, preserving the lyrics overlay child.
// Called from both loadCurrentSongArt and renderNowPlaying so the logic stays in one place.
function applyHdArtToNP(uri, data) {
  if (!data || !showNowPlaying || !currentSong || currentSong.albumArtUri !== uri) return;
  // Don't overwrite custom user art with cached MediaStore art
  if (currentSong.art && currentSong.art.startsWith('data:')) return;
  var imgEl = document.getElementById('npArtImgEl');
  if (imgEl) {
    imgEl.src = data;
  } else {
    var artEl = document.getElementById('npArtImg');
    if (artEl) {
      var overlay = document.getElementById('npArtLyrics');
      var newImg = document.createElement('img');
      newImg.id = 'npArtImgEl';
      newImg.src = data;
      newImg.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
      Array.from(artEl.childNodes).forEach(function(c) { if (c !== overlay) artEl.removeChild(c); });
      artEl.insertBefore(newImg, overlay || null);
    }
  }
  var bg = document.getElementById('npBgBlur');
  if (bg) bg.style.backgroundImage = 'url(' + data + ')';
  sampleAndApplyArtColors(data);
}

function loadCurrentSongArt(song) {
  if (!song || !song.albumArtUri) return;
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  var uri = song.albumArtUri;
  // 192px thumbnail → mini player + media session
  fetchThumbnail(uri).then(function(data) {
    if (!data || !currentSong || currentSong.albumArtUri !== uri) return;
    if (currentSong.art && currentSong.art.startsWith('data:')) return;
    if (!showNowPlaying) {
      var el = document.getElementById('miniArt');
      if (el) {
        el.innerHTML = '<img src="' + data + '" style="width:48px;height:48px;object-fit:cover;border-radius:6px;flex-shrink:0;">';
        _miniLastSongId = '';
      }
    }
    updateMediaSession();
  });
  // 600px HD → NP hero + media session; uses shared fetchHdArt to deduplicate the
  // native read when playSong() and renderNowPlaying() both kick off simultaneously
  fetchHdArt(uri).then(function(data) {
    if (!data || !currentSong || currentSong.albumArtUri !== uri) return;
    updateMediaSession();
    applyHdArtToNP(uri, data);
  });
}

// ─── LRClib Lyrics Fetch ───

function _lrcFetch(url) {
  var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = ctrl ? setTimeout(function() { ctrl.abort(); }, 10000) : null;
  return fetch(url, ctrl ? { signal: ctrl.signal } : {})
    .then(function(res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) return null;
      return res.json();
    })
    .catch(function() { if (timer) clearTimeout(timer); return null; });
}

function _lrcResult(data) {
  if (!data) return null;
  if (data.syncedLyrics || data.plainLyrics) {
    return { syncedLyrics: data.syncedLyrics || '', plainLyrics: data.plainLyrics || '' };
  }
  return null;
}

function fetchLRCLibLyrics(song) {
  // Strip feat. from both artist and title for cleaner matching
  var artist = (song.albumArtist || song.artist || '').replace(/\s+[\(\[]?(?:ft\.?|feat\.?|featuring)[^\)\]\n]*/i, '').trim();
  var title  = (song.title  || '').replace(/\s+[\(\[]?(?:ft\.?|feat\.?|featuring)[^\)\]\n]*/i, '').trim();
  if (!artist || !title) return Promise.resolve(null);

  var params = '?artist_name=' + encodeURIComponent(artist) + '&track_name=' + encodeURIComponent(title);

  // Step 1: exact get WITHOUT duration — duration mismatch causes silent 404 failures
  return _lrcFetch('https://lrclib.net/api/get' + params).then(function(data) {
    var r = _lrcResult(data);
    if (r) return r;
    // Step 2: fuzzy search — more lenient, returns ranked array
    return _lrcFetch('https://lrclib.net/api/search' + params).then(function(results) {
      if (!Array.isArray(results)) return null;
      for (var i = 0; i < results.length; i++) {
        var r2 = _lrcResult(results[i]);
        if (r2) return r2;
      }
      return null;
    });
  });
}

// ─── NP Lyrics Panel Helpers ───

function bindSyncedLyricsClicks(container) {
  var sc = container.querySelector('#syncedLyricsContainer');
  if (!sc) return;
  sc.querySelectorAll('.lyric-line').forEach(function(line) {
    line.onclick = function() {
      var t = parseFloat(line.dataset.time);
      if (!isNaN(t) && currentSong && currentSong.url) {
        seekTo(t);
        if (!isPlaying) togglePlay();
      }
    };
  });
}

function applyLyricsToNPPanel(song) {
  if (!showNowPlaying || !currentSong || currentSong.id !== song.id) return;
  var overlay = document.getElementById('npArtLyrics');
  if (!overlay) return;
  var newLines = parseLRC(song.syncedLyrics);
  lyricsLines = newLines;
  currentLyricIdx = -1;
  lyricsVisible = newLines.length > 0;
  _lyricItems = null; // invalidate NodeList cache
  if (newLines.length > 0) {
    overlay.innerHTML = buildSyncedLyricsHTML();
    overlay.classList.remove('np-art-lyrics-hidden');
    bindSyncedLyricsClicks(overlay);
    updateSyncedLyrics(currentTime);
  } else if (song.lyrics && song.lyrics.trim()) {
    overlay.innerHTML = '<div class="plain-lyrics-scroll"><div class="lyrics-text">'
      + escHtml(song.lyrics).replace(/\\n/g, '<br>').replace(/\n/g, '<br>')
      + '</div></div>';
    overlay.classList.remove('np-art-lyrics-hidden');
  } else {
    overlay.classList.add('np-art-lyrics-hidden');
  }
}

// ─── Gapless Preload ───

/**
 * Where the given song sits in the queue.
 *
 * Matching on id alone was not enough once the player could come back before
 * the library had loaded. The stand-in built from saved state carries a fresh
 * id that matches nothing, so every one of these lookups returned -1 — and
 * peekNextSong returning null means NO GAPLESS PRELOAD. Next then had to open
 * the file from scratch, which is the second of silence you could feel, and
 * it happened on every return from another app.
 *
 * The filename is the one thing that survives a reload and names the same
 * file, so it is the fallback. Ids are per-load and the only reason they are
 * tried first is that comparing them is cheaper and they are unique.
 */
function _queueIndexOf(song) {
  if (!song || !queue.length) return -1;
  for (var i = 0; i < queue.length; i++) if (queue[i].id === song.id) return i;
  if (!song.fn) return -1;
  for (var j = 0; j < queue.length; j++) if (queue[j].fn === song.fn) return j;
  return -1;
}

// Whatever `queue[idx + 1]` is — shuffle included.
//
// This used to bail out whenever shuffle was on, which dated from a shuffle
// that picked a random song at the moment you pressed Next: back then there
// genuinely was no "next song" to load ahead of time. Shuffle has not worked
// that way for a long time. playSong shuffles the rest of the queue in place,
// and handleNext then takes queue[idx + 1] exactly as it does unshuffled — so
// the next song is just as knowable either way.
//
// Leaving the old guard in meant that with shuffle on NOTHING was ever
// preloaded and the gapless handoff in handleNext could never fire, so every
// single track change re-opened a file from cold. That is the "next is slower
// than it used to be".
function peekNextSong() {
  if (!currentSong || queue.length === 0 || repeatMode === 'one') return null;
  var idx = _queueIndexOf(currentSong);
  if (idx < 0 || idx >= queue.length - 1) return null;
  return queue[idx + 1];
}

function maybePreloadNext() {
  // With the native engine there is nothing to preload into. audioPreload is a
  // browser <audio> element, and the native player never reads from it — so
  // this would pull an entire file through the very internal HTTP server the
  // native engine exists to stop using, competing with the song actually
  // playing. ExoPlayer does its own buffering.
  //
  // Worth being precise about what is given up, because it is less than it
  // looks. The handoff below does not hand the preloaded audio over either:
  // as the note there records, `audio.src = savedUrl` assigns to the MAIN
  // element and assigning src always starts a fresh load, so the preloaded
  // copy in the other element is never used. All the preload ever bought was a
  // warm file cache, measured there at 286ms against 263ms — around twenty
  // milliseconds. Track changes on this engine take the playSong path instead,
  // which is the one that keeps the history for Previous, the play count and
  // the last-played stamp, so nothing is lost but those twenty milliseconds.
  if (audio && audio.nativeEngine) return;
  var next = peekNextSong();
  if (!next || !next.url) return;
  if (preloadedUrl === next.url) return;
  preloadedUrl = next.url;
  preloadedSong = next;
  audioPreload.src = next.url;
  audioPreload.load();
}

// Arm the preload as soon as the current file is playable, instead of leaving
// it to a timeupdate that only fires once the track is past 4 seconds. One
// listener at a time: flicking through songs calls this repeatedly and each
// new track supersedes the last. 'canplay' is the point the current file has
// stopped waiting on the disk, so fetching the next can no longer slow it.
var _preloadArmTimer = null;
function _armPreloadNow() {
  clearTimeout(_preloadArmTimer);
  audio.removeEventListener('canplay', _armPreloadNow);
  maybePreloadNext();
}
function _armPreloadWhenReady() {
  clearTimeout(_preloadArmTimer);
  audio.removeEventListener('canplay', _armPreloadNow);
  if (audio.readyState >= 3) { maybePreloadNext(); return; }
  audio.addEventListener('canplay', _armPreloadNow, { once: true });
  // A file that never reports canplay — missing, or unreadable — must not
  // leave the next song unprepared for good.
  _preloadArmTimer = setTimeout(_armPreloadNow, 1500);
}

// ─── Media Session (lock screen / notification controls) ───

// Track last-pushed native notification state to avoid redundant bridge calls
var _lastNotifKey = '';

function updateMediaSession() {
  if (!currentSong) return;
  var artUri = currentSong.albumArtUri;
  // Custom data: art (user changed it) takes priority over the MediaStore cache
  var artData = (currentSong.art && currentSong.art.startsWith('data:')) ? currentSong.art
              : (artUri && artCacheHD[artUri]) ? artCacheHD[artUri]
              : (artUri && artCache[artUri]) ? artCache[artUri] : '';
  var sessionAlbum = (currentSong.album && currentSong.album !== 'Unknown Album') ? currentSong.album : '';
  // Push to native Android notification — fires regardless of Web MediaSession API availability
  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
    var notifKey = (currentSong.id || '') + '|' + (isPlaying ? '1' : '0') + '|' + (artData ? '1' : '0');
    if (notifKey !== _lastNotifKey) {
      _lastNotifKey = notifKey;
      NativeBridge.updateMediaNotification({
        title:    currentSong.title  || '',
        artist:   currentSong.artist || '',
        album:    sessionAlbum,
        art:      artData,
        playing:  isPlaying,
        position: Math.round(currentTime * 1000),
        duration: Math.round((duration || 0) * 1000),
      });
    }
  }
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title:  currentSong.title  || '',
    artist: currentSong.artist || '',
    album:  sessionAlbum,
    artwork: artData ? [{ src: artData, sizes: '512x512', type: 'image/jpeg' }] : []
  });
  navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  if (navigator.mediaSession.setPositionState && duration > 0) {
    try {
      navigator.mediaSession.setPositionState({ duration: duration, playbackRate: playbackRate, position: Math.min(currentTime, duration) });
    } catch(e) {}
  }
}

function initMediaSession() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.setActionHandler('play',          function() { if (!isPlaying) togglePlay(); });
  navigator.mediaSession.setActionHandler('pause',         function() { if (isPlaying) togglePlay(); });
  navigator.mediaSession.setActionHandler('previoustrack', handlePrev);
  navigator.mediaSession.setActionHandler('nexttrack',     handleNext);
  navigator.mediaSession.setActionHandler('seekto',        function(d) {
    if (d.seekTime !== undefined) { seekTo(d.seekTime); updateMediaSession(); }
  });
  navigator.mediaSession.setActionHandler('seekforward',   function(d) { seekTo(Math.min(duration, currentTime + (d.seekOffset || 10))); });
  navigator.mediaSession.setActionHandler('seekbackward',  function(d) { seekTo(Math.max(0, currentTime - (d.seekOffset || 10))); });
}

/**
 * Artwork, falling back to a gradient placeholder when it will not load.
 *
 * The fallback used to be an inline onerror handler with the song's own title
 * pasted into it as a JavaScript string literal. Apostrophes were escaped;
 * backslashes were not. A title containing a backslash followed by an
 * apostrophe therefore closed the string, and everything after it ran as code
 * — inside a WebView that holds the API key and can reach the native bridge.
 * A tag in a downloaded file was enough to do it.
 *
 * There is no JavaScript in this markup now. The fallback text travels in a
 * data attribute and is read back with getAttribute(), which returns the text
 * itself and never parses it. The delegated listener below does the swap.
 *
 * The src is escaped for the same reason. customArtOnly() admits any string
 * beginning "data:", so an imported backup could carry one containing a quote,
 * close the attribute and open an event handler of its own.
 */
function imgOrArt(url, text, size, round, cls) {
  var safeUrl = safeArtUrl(url);
  if (safeUrl) {
    var r = round ? 'border-radius:50%;' : 'border-radius:8px;';
    return '<img src="' + escHtml(safeUrl) + '" class="song-art' + (cls ? ' ' + cls : '')
      + '" style="width:' + size + 'px;height:' + size + 'px;' + r + 'object-fit:cover;"'
      + ' data-art-fallback="' + escHtml(text) + '"'
      + ' data-art-size="' + (parseInt(size) || 48) + '"'
      + ' data-art-round="' + (round ? 1 : 0) + '"'
      + (cls ? ' data-art-cls="' + escHtml(cls) + '"' : '')
      + '>';
  }
  return artHTML(text, size, round, cls);
}

// An error event does not bubble, so this listens in the capture phase. One
// listener covers every cover the app will ever draw, including those added
// long after this runs, which is why nothing had to change at the call sites.
document.addEventListener('error', function(e) {
  var el = e.target;
  if (!el || el.tagName !== 'IMG' || !el.hasAttribute('data-art-fallback')) return;
  el.outerHTML = artHTML(
    el.getAttribute('data-art-fallback') || '',
    parseInt(el.getAttribute('data-art-size')) || 48,
    el.getAttribute('data-art-round') === '1',
    el.getAttribute('data-art-cls') || ''
  );
}, true);

function showToast(msg, duration) {
  var old = document.querySelector('.toast-msg');
  if (old) old.remove();
  var t = document.createElement('div');
  t.className = 'toast-msg';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(function() { t.classList.add('fade-out'); setTimeout(function() { t.remove(); }, 300); }, duration || 2500);
}

// Save a text file where the user can actually find it.
//
// The Android WebView has no DownloadListener, so an <a download> pointing at a
// blob URL is silently dropped — on the phone we must write through the native
// plugin instead. The blob path is kept for running in a normal browser.
// onDone(ok, whereOrError) always fires, so callers never claim a silent failure
// was a success.
/**
 * Write a file from pieces, so nothing ever exists whole.
 *
 * `parts` is an array of functions, each returning a small piece of the file
 * in order. They are called one at a time and the result is written out, so
 * the largest thing in memory is one piece rather than the finished file.
 *
 * This exists because Export Backup stopped working on a large library, and
 * not because anything broke: the backup simply grew past what the old path
 * could carry. That path took the finished text in a single call, and the same
 * content then existed four times at once -- the string here, the escaped copy
 * made to carry it across, the Java String that arrives at two bytes a
 * character, and the byte array written out. A few megabytes of backup became
 * tens of megabytes of live allocation, on a phone already holding the
 * library. It did not fail cleanly: the app stopped responding and Android
 * took it away, which is what being kicked out looks like from the outside.
 */
var _FILE_CHUNK_CHARS = 131072;   // ~128k characters a write

/**
 * Leave a trail through the export that survives the app being killed.
 *
 * When Android takes the app away there is nothing left to ask: no error, no
 * toast, no log — it simply is not running any more, and from the outside
 * every cause looks identical. localStorage is written synchronously to disk,
 * so a note left here is still there at the next launch, and the last stage
 * reached says where it stopped.
 *
 * Cleared the moment the backup succeeds, so a trail that is still present is
 * by definition one that did not finish.
 */
var _EXPORT_STAGE_KEY = 'mymusic_export_stage';

function _exportStage(stage, detail) {
  try {
    localStorage.setItem(_EXPORT_STAGE_KEY, JSON.stringify({
      stage: stage,
      detail: detail || null,
      at: Date.now(),
    }));
  } catch (e) {}
}

function _exportStageClear() {
  try { localStorage.removeItem(_EXPORT_STAGE_KEY); } catch (e) {}
}

/** What the last unfinished export got as far as, or null. */
function _exportStageLast() {
  try {
    var raw = localStorage.getItem(_EXPORT_STAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function saveTextFileStreamed(fileName, mimeType, parts, onDone) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()
      || !NativeBridge.fileBegin) {
    // In a browser there is no bridge to spare, so build it and save normally.
    var whole = '';
    for (var i = 0; i < parts.length; i++) whole += parts[i]();
    saveTextFile(fileName, whole, mimeType, onDone);
    return;
  }
  NativeBridge.fileBegin(fileName, mimeType).then(function(r) {
    var token = r && r.token;
    if (!token) throw new Error('could not start the file');
    var i = 0, buf = '';
    function step() {
      while (i < parts.length && buf.length < _FILE_CHUNK_CHARS) buf += parts[i++]();
      if (!buf) {
        return NativeBridge.fileEnd(token).then(function(e) {
          onDone(true, (e && e.path) || ('Downloads/' + fileName));
        });
      }
      var chunk = buf;
      buf = '';
      return NativeBridge.fileChunk(token, chunk).then(step);
    }
    return step().catch(function(err) {
      // A backup that stopped halfway is worse than none: it would restore
      // quietly and leave out everything after the point it failed.
      return NativeBridge.fileAbort(token).then(function() { throw err; });
    });
  }).catch(function(err) {
    onDone(false, (err && err.message) ? err.message : 'could not save file');
  });
}

function saveTextFile(fileName, text, mimeType, onDone) {
  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
    NativeBridge.saveToDownloads(fileName, text, mimeType).then(function(r) {
      onDone(true, (r && r.path) || ('Downloads/' + fileName));
    }).catch(function(err) {
      onDone(false, (err && err.message) ? err.message : 'could not save file');
    });
    return;
  }
  try {
    var blob = new Blob([text], { type: mimeType || 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(function() { URL.revokeObjectURL(url); a.remove(); }, 1000);
    onDone(true, fileName);
  } catch (err) {
    onDone(false, 'could not save file');
  }
}

// Show a one-time battery optimization banner for Samsung/Android users.
// Once dismissed or acted on it never appears again (stored in localStorage).
// The copy of this app from before 1.9.0, when the identity had to change off
// com.muzioai.app. Android treats a different applicationId as a different app,
// so that one is still installed, nothing released here can update it, and it
// carries the same name and the same icon. Open it by mistake and you get an old
// version with an update prompt that never goes away — you update, it updates
// this app, and the old icon is unchanged next time. The only way out is to
// remove it, so say so plainly and offer the button.
var LEGACY_PACKAGE = 'com.muzioai.app';

function maybeShowLegacyAppBanner() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  if (!NativeBridge.isLegacyAppInstalled) return;
  try { if (localStorage.getItem('muzio_legacy_banner_done')) return; } catch (e) {}
  NativeBridge.isLegacyAppInstalled(LEGACY_PACKAGE).then(function(res) {
    if (!res || !res.installed) return;
    if (document.querySelector('.battery-banner')) return;   // one banner at a time
    var b = document.createElement('div');
    b.className = 'battery-banner';
    b.innerHTML = '<div class="battery-banner-text">'
      + '<div class="battery-banner-title">&#9888; An older My Music is still installed</div>'
      + '<div class="battery-banner-sub">It cannot be updated and looks identical to this one. '
      + 'Opening it by mistake shows an old version that keeps asking to update.</div>'
      + '</div>'
      + '<button class="battery-banner-fix">Remove</button>'
      + '<button class="battery-banner-dismiss">&#10005;</button>';
    document.body.appendChild(b);
    b.querySelector('.battery-banner-fix').onclick = function() {
      b.remove();
      // Not marked done: Android's uninstall dialog can be cancelled, and the
      // old copy is still there if it is. The banner comes back next launch,
      // and stops coming back once the package is actually gone.
      NativeBridge.uninstallPackage(LEGACY_PACKAGE).catch(function() {
        showToast('Could not open the uninstall screen — remove "My Music" v1.8.4 from Settings › Apps', 5000);
      });
    };
    b.querySelector('.battery-banner-dismiss').onclick = function() {
      try { localStorage.setItem('muzio_legacy_banner_done', '1'); } catch (e) {}
      b.remove();
    };
  }).catch(function() {});
}

/**
 * The one setting that decides whether music survives leaving the app.
 *
 * This used to ask once in a lifetime. A flag was written the first time the
 * banner was shown OR dismissed OR the exemption was found to be on, and from
 * then on the function returned on its first line and never asked Android
 * anything again. It was also only called from inside the first scan's success
 * branch, so on later launches it did not run at all.
 *
 * Battery exemption is not a thing you set once. Android and Samsung's own
 * battery manager take it back — after an update, after a spell of not using
 * the app, or when "put unused apps to sleep" sweeps it up. When that happened
 * the app went quiet about it forever: playback started dying in the
 * background again and nothing on screen connected the two. "I could have
 * sworn I had that fixed" is exactly what this produces.
 *
 * So: ask Android every time, and treat a dismissal as "not now" rather than
 * "never". If the exemption is on, any snooze is cleared, so losing it later
 * brings the banner straight back.
 */
var BATT_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;   // a fortnight

function maybeShowBatteryBanner() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  NativeBridge.isBatteryOptimizationExempt().then(function(res) {
    var existing = document.querySelector('.battery-banner');
    if (res && res.exempt) {
      // Settled. Drop the snooze so a later revocation is caught at once
      // rather than a fortnight afterwards.
      try { localStorage.removeItem('muzio_battery_snooze'); } catch (e) {}
      if (existing) existing.remove();
      return;
    }
    var snoozed = parseInt(localStorage.getItem('muzio_battery_snooze') || '0', 10);
    if (snoozed && (Date.now() - snoozed) < BATT_SNOOZE_MS) return;
    var old = existing;
    if (old) return;
    var b = document.createElement('div');
    b.className = 'battery-banner';
    b.innerHTML = '<div class="battery-banner-text">'
      + '<div class="battery-banner-title">&#9889; Keep music playing in background</div>'
      + '<div class="battery-banner-sub">Disable battery optimization so My Music isn\'t paused by the system.</div>'
      + '</div>'
      + '<button class="battery-banner-fix">Fix it</button>'
      + '<button class="battery-banner-dismiss">&#10005;</button>';
    document.body.appendChild(b);
    b.querySelector('.battery-banner-fix').onclick = function() {
      // Deliberately records nothing. The old code wrote "done" here, BEFORE
      // the system screen had even opened — so backing out of that screen
      // without granting anything silenced the banner for good. Coming back
      // to the app re-checks, and the banner goes only if it really is on.
      b.remove();
      NativeBridge.requestBatteryOptimizationExemption();
    };
    b.querySelector('.battery-banner-dismiss').onclick = function() {
      // "Not now", not "never".
      try { localStorage.setItem('muzio_battery_snooze', String(Date.now())); } catch (e) {}
      b.remove();
    };
  }).catch(function() {});
}

// ─── Persistence (localStorage + IndexedDB) ───

var _saveLibraryTimer = null;
function saveLibraryLater() {
  clearTimeout(_saveLibraryTimer);
  _saveLibraryTimer = setTimeout(saveLibrary, 1000);
}

// IndexedDB library store — much larger quota than localStorage (no 5 MB cap)
var _libDb = null;
var LIB_DB_NAME = 'muzio_library_idb';
var LIB_STORE = 'songs';

var EDITS_STORE = 'manual_edits';

function openLibDb() {
  if (_libDb) return Promise.resolve(_libDb);
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open(LIB_DB_NAME, 2);
    req.onupgradeneeded = function() {
      var db = req.result;
      if (!db.objectStoreNames.contains(LIB_STORE))   db.createObjectStore(LIB_STORE);
      if (!db.objectStoreNames.contains(EDITS_STORE)) db.createObjectStore(EDITS_STORE);
    };
    req.onsuccess = function() { _libDb = req.result; resolve(_libDb); };
    req.onerror = function() { reject(req.error); };
  });
}

function saveLibraryIDB() {
  if (!songs.length) return;
  var snapshot = songs.map(function(s) {
    return {
      fn: s.fn, title: s.title, artist: s.artist, album: s.album,
      year: s.year, genre: s.genre, disc: s.disc || 1, track: s.track, art: s.art,
      lyrics: s.lyrics, syncedLyrics: s.syncedLyrics,
      dur: s.dur, fav: s.fav, type: s.type, feat: s.feat,
      playCount: s.playCount || 0, lastPlayed: s.lastPlayed || 0,
      nativePath: s.nativePath || '', contentUri: s.contentUri || '',
      albumArtUri: s.albumArtUri || '', albumArtist: s.albumArtist || '',
      // Kept so a broken download stays recognisable without replaying it.
      size: (typeof s.size === 'number') ? s.size : -1,
      // IndexedDB is the real store — localStorage only ever holds the preview
      // — so a field missing from here is a field the library does not keep.
      // This one was: the date survived into localStorage and was dropped on
      // the way in here, so every launch loaded songs with no date and had to
      // rebuild it from MediaStore before "Date added" meant anything.
      dateAdded: s.dateAdded || 0,
      aiAttempted: s.aiAttempted || 0, enrichAttempted: s.enrichAttempted || 0
    };
  });
  openLibDb().then(function(db) {
    var tx = db.transaction(LIB_STORE, 'readwrite');
    tx.objectStore(LIB_STORE).put(snapshot, 'library');
  }).catch(function() {});
}

// Resolves to the stored library, [] if there genuinely is none, or null if the
// read failed. The caller needs those last two kept apart: an empty store means
// nothing can be lost by saving over it, while a failed read means the full
// library may still be sitting there unseen, and writing the preview on top of
// it would destroy it.
function loadLibraryIDB() {
  return openLibDb().then(function(db) {
    return new Promise(function(resolve) {
      var req = db.transaction(LIB_STORE, 'readonly').objectStore(LIB_STORE).get('library');
      req.onsuccess = function() { resolve(req.result || []); };
      req.onerror = function() { resolve(null); };
    });
  }).catch(function() { return null; });
}

// ─── Manual Edits Store ───
// A separate IDB store that records every tag the user has manually set.
// Applied on top of library data after every load or scan so edits survive
// cache clears, rescans, and reinstalls (as long as contentUri/filename matches).
// Structured for future Google Drive / cloud backup.

var _editsMap = Object.create(null); // contentUri||fn → edit object (in-memory mirror)

// Only art the user actually chose is worth persisting. Everything else is a
// localhost URL the WebView regenerates from MediaStore on every launch, so
// storing it bloats the edits store and every backup taken from it for nothing.
function customArtOnly(art) {
  return (art && art.indexOf('data:') === 0) ? art : '';
}

function saveEdit(song) {
  var key = song.contentUri || song.fn;
  if (!key) return;
  var edit = {
    title: song.title, artist: song.artist, album: song.album,
    albumArtist: song.albumArtist, year: song.year, genre: song.genre,
    track: song.track, type: song.type, feat: song.feat,
    syncedLyrics: song.syncedLyrics, lyrics: song.lyrics,
    art: customArtOnly(song.art), editedAt: Date.now()
  };
  _editsMap[key] = edit;
  openLibDb().then(function(db) {
    db.transaction(EDITS_STORE, 'readwrite').objectStore(EDITS_STORE).put(edit, key);
  }).catch(function() {});
}

function saveEditsBatch(songList) {
  var now = Date.now();
  openLibDb().then(function(db) {
    var tx = db.transaction(EDITS_STORE, 'readwrite');
    var st = tx.objectStore(EDITS_STORE);
    songList.forEach(function(song) {
      var key = song.contentUri || song.fn;
      if (!key) return;
      var edit = {
        title: song.title, artist: song.artist, album: song.album,
        albumArtist: song.albumArtist, year: song.year, genre: song.genre,
        track: song.track, type: song.type, feat: song.feat,
        syncedLyrics: song.syncedLyrics, lyrics: song.lyrics,
        art: customArtOnly(song.art), editedAt: now
      };
      _editsMap[key] = edit;
      st.put(edit, key);
    });
  }).catch(function() {});
}

// Forget the manual edits for songs that no longer exist.
function deleteEditsFor(songList) {
  var keys = songList.map(function(s) { return s.contentUri || s.fn; }).filter(Boolean);
  if (!keys.length) return;
  keys.forEach(function(k) { delete _editsMap[k]; });
  openLibDb().then(function(db) {
    var st = db.transaction(EDITS_STORE, 'readwrite').objectStore(EDITS_STORE);
    keys.forEach(function(k) { st.delete(k); });
  }).catch(function() {});
}

function loadAllEdits() {
  return openLibDb().then(function(db) {
    return new Promise(function(resolve) {
      var result = Object.create(null);
      var req = db.transaction(EDITS_STORE, 'readonly').objectStore(EDITS_STORE).openCursor();
      req.onsuccess = function(e) {
        var c = e.target.result;
        if (c) { result[c.key] = c.value; c.continue(); }
        else resolve(result);
      };
      req.onerror = function() { resolve(result); };
    });
  }).catch(function() { return Object.create(null); });
}

function applyEditsToSongs() {
  if (!songs.length) return;
  songs.forEach(function(s) {
    var edit = _editsMap[s.contentUri] || _editsMap[s.fn];
    if (!edit) return;
    // Apply every saved field, including intentional blanks (user cleared a value)
    if (edit.title  !== undefined) s.title  = edit.title;
    if (edit.artist !== undefined) s.artist = edit.artist;
    if (edit.album  !== undefined) s.album  = edit.album;
    if (edit.albumArtist !== undefined) s.albumArtist = edit.albumArtist;
    if (edit.year   !== undefined) s.year   = edit.year;
    // Canonicalised on the way in, so an edit saved before genres were
    // spelled consistently cannot put the old spelling back every launch.
    if (edit.genre  !== undefined) s.genre  = canonicalGenre(edit.genre);
    if (edit.track  !== undefined) s.track  = edit.track;
    if (edit.type   !== undefined) s.type   = edit.type;
    if (edit.feat   !== undefined) s.feat   = edit.feat;
    if (edit.syncedLyrics !== undefined) s.syncedLyrics = edit.syncedLyrics;
    if (edit.lyrics !== undefined) s.lyrics = edit.lyrics;
    if (edit.art && edit.art.indexOf('data:') === 0) s.art = edit.art;
  });
}

/**
 * Spell the genres already in the library the one way, once.
 *
 * Everything that writes a genre now canonicalises it, but the library was
 * filled before that was true, so it still holds whatever each source handed
 * over: "RB" from a ripper's tag, "R&b" from a MusicBrainz tag that had only
 * its first letter capitalised, and a model's own spelling beside both. They
 * show up as separate genres on the Genres tab, which is the visible symptom.
 *
 * Only the spelling changes. A genre is replaced solely when canonicalising it
 * produces something different, which is a renaming of what is already there —
 * never a guess at what a song should be. Songs with no genre are left alone
 * rather than given one.
 *
 * Saved edits are corrected in place too. They are re-applied over the library
 * on every launch, so an edit still holding "RB" would put it back each time;
 * only the genre field of records that already exist is touched, so nothing
 * becomes a manual edit that was not one already.
 */
var _GENRE_REPAIR_KEY = 'muzio_genres_canonical_v1';

function repairGenres() {
  try { if (localStorage.getItem(_GENRE_REPAIR_KEY)) return 0; } catch (e) {}
  if (!songs.length) return 0;   // nothing loaded yet; try again when it is

  var fixed = 0;
  songs.forEach(function(s) {
    if (!s.genre) return;
    var good = canonicalGenre(s.genre);
    if (good && good !== s.genre) { s.genre = good; fixed++; }
  });

  var staleEdits = [];
  Object.keys(_editsMap).forEach(function(key) {
    var edit = _editsMap[key];
    if (!edit || !edit.genre) return;
    var good = canonicalGenre(edit.genre);
    if (good && good !== edit.genre) { edit.genre = good; staleEdits.push(key); }
  });
  if (staleEdits.length) {
    openLibDb().then(function(db) {
      var st = db.transaction(EDITS_STORE, 'readwrite').objectStore(EDITS_STORE);
      staleEdits.forEach(function(key) { st.put(_editsMap[key], key); });
    }).catch(function() {});
  }

  if (fixed) {
    _countsCache = null; _artistsCache = null; _albumsCache = null;
    _artistSongsCache = null; _albumSongsCache = null; _spCache = null;
    saveLibrary();
  }
  // Only recorded as done once it could actually be written down. Saving is
  // refused while the library is still the preview, and marking it done then
  // would retire the pass having changed nothing that outlives the session.
  if (!_libraryPreview) {
    try { localStorage.setItem(_GENRE_REPAIR_KEY, '1'); } catch (e) {}
  }
  return fixed;
}

// ─── Deferred file-tag writes ───
//
// Android will not let us rewrite a file the player still has open, so editing
// an album while one of its songs is playing wrote every file in the album
// except that one. The library inside the app was always correct — it was the
// file on disk that missed out, and the failure was swallowed, so the only way
// round it was to go and play something from another album first.
//
// A write that fails on the file currently being played is kept here instead
// and tried again once playback has moved on. Entries are keyed by contentUri
// so a later edit of the same song replaces an earlier one, and each gets a few
// attempts so a file that genuinely cannot be written does not retry for ever.
// The queue lives in memory only: if the app closes first the file keeps its old
// tags, which is exactly where it stands today, and the edit itself is already
// safe in the edits store.
var _pendingTagWrites = Object.create(null); // contentUri → { payload, tries }
var _PENDING_TAG_TRIES = 3;

function isPlayingUri(uri) {
  return !!(uri && currentSong && currentSong.contentUri === uri);
}

/**
 * Ask Android once for permission to write a whole batch of files.
 *
 * Writing a file the app does not own throws RecoverableSecurityException,
 * which carries a consent dialog, and writeFileTags shows it per file. Saving
 * an album of twenty-two songs therefore meant twenty-two taps on "Allow" —
 * one after another, for what the person asked for once.
 *
 * MediaStore.createWriteRequest takes the whole list and asks once. The plugin
 * has exposed it all along; nothing called it. Afterwards the writes go
 * through without further prompting.
 *
 * Never rejects. Android 10 and older have no batch API and the bridge answers
 * granted:true, which is correct there — the per-file path still works and is
 * the only thing available. A refusal is not treated as fatal either: the
 * writes are attempted anyway, each falling back to its own dialog exactly as
 * before, so this can only reduce the number of prompts, never add one or
 * stop a save that would have worked.
 */
function requestBatchWriteConsent(songsToWrite) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()
      || !NativeBridge.requestWriteAccess) {
    return Promise.resolve();
  }
  var uris = [];
  for (var i = 0; i < songsToWrite.length; i++) {
    var u = songsToWrite[i] && songsToWrite[i].contentUri;
    if (u && uris.indexOf(u) === -1) uris.push(u);
  }
  // One file was never worth a batch dialog: its own prompt says which song it
  // is about, and this one would not.
  if (uris.length < 2) return Promise.resolve();
  return NativeBridge.requestWriteAccess(uris).catch(function() { return null; });
}

/**
 * Write a song's tags to its file, holding the write back for later if the
 * player has that file open. Resolves either way; rejects only on a failure
 * there is nothing more to be done about.
 */
function writeSongFileTags(payload) {
  return NativeBridge.writeFileTags(payload).then(function(res) {
    delete _pendingTagWrites[payload.contentUri];
    return res;
  }, function(err) {
    if (!isPlayingUri(payload.contentUri)) throw err;
    var prev = _pendingTagWrites[payload.contentUri];
    _pendingTagWrites[payload.contentUri] = {
      payload: payload,
      tries: prev ? prev.tries : _PENDING_TAG_TRIES
    };
    return null;
  });
}

// Retry the writes that were held back. Called when the song changes, once the
// audio element has been pointed at the new file.
function flushPendingTagWrites() {
  var uris = Object.keys(_pendingTagWrites);
  if (!uris.length) return;
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  // Give the player a moment to actually let go of the file it was on.
  setTimeout(function() {
    Object.keys(_pendingTagWrites).forEach(function(uri) {
      if (isPlayingUri(uri)) return; // back on this song again — leave it queued
      var entry = _pendingTagWrites[uri];
      delete _pendingTagWrites[uri];
      writeSongFileTags(entry.payload).catch(function() {
        if (entry.tries > 1) {
          entry.tries--;
          _pendingTagWrites[uri] = entry;
        }
      });
    });
  }, 1500);
}

// Permanently delete a list of songs from the device filesystem (native) or just
// remove them from the library (web). Shows a system confirm dialog on Android 10+.
function deleteSongsFromDevice(songsToDelete) {
  /**
   * Forget the songs whose files are confirmed gone.
   *
   * This used to forget the whole selection no matter what the delete actually
   * managed. Android can refuse some files and remove others in the same batch,
   * and the native side reported only a count — so a partial delete dropped
   * every selected song from the library and erased its saved edits, including
   * the ones still sitting on disk. Those files came back on the next scan
   * stripped of every tag the user had fixed.
   */
  function removeFromMemory(confirmed) {
    var gone = confirmed || songsToDelete;
    var ids = new Set(gone.map(function(s) { return s.id; }));
    var goneFns = new Set(gone.map(function(s) { return s.fn; }));
    // Deleting the song that is playing should move on to the next one, so work
    // out its successor while the queue still holds the original order.
    var wasPlaying = currentSong && ids.has(currentSong.id);
    var advanceTo = null;
    if (wasPlaying) {
      var qi = _queueIndexOf(currentSong);
      for (var i = qi + 1; i < queue.length; i++) {
        if (!ids.has(queue[i].id)) { advanceTo = queue[i]; break; }
      }
      // Nothing survives after it — wrap round to the first song still standing.
      if (!advanceTo) {
        for (var j = 0; j < queue.length; j++) {
          if (!ids.has(queue[j].id)) { advanceTo = queue[j]; break; }
        }
      }
    }

    gone.forEach(function(s) { if (s.url && s.url.startsWith('blob:')) URL.revokeObjectURL(s.url); });
    songs = songs.filter(function(s) { return !ids.has(s.id); });
    queue = queue.filter(function(s) { return !ids.has(s.id); });
    songMap = Object.create(null); songs.forEach(function(s) { songMap[s.id] = s; });
    _countsCache = null;
    // Purge every other reference, or the song lingers as a ghost: skipping back
    // could still reach it through the history, and a preloaded deleted track
    // would be swapped in by the gapless handoff.
    _playHistory = _playHistory.filter(function(fn) { return !goneFns.has(fn); });
    if (preloadedSong && ids.has(preloadedSong.id)) { preloadedSong = null; preloadedUrl = ''; }
    gone.forEach(function(s) { delete _audioRetried[s.id]; });
    // Drop the saved manual edits too. Left behind they keep growing, and a file
    // later re-downloaded under the same name would silently inherit them.
    deleteEditsFor(gone);

    if (wasPlaying) {
      currentSong = null;
      isPlaying = false;
      audio.pause();
      // Only detach the source when nothing is queued to replace it; clearing it
      // moments before playSong sets a new one can raise a stray error event.
      if (!advanceTo) audio.removeAttribute('src');
    }

    // Invalidates the album/artist caches, so the lookups below rebuild them
    // from the songs that are left rather than answering from stale data.
    saveLibrary();

    // Never leave the user looking at an album or artist that no longer has any
    // songs — that empty page is just another ghost.
    if (selectedAlbum && getAlbumSongs(selectedAlbum.name, selectedAlbum.artist).length === 0) {
      selectedAlbum = null;
    }
    if (selectedArtist && getArtistSongs(selectedArtist).length === 0) {
      selectedArtist = null;
    }

    if (wasPlaying && advanceTo) {
      _historyJump = true; // the deleted song must not enter the history
      playSong(advanceTo, queue); // renders for us
      return;
    }
    render();
  }
  if (NativeBridge.isNative()) {
    var uris = songsToDelete.map(function(s) { return s.contentUri; }).filter(Boolean);
    if (!uris.length) { removeFromMemory(); showToast('Removed from library'); return; }
    NativeBridge.deleteFiles(uris).then(function(r) {
      var list = r && Array.isArray(r.deletedUris) ? r.deletedUris : null;
      var confirmed;
      if (list) {
        var goneUris = new Set(list);
        confirmed = songsToDelete.filter(function(s) {
          // Songs with no content URI were never sent to Android — there is no
          // file of theirs to delete, so removing them from the library is the
          // whole of the operation and it has succeeded.
          return !s.contentUri || goneUris.has(s.contentUri);
        });
      } else if (r && r.deleted === songsToDelete.length) {
        confirmed = songsToDelete;           // everything went
      } else {
        // A count with no list, and it does not cover the whole selection: there
        // is no way to tell which files survived. Keeping them all is a stale
        // row or two until the next scan; guessing would destroy the edits on
        // whichever ones are still there.
        confirmed = [];
      }
      var n = confirmed.length;
      if (n) removeFromMemory(confirmed);
      showToast(n < songsToDelete.length
        ? 'Deleted ' + n + ' of ' + songsToDelete.length + ' \u2014 the rest could not be removed'
        : 'Deleted ' + n + ' song' + (n !== 1 ? 's' : ''));
    }).catch(function(e) {
      if (e && e.message && e.message.indexOf('cancelled') !== -1) {
        showToast('Delete cancelled');
      } else {
        showToast('Delete failed: ' + (e && e.message ? e.message : e));
      }
    });
  } else {
    removeFromMemory();
    showToast('Removed from library');
  }
}

/**
 * True while `songs` holds only the localStorage preview.
 *
 * The real library is 6 MB at this size and localStorage tops out well below
 * that, so on a large library the preview — the first two thousand songs — is
 * always what loads first, and IndexedDB arrives about fifty milliseconds
 * later with the rest.
 *
 * Anything that saved inside that window wrote the preview over the full copy
 * in IndexedDB, because saveLibraryIDB() stores whatever `songs` currently is.
 * One save was enough: backgrounding the app flushes, and so does starting a
 * song. From then on IndexedDB held two thousand songs, the next launch found
 * far fewer than MediaStore reports, and the app rebuilt the library from
 * scratch and announced it — every single launch. That is the "Library
 * restored" notice, and the song count sitting at two thousand until the
 * rebuild finished and jumped it to fifteen.
 */
var _libraryPreview = false;

function saveLibrary() {
  // Never let the preview overwrite the real library.
  if (_libraryPreview) return;
  _countsCache = null; _artistsCache = null; _albumsCache = null;
  _artistSongsCache = null; _albumSongsCache = null; _spCache = null; _albumCreditMap = null;
  songMap = Object.create(null);
  songs.forEach(function(s) { songMap[s.id] = s; });
  // Lean localStorage tier: no lyrics, no art (stored in IDB only).
  // For large libraries (>5 MB) the full list won't fit in localStorage.
  // We try the full list first; if it's too big we fall back to the first
  // 2 000 songs so the UI has something to show instantly on cold start while
  // IDB loads the rest.  IDB always gets the full list below.
  try {
    var lean = songs.map(function(s) {
      return {
        fn: s.fn, title: s.title, artist: s.artist, album: s.album,
        year: s.year, genre: s.genre, disc: s.disc || 1, track: s.track,
        dur: s.dur, fav: s.fav, type: s.type, feat: s.feat,
        playCount: s.playCount || 0, lastPlayed: s.lastPlayed || 0,
        nativePath:  s.nativePath  || '',
        contentUri:  s.contentUri  || '',
        albumArtUri: s.albumArtUri || '',
        albumArtist: s.albumArtist || '',
        dateAdded:   s.dateAdded   || 0,
        aiAttempted: s.aiAttempted || 0, enrichAttempted: s.enrichAttempted || 0
      };
    });
    try {
      localStorage.setItem('muzio_library', JSON.stringify(lean));
      localStorage.removeItem('muzio_library_partial');
    } catch (quotaErr) {
      // Library is too large for localStorage — save first 2 000 as a fast-start preview
      try {
        localStorage.setItem('muzio_library', JSON.stringify(lean.slice(0, 2000)));
        localStorage.setItem('muzio_library_partial', '1');
      } catch (e2) {}
    }
    localStorage.setItem('muzio_library_count', songs.length.toString());
    localStorage.setItem('muzio_library_saved', Date.now().toString());
  } catch (e) {}
  // Always persist to IndexedDB as well (no quota limit, survives localStorage failures)
  saveLibraryIDB();
}

function loadLibrary() {
  try {
    var raw = localStorage.getItem('muzio_library');
    if (!raw) return [];
    _libraryPreview = localStorage.getItem('muzio_library_partial') === '1';
    var data = JSON.parse(raw);
    return data.map(function(s) {
      s.id = genId();
      s.url = '';
      s.tagging = false;
      s.fav = s.fav || false;
      return s;
    });
  } catch (e) {
    // Corrupt or truncated JSON — remove so the next launch doesn't repeat
    try { localStorage.removeItem('muzio_library'); } catch(e2) {}
    return [];
  }
}

function loadPlaylists() {
  try {
    var raw = localStorage.getItem('muzio_playlists');
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) { return []; }
}

function savePlaylists() {
  try { localStorage.setItem('muzio_playlists', JSON.stringify(playlists)); } catch (e) {}
}

// ─── Art Cache Persistence (IndexedDB) ───
// Thumbnails are stored here so subsequent sessions load art instantly from
// local storage instead of re-fetching through the native bridge each time.

var _artDb = null;
var ART_DB_NAME = 'muzio_art';
var ART_STORE_NAME = 'thumbs';

function openArtDb() {
  if (_artDb) return Promise.resolve(_artDb);
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open(ART_DB_NAME, 1);
    req.onupgradeneeded = function() { req.result.createObjectStore(ART_STORE_NAME); };
    req.onsuccess = function() { _artDb = req.result; resolve(_artDb); };
    req.onerror = function() { reject(req.error); };
  });
}

function persistArt(uri, data) {
  if (!data) return;
  // No eviction cap — store every unique album art permanently so large libraries
  // (15k+ songs) never re-fetch from the native bridge after the first session.
  // Thumbnails are small (~10-15 KB each); 3000 albums ≈ 36 MB on disk, well within
  // Android app sandbox limits.
  openArtDb().then(function(db) {
    db.transaction(ART_STORE_NAME, 'readwrite').objectStore(ART_STORE_NAME).put(data, uri);
  }).catch(function() {});
}

function loadPersistedArt() {
  return openArtDb().then(function(db) {
    return new Promise(function(resolve) {
      var tx = db.transaction(ART_STORE_NAME, 'readonly');
      var result = {};
      var count = 0;
      var bytes = 0;
      var req = tx.objectStore(ART_STORE_NAME).openCursor();
      req.onsuccess = function(e) {
        var cur = e.target.result;
        if (cur && count < _ART_CACHE_MAX && bytes < _ART_CACHE_BYTES_MAX) {
          result[cur.key] = cur.value; count++;
          bytes += (cur.value && cur.value.length) || 0;
          cur.continue();
        }
        else resolve(result);
      };
      req.onerror = function() { resolve({}); };
    });
  }).catch(function() { return {}; });
}

// ─── Persistent Folder Access (IndexedDB + File System Access API) ───

var DB_NAME = 'muzio_db';
var STORE_NAME = 'handles';

function openDB() {
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = function() { req.result.createObjectStore(STORE_NAME); };
    req.onsuccess = function() { resolve(req.result); };
    req.onerror = function() { reject(req.error); };
  });
}

function saveDirHandle(handle) {
  return openDB().then(function(db) {
    return new Promise(function(resolve) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, 'musicDir');
      tx.oncomplete = function() { resolve(); };
      tx.onerror = function() { resolve(); };
    });
  }).catch(function() {});
}

function loadDirHandle() {
  return openDB().then(function(db) {
    return new Promise(function(resolve) {
      var tx = db.transaction(STORE_NAME, 'readonly');
      var req = tx.objectStore(STORE_NAME).get('musicDir');
      req.onsuccess = function() { resolve(req.result || null); };
      req.onerror = function() { resolve(null); };
    });
  }).catch(function() { return null; });
}

function clearDirHandle() {
  return openDB().then(function(db) {
    return new Promise(function(resolve) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete('musicDir');
      tx.oncomplete = function() { resolve(); };
      tx.onerror = function() { resolve(); };
    });
  }).catch(function() {});
}

var AUDIO_EXTS = ['mp3','m4a','flac','ogg','wav','aac','wma','opus','mp4','webm'];

function scanDirectoryHandle(dirHandle) {
  var files = [];
  return (function walk(handle, path) {
    return new Promise(function(resolve) {
      var entries = handle.values();
      var promises = [];
      function next() {
        entries.next().then(function(result) {
          if (result.done) {
            Promise.all(promises).then(function() { resolve(); });
            return;
          }
          var entry = result.value;
          if (entry.kind === 'file') {
            var ext = entry.name.split('.').pop().toLowerCase();
            if (AUDIO_EXTS.indexOf(ext) !== -1) {
              promises.push(entry.getFile().then(function(f) { files.push(f); }));
            }
          } else if (entry.kind === 'directory') {
            promises.push(walk(entry, path + entry.name + '/'));
          }
          next();
        }).catch(function() { next(); });
      }
      next();
    });
  })(dirHandle, '').then(function() { return files; });
}

function autoScanFromHandle() {
  return loadDirHandle().then(function(handle) {
    if (!handle) return false;
      return handle.requestPermission({ mode: 'read' }).then(function(perm) {
      if (perm !== 'granted') return false;
      showToast('Scanning music folder...', 3000);
      return scanDirectoryHandle(handle).then(function(files) {
        if (files.length > 0) {
          handleFileImport(files);
          return true;
        }
        return false;
      });
    });
  }).catch(function() { return false; });
}

function isMobile() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function pickFolderWithHandle() {
  if (isMobile()) return false;
  if (!window.showDirectoryPicker) return false;
  try {
    window.showDirectoryPicker({ mode: 'read' }).then(function(handle) {
      saveDirHandle(handle);
      showToast('Finding your music...', 3000);
      scanDirectoryHandle(handle).then(function(files) {
        if (files.length > 0) handleFileImport(files);
        else showToast('No audio files found in that folder');
      });
    }).catch(function(e) {
      if (e.name !== 'AbortError') {
        document.getElementById('folderInput').click();
      }
    });
    return true;
  } catch (e) {
    return false;
  }
}

// ─── Song Library ───

var songs = loadLibrary();

// ─── State ───

var artCache = {};     // content:// URI → 192px base64 thumbnail
var artCacheHD = {};   // content:// URI → 600px base64 for Now Playing
var artInFlight = {};  // content:// URI → Promise (deduplicates concurrent requests)
var _artBgLoading = false; // true while backgroundLoadAllArt is pumping
// A ceiling on how many entries the startup read pulls out of IndexedDB. The
// real limit is _ART_CACHE_BYTES_MAX; this only stops the preload walking a
// library of tens of thousands before the byte budget has a chance to bite.
var _ART_CACHE_MAX = 500; // ~50KB × 500 ≈ 25 MB — safe on mid-range Android

// Playback speed
var playbackRate = 1.0;
var SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0];

// Genre navigation
var selectedGenre = null;

// Audio interruption resume flags
var _ourPause = false;
var _systemPaused = false;

// Ask Android to watch for the end of an interruption, or to stop watching.
// Resuming used to be tied to the app being reopened, so a song paused for a
// phone call stayed paused — nobody goes back into the music app after hanging
// up. Android tells us when the call is over and the speaker is free.
function watchForResume(on) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  if (!NativeBridge.watchForResume) return;
  NativeBridge.watchForResume(on);
}

/**
 * The headphones came off, or Bluetooth dropped.
 *
 * Android moves the sound to the phone's loudspeaker when that happens, so the
 * only right answer is to stop — a track that was private a second ago must not
 * carry on out loud in a room full of people.
 *
 * This is deliberately recorded as our own pause, not as an interruption. An
 * interruption is something that ends, and ending it means playing again; this
 * does not end, and there is nothing left to play it through. Marking it either
 * way matters, because the resume watch reads a disconnect as the end of a call
 * — the call is over, nothing else is holding the speaker — and would start the
 * song again on the very speaker it was just taken off.
 *
 * Any interruption already being waited on is cleared for the same reason: the
 * app coming back into view must not pick this one up.
 */
function pauseForOutputChange() {
  _systemPaused = false;
  watchForResume(false);
  if (!isPlaying || !currentSong) return;
  _ourPause = true;
  audio.pause();
  isPlaying = false;
  pushPlaybackPosition(true);
  syncPlaybackUI();
}

// Pick the song back up where it stopped. Shared by every route that can decide
// an interruption is over: the app becoming visible again, Capacitor's resume
// event, and Android telling us the speaker is free.
function resumeAfterInterruption() {
  if (_audioCtx && _audioCtx.state === 'suspended') _audioCtx.resume().catch(function(){});
  if (!_systemPaused || !currentSong || !currentSong.url) return;
  _systemPaused = false;
  watchForResume(false);
  prepareAudioOutput(false);
  isPlaying = true;
  audio.play().catch(function(err) { _playRejected(err); });
  syncPlaybackUI();
}

// ─── Web Audio API — EQ + Crossfade ───
var _audioCtx = null;
var _srcMain  = null;
var _srcPre   = null;
var _gainMain = null;
var _gainPre  = null;
var _eqNodes  = [];
var _loudGain  = null;  // the lift
var _loudCap   = null;  // the limiter that rides the lift down
var _loudShape = null;  // the hard ceiling the limiter cannot provide

// Where the ceiling starts bending, and where it stops. Below the knee the
// curve is exactly y = x, so audio that never reaches it comes out unchanged.
var LOUD_KNEE = 0.75, LOUD_CEIL = 0.96;

var EQ_FREQS  = [60, 230, 910, 3600, 14000];
var EQ_TYPES  = ['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'];
// What each band actually does to the sound, because "910" tells you nothing
// about which one to move when the vocal is buried.
var EQ_NAMES  = ['Deep bass', 'Bass', 'Vocals', 'Clarity', 'Sparkle'];

// Nine positions rather than twenty-five. A step you cannot feel is a step you
// cannot aim at on a phone, and every position here has a word for what it is.
var EQ_STEP = 3, EQ_MIN = -12, EQ_MAX = 12;
var EQ_WORDS = {
  '-12': 'Off', '-9': 'Much less', '-6': 'Less', '-3': 'A little less',
  '0': 'Normal',
  '3': 'A little more', '6': 'More', '9': 'Much more', '12': 'Max'
};
function eqSnap(v) {
  var n = Math.round((parseFloat(v) || 0) / EQ_STEP) * EQ_STEP;
  return Math.max(EQ_MIN, Math.min(EQ_MAX, n));
}
function eqWord(v) { return EQ_WORDS[String(eqSnap(v))] || 'Normal'; }

// On the same nine positions, so a preset and a hand-moved slider mean the same
// thing and the panel never shows a word that is not where the slider is.
var EQ_PRESETS = {
  'Default':    [0, 0, 0, 0, 0],
  'Bass Boost': [6, 3, 0, 0, 0],
  'Hip-Hop':    [6, 3, 0, 3, 0],
  'Treble':     [0, 0, 0, 3, 6],
  'Vocal':      [-3, 0, 3, 3, 0],
  'Rock':       [3, 3, 0, 3, 3]
};

var eqGains = [0, 0, 0, 0, 0];
var crossfadeDur = 2;

// ─── Volume boost ───
//
// A library built from many sources is not mastered to one level: a track
// ripped from a CD and a track pulled off a phone recording are not within
// 10dB of each other, and the gap is loudest at night with one earbud in.
//
// The usual answer is to measure every track and turn the loud ones DOWN to a
// reference. That is not what was asked for, and on a library this size it
// means decoding 15,000 files. This does it the other way round: lift
// everything, then cap what comes out. Quiet tracks climb the full amount,
// loud tracks run into the ceiling and stop. They meet at the top, which is
// both "as high as possible" and, as a side effect, level — without reading a
// single file in advance.
//
// The cap is a limiter, not a volume control: it only acts on what would have
// clipped, so nothing distorts no matter how far the boost is pushed.
var LOUD_LEVELS = [
  { key: 'off',    label: 'Off',    db: 0 },
  { key: 'low',    label: 'Low',    db: 4 },
  { key: 'medium', label: 'Medium', db: 8 },
  { key: 'high',   label: 'High',   db: 12 }
];
var loudLevel = 'off';

function loudInfo(key) {
  for (var i = 0; i < LOUD_LEVELS.length; i++) {
    if (LOUD_LEVELS[i].key === (key || loudLevel)) return LOUD_LEVELS[i];
  }
  return LOUD_LEVELS[0];
}
// Decibels are what the ear works in; the graph wants an amplitude multiplier.
function loudGainValue(db) { return Math.pow(10, db / 20); }

(function() {
  var saved = localStorage.getItem('eqSettings');
  try { saved = saved ? JSON.parse(saved) : null; } catch(e) { saved = null; }
  if (saved && Array.isArray(saved.gains) && saved.gains.length === 5) eqGains = saved.gains.map(eqSnap);
  if (saved && saved.xfade != null) crossfadeDur = saved.xfade;
  if (saved && saved.loud && loudInfo(saved.loud).key === saved.loud) loudLevel = saved.loud;
})();

// Gapless preload buffer
var audioPreload = (function() { var a = new Audio(); a.preload = 'auto'; return a; })();
var preloadedUrl = '';
var preloadedSong = null;

// Song lookup map — rebuilt in saveLibrary(); avoids O(n) songs.find() on every tap
var songMap = (function() { var m = Object.create(null); songs.forEach(function(s){m[s.id]=s;}); return m; })();

// Counts cache — invalidated in saveLibrary()
var _countsCache = null;
// Last totals written to localStorage, so a re-render does not rewrite them.
var _totalsWritten = '';
// Derived-data caches — invalidated whenever songs changes
var _artistsCache = null;
var _albumsCache = null;
var _artistSongsCache = null;   // name → sorted [song]
var _albumSongsCache = null;    // 'album|||artist' → sorted [song]
var _spCache = null;            // smart playlist lists (top, recent, lastAdded)
// saveUIState debounce
var _saveUITimer = null;
function saveUIStateLater() { clearTimeout(_saveUITimer); _saveUITimer = setTimeout(saveUIState, 300); }
/**
 * Everything the current view is drawn from, as one short string.
 *
 * Startup finishes in stages — the preview library, the edits store, the real
 * library, the art cache, the MediaStore scan — and each stage asked for a
 * redraw when it landed. A redraw tears the whole list down and builds it
 * again, so three or four of them arriving over a second or two is the flicker
 * you see on a cold open. Measured on a cold start, every one of those redraws
 * produced byte-identical HTML: the view had already settled and the later
 * stages had nothing new to show.
 *
 * So a startup redraw now compares this first and does nothing when it matches.
 * A stage that genuinely changed something — the library growing from the
 * preview to the whole thing, covers arriving — moves the signature and still
 * redraws exactly once.
 */
function _viewSignature() {
  var c = getSongCounts();
  return [
    currentTab,
    selectedArtist || '',
    selectedAlbum ? selectedAlbum.name + '\u0002' + selectedAlbum.artist : '',
    selectedGenre || '', currentPlaylistId || '', currentSmartPlaylist || '',
    songs.length, c.artists, c.albums, c.genres, c.favs,
    sortMode, artistSortMode, albumSortMode, albumFilter, albumGenreFilter,
    albumArtistsOnly ? 1 : 0, artistViewMode,
    _artCacheCount,
    // The player bar and the scanning screen are part of the picture too, so a
    // redraw that only brings those must not be mistaken for a redraw that
    // brings nothing.
    currentSong ? (currentSong.fn || currentSong.id || '') : '',
    isPlaying ? 1 : 0,
    nativeScanning ? 1 : 0, nativeScanError || ''
  ].join('\u0001');
}

/**
 * The search to come back to, when a result was opened from one.
 *
 * Tapping an artist or an album in the results navigates to that page, and
 * going back from there landed on whichever tab happened to be underneath —
 * the search was gone and had to be typed again. Editing a run of albums found
 * by one search meant retyping it for every single one.
 *
 * Held from the moment a result is opened until the search is genuinely left:
 * a new search, a tab switch, or closing the bar.
 */
var _searchReturn = null;

function _rememberSearch() {
  if (!_searchQuery) return;
  _searchReturn = { q: _searchQuery, filter: searchFilter };
}

/**
 * Leave the search for a tab, taking the search screen with you.
 *
 * Tapping an album card in the results did all of this by hand: move to the
 * tab, light the right tab button, remember the search so Back comes back to
 * it, and hide the bar. "Go to album" and "Go to artist" in a song's own menu
 * did none of it — they set the selection and called render(), and render()
 * deliberately leaves an open search alone so a background redraw cannot close
 * it. So the album WAS selected and the screen never changed: you tapped Go to
 * album on a song you had just searched for and nothing happened.
 *
 * Safe to call when no search is open, which is the usual case for those menu
 * items — then it only makes sure the tab and its button agree.
 */
function _exitSearchTo(tab) {
  if (currentTab !== tab) _prevTab = currentTab;
  currentTab = tab;
  document.querySelectorAll('.tabs button').forEach(function(b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  _rememberSearch();            // no-op when there is no search to remember
  var bar = document.getElementById('searchBar');
  if (bar) bar.classList.add('hidden');
}

// Reopen the remembered search. Returns false if there was none, so callers
// can fall back to their usual navigation.
function _restoreSearch() {
  if (!_searchReturn) return false;
  var bar = document.getElementById('searchBar');
  var input = document.getElementById('searchInput');
  if (!bar || !input) return false;
  searchFilter = _searchReturn.filter || 'all';
  var q = _searchReturn.q;
  _searchReturn = null;
  bar.classList.remove('hidden');
  input.value = q;
  // Rebound because the bar is only wired when opened from the search button.
  input.oninput = function() { _searchReturn = null; doSearch(input.value); };
  input.onkeydown = function(e) {
    if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); input.blur(); }
  };
  doSearch(q);
  return true;
}

// Is the search bar showing? Used to keep a background redraw from closing it.
function _searchIsOpen() {
  var bar = document.getElementById('searchBar');
  return !!bar && !bar.classList.contains('hidden');
}

// Startup render dedup
var _startupRenderPending = false;
var _lastViewSignature = null;
function scheduleStartupRender() {
  if (_startupRenderPending) return;
  _startupRenderPending = true;
  requestAnimationFrame(function() {
    _startupRenderPending = false;
    var sig = _viewSignature();
    if (sig === _lastViewSignature) return;   // nothing a redraw would change
    _lastViewSignature = sig;
    render();
  });
}

// IntersectionObserver singleton — disconnected before each new render
// _lazyArtObs removed — initLazyArt now uses per-container observers

// Now Playing DOM element refs — cached after renderNowPlaying, cleared on close
var _npSeekEl = null, _npFillEl = null, _npTime0El = null, _npSeeking = false;

// Mini player DOM cache — populated on first updateMiniPlayer() call
var _miniLastSongId = '';
var _mpEl = null, _mpTitleEl = null, _mpArtistEl = null, _mpArtEl = null;
var _mpPlayBtn = null, _mpBar = null, _mpEq = null;

var currentTab = 'artists';
var currentSong = null;
var isPlaying = false;
var currentTime = 0;
var duration = 0;
var volume = 0.8;
var isMuted = false;
var isShuffled = false;
var repeatMode = 'off';
// Filenames, not ids, in play order, most recent last.
//
// genId() hands out fresh ids on every load, so a history of ids meant nothing
// the moment the app restarted — and Android restarts this one constantly.
// Back then fell through to queue[idx - 1], which is only the song you came
// from if the queue survived as well. A filename is the same string every
// load, so the trail still points at the right songs afterwards.
var _playHistory = [];
var _historyJump = false; // set true by handlePrev so playSong skips the push
var showNowPlaying = false;
var selectedArtist = null;
var selectedAlbum = null;
var currentSmartPlaylist = null;
var _msMode = false;
var _msSongIds = null;
var _msEl = null;
var _msList = null;   // the songs the selection was started from, for "All"
var _prevTab = null; // tab to restore when backing out of album detail navigated from NowPlaying/search
var albumFilter = 'all';
var albumGenreFilter = 'all';
var _pendingArtBase64 = ''; // album art picked in edit modal, cleared on close
var queue = [];
// What is playing survives a relaunch; the queue behind it did not, so Next and
// Previous came back with nothing to walk. Saved by filename, because ids are
// minted fresh on every launch. Only a hand-sized queue is worth storing — a
// longer one is "everything", which is what the fallback rebuilds anyway.
var QUEUE_SAVE_MAX = 600;
var _restoreQueueFns = null;
var _restoreBigQueue = false;
var apiKey = localStorage.getItem('gemini_api_key') || '';
var _GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
var _GEMINI_LIST = 'https://generativelanguage.googleapis.com/v1beta/models';
// Google's newer endpoint. Models issued alongside the AQ. auth keys refuse
// :generateContent outright — "This model only supports Interactions API" —
// and answer here instead. Which one a model wants is remembered once found.
var _GEMINI_INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
var _geminiTransport = localStorage.getItem('gemini_transport') || '';
var _geminiBodyIdx = parseInt(localStorage.getItem('gemini_body_idx') || '0', 10) || 0;
// Ordered by preference — first working model is cached in localStorage so we stop retrying
var _GEMINI_MODELS = [
  'gemini-2.5-flash-latest',
  'gemini-2.5-flash',
  'gemini-3.5-flash',
  'gemini-3.0-flash',
  'gemini-3-flash',
  'gemini-2.0-flash-latest',
  'gemini-1.5-flash-latest'
];
var _geminiModel = localStorage.getItem('gemini_model') || '';
// A model picked before the ranking was fixed can be something that is not a
// Gemini model at all, chosen because a date in its name read as a very high
// version number. Forgetting it once lets a better one be found; if it really
// was the best available, it is simply chosen again.
if (_geminiModel && !/gemini/i.test(_geminiModel)) {
  _geminiModel = '';
  // The endpoint and request shape were learned for that model, not for
  // whatever replaces it, so they go with it rather than being applied to a
  // model that may well want the other endpoint.
  try {
    localStorage.removeItem('gemini_model');
    localStorage.removeItem('gemini_transport');
    localStorage.removeItem('gemini_body_idx');
  } catch(e) {}
}
// The model used to be told it specialised in hip-hop, and the only genre
// examples it was given were Trap, Boom Bap and Drill. That is right for a rap
// library and wrong for one holding folk, soul, rock and everything else: it
// pushed the answer toward a rap subgenre whatever the song actually was.
var _GEMINI_EXPERTISE = 'You are a music metadata expert with encyclopedic knowledge of every genre and era \u2014 hip-hop and R&B, rock, pop, soul, funk, jazz, blues, country, folk, reggae, dancehall, electronic, Latin, gospel, metal, punk and classical. Research this release from your knowledge and return correct values for every field \u2014 do not leave fields blank if you know the answer.\n\n';
var _GEMINI_TAG_RULES = 'Rules:\n- Use standard title case\n- genre must be one specific subgenre that fits this actual song, from any genre family (e.g. "Boom Bap", "Neo Soul", "Outlaw Country", "Bebop", "Roots Reggae", "Shoegaze", "Bachata") \u2014 not a broad category, and never force a hip-hop answer onto music that is not hip-hop\n- year must be the year of the original release, not a reissue, remaster or compilation\n- releaseType: Album | Mixtape | EP | Single\n- featuredArtists: comma-separated guest artists from the title (e.g. "Lil Wayne, Drake") or ""\n- If you know the release, always give its year \u2014 well-known albums must not come back without one\n- If you do not know the specific release, still give the genre you would expect from this artist rather than leaving it blank, but leave the year empty rather than estimating it\n- If unsure, use "" not "Unknown"\n';

// MusicBrainz tags are free text, so alongside real genres they carry things
// nobody would file a song under. Taking the top-voted tag blindly could hand
// back "american" or "90s" as a song's genre. Only exact matches are dropped,
// so a real genre is never mistaken for one of these.
var _MB_NON_GENRE = [
  'american','british','english','canadian','australian','irish','scottish',
  'french','german','swedish','japanese','korean','usa','uk','united states',
  'male vocalists','female vocalists','male vocalist','female vocalist',
  'band','duo','group','solo','producer',
  'favorites','favourite','favourites','seen live','owned','wishlist',
  'love','beautiful','cool','awesome','good','great',
  'explicit','clean','remaster','remastered','compilation',
  'various artists','unknown','other','music'
];
/**
 * A genre value from a file's own tags, or '' if it is not really one.
 *
 * Files from download sites often carry a genre field holding the word
 * "Genre:" or similar leftovers from whatever wrote them. Left alone it sits
 * in the editor looking like a real value.
 */
function cleanFileGenre(g) {
  var v = String(g || '').replace(/^\s*genre\s*[:\-]\s*/i, '').trim();
  if (!v) return '';
  var low = v.toLowerCase().replace(/[.:;,]+$/, '').trim();
  if (!low) return '';
  if (['genre','unknown','unknown genre','none','n/a','na','null','other','music','misc','miscellaneous','(none)','undefined'].indexOf(low) !== -1) return '';
  if (/^\(\s*\d+\s*\)$/.test(low)) return '';   // a bare ID3 numeric code
  // Spelled the one way, so "RB", "rnb" and "Rhythm & Blues" stop being three
  // different genres of the same music.
  return canonicalGenre(v);
}

function _mbIsGenreTag(name) {
  var n = String(name || '').trim().toLowerCase();
  if (!n) return false;
  if (/^(19|20)?\d{2}s$/.test(n)) return false;   // 80s, 1990s
  if (/^(19|20)\d{2}$/.test(n))   return false;   // a bare year
  return _MB_NON_GENRE.indexOf(n) === -1;
}
var sortMode = 'title';
var artistSortMode = 'az';
var albumSortMode = 'az';
var artistViewMode = 'list';   // 'list' | 'grid2' | 'grid3'
var albumArtistsOnly = true;
var playlists = loadPlaylists();
var currentPlaylistId = null;
var nativeScanning = false;
var nativeScanCount = 0;
var nativeScanError = '';
var _forceRescan = false; // set when IDB/localStorage has fewer songs than the saved count
var _idbLoading = true; // true until first IDB load completes; prevents premature auto-scan
var _startupReconciled = false; // the once-per-launch URL refresh + MediaStore check has run


// ─── The native playback engine, from the web side ────────────────────────
//
// The sound has always come from an <audio> element inside the WebView, so it
// lasts exactly as long as the WebView does — and Android takes the WebView
// whenever it wants the memory. That is the music stopping in a pocket, and
// no amount of care inside this file can prevent it.
//
// This hands playback to Android's own player instead. The trick is that it
// goes behind the SAME shape the <audio> element had: src, play, pause,
// currentTime, volume, playbackRate, duration, readyState, paused, error, and
// the seven events this app listens for. Everything else in these twelve
// thousand lines — the queue, the shuffle, the history, the play counts, the
// lyrics, the widget — carries on talking to `audio` and never learns that
// anything changed.
//
// That is deliberate. Teaching the app a second way to play things would mean
// re-testing the queue and the counts too, and those are not what is broken.
//
// Known gap, by design for now: the equaliser, volume boost and crossfade are
// built on Web Audio, which can only tap a real element. With this engine on
// they are inactive. They come back on Android's own audio effects next.
// Android's own player is what runs now, and the default for anyone who has
// never chosen. It holds the audio in a service Android respects rather than
// in a web page the system is free to freeze the moment you look at
// something else, which is why playback survives switching apps, and why the
// lock screen follows the track instead of guessing at it.
//
// Only an explicit "web" keeps the original, so someone who chose it keeps
// it. Anyone who has chosen nothing is moved across, and the switch below is
// in the menu in plain sight rather than behind five taps -- a default that
// cannot be undone by the person it goes wrong for is not a safe default.
var NATIVE_ENGINE = (function() {
  try { return localStorage.getItem('mymusic_engine') !== 'web'; }
  catch (e) { return true; }
})();

// The equaliser and the boost live on the Android side when the native engine
// is in use, because Web Audio can only attach to a real element. These are
// no-ops otherwise, so the existing code path is untouched.
function _nativeAudioPlugin() {
  if (!NATIVE_ENGINE) return null;
  return (window.Capacitor && window.Capacitor.Plugins
          && window.Capacitor.Plugins.NativeAudio) || null;
}

function _nativeSendEq() {
  var NA = _nativeAudioPlugin();
  if (NA) NA.setEq({ gains: eqGains.slice() }).catch(function() {});
}

function _nativeSendBoost() {
  var NA = _nativeAudioPlugin();
  if (NA) NA.setBoost({ db: loudInfo().db }).catch(function() {});
}

/**
 * The real file, instead of a web address pointing at it.
 *
 * Every song's url is a content:// URI that Capacitor has turned into
 * https://localhost/_capacitor_content_/... so a page can fetch it. The web
 * engine needs that. Android's player does not, and handing it that address
 * inherits two faults that have nothing to do with it.
 *
 * The first is already written down in altPlaybackUrl: that local server
 * works out a file's type from the path alone, and a content URI turns into
 * a path with no extension on the end, so the type comes back empty for
 * every song and the decoder is left to identify the file from its bytes. It
 * manages that for most of them and gives up on the rest — which is why a
 * song every other app on the phone plays can fail here, and why the app
 * then says, correctly, that this is a bug.
 *
 * The second is that the address is served by the WebView. The whole promise
 * of the Android player is that it outlives the page; a track it can only
 * reach THROUGH the page does not, and opening one while the WebView is
 * being reclaimed or has crashed fails for a reason nothing can report.
 *
 * ExoPlayer reads content:// and file:// itself, through Android's own
 * resolver. No HTTP, no type to guess, no page in the way. So the address is
 * turned back into the thing it was made from.
 */
function _rawNativeUri(u) {
  var s = String(u || '');
  var i = s.indexOf('/_capacitor_content_/');
  if (i !== -1) return 'content:/' + s.slice(i + '/_capacitor_content_'.length);
  i = s.indexOf('/_capacitor_file_/');
  if (i !== -1) return 'file://' + s.slice(i + '/_capacitor_file_'.length);
  return s;   // already raw, or something else entirely — pass it through
}

function createNativeAudio() {
  var NA = (window.Capacitor && window.Capacitor.Plugins
             && window.Capacitor.Plugins.NativeAudio) || null;
  if (!NA) return null;

  var listeners = Object.create(null);
  var _src = '';
  var st = { currentTime: 0, duration: 0, paused: true, readyState: 0, error: null,
             volume: 1, rate: 1 };

  function fire(type) {
    var ls = listeners[type];
    if (!ls) return;
    // A copy: a handler that removes itself mid-dispatch would otherwise
    // shorten the list being walked and skip the one after it.
    ls.slice().forEach(function(fn) {
      try { fn.call(api, { type: type, target: api }); } catch (e) { /* as the DOM does */ }
    });
  }

  NA.addListener('na_ready', function() {
    st.readyState = 4;            // HAVE_ENOUGH_DATA, which is what this means
    // The effects hang off an audio session, and a session starts flat. The
    // device is allowed to hand out a new one — a change of output route is
    // enough on some phones — so the settings are re-sent for each track
    // rather than once at startup. It is a message per song against someone
    // wondering why their bass quietly went away.
    _nativeSendEq();
    _nativeSendBoost();
    fire('canplay');
  });
  NA.addListener('na_duration', function(d) {
    st.duration = (d && d.duration) || 0;
    fire('loadedmetadata');       // the moment the seek bar becomes usable
  });
  NA.addListener('na_time', function(d) {
    st.currentTime = (d && d.currentTime) || 0;
    fire('timeupdate');
  });
  NA.addListener('na_ended', function() { st.paused = true; fire('ended'); });
  NA.addListener('na_playing', function(d) {
    st.paused = !(d && d.playing);
    fire(st.paused ? 'pause' : 'play');
  });
  /**
   * Turn Android's reason into the code the app's error handler reads.
   *
   * reportUnplayable tells damaged files, unreadable files and unsupported
   * formats apart, and says so in the toast. Its own comment notes that the
   * WebView gave one code for everything, so the message was a guess. Android
   * does not: it says whether it could not find the file, could not parse it,
   * or has no decoder for it. Passing 4 for all of them would throw that away
   * and report a half-downloaded file as a format problem, which on a library
   * of downloaded music is the wrong advice about what to do with the track.
   */
  function _naErrorCode(name) {
    var n = String(name || '');
    // Checked before UNSUPPORTED on purpose: a malformed container is damaged,
    // an unsupported one is a format we cannot read. Both say PARSING.
    if (/MALFORMED|DECODING_FAILED/.test(n)) return 3;   // MEDIA_ERR_DECODE
    if (/UNSUPPORTED|DECODER/.test(n))       return 4;   // SRC_NOT_SUPPORTED
    if (/_IO_/.test(n))                      return 2;   // MEDIA_ERR_NETWORK
    return 4;
  }

  NA.addListener('na_error', function(d) {
    // Shaped like MediaError, because that is what the app's error handler
    // already reads.
    var msg = (d && d.message) || 'playback failed';
    st.error = { code: _naErrorCode(msg), message: msg };
    fire('error');
  });

  var api = {
    get src() { return _src; },
    set src(v) {
      _src = v || '';
      st.currentTime = 0; st.duration = 0; st.readyState = 0; st.error = null;
      // The crossfade setting has only ever faded the incoming track in — the
      // outgoing one was replaced, not faded out. Sending the length here
      // reproduces exactly that, through the one place a track is opened.
      if (_src) NA.open({ uri: _rawNativeUri(_src), fadeIn: crossfadeDur || 0 })
                  .catch(function() {});
    },
    get currentSrc() { return _src; },

    get currentTime() { return st.currentTime; },
    set currentTime(v) {
      var t = Number(v) || 0;
      st.currentTime = t;         // answer at once; a seek bar that waits reads as frozen
      NA.seek({ seconds: t }).catch(function() {});
    },

    get duration() { return st.duration; },
    get paused() { return st.paused; },
    get readyState() { return st.readyState; },
    get error() { return st.error; },

    get volume() { return st.volume; },
    set volume(v) {
      st.volume = Math.max(0, Math.min(1, Number(v)));
      NA.setVolume({ value: st.volume }).catch(function() {});
    },

    get playbackRate() { return st.rate; },
    set playbackRate(v) {
      var r = Number(v);
      if (!(r > 0)) return;
      st.rate = r;
      NA.setRate({ value: r }).catch(function() {});
    },

    // The app does audio.play().catch(...), so this has to be a promise.
    //
    // paused is set here rather than left to wait for Android to report back.
    // The real element changes it the instant it is called, and code that
    // pauses and then immediately asks whether it is paused would otherwise be
    // told the opposite. The report that follows corrects it either way, so a
    // play that fails still ends up honest.
    play: function() {
      if (!_src) return Promise.reject(new Error('no source'));
      st.paused = false;
      return NA.play();
    },
    pause: function() {
      st.paused = true;
      NA.pause().catch(function() {});
    },

    // Only ever called as removeAttribute('src'), to let a finished track go.
    removeAttribute: function(name) {
      if (name !== 'src') return;
      _src = '';
      st.currentTime = 0; st.duration = 0; st.readyState = 0;
      NA.pause().catch(function() {});
    },

    load: function() {
      if (_src) NA.open({ uri: _rawNativeUri(_src), fadeIn: crossfadeDur || 0 })
                  .catch(function() {});
    },

    addEventListener: function(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener: function(type, fn) {
      var ls = listeners[type];
      if (!ls) return;
      var i = ls.indexOf(fn);
      if (i >= 0) ls.splice(i, 1);
    },

    // Not part of the element's surface. Called when a WebView comes back
    // after Android reclaimed the last one: the music has been playing
    // without us and the app has to find out where it got to rather than
    // assume it stopped.
    resync: function() {
      return NA.getState().then(function(s) {
        st.currentTime = s.currentTime || 0;
        st.duration    = s.duration || 0;
        st.paused      = !s.playing;
        if (st.duration) fire('loadedmetadata');
        fire('timeupdate');
        return s;
      }).catch(function() { return null; });
    },

    nativeEngine: true,
  };

  // The saved equaliser and boost, sent before anything plays. Without this
  // the app would look set up while sounding flat until a slider was touched.
  _nativeSendEq();
  _nativeSendBoost();

  return api;
}

// Falls back to the element whenever the native engine is off or the plugin
// is not there — a browser, or the switch turned back.
var audio = (NATIVE_ENGINE && createNativeAudio()) || document.getElementById('audioEl');

// ─── Derived Data ───

/**
 * Which cover do an album's own files agree on?
 *
 * Android does not store a picture per song. It hands each file an address
 * built from its album_id — content://media/external/audio/albumart/<id> —
 * and that bucket is only as good as the tags were when the file was scanned.
 * A download that arrived untagged, or that Android filed under an id another
 * record already owned, points at somebody else's cover.
 *
 * This used to take whichever song it reached first and had an address:
 *
 *     if (s.albumArtUri && !map[key].albumArtUri) map[key].albumArtUri = ...
 *
 * So in a 28-track album where 27 files agreed and ONE stray pointed at a
 * different record, the stray won if it happened to come first — and the
 * wrong cover spread to the album, to the artist's circle built from it, and
 * to the mini player. Reproduced exactly that way before this was changed.
 *
 * Counting them and taking the majority lets the 27 win. It cannot rescue an
 * album whose files ALL carry the same wrong id — nothing in the file says it
 * is wrong — and that is what the tag editor's cover lookup is for.
 *
 * Ties break toward the address seen first, which is the old behaviour, so a
 * two-file album where the two disagree looks exactly as it did before.
 */
function _votedArtUri(tally) {
  if (!tally) return '';
  var best = '', bestN = 0;
  for (var u in tally) {
    if (tally[u] > bestN) { bestN = tally[u]; best = u; }
  }
  return best;
}

function getArtists() {
  if (_artistsCache) return _artistsCache;
  var map = {};
  // Build a set of known album artists for filtering
  var albumArtistSet = {};
  songs.forEach(function(s) {
    if (s.albumArtist) albumArtistSet[s.albumArtist] = true;
  });

  songs.forEach(function(s) {
    var key = s.artist;
    if (!map[key]) map[key] = { albums: {}, count: 0, albumArtist: s.albumArtist || '' };
    // Keep each album's year, its cover, and any cover the user chose by hand,
    // so the mosaic can be built from the artist's own records in order rather
    // than from whatever the file list happened to reach first.
    var custom = (s.art && s.art.indexOf('data:') === 0) ? s.art : '';
    var al = map[key].albums[s.album];
    if (!al) {
      al = map[key].albums[s.album] = { year: s.year, uris: Object.create(null), custom: custom };
    } else {
      if (!al.custom && custom) al.custom = custom;
    }
    if (s.albumArtUri) al.uris[s.albumArtUri] = (al.uris[s.albumArtUri] || 0) + 1;
    map[key].count++;
    if (!map[key].albumArtist && s.albumArtist) map[key].albumArtist = s.albumArtist;
  });

  /**
   * The four covers for an artist's avatar, oldest album first.
   *
   * Two things used to go wrong here, and they compounded.
   *
   * The covers were taken in file order, which is no order at all — tagging a
   * 24-track compilation to an artist put its cover at the front of their list.
   * And a cover the user had chosen by hand was handled by a separate branch
   * that drew it alone, filling the whole circle. Between them, Nas's picture
   * became a DJ Clue tape he has one guest verse on.
   *
   * Now there is one path. Albums are sorted the way the artist page sorts
   * them, and a hand-picked cover simply takes that album's place in the
   * mosaic instead of replacing it.
   */
  function avatarUris(albums) {
    var ordered = Object.keys(albums).sort(function(a, b) {
      var ya = parseInt(albums[a].year) || 9999;
      var yb = parseInt(albums[b].year) || 9999;
      if (ya !== yb) return ya - yb;
      return a.localeCompare(b);
    });
    var uris = [];
    for (var i = 0; i < ordered.length && uris.length < 4; i++) {
      var u = albums[ordered[i]].custom || _votedArtUri(albums[ordered[i]].uris);
      if (u && uris.indexOf(u) === -1) uris.push(u);
    }
    return uris;
  }

  var list = Object.keys(map).map(function(name) {
    return { name: name, albumCount: Object.keys(map[name].albums).length, songCount: map[name].count, albumArtist: map[name].albumArtist, albumArtUris: avatarUris(map[name].albums) };
  });

  // Album artists filter: only show artists that appear as an albumArtist on at least one song
  if (albumArtistsOnly && Object.keys(albumArtistSet).length > 0) {
    list = list.filter(function(a) { return albumArtistSet[a.name]; });
  }

  // Each falls through to the name, so artists level on song count come out in
  // a fixed order rather than however the library happened to hold them.
  if (artistSortMode === 'za') list.sort(function(a, b) { return b.name.localeCompare(a.name); });
  else if (artistSortMode === 'songs') list.sort(function(a, b) { return b.songCount - a.songCount || a.name.localeCompare(b.name); });
  else list.sort(function(a, b) { return a.name.localeCompare(b.name); }); // 'az' default

  _artistsCache = list;
  return list;
}

// The album-artist a song's album is filed under. A featured artist is stripped,
// so "Artist feat. Someone" files under "Artist" rather than starting an album
// of its own. Every album lookup must derive the key this same way: if two of
// them disagree, an album quietly splits in half.
function albumArtistKeyOf(song) {
  return String((song && (song.albumArtist || song.artist)) || '')
    .replace(/\s*(feat?\.?|ft\.?|featuring)\s+.+$/i, '').trim();
}

// The separators used to credit a second artist on a track: "Sheek Louch/Dave
// East", "Method Man & Redman", "Jay-Z x Kanye West".
var _CREDIT_SEP = /\s*(?:\/|;|,|\s+&\s+|\s+\+\s+|\s+x\s+|\s+with\s+|\s+and\s+|\s+vs\.?\s+)\s*/i;

/**
 * The lead name out of a joint credit, or '' when there is no join.
 *
 * On its own this is unsafe — it turns "AC/DC" into "AC" and "Earth, Wind &
 * Fire" into "Earth". It is never used on its own: the caller only accepts the
 * lead when an album already exists under it, which a real band name never
 * produces.
 */
function _leadCredit(key) {
  var s = String(key || '').trim();
  if (!s) return '';
  var m = _CREDIT_SEP.exec(s);
  if (!m || m.index < 2) return '';
  var head = s.slice(0, m.index).trim();
  var tail = s.slice(m.index + m[0].length).trim();
  if (!head || !tail) return '';
  return head;
}

/**
 * Which joint credits should be folded into a lead artist, worked out once for
 * the whole library.
 *
 * A guest verse should not split an album. "Clear My Mind" is credited to
 * "Sheek Louch/Dave East" while the rest of Gorillaween Vol. 3 is credited to
 * "Sheek Louch", so it was filed as an album of its own — one song, under a
 * name a character away from the real one. Across a library that is where most
 * of the stray one-song albums come from, and every one of them reads as
 * something still to be tagged.
 *
 * A fold is recorded only when the same album already exists under the lead
 * name. That is what makes splitting on "/" safe: "Back in Black" by "AC/DC"
 * would need an album of that name by "AC" to fold into, and there is none.
 */
var _albumCreditMap = null; // 'album|||joint credit' → lead credit

function _buildAlbumCreditMap() {
  var seen = Object.create(null);
  songs.forEach(function(s) { seen[s.album + '|||' + albumArtistKeyOf(s)] = true; });
  var map = Object.create(null);
  Object.keys(seen).forEach(function(k) {
    var i = k.indexOf('|||');
    if (i < 0) return;
    var lead = _leadCredit(k.slice(i + 3));
    if (lead && seen[k.slice(0, i) + '|||' + lead]) map[k] = lead;
  });
  _albumCreditMap = map;
}

// The key an album is actually filed under. Every album lookup must use this
// one: if two of them disagree, an album quietly splits in half.
function albumGroupKeyOf(song) {
  if (!_albumCreditMap) _buildAlbumCreditMap();
  var raw = albumArtistKeyOf(song);
  return _albumCreditMap[(song ? song.album : '') + '|||' + raw] || raw;
}

function getAlbums(filter) {
  if (_albumsCache && !filter) return _albumsCache;
  if (_albumsCache && filter === 'all') return _albumsCache;
  var map = {};
  songs.forEach(function(s) {
    var artistKey = albumGroupKeyOf(s);
    var key = s.album + '|||' + artistKey;
    var art = safeArtUrl(s.art);
    if (!map[key]) map[key] = { artist: artistKey, year: s.year, art: art, count: 0, type: s.type || 'Album', artUris: Object.create(null), genre: s.genre || '' };
    map[key].count++;
    if (art && !map[key].art) map[key].art = art;
    if (s.genre && !map[key].genre) map[key].genre = s.genre;
    // Counted, not first-wins — see _votedArtUri.
    if (s.albumArtUri) map[key].artUris[s.albumArtUri] = (map[key].artUris[s.albumArtUri] || 0) + 1;
  });
  var all = Object.keys(map).map(function(key) {
    var name = key.split('|||')[0];
    var d = map[key];
    return { name: name, artist: d.artist, year: d.year, art: d.art, albumArtUri: _votedArtUri(d.artUris), songCount: d.count, type: d.type, genre: d.genre || '' };
  });

  _albumsCache = all;
  if (!filter || filter === 'all') return all;
  if (filter === 'albums') return all.filter(function(a) { return a.type === 'Album'; });
  if (filter === 'mixtapes') return all.filter(function(a) { return a.type === 'Mixtape'; });
  if (filter === 'eps') return all.filter(function(a) { return a.type === 'EP' || a.type === 'Single'; });
  return all;
}

function getAlbumSongs(albumName, artistName) {
  if (!_albumSongsCache) _buildSongCaches();
  return _albumSongsCache[albumName + '|||' + artistName] || [];
}

/**
 * The album-artist cache key for an album name, for the song that asked.
 *
 * The song's own album artist wins whenever that album exists. Two artists can
 * release albums with the same title — Tracy Chapman's "New Beginning" and
 * SWV's — and choosing purely by which had more songs sent every one of them to
 * the larger album, so playing one artist and tapping the album title opened
 * somebody else's record.
 *
 * Falling back to the largest match is still right when the song's own key has
 * no album under that name, which is what happens to a featured-artist track
 * filed away from the album it belongs to.
 */
function getBestAlbumArtistKey(albumName, song) {
  if (!_albumSongsCache) _buildSongCaches();
  if (song) {
    var own = albumGroupKeyOf(song);
    if (own && _albumSongsCache[albumName + '|||' + own]) return own;
  }
  var prefix = albumName + '|||';
  var bestKey = null;
  var bestCount = 0;
  Object.keys(_albumSongsCache).forEach(function(k) {
    if (k.indexOf(prefix) === 0) {
      var cnt = _albumSongsCache[k].length;
      if (cnt > bestCount) { bestCount = cnt; bestKey = k.substring(prefix.length); }
    }
  });
  return bestKey || '';
}

/**
 * Tidy an album name that came out of a filename.
 *
 * This used to swap underscores for spaces and stop, so
 * "Album_-_The_Blixky_Tape" became "Album - The Blixky Tape" — the word the
 * uploader put in front of the real name survived as part of it. The label and
 * the download tags that ride along with it are dropped too.
 *
 * Every rule needs its own bracket or its own separator, so an album genuinely
 * called "The Album", "LP1" or "Single Ladies" is left alone, and edition names
 * like "(Deluxe Edition)" or "(Remastered)" are kept — those are part of the
 * title, not clutter.
 */
function cleanFilenameAlbum(s) {
  if (!s) return s;
  var out = String(s).replace(/_/g, ' ');

  // "[Album] Take Care", "(EP) Nickel Bag"
  out = out.replace(/[[(]\s*(album|mixtape|ep|lp|single)\s*[\])]/gi, ' ');

  // Format and quality tags an uploader added: [320kbps], (HQ), [Explicit]
  out = out.replace(
    /[[(]\s*(?:\d{3}\s*kbps|\d{3}k|v0|hq|hd|web|webrip|cdq|itunes|mp3|m4a|aac|flac|explicit|clean|dirty)\s*[\])]/gi,
    ' ');

  // "Album - The Blixky Tape". Needs the separator, so "Single Ladies" and
  // "The Album" are untouched, and needs something left over, so an album
  // actually named "EP" survives.
  out = out.replace(/^\s*(album|mixtape|ep|lp|single)\s*[-\u2013\u2014:]+\s*(?=\S)/i, '');

  // Whatever the trimming left at the ends.
  out = out.replace(/\s{2,}/g, ' ').trim();
  out = out.replace(/^[-\u2013\u2014:\s]+/, '').replace(/[-\u2013\u2014:\s]+$/, '').trim();
  return out || String(s).replace(/_/g, ' ').trim();
}

function getArtistSongs(name) {
  if (!_artistSongsCache) _buildSongCaches();
  return _artistSongsCache[name] || [];
}

// ─── Borrowing an artist from the rest of the album ───

// Only the names that mean "this field was empty". Deliberately short: treating
// a real artist as unknown would move their songs to somebody else.
function isUnknownArtistName(name) {
  return /^(unknown artist|unknown|<unknown>)?$/i.test(String(name || '').trim());
}

// Album names that identify nothing. An untagged file usually has an untagged
// album too, and "Unknown Album" is not evidence that two songs are related.
var _VAGUE_ALBUM = /^(unknown( album)?|<unknown>|untitled|various( artists?)?|va|misc(ellaneous)?|greatest hits|hits|singles?|album|ep|lp|mixtape|music|songs?|audio|tracks?|downloads?|new folder|favou?rites?|playlist)$/i;

/**
 * A file Android reports as empty or a few KB is an interrupted download, not a
 * song. Knowable from the scan, without waiting for it to fail on play.
 */
function isBrokenFile(s) {
  return !!(s && typeof s.size === 'number' && s.size >= 0 && s.size < 16384);
}

/**
 * An artist from your own library whose name appears in the album title.
 *
 * "Album_-_Best_of_Nas_-_Anniversary_Edition" says who it is by right there in
 * the name. A compilation like that is in no music database, so every lookup
 * comes back empty while the answer sits in the title — and with the whole
 * album untagged there is no artist on it to copy from either.
 *
 * Both sides are reduced to space-separated words before matching, so a name
 * only ever matches a whole word: "Nas" matches "Best of Nas" and not
 * "Nashville". The longest match wins, so "Lil Wayne" beats "Lil", and names
 * under three letters are skipped as too easy to collide with.
 */
function _wordKey(s) {
  return ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}

function artistFromAlbumName(albumName) {
  var hay = _wordKey(albumName);
  if (hay.length < 5) return '';
  if (!_artistSongsCache) _buildSongCaches();
  var best = '';
  Object.keys(_artistSongsCache).forEach(function(name) {
    if (!name || name.length <= best.length || isUnknownArtistName(name)) return;
    var needle = _wordKey(name);
    if (needle.length < 5) return; // two letters or fewer once punctuation is gone
    if (hay.indexOf(needle) !== -1) best = name;
  });
  return best;
}

/**
 * Songs with no artist sitting on an album whose other tracks all name the same
 * one.
 *
 * A file with an empty artist tag goes to "Unknown Artist" even when the rest
 * of its album is tagged properly, which splits one record between a real
 * artist and the unknown pile. Where the album is specific enough to identify
 * and every named track on it agrees, that name is worth borrowing.
 *
 * Three things have to hold, because this is a guess and a wrong one puts
 * somebody else's name on a song:
 *
 *   - the album name identifies a record, so "Unknown Album" is no evidence
 *   - at least one track on it is named
 *   - every named track agrees. Two artists on one title means two records
 *     sharing a name, and there is no way to tell which one a stray belongs to
 *
 * A guest credit does not count as disagreement: "Sheek Louch" and "Sheek
 * Louch/Dave East" are one artist for this purpose.
 *
 * Returns the proposals and applies nothing — the caller asks first.
 */
function findArtistsFromAlbums() {
  var byAlbum = Object.create(null);
  songs.forEach(function(s) {
    var album = String(s.album || '').trim();
    if (album.length < 2 || _VAGUE_ALBUM.test(album)) return;
    if (!byAlbum[album]) byAlbum[album] = { named: Object.create(null), unknown: [] };
    if (isUnknownArtistName(s.artist)) {
      byAlbum[album].unknown.push(s);
    } else {
      var lead = _leadCredit(s.artist) || String(s.artist).trim();
      byAlbum[album].named[lead] = true;
    }
  });

  var out = [];
  Object.keys(byAlbum).forEach(function(album) {
    var g = byAlbum[album];
    if (!g.unknown.length) return;
    var names = Object.keys(g.named);
    if (names.length !== 1) return; // nobody to borrow from, or no single answer
    g.unknown.forEach(function(s) { out.push({ song: s, artist: names[0] }); });
  });
  return out;
}

/**
 * Whose artist page to open for an album.
 *
 * An album artist does not always have a page of their own: a DJ tape or a
 * compilation is filed under the DJ or the label while every song on it is
 * credited to somebody else, so "Go to artist" landed on a page with nothing
 * on it. Fall back to an artist who actually appears on the record.
 */
function artistPageNameFor(albumName, albumArtistName) {
  if (getArtistSongs(albumArtistName).length) return albumArtistName;
  var list = getAlbumSongs(albumName, albumArtistName);
  return (list[0] && list[0].artist) || albumArtistName;
}

function _buildSongCaches() {
  var ac = Object.create(null); // artist → songs (sorted)
  var bc = Object.create(null); // 'album|||artist' → songs (sorted)
  songs.forEach(function(s) {
    if (!ac[s.artist]) ac[s.artist] = [];
    ac[s.artist].push(s);
    var albumArtistKey = albumGroupKeyOf(s);
    var k = s.album + '|||' + albumArtistKey;
    if (!bc[k]) bc[k] = [];
    bc[k].push(s);
  });
  var artistSort = function(a, b) {
    if (a.album !== b.album) return a.album.localeCompare(b.album);
    var da = ((a.disc || 1) * 1000) + (a.track || 0);
    var db = ((b.disc || 1) * 1000) + (b.track || 0);
    return da - db;
  };
  var albumSort = function(a, b) {
    var da = ((a.disc || 1) * 1000) + (a.track || 0);
    var db = ((b.disc || 1) * 1000) + (b.track || 0);
    return da - db;
  };
  Object.keys(ac).forEach(function(n) { ac[n].sort(artistSort); });
  Object.keys(bc).forEach(function(k) { bc[k].sort(albumSort); });
  _artistSongsCache = ac;
  _albumSongsCache = bc;
}

function getArtistAlbums(name) {
  var list = getArtistSongs(name); // uses cache
  var map = Object.create(null);
  list.forEach(function(s) {
    var art = safeArtUrl(s.art);
    if (!map[s.album]) {
      map[s.album] = { year: s.year, art: art, count: 0, type: s.type,
                       artUris: Object.create(null), artistKey: albumGroupKeyOf(s) };
    }
    map[s.album].count++;
    if (art && !map[s.album].art) map[s.album].art = art;
    // Counted, not first-wins — see _votedArtUri.
    if (s.albumArtUri) map[s.album].artUris[s.albumArtUri] = (map[s.album].artUris[s.albumArtUri] || 0) + 1;
  });
  return Object.keys(map).map(function(a) {
    // The album is filed under its album artist, which is not always the artist
    // whose page this is — a guest verse on somebody else's record still
    // belongs to that record. Handing back this artist's name instead opened an
    // album that does not exist under that key and showed nothing: a card
    // reading "1 song" that turns into "0 songs" when tapped.
    var d = map[a];
    var real = getAlbumSongs(a, d.artistKey);
    return { name: a, artist: d.artistKey, year: d.year, art: d.art, albumArtUri: _votedArtUri(d.artUris),
             songCount: real.length || d.count, type: d.type };
  }).sort(function(a, b) {
    var ya = parseInt(a.year) || 9999;
    var yb = parseInt(b.year) || 9999;
    if (ya !== yb) return ya - yb;
    return a.name.localeCompare(b.name);
  });
}

function getFavorites() {
  return songs.filter(function(s) { return s.fav; });
}

function getSongCounts() {
  if (_countsCache) return _countsCache;
  var artists = Object.create(null);
  var albums = Object.create(null);
  var genres = Object.create(null);
  var favs = 0;
  songs.forEach(function(s) {
    artists[s.artist] = 1;
    albums[s.album + '|||' + s.artist] = 1;
    if (s.genre) genres[s.genre] = 1;
    if (s.fav) favs++;
  });
  _countsCache = { songs: songs.length, artists: Object.keys(artists).length, albums: Object.keys(albums).length, genres: Object.keys(genres).length, favs: favs };

  // While only the preview is loaded, these are the counts of the first 2,000
  // songs, not of the library — and they are what the tabs paint for the few
  // hundred milliseconds before IndexedDB answers. That is the "it says a low
  // amount and then it climbs to what I have". The totals from the last run
  // are already known, so show those and let the real ones replace them with
  // the same numbers. Favourites keeps the live count: it is the one figure
  // that changes while you use the app, and a stale heart count would be worse
  // than a brief one. Falls back to the live counts if nothing was stored.
  if (_libraryPreview) {
    try {
      var t = JSON.parse(localStorage.getItem('muzio_library_totals') || 'null');
      if (t && t.songs >= _countsCache.songs) {
        _countsCache = { songs: t.songs, artists: t.artists, albums: t.albums,
                         genres: t.genres, favs: favs };
      }
    } catch (e) {}
  } else {
    // The full library is loaded, so these four numbers are the real totals —
    // write them down for the next cold start. This is the only place they are
    // written, and it is free: the pass above has just counted them anyway.
    //
    // It deliberately does NOT live in saveLibrary. saveLibrary clears the
    // counts cache and runs synchronously when the app goes to the background,
    // so asking it for the totals cost a fresh pass over every song — measured
    // at ~9ms on a desktop, so roughly 45ms on the phone, right at the moment
    // you are switching away. Here the work was already done.
    var line = _countsCache.songs + ',' + _countsCache.artists + ','
             + _countsCache.albums + ',' + _countsCache.genres;
    if (line !== _totalsWritten) {
      _totalsWritten = line;
      try {
        localStorage.setItem('muzio_library_totals', JSON.stringify({
          songs: _countsCache.songs, artists: _countsCache.artists,
          albums: _countsCache.albums, genres: _countsCache.genres }));
      } catch (e) {}
    }
  }
  return _countsCache;
}

// ─── Render ───

var _TI = {
  artists:   '<svg class="tab-icon" viewBox="0 0 24 24"><path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/></svg>',
  songs:     '<svg class="tab-icon" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>',
  albums:    '<svg class="tab-icon" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 7.5 12 7.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5zm0-5.5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z"/></svg>',
  playlists: '<svg class="tab-icon" viewBox="0 0 24 24"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>',
  genres:    '<svg class="tab-icon" viewBox="0 0 24 24"><path d="M12 3v13.55A4 4 0 1 0 14 20V8h4V3h-6zm-2 17a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/><circle cx="18" cy="5.5" r="1"/></svg>'
};
var _lastTabCounts = { artists: -1, songs: -1, albums: -1, genres: -1 };

function render() {
  // A redraw that something finishing in the background asked for must not
  // throw away a search the user is in the middle of. Opening the app and
  // typing straight into search used to lose the results two or three times
  // over while the library finished loading behind it.
  if (_searchIsOpen() && _searchQuery) { doSearch(_searchQuery); return; }
  // Record what is about to be drawn, so a later startup stage can tell
  // whether it would be drawing the same thing again.
  _lastViewSignature = _viewSignature();
  _msExit();
  cleanupVirtualScroll();
  cleanupArtistVS();
  cleanupAlbumGrid();
  var main = document.getElementById('mainContent');
  var tabBar = document.getElementById('tabBar');
  var header = document.getElementById('headerTitle');
  var fab = document.getElementById('fabBtn');
  var menuBtn = document.getElementById('menuBtn');
  var searchBar = document.getElementById('searchBar');

  // Close any open overflow menu on navigation
  var openMenu = document.getElementById('overflowMenu');
  if (openMenu) openMenu.remove();

  // Remove alphabet strip when navigating away from artist list
  ['alphaStrip', 'alphaBubble'].forEach(function(id) { var e = document.getElementById(id); if (e) e.remove(); });
  removeScrollIndicator();

  searchBar.classList.add('hidden');
  tabBar.classList.remove('hidden');
  menuBtn.innerHTML = '&#9776;';
  menuBtn.onclick = function() { toggleDrawer(true); };
  fab.classList.add('hidden');

  // Wire overflow button
  var overflowBtn = document.getElementById('overflowBtn');
  if (overflowBtn) {
    if (selectedAlbum) {
      overflowBtn.onclick = function(e) { e.stopPropagation(); showAlbumMenu(selectedAlbum); };
    } else if (selectedArtist) {
      overflowBtn.onclick = function(e) { e.stopPropagation(); showArtistMenu(selectedArtist); };
    } else {
      overflowBtn.onclick = function(e) { e.stopPropagation(); showOverflowMenu(); };
    }
  }

  var counts = getSongCounts();
  var tabs = tabBar.querySelectorAll('button');
  if (counts.artists !== _lastTabCounts.artists || counts.songs !== _lastTabCounts.songs || counts.albums !== _lastTabCounts.albums || counts.genres !== _lastTabCounts.genres) {
    _lastTabCounts = { artists: counts.artists, songs: counts.songs, albums: counts.albums, genres: counts.genres };
    tabs[0].innerHTML = _TI.artists   + '<span class="tab-label">Artists<span class="tab-count"> ' + counts.artists + '</span></span>';
    tabs[1].innerHTML = _TI.songs     + '<span class="tab-label">Songs<span class="tab-count"> '   + counts.songs   + '</span></span>';
    tabs[2].innerHTML = _TI.albums    + '<span class="tab-label">Albums<span class="tab-count"> '  + counts.albums  + '</span></span>';
    tabs[3].innerHTML = _TI.playlists + '<span class="tab-label">Playlists</span>';
    tabs[4].innerHTML = _TI.genres    + '<span class="tab-label">Genres<span class="tab-count"> '  + counts.genres  + '</span></span>';
  }

  if (selectedAlbum) {
    tabBar.classList.add('hidden');
    header.textContent = selectedAlbum.name;
    menuBtn.innerHTML = '&#8249;';
    menuBtn.onclick = function() {
      selectedAlbum = null; if (_prevTab) { currentTab = _prevTab; _prevTab = null; }
      if (!selectedArtist && _restoreSearch()) return;
      render();
    };
    renderAlbumDetail(main);
    main.scrollTop = 0;
  } else if (selectedArtist) {
    tabBar.classList.add('hidden');
    header.textContent = selectedArtist;
    menuBtn.innerHTML = '&#8249;';
    menuBtn.onclick = function() {
      selectedArtist = null;
      if (_restoreSearch()) return;
      render();
    };
    renderArtistDetail(main);
    main.scrollTop = 0;
  } else if (selectedGenre) {
    tabBar.classList.add('hidden');
    header.textContent = selectedGenre;
    menuBtn.innerHTML = '&#8249;';
    menuBtn.onclick = function() { selectedGenre = null; render(); };
    renderGenreDetail(main);
    main.scrollTop = 0;
  } else {
    header.textContent = 'My Music';
    if (currentTab === 'artists') {
      renderArtists(main);
      if (_savedArtistScroll > 0) {
        main.scrollTop = _savedArtistScroll;
        if (_vsArtistScrollFn) _vsArtistScrollFn();
        _savedArtistScroll = 0;
      }
    } else if (currentTab === 'songs') {
      fab.innerHTML = '&#128256;';
      fab.style.fontSize = '22px';
      fab.title = 'Shuffle all';
      fab.classList.remove('hidden');
      renderSongs(main);
    } else if (currentTab === 'albums') {
      renderAlbums(main);
    } else if (currentTab === 'playlists') {
      renderPlaylists(main);
    } else if (currentTab === 'playlist') {
      renderPlaylistSongs(main);
      main.scrollTop = 0;
    } else if (currentTab === 'smartpl') {
      tabBar.classList.add('hidden');
      header.textContent = currentSmartPlaylist ? currentSmartPlaylist.title : 'Smart Playlist';
      menuBtn.innerHTML = '&#8249;';
      menuBtn.onclick = function() { currentSmartPlaylist = null; currentTab = 'playlists'; render(); };
      renderSmartPlaylistDetail(main);
      main.scrollTop = 0;
    } else if (currentTab === 'favorites') {
      renderFavorites(main);
    } else if (currentTab === 'genres') {
      renderGenres(main);
    }
  }

  // Subtle fade-in on every navigation — makes transitions feel premium
  main.classList.remove('content-fade-in');
  void main.offsetWidth; // force reflow so animation restarts
  main.classList.add('content-fade-in');

  updateMiniPlayer();
  saveUIStateLater();
}

// ─── Welcome Screen ───

function renderWelcome(el) {
  var isNativeApp = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();

  // Native app: show scanning UI — auto-starts on open
  if (isNativeApp) {
    if (nativeScanError) {
      el.innerHTML = '<div class="welcome-screen welcome-screen--compact">'
        + '<div class="welcome-perm-icon" style="font-size:36px;width:72px;height:72px;margin-bottom:16px">&#128683;</div>'
        + '<h2 class="welcome-title" style="font-size:18px;margin-bottom:8px">Permission Needed</h2>'
        + '<p class="welcome-text" style="margin-bottom:16px">' + nativeScanError + '</p>'
        + '<button class="welcome-btn" id="welcomeRetryBtn" style="max-width:240px;margin-bottom:10px">&#8635; Try Again</button>'
        + '<button class="welcome-btn" id="welcomeSettingsBtn" style="max-width:240px;background:rgba(255,255,255,0.08);box-shadow:none;border:1px solid rgba(255,255,255,0.15)">&#9881; Open App Settings</button>'
        + '<p class="welcome-hint" style="margin-top:12px">In Settings: Permissions → Music and audio → Allow</p>'
        + '</div>';
      document.getElementById('welcomeRetryBtn').onclick = function() {
        nativeScanError = '';
        nativeAutoScan();
      };
      document.getElementById('welcomeSettingsBtn').onclick = function() {
        if (typeof NativeBridge !== 'undefined' && NativeBridge.openAppSettings) {
          NativeBridge.openAppSettings();
        }
      };
      return;
    }
    var countLine = nativeScanCount > 0
      ? '<p class="scan-count-badge">&#127925; ' + nativeScanCount.toLocaleString() + ' songs found...</p>'
      : '';
    var statusMsg = nativeScanning ? 'Scanning phone &amp; SD card...' : 'Starting scan...';
    el.innerHTML = '<div class="welcome-screen welcome-screen--compact">'
      + '<div class="welcome-scan-ring"><div class="welcome-scan-note">&#9835;</div></div>'
      + '<h2 class="welcome-title" style="font-size:18px;margin-bottom:6px">Finding Your Music</h2>'
      + '<p class="welcome-text" id="scanStatusText" style="margin-bottom:8px">' + statusMsg + '</p>'
      + countLine
      + '</div>';
    return;
  }

  // Web browser: show file picker button
  var html = '<div class="welcome-screen">'
    + '<div class="welcome-perm-icon">&#127925;</div>'
    + '<h2 class="welcome-title">My Music</h2>'
    + '<p class="welcome-text">Select your music files to start playing. Songs play directly from your storage — nothing is copied.</p>'
    + '<button class="welcome-btn" id="welcomeGrantBtn">&#127911; Select Music Files</button>'
    + '<p class="welcome-hint">Navigate to your Music folder → long press → Select All</p>';

  html += '</div>';
  el.innerHTML = html;

  document.getElementById('welcomeGrantBtn').onclick = function() {
    if (!pickFolderWithHandle()) {
      document.getElementById('folderInput').click();
    }
  };
}

function showScanMorePrompt(count) {
  var existing = document.querySelector('.scan-more-prompt');
  if (existing) existing.remove();
  var el = document.createElement('div');
  el.className = 'scan-more-prompt';
  el.innerHTML = '<div class="scan-more-body">'
    + '<p class="scan-more-title">&#10003; Found ' + count + ' songs!</p>'
    + '<p class="scan-more-sub">Have music on your SD card or another folder?<br>Navigate there and Select All to add more.</p>'
    + '<div class="scan-more-actions">'
    + '<button class="scan-more-btn" id="scanMoreBtn">Add More Songs</button>'
    + '<button class="scan-more-dismiss" id="scanDoneBtn">I\'m Done</button>'
    + '</div>'
    + '</div>';
  document.getElementById('app').appendChild(el);
  requestAnimationFrame(function() { el.classList.add('visible'); });

  document.getElementById('scanMoreBtn').onclick = function() {
    el.classList.remove('visible');
    setTimeout(function() { el.remove(); }, 300);
    if (!pickFolderWithHandle()) document.getElementById('folderInput').click();
  };
  document.getElementById('scanDoneBtn').onclick = function() {
    el.classList.remove('visible');
    setTimeout(function() { el.remove(); }, 300);
  };
}


// ─── Alphabet Fast-Scroll Strip ───

function renderAlphaStrip(listEl, letters, getScrollOffset) {
  ['alphaStrip', 'alphaBubble'].forEach(function(id) { var e = document.getElementById(id); if (e) e.remove(); });
  if (letters.length < 4) return;

  var appEl = document.getElementById('app');

  var strip = document.createElement('div');
  strip.id = 'alphaStrip';
  strip.className = 'alpha-strip';
  letters.forEach(function(letter) {
    var d = document.createElement('div');
    d.className = 'alpha-letter';
    d.textContent = letter;
    d.dataset.letter = letter;
    strip.appendChild(d);
  });
  appEl.appendChild(strip);

  // Position the strip to exactly cover the scrollable content area so it
  // never overlaps the header, tabs, or mini player regardless of screen size.
  requestAnimationFrame(function() {
    if (!strip.parentNode) return;
    var mc = document.getElementById('mainContent');
    if (!mc) return;
    var mcRect = mc.getBoundingClientRect();
    strip.style.top = mcRect.top + 'px';
    var mpEl = document.getElementById('miniPlayer');
    var mpH = (mpEl && !mpEl.classList.contains('hidden')) ? mpEl.getBoundingClientRect().height : 0;
    strip.style.bottom = mpH + 'px';
  });

  var bubble = document.createElement('div');
  bubble.id = 'alphaBubble';
  bubble.className = 'alpha-bubble';
  bubble.style.display = 'none';
  appEl.appendChild(bubble);

  function getLetterAtY(clientY) {
    var items = strip.querySelectorAll('.alpha-letter');
    var best = null, bestDist = Infinity;
    for (var i = 0; i < items.length; i++) {
      var rect = items[i].getBoundingClientRect();
      var mid = rect.top + rect.height / 2;
      var dist = Math.abs(clientY - mid);
      if (dist < bestDist) { bestDist = dist; best = items[i].dataset.letter; }
    }
    return best;
  }

  function activate(letter, clientY) {
    strip.querySelectorAll('.alpha-letter').forEach(function(d) {
      d.classList.toggle('active', d.dataset.letter === letter);
    });
    bubble.textContent = letter;
    bubble.style.display = 'flex';
    bubble.style.top = (clientY - 28) + 'px';
    var mc = document.getElementById('mainContent');
    if (getScrollOffset) {
      var pos = getScrollOffset(letter);
      if (pos != null) {
        // Reset VS debounce so any programmatic jump — not just jumps to position 0 —
        // always triggers a re-render even if it lands within the debounce window.
        _vsRenderedStart = -9999;
        _vsArtistStart = -9999;
        mc.scrollTop = pos;
      }
    } else {
      var anchor = listEl.querySelector('[data-alpha-anchor="' + letter + '"]');
      if (anchor) mc.scrollTop = anchor.offsetTop;
    }
  }

  function deactivate() {
    strip.querySelectorAll('.alpha-letter').forEach(function(d) { d.classList.remove('active'); });
    bubble.style.display = 'none';
  }

  strip.addEventListener('touchstart', function(e) {
    e.preventDefault();
    var l = getLetterAtY(e.touches[0].clientY);
    if (l) activate(l, e.touches[0].clientY);
  }, { passive: false });

  strip.addEventListener('touchmove', function(e) {
    e.preventDefault();
    var l = getLetterAtY(e.touches[0].clientY);
    if (l) activate(l, e.touches[0].clientY);
  }, { passive: false });

  strip.addEventListener('touchend', deactivate);
  strip.addEventListener('touchcancel', deactivate);
}

// ─── Scroll Indicator ───
var _scrollInd         = null;
var _scrollIndTimer    = null;
var _scrollIndTouching = false;
var _scrollIndDragging = false;
var _scrollIndDragY    = 0;
var _scrollIndDragST   = 0;
// Cached static DOM refs used on every scroll event
var _scrollIndMcEl  = null; // mainContent
var _scrollIndMpEl  = null; // miniPlayer

function initScrollIndicator() {
  if (!_scrollInd) {
    _scrollInd = document.createElement('div');
    _scrollInd.className = 'scroll-indicator';
    document.getElementById('app').appendChild(_scrollInd);
  }
  _scrollInd.style.pointerEvents = 'auto';
  _scrollInd.style.touchAction   = 'none';
  _scrollInd.removeEventListener('touchstart', _onIndDragStart, false);
  _scrollInd.addEventListener('touchstart', _onIndDragStart, { passive: false });
  var mc = document.getElementById('mainContent');
  mc.removeEventListener('scroll',     _onScrollInd,     false);
  mc.removeEventListener('touchstart', _onIndTouchStart, false);
  mc.removeEventListener('touchend',   _onIndTouchEnd,   false);
  mc.removeEventListener('touchcancel',_onIndTouchEnd,   false);
  mc.addEventListener('scroll',     _onScrollInd,     { passive: true });
  mc.addEventListener('touchstart', _onIndTouchStart, { passive: true });
  mc.addEventListener('touchend',   _onIndTouchEnd,   { passive: true });
  mc.addEventListener('touchcancel',_onIndTouchEnd,   { passive: true });
  // Show briefly on load so user knows scrolling is available
  requestAnimationFrame(function() {
    if (_posScrollInd()) {
      _scrollInd.style.opacity = '1';
      clearTimeout(_scrollIndTimer);
      _scrollIndTimer = setTimeout(function() {
        if (_scrollInd && !_scrollIndTouching) {
          _scrollInd.style.opacity = '0';
          _scrollInd.style.pointerEvents = 'none';
        }
      }, 2000);
    }
  });
}

function _posScrollInd() {
  var ind = _scrollInd;
  if (!_scrollIndMcEl) _scrollIndMcEl = document.getElementById('mainContent');
  if (!_scrollIndMpEl) _scrollIndMpEl = document.getElementById('miniPlayer');
  var mc  = _scrollIndMcEl;
  if (!ind || !mc) return false;
  var sh = mc.scrollHeight, ch = mc.clientHeight, st = mc.scrollTop;
  if (sh <= ch + 4) { ind.style.opacity = '0'; return false; }
  var topOff = 108;
  var mini = _scrollIndMpEl;
  var botOff = (mini && !mini.classList.contains('hidden')) ? 72 : 8;
  var trackH = window.innerHeight - topOff - botOff;
  var thumbH = Math.max(44, Math.floor(trackH * ch / sh));
  var thumbY = topOff + Math.floor((trackH - thumbH) * st / (sh - ch));
  ind.style.height = thumbH + 'px';
  ind.style.top    = thumbY + 'px';
  return true;
}

function _onScrollInd() {
  if (!_posScrollInd()) return;
  _scrollInd.style.opacity = '1';
  _scrollInd.style.pointerEvents = 'auto';
  if (!_scrollIndTouching) {
    clearTimeout(_scrollIndTimer);
    _scrollIndTimer = setTimeout(function() {
      if (_scrollInd && !_scrollIndTouching) {
        _scrollInd.style.opacity = '0';
        _scrollInd.style.pointerEvents = 'none';
      }
    }, 2500);
  }
}

function _onIndTouchStart() {
  _scrollIndTouching = true;
  if (_posScrollInd()) {
    _scrollInd.style.opacity = '1';
    clearTimeout(_scrollIndTimer);
  }
}

function _onIndTouchEnd() {
  _scrollIndTouching = false;
  clearTimeout(_scrollIndTimer);
  _scrollIndTimer = setTimeout(function() {
    if (_scrollInd && !_scrollIndTouching) {
      _scrollInd.style.opacity = '0';
      _scrollInd.style.pointerEvents = 'none';
    }
  }, 2500);
}

function _onIndDragStart(e) {
  e.stopPropagation();
  _scrollIndDragging = true;
  _scrollIndTouching = true;
  _scrollIndDragY = e.touches[0].clientY;
  var mc = document.getElementById('mainContent');
  _scrollIndDragST = mc ? mc.scrollTop : 0;
  clearTimeout(_scrollIndTimer);
  if (_posScrollInd()) _scrollInd.style.opacity = '1';
  document.addEventListener('touchmove',   _onIndDragMove, { passive: false });
  document.addEventListener('touchend',    _onIndDragEnd,  { passive: true });
  document.addEventListener('touchcancel', _onIndDragEnd,  { passive: true });
}

function _onIndDragMove(e) {
  if (!_scrollIndDragging) return;
  e.preventDefault();
  var mc = _scrollIndMcEl || document.getElementById('mainContent');
  if (!mc) return;
  var sh = mc.scrollHeight, ch = mc.clientHeight;
  if (sh <= ch) return;
  var topOff = 108;
  var mini = _scrollIndMpEl || document.getElementById('miniPlayer');
  var botOff = (mini && !mini.classList.contains('hidden')) ? 72 : 8;
  var trackH = window.innerHeight - topOff - botOff;
  var thumbH = Math.max(44, Math.floor(trackH * ch / sh));
  if (trackH <= thumbH) return;
  var dy = e.touches[0].clientY - _scrollIndDragY;
  mc.scrollTop = _scrollIndDragST + dy * (sh - ch) / (trackH - thumbH);
  _posScrollInd();
}

function _onIndDragEnd() {
  _scrollIndDragging = false;
  _scrollIndTouching = false;
  document.removeEventListener('touchmove',   _onIndDragMove, false);
  document.removeEventListener('touchend',    _onIndDragEnd,  false);
  document.removeEventListener('touchcancel', _onIndDragEnd,  false);
  clearTimeout(_scrollIndTimer);
  _scrollIndTimer = setTimeout(function() {
    if (_scrollInd && !_scrollIndTouching) {
      _scrollInd.style.opacity = '0';
      _scrollInd.style.pointerEvents = 'none';
    }
  }, 2500);
}

function removeScrollIndicator() {
  var mc = document.getElementById('mainContent');
  if (mc) {
    mc.removeEventListener('scroll',     _onScrollInd,     false);
    mc.removeEventListener('touchstart', _onIndTouchStart, false);
    mc.removeEventListener('touchend',   _onIndTouchEnd,   false);
    mc.removeEventListener('touchcancel',_onIndTouchEnd,   false);
  }
  if (_scrollInd) {
    _scrollInd.removeEventListener('touchstart', _onIndDragStart, false);
    _scrollInd.style.pointerEvents = 'none';
    _scrollInd.style.opacity = '0';
  }
  document.removeEventListener('touchmove',   _onIndDragMove, false);
  document.removeEventListener('touchend',    _onIndDragEnd,  false);
  document.removeEventListener('touchcancel', _onIndDragEnd,  false);
  clearTimeout(_scrollIndTimer);
  _scrollIndTouching = false;
  _scrollIndDragging = false;
}

// ─── Tab Renderers ───

function renderArtists(el) {
  var artists = getArtists();
  if (artists.length === 0) { renderWelcome(el); return; }

  if (artistViewMode !== 'list') {
    var cols = artistViewMode === 'grid3' ? 3 : 2;
    var artSize = cols === 3 ? 60 : 80;
    var gridParts = ['<div class="artist-grid grid-' + cols + '">'];
    artists.forEach(function(a) {
      var artEl = (a.albumArtUris.length > 0
          ? '<div class="art-lazy" data-lazy-uri="' + escHtml(a.albumArtUris.join('|')) + '" data-size="' + artSize + '" data-round="1">' + artHTML(a.name, artSize, true) + '</div>'
          : artHTML(a.name, artSize, true));
      gridParts.push('<div class="artist-grid-card" data-artist="' + escHtml(a.name) + '">'
        + artEl
        + '<div class="artist-grid-name">' + escHtml(a.name) + '</div>'
        + '<div class="artist-grid-meta">' + a.songCount + ' songs</div>'
        + '</div>');
    });
    gridParts.push('</div>');
    el.innerHTML = gridParts.join('');
    initLazyArt(el);
    el.querySelectorAll('.artist-grid-card').forEach(function(card) {
      card.onclick = function() { selectedArtist = card.dataset.artist; render(); };
    });
    return;
  }

  // Build letter index map for alphabet strip position resolver
  _vsArtistLetterIdx = Object.create(null);
  var alphaLetters = [];
  var seenAlpha = {};
  artists.forEach(function(a, i) {
    var ch = a.name.charAt(0).toUpperCase();
    var letter = (ch >= 'A' && ch <= 'Z') ? ch : '#';
    if (!seenAlpha[letter]) {
      seenAlpha[letter] = true;
      alphaLetters.push(letter);
      _vsArtistLetterIdx[letter] = i;
    }
  });

  var totalH = artists.length * VS_ARTIST_ROW_H;
  el.innerHTML = '<div id="vsArtistOuter" style="position:relative;height:' + totalH + 'px;">'
    + '<div id="vsArtistRows" style="position:absolute;left:0;right:0;top:0;"></div>'
    + '</div>';

  var vsArtistRows = document.getElementById('vsArtistRows');
  vsArtistRows.onclick = function(e) {
    var menuBtn = e.target.closest('[data-artist-menu]');
    if (menuBtn) { e.stopPropagation(); showArtistMenu(menuBtn.dataset.artistMenu); return; }
    var row = e.target.closest('.artist-row[data-artist]');
    if (row) { _savedArtistScroll = el.scrollTop; selectedArtist = row.dataset.artist; render(); }
  };

  initArtistVS(el, artists);
  renderAlphaStrip(el, alphaLetters, function(letter) {
    if (!_vsArtistLetterIdx || _vsArtistLetterIdx[letter] === undefined) return null;
    var outer = document.getElementById('vsArtistOuter');
    return (outer ? outer.offsetTop : 0) + _vsArtistLetterIdx[letter] * VS_ARTIST_ROW_H;
  });
}

/**
 * Offer to give artist-less songs the artist named by the rest of their album.
 *
 * Asks first, and says how many and which albums, because it is an inference
 * rather than something read off the file. Applying it goes through the same
 * edits store as any hand edit, so it survives a rescan and can be changed back
 * in the tag editor one song at a time.
 */
function fixUnknownArtistsFromAlbums() {
  var found = findArtistsFromAlbums();
  if (!found.length) {
    showToast('No artist-less song is on an album that names one', 4000);
    return;
  }
  var albums = Object.create(null);
  found.forEach(function(f) { albums[f.song.album] = f.artist; });
  var names = Object.keys(albums);
  var sample = names.slice(0, 4).map(function(a) { return '• ' + a + ' → ' + albums[a]; }).join('\n');

  var ok = confirm(
    found.length + ' song' + (found.length === 1 ? '' : 's') + ' with no artist sit on '
    + names.length + ' album' + (names.length === 1 ? '' : 's') + ' where every other track names the same one.\n\n'
    + sample + (names.length > 4 ? '\n• …and ' + (names.length - 4) + ' more' : '') + '\n\n'
    + 'Give them that artist? You can change any of them in the tag editor afterwards.'
  );
  if (!ok) return;

  found.forEach(function(f) { f.song.artist = f.artist; });
  saveEditsBatch(found.map(function(f) { return f.song; }));
  saveLibrary();
  render();
  showToast('✓ ' + found.length + ' song' + (found.length === 1 ? '' : 's')
            + ' moved to the right artist', 4000);
}

// ─── Look up every untagged album ───

// Albums filed under nobody, biggest first so the most songs are fixed soonest.
// A vague title is skipped for the same reason it is skipped everywhere else —
// there is nothing there to look up.
function albumsMissingArtist() {
  if (!_albumSongsCache) _buildSongCaches();
  var out = [];
  Object.keys(_albumSongsCache).forEach(function(k) {
    var i = k.indexOf('|||');
    if (i < 0) return;
    var album = String(k.slice(0, i)).trim();
    if (!isUnknownArtistName(k.slice(i + 3))) return;
    if (album.length < 2 || _VAGUE_ALBUM.test(album)) return;
    var list = _albumSongsCache[k];
    // Every file on it is a broken download — nothing worth tagging.
    if (list.every(isBrokenFile)) return;
    // At least one song has to actually be missing its artist. An album whose
    // album-artist field says "unknown" while every track on it is correctly
    // credited is not untagged, and counting it both overstates the job and
    // sends a lookup after an answer that is already there.
    if (!list.some(function(s) { return isUnknownArtistName(s.artist); })) return;
    out.push({ album: album, songs: list });
  });
  return out.sort(function(a, b) { return b.songs.length - a.songs.length; });
}

var _bulkFillStop = false;

function _bulkProgressShow(total) {
  _bulkProgressHide();
  var el = document.createElement('div');
  el.id = 'bulkFillBar';
  el.className = 'bulk-fill-bar';
  el.innerHTML =
    '<div class="bulk-fill-top">'
    + '<span class="bulk-fill-label" id="bulkFillLabel">Starting…</span>'
    + '<button class="bulk-fill-stop" id="bulkFillStop">Stop</button>'
    + '</div>'
    + '<div class="bulk-fill-track"><div class="bulk-fill-fill" id="bulkFillFill"></div></div>'
    + '<div class="bulk-fill-count" id="bulkFillCount">0 of ' + total + '</div>';
  document.getElementById('app').appendChild(el);
  // Sit above the mini player rather than on top of it — this runs for minutes
  // and there is no reason to lose the controls for the whole of it.
  var mini = document.getElementById('miniPlayer');
  if (mini && !mini.classList.contains('hidden')) {
    el.style.bottom = mini.offsetHeight + 'px';
  }
  document.getElementById('bulkFillStop').onclick = function() {
    _bulkFillStop = true;
    var l = document.getElementById('bulkFillLabel');
    if (l) l.textContent = 'Stopping…';
  };
}

function _bulkProgressUpdate(done, total, name, found) {
  var l = document.getElementById('bulkFillLabel');
  var f = document.getElementById('bulkFillFill');
  var c = document.getElementById('bulkFillCount');
  if (l) l.textContent = name;
  if (f) f.style.width = (total ? (done / total * 100) : 0).toFixed(1) + '%';
  if (c) c.textContent = done + ' of ' + total + ' · ' + found + ' found';
}

function _bulkProgressHide() {
  var el = document.getElementById('bulkFillBar');
  if (el) el.remove();
}

/**
 * Run AI Fill over every album that has no artist.
 *
 * Paced deliberately. The music database asks for no more than a request a
 * second and will start refusing if pushed, which on a run this long would turn
 * into a few hundred albums coming back empty for no reason other than speed.
 * Each album is saved as it finishes, so stopping half way keeps what was
 * already found.
 *
 * Only empty fields are filled. An album that already has a year or a genre
 * keeps them — this is here to fill gaps, not to overwrite work already done.
 */
function runBulkArtistFill() {
  var albums = albumsMissingArtist();
  if (!albums.length) {
    showToast('No untagged album left to look up', 4000);
    return;
  }
  var songCount = albums.reduce(function(n, a) { return n + a.songs.length; }, 0);
  var mins = Math.max(1, Math.round(albums.length * 2.5 / 60));
  if (!confirm(
    albums.length + ' albums (' + songCount + ' songs) have no artist.\n\n'
    + 'Look every one of them up? It takes around ' + mins + ' minute'
    + (mins === 1 ? '' : 's') + ' — the music database only allows about one '
    + 'request a second — and you can stop it at any point and keep what it found.'
  )) return;

  _bulkFillStop = false;
  _bulkProgressShow(albums.length);

  var found = 0;
  var changed = 0;

  function finish() {
    _bulkProgressHide();
    if (changed) { saveLibrary(); render(); }
    showToast(found
      ? '✓ Found the artist for ' + found + ' of ' + albums.length + ' albums'
      : 'No artist could be found for any of them', 5000);
  }

  function step(i) {
    if (_bulkFillStop || i >= albums.length) { finish(); return; }
    var a = albums[i];
    _bulkProgressUpdate(i, albums.length, a.album, found);

    aiFill(a.songs[0]).then(function(r) {
      var artist = String((r && (r.artist || r.albumArtist)) || '').trim();
      if (artist && !isUnknownArtistName(artist)) {
        found++;
        var year  = String((r && r.year)  || '').trim();
        var genre = String((r && r.genre) || '').trim();
        var rtype = String((r && r.releaseType) || '').trim();
        a.songs.forEach(function(s) {
          // Only fill what is actually missing. An album can be filed under no
          // album artist while its songs are correctly credited — writing over
          // those would replace right answers with a guess.
          if (isUnknownArtistName(s.artist)) { s.artist = artist; changed++; }
          if (isUnknownArtistName(s.albumArtist)) s.albumArtist = artist;
          if (year  && !s.year)  s.year  = year;
          if (genre && !s.genre) s.genre = genre;
          if (rtype && !s.type && ['Album','Mixtape','EP','Single'].indexOf(rtype) !== -1) s.type = rtype;
        });
        saveEditsBatch(a.songs);
      }
    }).catch(function() {
      // One album failing is not a reason to abandon the other two hundred.
    }).then(function() {
      // No pause needed here any more. This gap existed to keep the bulk run
      // from outpacing MusicBrainz, but it only spaced out the albums while the
      // two or three requests inside each one still went out together — which
      // is what was being rate-limited. The request queue paces them properly
      // now, so this waited a second and a fifth per album for nothing. Just
      // long enough to let the progress bar paint.
      setTimeout(function() { step(i + 1); }, 30);
    });
  }
  step(0);
}

// ─── Finding dead files ───

var _DEAD_REASONS = {
  empty:    'never downloaded (0 bytes)',
  missing:  'no longer on the phone',
  notaudio: 'not a song at all — a failed download',
  damaged:  'damaged beyond playing'
};

/**
 * Sweep the library for files nothing can open, and offer to clear them out.
 *
 * A library filled from downloaders collects corpses: files the download never
 * wrote a byte into, files cut off half way, error pages saved under the name
 * that was asked for. They sit there looking like songs that need tagging,
 * which is worse than useless — they pad the untagged pile and there is nothing
 * to tag.
 *
 * Checked in batches so the count moves and it can be stopped. Deleting goes
 * through the usual route, which puts Android's own confirmation in front of it.
 */
function runDeadFileSweep() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative() || !NativeBridge.findDeadFiles) {
    showToast('Only available in the Android app', 3000);
    return;
  }
  var all = songs.filter(function(s) { return s.contentUri || s.nativePath; });
  if (!all.length) { showToast('Nothing to check', 3000); return; }
  if (!confirm(
    'Check all ' + all.length + ' songs for files that cannot be opened?\n\n'
    + 'This only looks. Nothing is deleted unless you say so afterwards.'
  )) return;

  _bulkFillStop = false;
  _bulkProgressShow(all.length);

  var CHUNK = 150;
  var dead = [];
  var seen = 0;

  function finish() {
    _bulkProgressHide();
    // Say what was actually covered. Stopping half way and being told everything
    // is fine would be a lie about the half that was never looked at.
    var partial = seen < all.length ? ' of the first ' + seen + ' checked' : '';
    if (!dead.length) {
      showToast('✓ Nothing dead' + (partial || ' — every file in your library opened fine'), 5000);
      return;
    }
    var byReason = Object.create(null);
    dead.forEach(function(d) {
      var label = _DEAD_REASONS[d.reason] || d.reason;
      byReason[label] = (byReason[label] || 0) + 1;
    });
    var lines = Object.keys(byReason).map(function(k) { return '• ' + byReason[k] + ' ' + k; });
    var deadSongs = dead.map(function(d) { return songMap[d.id]; }).filter(Boolean);
    if (!deadSongs.length) { showToast('Nothing left to remove', 4000); return; }

    if (confirm(
      deadSongs.length + ' file' + (deadSongs.length === 1 ? '' : 's') + ' cannot be played by anything:\n\n'
      + lines.join('\n') + '\n\n'
      + 'Delete them from the phone? Android will ask you to confirm as well.'
    )) {
      deleteSongsFromDevice(deadSongs);
    } else {
      showToast(deadSongs.length + ' left alone. They are marked ⚠ in the song list.', 5000);
    }
  }

  function step(i) {
    if (_bulkFillStop || i >= all.length) { finish(); return; }
    var slice = all.slice(i, i + CHUNK);
    _bulkProgressUpdate(i, all.length, 'Checking files…', dead.length);
    NativeBridge.findDeadFiles(slice.map(function(s) {
      return { id: s.id, uri: s.contentUri || '', path: s.nativePath || '', dur: Math.round((s.dur || 0) * 1000) };
    })).then(function(res) {
      if (res && res.dead && res.dead.length) dead = dead.concat(res.dead);
      seen = i + slice.length;
      // Yield to the UI between batches so the bar moves and Stop responds.
      setTimeout(function() { step(i + CHUNK); }, 30);
    });
  }
  step(0);
}

function showOverflowMenu() {
  var existing = document.getElementById('overflowMenu');
  if (existing) { existing.remove(); return; }

  var menu = document.createElement('div');
  menu.id = 'overflowMenu';
  menu.className = 'overflow-menu';

  var items = '';

  if (currentTab === 'artists') {
    items += '<div class="overflow-item" id="omShuffleAll">&#127925; Shuffle All</div>'
      + '<div class="overflow-divider"></div>'
      + '<div class="overflow-section-label">Sort order</div>'
      + '<div class="overflow-item' + (artistSortMode === 'az' ? ' active' : '') + '" data-sort="az">A &#8594; Z' + (artistSortMode === 'az' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (artistSortMode === 'za' ? ' active' : '') + '" data-sort="za">Z &#8594; A' + (artistSortMode === 'za' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (artistSortMode === 'songs' ? ' active' : '') + '" data-sort="songs">Most Songs' + (artistSortMode === 'songs' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-divider"></div>'
      + '<div class="overflow-section-label">Grid style</div>'
      + '<div class="overflow-item' + (artistViewMode === 'list' ? ' active' : '') + '" data-view="list">&#8801; List' + (artistViewMode === 'list' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (artistViewMode === 'grid2' ? ' active' : '') + '" data-view="grid2">&#9638; 2 Columns' + (artistViewMode === 'grid2' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (artistViewMode === 'grid3' ? ' active' : '') + '" data-view="grid3">&#9638; 3 Columns' + (artistViewMode === 'grid3' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-divider"></div>'
      + '<div class="overflow-item" id="omAlbumArtists">'
      + (albumArtistsOnly ? '&#9642; All Artists' : '&#9641; Album Artists Only')
      + '</div>';
  } else if (currentTab === 'albums') {
    items += '<div class="overflow-section-label">Sort order</div>'
      + '<div class="overflow-item' + (albumSortMode === 'az' ? ' active' : '') + '" data-album-sort="az">A &#8594; Z' + (albumSortMode === 'az' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (albumSortMode === 'year' ? ' active' : '') + '" data-album-sort="year">Year (newest first)' + (albumSortMode === 'year' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (albumSortMode === 'songs' ? ' active' : '') + '" data-album-sort="songs">Most Songs' + (albumSortMode === 'songs' ? ' &#10003;' : '') + '</div>';
  } else if (currentTab === 'songs') {
    items += '<div class="overflow-section-label">Sort order</div>'
      + '<div class="overflow-item' + (sortMode === 'title' ? ' active' : '') + '" data-song-sort="title">A &#8594; Z (title)' + (sortMode === 'title' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (sortMode === 'artist' ? ' active' : '') + '" data-song-sort="artist">Artist' + (sortMode === 'artist' ? ' &#10003;' : '') + '</div>'
      + '<div class="overflow-item' + (sortMode === 'recent' ? ' active' : '') + '" data-song-sort="recent">Date added (newest first)' + (sortMode === 'recent' ? ' &#10003;' : '') + '</div>';
  }

  if (!items) return;

  // Only offered when there is actually something to fix, with the count in the
  // label — an item that does nothing teaches you to ignore it.
  var _unknownFixable = songs.length > 0 ? findArtistsFromAlbums().length : 0;
  if (_unknownFixable > 0) {
    items += '<div class="overflow-divider"></div>'
      + '<div class="overflow-item" id="omFixUnknown">&#128295; Fix ' + _unknownFixable
      + ' unknown artist' + (_unknownFixable === 1 ? '' : 's') + '</div>';
  }

  var _noArtistAlbums = songs.length > 0 ? albumsMissingArtist().length : 0;
  if (_noArtistAlbums > 0) {
    items += '<div class="overflow-divider"></div>'
      + '<div class="overflow-item" id="omBulkFill">&#10024; Look up ' + _noArtistAlbums
      + ' untagged album' + (_noArtistAlbums === 1 ? '' : 's') + '</div>';
  }

  // Native-only: rescan option at the bottom of any tab menu
  if (songs.length > 0 && typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
    items += '<div class="overflow-divider"></div>'
      + '<div class="overflow-item" id="omDeadFiles">&#129529; Find dead files</div>'
      + '<div class="overflow-item" id="omRescanLib">&#128257; Rescan Library</div>';
  }

  menu.innerHTML = items;
  document.getElementById('app').appendChild(menu);

  // Auto-remove on outside click
  function closeMenu(e) {
    if (!menu.contains(e.target) && e.target.id !== 'overflowBtn') {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  }
  setTimeout(function() { document.addEventListener('click', closeMenu); }, 0);

  if (currentTab === 'artists') {
    var shuffleBtn = menu.querySelector('#omShuffleAll');
    if (shuffleBtn) shuffleBtn.onclick = function() {
      menu.remove();
      var allS = [];
      getArtists().forEach(function(a) { allS = allS.concat(getArtistSongs(a.name)); });
      if (allS.length > 0) {
        isShuffled = true;
        var sh = shuffleList(allS);
        playSong(sh[0], sh);
      }
    };
    menu.querySelectorAll('[data-sort]').forEach(function(item) {
      item.onclick = function() { artistSortMode = item.dataset.sort; menu.remove(); render(); };
    });
    menu.querySelectorAll('[data-view]').forEach(function(item) {
      item.onclick = function() { artistViewMode = item.dataset.view; menu.remove(); render(); };
    });
    var aaBtn = menu.querySelector('#omAlbumArtists');
    if (aaBtn) aaBtn.onclick = function() { albumArtistsOnly = !albumArtistsOnly; menu.remove(); render(); };
  } else if (currentTab === 'albums') {
    menu.querySelectorAll('[data-album-sort]').forEach(function(item) {
      item.onclick = function() { albumSortMode = item.dataset.albumSort; menu.remove(); render(); };
    });
  } else if (currentTab === 'songs') {
    menu.querySelectorAll('[data-song-sort]').forEach(function(item) {
      item.onclick = function() { sortMode = item.dataset.songSort; menu.remove(); render(); };
    });
  }

  var bulkFillBtn = menu.querySelector('#omBulkFill');
  if (bulkFillBtn) {
    bulkFillBtn.onclick = function() { menu.remove(); runBulkArtistFill(); };
  }

  var fixUnknownBtn = menu.querySelector('#omFixUnknown');
  if (fixUnknownBtn) {
    fixUnknownBtn.onclick = function() { menu.remove(); fixUnknownArtistsFromAlbums(); };
  }

  var deadFilesBtn = menu.querySelector('#omDeadFiles');
  if (deadFilesBtn) {
    deadFilesBtn.onclick = function() { menu.remove(); runDeadFileSweep(); };
  }

  var rescanBtn = menu.querySelector('#omRescanLib');
  if (rescanBtn) {
    rescanBtn.onclick = function() {
      menu.remove();
      songs = []; songMap = Object.create(null); _countsCache = null; _artistsCache = null; _albumsCache = null;
      _artistSongsCache = null; _albumSongsCache = null; _spCache = null; _albumCreditMap = null;
      nativeScanning = false; nativeScanError = ''; nativeScanCount = 0;
      nativeAutoScan();
    };
  }
}

var _SORT_LABELS = {
  title:    'Title',
  artist:   'Artist',
  album:    'Album',
  year:     'Year',
  recent:   'Date added',
  played:   'Most played',
  duration: 'Duration',
};

function renderSongs(el) {
  if (songs.length === 0) { renderWelcome(el); return; }
  var sorted = songs.slice();
  // Each of these falls through to the title, so songs that tie on the thing
  // being sorted still come out in a fixed, readable order instead of whatever
  // order the library happens to hold them in.
  var byTitle = function(a, b) { return String(a.title || '').localeCompare(String(b.title || '')); };
  if (sortMode === 'title')    sorted.sort(byTitle);
  else if (sortMode === 'artist')   sorted.sort(function(a, b) { return String(a.artist || '').localeCompare(String(b.artist || '')) || byTitle(a, b); });
  // Disc before track: a two-disc album was interleaving its disc ones and twos.
  else if (sortMode === 'album')    sorted.sort(function(a, b) { return String(a.album || '').localeCompare(String(b.album || '')) || (a.disc||1) - (b.disc||1) || (a.track||0) - (b.track||0) || byTitle(a, b); });
  else if (sortMode === 'year')     sorted.sort(function(a, b) { return (parseInt(b.year)||0) - (parseInt(a.year)||0) || byTitle(a, b); });
  else if (sortMode === 'recent')   sorted.sort(function(a, b) { return (b.dateAdded||0) - (a.dateAdded||0) || byTitle(a, b); });
  // Most played means most often, not most recently. This read lastPlayed, so
  // a song played once yesterday outranked one played two hundred times last
  // week — which is what "Recently played" means, and that list already exists.
  else if (sortMode === 'played')   sorted.sort(function(a, b) { return (b.playCount||0) - (a.playCount||0) || (b.lastPlayed||0) - (a.lastPlayed||0) || byTitle(a, b); });
  else if (sortMode === 'duration') sorted.sort(function(a, b) { return (b.dur||0) - (a.dur||0) || byTitle(a, b); });

  var sortLabel = _SORT_LABELS[sortMode] || 'Title';
  var totalH = sorted.length * VS_ROW_H;
  el.innerHTML = '<div class="sort-bar">'
    + '<span class="sort-label">' + sorted.length.toLocaleString() + ' songs</span>'
    + '<button class="sort-dropdown-btn" id="sortDropBtn">' + sortLabel + ' <span class="sort-arrow">&#8595;</span></button>'
    + '</div>'
    + '<div id="vsOuter" style="position:relative;height:' + totalH + 'px;">'
    + '<div id="vsRows" style="position:absolute;left:0;right:0;top:0;"></div>'
    + '</div>';

  document.getElementById('sortDropBtn').onclick = function(e) {
    e.stopPropagation();
    var existing = document.getElementById('sortDropMenu');
    if (existing) { existing.remove(); return; }
    var btn = document.getElementById('sortDropBtn');
    var rect = btn.getBoundingClientRect();
    var menu = document.createElement('div');
    menu.id = 'sortDropMenu';
    menu.style.cssText = 'position:fixed;right:12px;top:' + (rect.bottom + 4) + 'px;'
      + 'background:var(--bg-secondary);border:1px solid var(--border);border-radius:14px;'
      + 'z-index:9000;min-width:190px;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,0.55);';
    var opts = [
      { key: 'title',    label: 'Title' },
      { key: 'artist',   label: 'Artist' },
      { key: 'album',    label: 'Album' },
      { key: 'year',     label: 'Year' },
      { key: 'duration', label: 'Duration' },
      { key: 'recent',   label: 'Date added' },
      { key: 'played',   label: 'Most played' },
    ];
    menu.innerHTML = opts.map(function(o) {
      var active = sortMode === o.key;
      return '<div class="sort-drop-item' + (active ? ' active' : '') + '" data-sort="' + o.key + '">'
        + o.label + (active ? ' <span style="float:right;color:var(--primary);">&#10003;</span>' : '')
        + '</div>';
    }).join('');
    document.getElementById('app').appendChild(menu);
    menu.querySelectorAll('.sort-drop-item').forEach(function(item) {
      item.onclick = function() { sortMode = item.dataset.sort; menu.remove(); render(); };
    });
    function closeDrop(ev) {
      if (!menu.contains(ev.target) && ev.target.id !== 'sortDropBtn') {
        menu.remove(); document.removeEventListener('click', closeDrop);
      }
    }
    setTimeout(function() { document.addEventListener('click', closeDrop); }, 0);
  };

  // Bind song row events on vsRows using event delegation — survives innerHTML replacement on scroll
  var vsRows = document.getElementById('vsRows');
  bindSongRows(vsRows, sorted, false);   // Songs tab: no hold-to-select

  initSwipeGestures(vsRows);
  initVirtualScroll(vsRows, sorted);
  initScrollIndicator();
}

function renderAlbums(el) {
  if (songs.length === 0) { renderWelcome(el); return; }

  var allAlbums = getAlbums('all');
  var filtered = getAlbums(albumFilter);
  if (albumGenreFilter !== 'all') {
    filtered = filtered.filter(function(a) { return a.genre === albumGenreFilter; });
  }
  if (albumSortMode === 'year') {
    filtered.sort(function(a, b) { return (parseInt(b.year) || 0) - (parseInt(a.year) || 0) || a.name.localeCompare(b.name); });
  } else if (albumSortMode === 'songs') {
    filtered.sort(function(a, b) { return b.songCount - a.songCount || a.name.localeCompare(b.name); });
  } else {
    filtered.sort(function(a, b) { return a.name.localeCompare(b.name); });
  }

  var counts = {
    all: allAlbums.length,
    albums: allAlbums.filter(function(a){return a.type==='Album';}).length,
    mixtapes: allAlbums.filter(function(a){return a.type==='Mixtape';}).length,
    eps: allAlbums.filter(function(a){return a.type==='EP'||a.type==='Single';}).length,
  };

  var chips = [['all','All'],['albums','Albums'],['mixtapes','Mixtapes'],['eps','EPs & Singles']];
  var chipsHtml = '<div class="filter-chips">';
  chips.forEach(function(c) {
    chipsHtml += '<button class="chip' + (albumFilter === c[0] ? ' active' : '') + '" data-filter="' + c[0] + '">' + c[1] + '<span class="count">' + counts[c[0]] + '</span></button>';
  });
  chipsHtml += '</div>';

  var genreMap = {};
  allAlbums.forEach(function(a) { if (a.genre) genreMap[a.genre] = (genreMap[a.genre] || 0) + 1; });
  var genres = Object.keys(genreMap).sort(function(a, b) { return genreMap[b] - genreMap[a]; }).slice(0, 6);
  if (genres.length > 1) {
    chipsHtml += '<div class="filter-chips genre-chips">';
    chipsHtml += '<button class="chip chip-genre' + (albumGenreFilter === 'all' ? ' active' : '') + '" data-genre="all">All</button>';
    genres.forEach(function(g) {
      chipsHtml += '<button class="chip chip-genre' + (albumGenreFilter === g ? ' active' : '') + '" data-genre="' + escHtml(g) + '">' + escHtml(g) + '</button>';
    });
    chipsHtml += '</div>';
  }

  el.innerHTML = chipsHtml
    + '<div id="agOuter" style="position:relative;">'
    + '<div id="agRows" style="position:absolute;left:0;right:0;"></div>'
    + '</div>';

  el.querySelectorAll('.chip:not(.chip-genre)').forEach(function(btn) {
    btn.onclick = function() { albumFilter = btn.dataset.filter; render(); };
  });
  el.querySelectorAll('.chip-genre').forEach(function(btn) {
    btn.onclick = function() { albumGenreFilter = btn.dataset.genre; render(); };
  });

  el.addEventListener('click', function agClick(e) {
    var moreBtn = e.target.closest ? e.target.closest('.ag-more') : null;
    if (moreBtn) {
      e.stopPropagation();
      var mIdx = parseInt(moreBtn.dataset.albumIdx, 10);
      if (_agData && _agData[mIdx]) { _haptic(8); showAlbumMenu(_agData[mIdx]); }
      return;
    }
    var card = e.target.closest ? e.target.closest('.ag-card') : null;
    if (card) {
      var cIdx = parseInt(card.dataset.albumIdx, 10);
      if (_agData && _agData[cIdx]) {
        _haptic(8);
        selectedAlbum = { name: _agData[cIdx].name, artist: _agData[cIdx].artist };
        render();
      }
    }
  });

  // Defer one frame so layout is complete before measuring container width.
  // Cancel any pending RAF so a rapid second render() doesn't fire two inits.
  if (_agRafId) cancelAnimationFrame(_agRafId);
  var _filteredForGrid = filtered;
  _agRafId = requestAnimationFrame(function() { _agRafId = 0; initAlbumGrid(_filteredForGrid); });
}

// ─── Album Grid (2-column virtual scroll) ───

var _agData = null;
var _agRenderedStart = -9999;
var _agScrollFn = null;
var _agResizeFn = null;
var _agRafId = 0;
var AG_COLS = 2;
var AG_GAP = 8;
var AG_TEXT_H = 56;
var _agRowH = 0;
var _agColW = 0;

function cleanupAlbumGrid() {
  if (_agRafId) { cancelAnimationFrame(_agRafId); _agRafId = 0; }
  if (_agScrollFn) {
    var mc = document.getElementById('mainContent');
    if (mc) mc.removeEventListener('scroll', _agScrollFn);
    _agScrollFn = null;
  }
  if (_agResizeFn) {
    window.removeEventListener('resize', _agResizeFn);
    _agResizeFn = null;
  }
  _agData = null;
}

function _agCalcDims(outer) {
  var containerW = outer.clientWidth || window.innerWidth;
  _agColW = Math.floor((containerW - AG_GAP * (AG_COLS + 1)) / AG_COLS);
  _agRowH = _agColW + AG_TEXT_H + AG_GAP;
}

function initAlbumGrid(albums) {
  cleanupAlbumGrid(); // remove any stale listeners before attaching new ones
  _agData = albums;
  _agRenderedStart = -9999;

  var outer = document.getElementById('agOuter');
  var main = document.getElementById('mainContent');
  if (!outer || !main) return;

  _agCalcDims(outer);

  var totalRows = Math.ceil(albums.length / AG_COLS);
  outer.style.height = (totalRows * _agRowH + AG_GAP) + 'px';

  _agScrollFn = function() {
    var ag = document.getElementById('agOuter');
    if (!ag) { cleanupAlbumGrid(); return; }
    var relScroll = main.scrollTop - ag.offsetTop;
    var newStart = Math.max(0, Math.floor(relScroll / _agRowH) - VS_BUFFER);
    if (newStart > 0 && Math.abs(newStart - _agRenderedStart) < Math.floor(VS_BUFFER / 2)) return;
    _agRenderedStart = newStart;
    renderAgWindow(newStart);
  };
  main.addEventListener('scroll', _agScrollFn, { passive: true });

  _agResizeFn = function() {
    var ag = document.getElementById('agOuter');
    if (!ag) { cleanupAlbumGrid(); return; }
    _agCalcDims(ag);
    var tRows = Math.ceil(albums.length / AG_COLS);
    ag.style.height = (tRows * _agRowH + AG_GAP) + 'px';
    _agRenderedStart = -9999;
    var relScroll = main.scrollTop - ag.offsetTop;
    renderAgWindow(Math.max(0, Math.floor(relScroll / _agRowH) - VS_BUFFER));
  };
  window.addEventListener('resize', _agResizeFn);

  _agRenderedStart = _vsFirstStart('agOuter', _agRowH);
  renderAgWindow(_agRenderedStart);

  if (albumSortMode !== 'year' && albumSortMode !== 'songs') {
    var letters = [];
    var letterRowMap = {};
    albums.forEach(function(a, i) {
      var ch = (a.name || '#')[0].toUpperCase();
      var letter = /[A-Z]/.test(ch) ? ch : '#';
      if (letterRowMap[letter] === undefined) {
        letters.push(letter);
        letterRowMap[letter] = Math.floor(i / AG_COLS);
      }
    });
    var agTop = outer.offsetTop || 0;
    renderAlphaStrip(main, letters, function(letter) {
      return agTop + ((letterRowMap[letter] || 0) * _agRowH);
    });
  }
}

function renderAgWindow(start) {
  if (!_agData) return;
  var rows = document.getElementById('agRows');
  if (!rows) { cleanupAlbumGrid(); return; }

  var totalRows = Math.ceil(_agData.length / AG_COLS);
  var end = Math.min(totalRows, start + VS_BUFFER * 2 + 20);
  var parts = [];
  for (var r = start; r < end; r++) { parts.push(agRowHTML(r)); }

  rows.innerHTML = parts.join('');
  // agRows is shifted to the first rendered row; rows inside use normal flow (no per-row top)
  rows.style.top = (start * _agRowH + AG_GAP) + 'px';
  initLazyArt(rows);

  var dataStart = start * AG_COLS;
  var dataEnd = Math.min(_agData.length, end * AG_COLS);
  batchPrefetchWindowArt(_agData, dataStart, dataEnd, 'agRows', Math.min(_agData.length, dataEnd + VS_BUFFER * AG_COLS));
}

function agRowHTML(rowIdx) {
  var html = '<div class="ag-row" style="height:' + (_agColW + AG_TEXT_H) + 'px;margin-bottom:' + AG_GAP + 'px;">';
  for (var c = 0; c < AG_COLS; c++) {
    var aIdx = rowIdx * AG_COLS + c;
    if (aIdx >= _agData.length) {
      html += '<div class="ag-card-empty"></div>';
      continue;
    }
    var a = _agData[aIdx];
    var metaParts = [];
    if (a.artist && a.artist !== 'Unknown Artist') metaParts.push(escHtml(a.artist));
    metaParts.push(a.songCount + (a.songCount === 1 ? ' song' : ' songs'));

    html += '<div class="ag-card" data-album-idx="' + aIdx + '">'
      + (a.art
        ? '<div class="ag-art" style="width:' + _agColW + 'px;height:' + _agColW + 'px;overflow:hidden;position:relative;">' + artHTML(a.name, _agColW, false) + '<img src="' + a.art + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;"></div>'
        : '<div class="ag-art art-lazy" data-lazy-uri="' + escHtml(a.albumArtUri || '') + '" data-fill="1" style="width:' + _agColW + 'px;height:' + _agColW + 'px;">' + artHTML(a.name, _agColW, false) + '</div>')

      + '<div class="ag-info">'
      + '<div class="ag-name">' + escHtml(a.name) + '</div>'
      + '<div class="ag-meta">' + metaParts.join(' &bull; ') + '</div>'
      + '</div>'
      + '<button class="ag-more" data-album-idx="' + aIdx + '">&#8942;</button>'
      + '</div>';
  }
  html += '</div>';
  return html;
}

function renderPlaylists(el) {
  // Build smart playlist song lists (cached until saveLibrary invalidates _spCache)
  if (!_spCache) {
    _spCache = {
      top:     songs.slice().sort(function(a, b) { return (b.playCount || 0) - (a.playCount || 0); }).slice(0, 100),
      // Newest first, by the date Android recorded for the file. This used to
      // be songs.reverse(), and MediaStore hands songs over sorted by title —
      // so "Last Added" was reverse alphabetical and a mixtape downloaded an
      // hour ago sat wherever its name fell. Songs with no date yet sort last
      // rather than being hidden, so the list is never empty on a first run.
      last:    songs.slice().sort(function(a, b) {
                 var da = a.dateAdded || 0, db = b.dateAdded || 0;
                 if (da !== db) return db - da;
                 return String(a.title || '').localeCompare(String(b.title || ''));
               }).slice(0, 100),
      recent:  songs.filter(function(s) { return s.lastPlayed > 0; })
                    .sort(function(a, b) { return b.lastPlayed - a.lastPlayed; }).slice(0, 100),
      favs:    getFavorites()
    };
  }
  var spTopTracks = _spCache.top;
  var spLastAdded = _spCache.last;
  var spRecent    = _spCache.recent;
  var spFavs      = _spCache.favs;

  function smartCell(cellId, title, list) {
    var g = getGrad(title);
    var firstUri = '';
    for (var i = 0; i < list.length; i++) {
      if (list[i].albumArtUri) { firstUri = list[i].albumArtUri; break; }
    }
    var artEl = firstUri
      ? '<div class="art-lazy" data-lazy-uri="' + escHtml(firstUri) + '" data-fill="1" style="position:absolute;inset:0;"></div>'
      : '';
    var dimmed = list.length === 0 ? ' sp-cell-empty' : '';
    return '<div class="smart-pl-cell' + dimmed + '" id="' + cellId + '">'
      + '<div class="smart-pl-bg" style="background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');">' + artEl + '</div>'
      + '<div class="smart-pl-overlay">'
      + '<div class="smart-pl-info"><div class="smart-pl-title">' + title + '</div>'
      + '<div class="smart-pl-count">' + list.length + ' Songs</div></div>'
      + '<button class="smart-pl-play" aria-label="Play">&#9654;</button>'
      + '</div>'
      + '</div>';
  }

  var html = '<div class="smart-pl-grid">'
    + smartCell('spTopTracks', 'Top Tracks',      spTopTracks)
    + smartCell('spLastAdded', 'Last Added',       spLastAdded)
    + smartCell('spRecent',    'Recently Played',  spRecent)
    + smartCell('spFavs',      'Favorites',        spFavs)
    + '</div>'
    + '<div class="pl-section-label">'
    + '<span>Playlist</span>'
    + '<button class="pl-section-add" id="createPlBtn">&#43;</button>'
    + '</div>'
    + '<div class="pl-user-list">';

  if (playlists.length === 0) {
    html += '<div class="pl-empty-state">'
      + '<div class="pl-empty-icon">&#9835;</div>'
      + '<div class="pl-empty-text">No playlists</div>'
      + '<button class="pl-create-btn" id="createPlBtn2">&#43; Create playlist</button>'
      + '</div>';
  } else {
    playlists.forEach(function(pl) {
      html += '<div class="playlist-item" data-plid="' + pl.id + '">'
        + '<div class="playlist-icon pl-icon">&#9835;</div>'
        + '<div class="song-info"><div class="artist-name">' + escHtml(pl.name) + '</div>'
        + '<div class="artist-meta">' + pl.songIds.length + ' songs</div></div>'
        + '<button class="pl-delete-btn" data-dplid="' + pl.id + '">&#215;</button>'
        + '</div>';
    });
  }

  html += '</div>';
  el.innerHTML = html;
  initLazyArt(el);

  // Wire smart playlist cells — play button plays immediately, cell body opens list
  function wireCell(cellId, list, title) {
    var cell = document.getElementById(cellId);
    if (!cell) return;
    var playBtn = cell.querySelector('.smart-pl-play');
    if (playBtn) {
      playBtn.onclick = function(e) {
        e.stopPropagation();
        if (list.length) playInOrder(list);
      };
    }
    cell.onclick = function(e) {
      if (e.target.closest('.smart-pl-play')) return;
      if (!list.length) return;
      currentSmartPlaylist = { title: title, songs: list };
      currentTab = 'smartpl';
      render();
    };
  }
  wireCell('spTopTracks', spTopTracks, 'Top Tracks');
  wireCell('spLastAdded', spLastAdded, 'Last Added');
  wireCell('spRecent',    spRecent,    'Recently Played');
  wireCell('spFavs',      spFavs,      'Favorites');

  // User playlist rows
  el.querySelectorAll('.playlist-item[data-plid]').forEach(function(row) {
    row.onclick = function(e) {
      if (e.target.closest('.pl-delete-btn')) return;
      currentPlaylistId = row.dataset.plid;
      currentTab = 'playlist';
      render();
    };
  });
  el.querySelectorAll('.pl-delete-btn').forEach(function(btn) {
    btn.onclick = function(e) {
      e.stopPropagation();
      var id = btn.dataset.dplid;
      var pl = playlists.find(function(p) { return p.id === id; });
      if (!pl) return;
      if (!confirm('Delete playlist "' + pl.name + '"?')) return;
      playlists = playlists.filter(function(p) { return p.id !== id; });
      savePlaylists();
      render();
    };
  });

  function openCreatePlaylist() {
    var name = prompt('Playlist name:');
    if (!name || !name.trim()) return;
    var pl = { id: 'pl_' + Date.now(), name: name.trim(), songIds: [] };
    playlists.push(pl);
    savePlaylists();
    render();
  }
  var btn1 = document.getElementById('createPlBtn');
  if (btn1) btn1.onclick = openCreatePlaylist;
  var btn2 = document.getElementById('createPlBtn2');
  if (btn2) btn2.onclick = openCreatePlaylist;
}

function renderPlaylistSongs(el) {
  var pl = playlists.find(function(p) { return p.id === currentPlaylistId; });
  if (!pl) { currentTab = 'playlists'; render(); return; }
  // songIds stores stable keys (contentUri || fn); look up by those
  var stableMap = Object.create(null);
  songs.forEach(function(s) { var k = s.contentUri || s.fn; if (k) stableMap[k] = s; });
  var plSongs = pl.songIds.map(function(k) { return stableMap[k] || songMap[k]; }).filter(Boolean);
  var html = '<div class="section-header">'
    + '<h3>&#9835; ' + escHtml(pl.name) + '</h3>'
    + '<div style="display:flex;align-items:center;gap:8px;">'
    + '<span class="section-count">' + plSongs.length + ' songs</span>'
    + '<button id="plExportBtn" style="font-size:11px;padding:4px 10px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.06);color:var(--text-dim);cursor:pointer;">&#8659; M3U</button>'
    + '</div>'
    + '</div>';
  if (plSongs.length === 0) {
    html += '<div class="empty-state"><div class="empty-icon">&#9835;</div>'
      + '<p>No songs yet</p><p class="sub">Use the &#8942; menu on any song to add it here</p></div>';
  } else {
    plSongs.forEach(function(s) {
      html += '<div class="song-row' + (currentSong && currentSong.id === s.id ? ' playing' : '') + '" data-id="' + s.id + '">'
        + imgOrArt(s.art, s.album || s.title, 48)
        + '<div class="song-info"><div class="song-title">' + escHtml(s.title) + '</div>'
        + '<div class="song-meta">' + escHtml(s.artist) + '</div></div>'
        + '<span class="song-duration">' + fmtTime(s.dur) + '</span>'
        + '<button class="pl-remove-btn" data-rmid="' + escHtml(s.contentUri || s.fn) + '">&#215;</button>'
        + '</div>';
    });
  }
  el.innerHTML = html;

  el.querySelectorAll('.song-row[data-id]').forEach(function(row) {
    row.onclick = function(e) {
      if (e.target.closest('.pl-remove-btn')) return;
      var s = songMap[row.dataset.id];
      if (s) playSong(s, plSongs);
    };
  });

  el.querySelectorAll('.pl-remove-btn').forEach(function(btn) {
    btn.onclick = function(e) {
      e.stopPropagation();
      var key = btn.dataset.rmid;
      pl.songIds = pl.songIds.filter(function(k) { return k !== key; });
      savePlaylists();
      renderPlaylistSongs(el);
    };
  });

  var exportBtn = document.getElementById('plExportBtn');
  if (exportBtn) {
    exportBtn.onclick = function(e) {
      e.stopPropagation();
      var lines = ['#EXTM3U'];
      plSongs.forEach(function(s) {
        var dur = Math.round(s.dur || -1);
        var info = (s.artist || 'Unknown Artist') + ' - ' + (s.title || s.fn);
        lines.push('#EXTINF:' + dur + ',' + info);
        lines.push(s.nativePath || s.url || s.fn || '');
      });
      saveTextFile((pl.name || 'playlist') + '.m3u', lines.join('\n'), 'audio/x-mpegurl', function(ok, where) {
        showToast(ok ? 'Exported ' + plSongs.length + ' songs to ' + where
                     : 'Export failed \u2014 ' + where, 3000);
      });
    };
  }

  initScrollIndicator();
}

function renderFavorites(el) {
  var favs = getFavorites();
  var html = '<div class="section-header">'
    + '<h3>&#10084; Favorites</h3>'
    + '<span class="section-count">' + favs.length + ' songs</span>'
    + '</div>';
  if (favs.length === 0) {
    html += '<div class="empty-state"><div class="empty-icon">&#10084;</div>'
      + '<p>No favorites yet</p><p class="sub">Tap the heart on any song to add it here</p></div>';
  } else {
    favs.forEach(function(s) {
      html += songRowHTML(s, currentSong && currentSong.id === s.id, true);
    });
  }
  el.innerHTML = html;
  initLazyArt(el);
  initSwipeGestures(el);
  bindSongRows(el, favs);
  initScrollIndicator();
}

// ─── Smart Playlist Detail ───

function renderSmartPlaylistDetail(el) {
  if (!currentSmartPlaylist) { currentTab = 'playlists'; render(); return; }
  var sp = currentSmartPlaylist;
  var list = sp.songs;

  // Build mosaic art from first 4 songs with art
  var artSongs = list.filter(function(s) { return s.art || s.albumArtUri; }).slice(0, 4);
  var mosaicHtml = '';
  if (artSongs.length >= 4) {
    mosaicHtml = '<div style="width:80px;height:80px;display:grid;grid-template-columns:1fr 1fr;gap:2px;border-radius:8px;overflow:hidden;flex-shrink:0;">'
      + artSongs.map(function(s) { return imgOrArt(s.art, s.album || s.title, 40); }).join('')
      + '</div>';
  } else if (artSongs.length > 0) {
    mosaicHtml = imgOrArt(artSongs[0].art, artSongs[0].album || artSongs[0].title, 80);
  } else {
    mosaicHtml = artHTML(sp.title, 80);
  }

  var html = '<div class="section-header" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">'
    + mosaicHtml
    + '<div><h3 style="margin:0 0 4px;">' + escHtml(sp.title) + '</h3>'
    + '<span class="section-count">' + list.length + ' songs</span></div>'
    + '</div>'
    + '<div style="display:flex;gap:8px;padding:0 16px 12px;">'
    + '<button id="spDetPlayAll" style="flex:1;padding:10px;background:var(--accent);border:none;border-radius:12px;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">&#9654; Play All</button>'
    + '<button id="spDetShuffle" style="flex:1;padding:10px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;color:var(--text);font-size:14px;cursor:pointer;">&#128256; Shuffle</button>'
    + '</div>';

  list.forEach(function(s) {
    html += songRowHTML(s, currentSong && currentSong.id === s.id, true);
  });

  el.innerHTML = html;
  initLazyArt(el);
  initSwipeGestures(el);
  bindSongRows(el, list);
  initScrollIndicator();

  var playAllBtn = document.getElementById('spDetPlayAll');
  if (playAllBtn) playAllBtn.onclick = function() { if (list.length) playInOrder(list); };

  var shuffleBtn = document.getElementById('spDetShuffle');
  if (shuffleBtn) shuffleBtn.onclick = function() {
    if (!list.length) return;
    var shuffled = shuffleList(list);
    playSong(shuffled[0], shuffled);
  };
}

// ─── Genres ───

function renderGenres(el) {
  var genreMap = Object.create(null);
  songs.forEach(function(s) {
    var g = s.genre || 'Unknown';
    if (!genreMap[g]) genreMap[g] = { name: g, count: 0, art: '', albumArtUri: '' };
    genreMap[g].count++;
    if (!genreMap[g].art && s.art) { genreMap[g].art = s.art; genreMap[g].albumArtUri = s.albumArtUri || ''; }
  });
  var genreList = Object.keys(genreMap).sort(function(a, b) {
    if (a === 'Unknown') return 1;
    if (b === 'Unknown') return -1;
    return a.localeCompare(b);
  });

  if (genreList.length === 0) {
    el.innerHTML = '<div class="empty-state"><div class="empty-icon">&#127925;</div>'
      + '<p>No genres yet</p><p class="sub">Tag your songs with genre info to see them here</p></div>';
    return;
  }

  var html = '<div class="section-header"><h3>&#127925; Genres</h3>'
    + '<span class="section-count">' + genreList.length + ' genres</span></div>';
  html += '<div class="genre-grid">';
  genreList.forEach(function(g) {
    var gd = genreMap[g];
    var gr = getGrad(g);
    html += '<div class="genre-card" data-genre="' + escHtml(g) + '">'
      + '<div class="genre-card-art">'
      + imgOrArt(gd.art, g, 72)
      + '<div class="genre-card-overlay" style="background:linear-gradient(160deg,' + gr[0] + 'cc 0%,' + gr[1] + '88 100%)"></div>'
      + '<div class="genre-card-initial">' + escHtml(g.charAt(0).toUpperCase()) + '</div>'
      + '</div>'
      + '<div class="genre-card-name">' + escHtml(g) + '</div>'
      + '<div class="genre-card-count">' + gd.count + ' song' + (gd.count !== 1 ? 's' : '') + '</div>'
      + '</div>';
  });
  html += '</div>';
  el.innerHTML = html;

  el.querySelectorAll('.genre-card').forEach(function(card) {
    card.onclick = function() {
      selectedGenre = card.dataset.genre;
      render();
    };
  });
  initScrollIndicator();
}

function renderGenreDetail(el) {
  var genre = selectedGenre;
  var genreSongs = songs.filter(function(s) { return (s.genre || 'Unknown') === genre; });
  genreSongs.sort(function(a, b) { return (a.artist || '').localeCompare(b.artist || '') || (a.title || '').localeCompare(b.title || ''); });

  var html = '<div class="section-header"><h3>' + escHtml(genre) + '</h3>'
    + '<span class="section-count">' + genreSongs.length + ' songs</span></div>';
  if (genreSongs.length === 0) {
    html += '<div class="empty-state"><div class="empty-icon">&#127925;</div><p>No songs</p></div>';
  } else {
    genreSongs.forEach(function(s) { html += songRowHTML(s, currentSong && currentSong.id === s.id, false); });
  }
  el.innerHTML = html;
  initLazyArt(el);
  initSwipeGestures(el);
  bindSongRows(el, genreSongs);
  initScrollIndicator();
}

// ─── Song Row HTML ───

function eqBarsHTML(paused) {
  return '<div class="eq-bars' + (paused ? ' paused' : '') + '"><span></span><span></span><span></span></div>';
}

function songRowHTML(s, playing, showEdit) {
  // Custom data: art always wins over the lazy MediaStore loader (user changed the art)
  var artEl = (s.art && s.art.startsWith('data:'))
    ? imgOrArt(s.art, s.album || s.title, 48)
    : s.albumArtUri
      ? '<div class="art-lazy" data-lazy-uri="' + escHtml(s.albumArtUri) + '" data-size="48" style="width:48px;height:48px;border-radius:8px;overflow:hidden;flex-shrink:0;">' + artHTML(s.album || s.title, 48) + '</div>'
      : imgOrArt(s.art, s.album || s.title, 48);
  // The id is regenerated every time the library loads, so a row drawn before
  // that reload holds one nothing answers to. The file's own key does not move.
  var stable = s.contentUri || s.fn || '';
  return '<div class="song-row' + (playing ? ' playing' : '') + (s.tagging ? ' tagging' : '') + '" data-id="' + s.id + '" data-key="' + escHtml(stable) + '">'
    + artEl
    + '<div class="song-info">'
    + '<div class="song-title' + (playing ? ' playing' : '') + '">' + escHtml(s.title)
    + (s.feat ? '<span class="feat"> ft. ' + escHtml(s.feat) + '</span>' : '')
    + '</div>'
    + '<div class="song-meta">' + escHtml(s.artist) + (s.album && s.album !== 'Unknown Album' ? ' &bull; ' + escHtml(s.album) : '')
    + (s.type === 'Mixtape' ? '<span class="mixtape-tag"> &bull; Mixtape</span>' : '')
    + (isBrokenFile(s) ? '<span class="song-broken"> &bull; &#9888; won’t play</span>' : '')
    + '</div></div>'
    + (s.tagging ? '<div class="tagging-spinner" style="width:20px;height:20px;"></div>' : '')
    + (playing ? eqBarsHTML(!isPlaying) : '<span class="song-duration">' + fmtTime(s.dur) + '</span>')
    + '<button class="song-fav' + (s.fav ? ' active' : '') + '" data-fav="' + s.id + '">' + heartSvg(s.fav, 20) + '</button>'
    + (showEdit ? '<button class="song-edit" data-song-menu="' + s.id + '" data-song-key="' + escHtml(stable) + '">&#8942;</button>' : '')
    + '</div>';
}

// ─── Detail Views ───

function artistCollageHTML(artistAlbums, artistName) {
  var count = artistAlbums.length;

  function cellHTML(album, wPct, hPct, fontSize) {
    var customArt = album && album.art ? album.art : '';
    var uri = album ? (album.albumArtUri || '') : '';
    var g = getGrad(album ? album.name : artistName);
    var init = (album ? album.name : artistName)
      .split(' ').map(function(w) { return w[0] || ''; }).join('').substring(0, 2).toUpperCase();
    return '<div class="artist-collage-cell" style="width:' + wPct + '%;height:' + hPct + '%;">'
      + '<div style="width:100%;height:100%;background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:' + fontSize + 'px;font-weight:700;color:rgba(255,255,255,0.8);">' + escHtml(init) + '</div>'
      + (customArt
        ? '<img src="' + customArt + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;">'
        : uri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(uri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '')
      + '</div>';
  }

  if (count <= 1) {
    // Single album: full square — no repetition
    return '<div class="artist-collage">' + cellHTML(artistAlbums[0] || null, 100, 100, 28) + '</div>';
  }
  if (count === 2) {
    // Two albums: side-by-side columns
    return '<div class="artist-collage">'
      + cellHTML(artistAlbums[0], 50, 100, 20)
      + cellHTML(artistAlbums[1], 50, 100, 20)
      + '</div>';
  }
  // 3+ albums: 2×2 grid — use up to 4 unique albums (no cycling)
  var cells = [];
  for (var i = 0; i < 4; i++) {
    if (i < count) {
      cells.push(cellHTML(artistAlbums[i], 50, 50, 16));
    } else {
      // empty dark placeholder so the grid stays square
      cells.push('<div class="artist-collage-cell" style="width:50%;height:50%;background:rgba(0,0,0,0.25);"></div>');
    }
  }
  return '<div class="artist-collage">' + cells.join('') + '</div>';
}

function renderArtistDetail(el) {
  var artistSongs = getArtistSongs(selectedArtist);
  var artistAlbums = getArtistAlbums(selectedArtist);
  var totalDur = artistSongs.reduce(function(sum, s) { return sum + (s.dur || 0); }, 0);

  var html = '<div class="artist-detail-header">'
    + artistCollageHTML(artistAlbums, selectedArtist)
    + '<div class="artist-header-info">'
    + '<div class="artist-header-name">' + escHtml(selectedArtist) + '</div>'
    + '<div class="artist-header-stats">' + artistAlbums.length + ' ' + (artistAlbums.length === 1 ? 'Album' : 'Albums') + ' &bull; ' + artistSongs.length + ' Song' + (artistSongs.length !== 1 ? 's' : '') + '</div>'
    + '<div class="artist-header-dur">' + fmtTime(totalDur) + '</div>'
    + '</div></div>'
    + '<div class="detail-actions" style="padding:0 16px 16px;">'
    + '<button class="btn btn-primary" id="playAllBtn">&#9654; Play All</button>'
    + '<button class="btn btn-secondary" id="shuffleAllBtn">&#8645; Shuffle</button>'
    + '</div>';

  if (artistAlbums.length > 0) {
    html += '<div class="section-label">Albums &amp; Projects</div><div class="album-scroll">';
    artistAlbums.forEach(function(a) {
      var badge = '';
      if (a.type === 'Mixtape') badge = '<span class="release-badge mixtape" style="font-size:8px;padding:1px 6px;">Mixtape</span>';
      else if (a.type === 'EP') badge = '<span class="release-badge ep" style="font-size:8px;padding:1px 6px;">EP</span>';
      var scrollGrad = (function(){ var g = getGrad(a.name); return 'linear-gradient(135deg,' + g[0] + ',' + g[1] + ')'; })();
      var scrollInit = escHtml(a.name.split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase());
      var artEl = '<div style="position:absolute;top:0;left:0;right:0;bottom:0;background:' + scrollGrad + ';display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:42px;font-weight:700;color:#fff;">' + scrollInit + '</div>'
        + (a.art
            ? '<img src="' + a.art + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;">'
            : a.albumArtUri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(a.albumArtUri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '');
      html += '<div class="album-scroll-item" data-album="' + escHtml(a.name) + '" data-artist="' + escHtml(a.artist) + '">'
        + '<div class="album-scroll-art">'
        + artEl
        + badge
        + '</div>'
        + '<div class="album-scroll-name">' + escHtml(a.name) + '</div>'
        + '<div class="album-scroll-year">' + (a.year || '') + ' &bull; ' + a.songCount + ' songs</div>'
        + '</div>';
    });
    html += '</div>';
  }

  var songParts = ['<div class="section-label">All Songs</div>'];
  artistSongs.forEach(function(s, i) {
    var playing = currentSong && currentSong.id === s.id;
    songParts.push('<div class="song-row' + (playing ? ' playing' : '') + '" data-id="' + s.id + '">'
      + '<span class="track-num">' + (i + 1) + '</span>'
      + '<div class="song-info">'
      + '<div class="song-title' + (playing ? ' playing' : '') + '">' + escHtml(s.title)
      + (s.feat ? '<span class="feat"> ft. ' + escHtml(s.feat) + '</span>' : '') + '</div>'
      + '<div class="song-meta">' + escHtml(s.album) + '</div>'
      + '</div>'
      + (playing ? eqBarsHTML(!isPlaying) : '<span class="song-duration">' + fmtTime(s.dur) + '</span>')
      + '<button class="song-edit" data-song-menu="' + s.id + '">&#8942;</button>'
      + '</div>');
  });

  el.innerHTML = html + songParts.join('');

  initLazyArt(el);

  document.getElementById('playAllBtn').onclick = function() {
    if (artistSongs.length > 0) playInOrder(artistSongs);
  };
  document.getElementById('shuffleAllBtn').onclick = function() {
    if (artistSongs.length > 0) {
      isShuffled = true;
      var shuffled = shuffleList(artistSongs);
      playSong(shuffled[0], shuffled);
    }
  };
  el.querySelectorAll('.album-scroll-item').forEach(function(item) {
    item.onclick = function() {
      selectedAlbum = { name: item.dataset.album, artist: item.dataset.artist };
      render();
    };
  });
  initSwipeGestures(el);
  bindSongRows(el, artistSongs);
}

function renderAlbumDetail(el) {
  var albumSongs = getAlbumSongs(selectedAlbum.name, selectedAlbum.artist);
  // Nothing filed under that key. Rather than draw the album empty — a card
  // reading "1 song" that opens onto "0 songs" — find who the album is really
  // filed under and show that. Whichever route arrived here with the wrong key,
  // the record itself still comes up.
  if (!albumSongs.length) {
    var alt = getBestAlbumArtistKey(selectedAlbum.name, null);
    if (alt && alt !== selectedAlbum.artist) {
      selectedAlbum = { name: selectedAlbum.name, artist: alt };
      albumSongs = getAlbumSongs(selectedAlbum.name, alt);
    }
  }
  var first = albumSongs[0] || {};
  var typeClass = (first.type || 'Album').toLowerCase();
  var totalDur = albumSongs.reduce(function(sum, s) { return sum + (s.dur || 0); }, 0);
  var albumArtUri = first.albumArtUri || '';

  // Use custom data: URL art if any song in the album has one
  var customAlbumArt = '';
  for (var _ai = 0; _ai < albumSongs.length; _ai++) {
    if (albumSongs[_ai].art && albumSongs[_ai].art.startsWith('data:')) { customAlbumArt = albumSongs[_ai].art; break; }
  }

  // A download with no album tag groups under an empty name, which used to
  // print a blank heading over a blank cover — the page looked broken rather
  // than untagged. The GROUPING still keys on the real (empty) name; only what
  // is shown changes, so nothing here moves a song into a different record.
  var heroName = selectedAlbum.name || 'No album';
  var heroGrad = (function(){ var g = getGrad(heroName); return 'linear-gradient(135deg,' + g[0] + ',' + g[1] + ')'; })();
  var heroInit = heroName.split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase();

  var html = '<div class="detail-header">'
    + '<div style="position:relative;width:200px;height:200px;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,0.5);flex-shrink:0;">'
    + '<div style="position:absolute;top:0;left:0;right:0;bottom:0;background:' + heroGrad + ';display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:70px;font-weight:700;color:#fff;">' + escHtml(heroInit) + '</div>'
    + (customAlbumArt
        ? '<img src="' + customAlbumArt + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;">'
        : albumArtUri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(albumArtUri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '')
    + '</div>'
    + '<div class="detail-title">' + escHtml(heroName) + '</div>'
    + '<div class="detail-artist">' + escHtml(selectedAlbum.artist) + '</div>'
    + '<div class="detail-info">';
  if (first.type) html += '<span class="detail-type ' + typeClass + '">' + first.type + '</span>';
  if (first.year) html += '<span>' + first.year + '</span>';
  if (first.genre) html += '<span>&bull; ' + first.genre + '</span>';
  html += '<span>&bull; ' + albumSongs.length + ' songs</span>';
  html += '<span>&bull; ' + fmtTime(totalDur) + '</span>';
  html += '</div>'
    + '<div class="detail-actions">'
    + '<button class="btn btn-primary" id="playAlbumBtn">&#9654; Play</button>'
    + '<button class="btn btn-secondary" id="shuffleAlbumBtn">&#8645; Shuffle</button>'
    + '<button class="btn btn-secondary" id="editAlbumBtn">&#9998; Edit</button>'
    + '</div></div>';

  var albumRowParts = [];
  var rowArt = customAlbumArt
    ? '<img src="' + customAlbumArt + '" style="width:48px;height:48px;flex-shrink:0;border-radius:6px;object-fit:cover;">'
    : albumArtUri
      ? '<div class="art-lazy" data-lazy-uri="' + escHtml(albumArtUri) + '" data-size="48" style="width:48px;height:48px;flex-shrink:0;border-radius:6px;overflow:hidden;">' + artHTML(selectedAlbum.name, 48) + '</div>'
      : '';

  // Multi-disc section headers
  var hasMultiDisc = albumSongs.some(function(s) { return (s.disc || 1) > 1; });
  var currentDisc = 0;

  albumSongs.forEach(function(s, i) {
    var disc = s.disc || 1;
    if (hasMultiDisc && disc !== currentDisc) {
      currentDisc = disc;
      albumRowParts.push('<div class="disc-header"><span>Disc ' + disc + '</span></div>');
    }
    var playing = currentSong && currentSong.id === s.id;
    albumRowParts.push('<div class="song-row' + (playing ? ' playing' : '') + '" data-id="' + s.id + '">'
      + '<span class="track-num">' + (s.track || i + 1) + '</span>'
      + rowArt
      + '<div class="song-info">'
      + '<div class="song-title' + (playing ? ' playing' : '') + '">' + escHtml(s.title)
      + (s.feat ? '<span class="feat"> ft. ' + escHtml(s.feat) + '</span>' : '') + '</div>'
      + '<div class="song-meta">' + escHtml(s.artist) + ' &bull; ' + fmtTime(s.dur)
      + (isBrokenFile(s) ? '<span class="song-broken"> &bull; &#9888; won’t play</span>' : '')
      + '</div>'
      + '</div>'
      + (s.tagging ? '<div class="tagging-spinner" style="width:20px;height:20px;"></div>' : '')
      + '<button class="song-fav' + (s.fav ? ' active' : '') + '" data-fav="' + s.id + '">' + heartSvg(s.fav, 20) + '</button>'
      + '<button class="song-edit" data-song-menu="' + s.id + '">&#8942;</button>'
      + '</div>');
  });

  el.innerHTML = html + albumRowParts.join('');
  initLazyArt(el);
  initSwipeGestures(el);

  document.getElementById('playAlbumBtn').onclick = function() {
    if (albumSongs.length > 0) playInOrder(albumSongs);
  };
  document.getElementById('shuffleAlbumBtn').onclick = function() {
    if (albumSongs.length > 0) {
      isShuffled = true;
      var shuffled = shuffleList(albumSongs);
      playSong(shuffled[0], shuffled);
    }
  };
  document.getElementById('editAlbumBtn').onclick = function() {
    openEditModal(selectedAlbum.name, selectedAlbum.artist);
  };
  bindSongRows(el, albumSongs);
}

// ─── Song Multi-select (long-press song row → select multiple → bulk edit) ───

function _msEnter(songId, el, songList) {
  if (_msMode) return;   // one press, one entry, whatever else is listening
  _msMode = true;
  _msSongIds = Object.create(null);
  _msSongIds[songId] = true;
  _msEl = el;
  _msList = Array.isArray(songList) ? songList : null;
  _msShowBar();
  _msRefreshUI();
  _haptic([20]);
}

function _msExit() {
  _msMode = false;
  _msSongIds = null;
  _msEl = null;
  _msList = null;
  _msHideBar();
}

function _msToggle(id) {
  if (!_msSongIds) return;
  if (_msSongIds[id]) delete _msSongIds[id];
  else _msSongIds[id] = true;
  _msRefreshUI();
}

function _msRefreshUI() {
  if (!_msEl || !_msSongIds) return;
  _msEl.querySelectorAll('.song-row[data-id]').forEach(function(row) {
    var id = row.dataset.id;
    var sel = !!_msSongIds[id];
    var chk = row.querySelector('.ms-check');
    if (!chk) {
      chk = document.createElement('div');
      chk.className = 'ms-check';
      chk.style.cssText = 'width:22px;height:22px;border-radius:50%;border:2px solid var(--border);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;transition:all 0.15s;';
      row.insertBefore(chk, row.firstChild);
    }
    if (sel) {
      chk.style.background = 'var(--accent)';
      chk.style.borderColor = 'var(--accent)';
      chk.style.color = '#fff';
      chk.innerHTML = '&#10003;';
    } else {
      chk.style.background = 'transparent';
      chk.style.borderColor = 'var(--border)';
      chk.style.color = 'transparent';
      chk.innerHTML = '';
    }
  });
  var cnt = Object.keys(_msSongIds).length;
  var total = _msList ? _msList.length : 0;
  var lbl = document.getElementById('msBarLabel');
  if (lbl) lbl.textContent = total ? (cnt + ' of ' + total) : (cnt + ' selected');
  var btn = document.getElementById('msEditBtn');
  if (btn) btn.disabled = cnt === 0;
  var delBtn = document.getElementById('msDeleteBtn');
  if (delBtn) {
    delBtn.disabled = cnt === 0;
    delBtn.style.opacity = cnt === 0 ? '0.4' : '1';
    delBtn.style.color = cnt === 0 ? 'var(--text-dim)' : 'var(--red)';
  }
  var allBtn = document.getElementById('msAllBtn');
  if (allBtn) {
    allBtn.classList.toggle('hidden', !total);
    allBtn.textContent = (total && cnt >= total) ? 'Clear' : 'All';
  }
}

function _msShowBar() {
  _msHideBar();
  var bar = document.createElement('div');
  bar.id = 'msBar';
  bar.style.cssText = 'position:fixed;bottom:72px;left:0;right:0;height:52px;background:var(--bg-secondary);border-top:1px solid var(--border);display:flex;align-items:center;padding:0 12px;gap:8px;z-index:5000;box-shadow:0 -2px 12px rgba(0,0,0,0.4);';
  var plain = 'padding:7px 12px;border:1px solid var(--border);background:transparent;'
    + 'color:var(--text-dim);border-radius:10px;font-size:13px;cursor:pointer;flex-shrink:0;';
  bar.innerHTML = '<button id="msCancelBtn" title="Cancel" aria-label="Cancel" style="' + plain + 'min-width:36px;">&times;</button>'
    + '<button id="msAllBtn" style="' + plain + '">All</button>'
    + '<span id="msBarLabel" style="flex:1;text-align:center;font-size:13px;color:var(--text);">0 selected</span>'
    // Deleting what is picked belonged here all along. Without it the only way
    // to clear a few songs out of an album was to open each one's tag editor
    // and delete from inside it, one at a time.
    + '<button id="msDeleteBtn" title="Delete selected" aria-label="Delete selected" style="'
    + 'padding:7px 11px;border:1px solid var(--border);background:transparent;color:var(--text-dim);'
    + 'border-radius:10px;font-size:14px;cursor:pointer;flex-shrink:0;" disabled>&#128465;</button>'
    + '<button id="msEditBtn" style="padding:7px 14px;background:var(--accent);border:none;color:#fff;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;flex-shrink:0;" disabled>&#9998; Edit Tags</button>';
  document.getElementById('app').appendChild(bar);
  document.getElementById('msCancelBtn').onclick = function() { _msExit(); };
  // Everything in the list this started from, which on a virtual-scrolled list
  // is far more than the rows that happen to be on screen. A second tap, once
  // everything is selected, clears it again.
  document.getElementById('msAllBtn').onclick = function() {
    if (!_msSongIds || !_msList) return;
    var ids = [];
    _msList.forEach(function(sg) { if (sg && sg.id) ids.push(sg.id); });
    var allOn = ids.length > 0 && Object.keys(_msSongIds).length >= ids.length;
    _msSongIds = Object.create(null);
    if (!allOn) ids.forEach(function(id) { _msSongIds[id] = true; });
    _msRefreshUI();
    _haptic([15]);
  };
  document.getElementById('msEditBtn').onclick = function() {
    var ids = Object.keys(_msSongIds || {});
    if (!ids.length) return;
    var sel = ids.map(function(id) { return songMap[id]; }).filter(Boolean);
    _msExit();
    openBulkEditModal(sel);
  };
  // Asked for by name, because this button sits next to Edit Tags and a
  // mis-tap would take the whole album with it. Android asks as well, but only
  // after the app has committed to the list.
  document.getElementById('msDeleteBtn').onclick = function() {
    var ids = Object.keys(_msSongIds || {});
    if (!ids.length) return;
    var sel = ids.map(function(id) { return songMap[id]; }).filter(Boolean);
    if (!sel.length) return;
    var what = sel.length === 1
      ? '“' + (sel[0].title || sel[0].fn) + '”'
      : sel.length + ' songs';
    if (!confirm('Delete ' + what + ' from the phone?\n\n'
                 + 'The files are removed, not just the library entry. '
                 + 'Android will ask you to confirm as well.')) return;
    _msExit();
    deleteSongsFromDevice(sel);
  };
}

function _msHideBar() {
  var bar = document.getElementById('msBar');
  if (bar) bar.remove();
}

// ─── Song Row Bindings ───

var _songRowsBound = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

// Views bind along the same ancestor chain — the Songs tab binds its virtual
// scroll container, every other view binds the main content area that contains
// it — and a binding is never taken off. So a tap or a press on a row is seen
// by every bound ancestor, and the one left behind by the previous screen gets
// the last word: tapping a song on the Songs tab after visiting an artist
// queued that artist's songs instead of the tab's. Only the nearest binding
// owns a row.
function _msOwnerOf(row) {
  var n = row;
  while (n) {
    if (n._msSongList !== undefined) return n;
    n = n.parentElement;
  }
  return null;
}

function bindSongRows(el, songList, allowSelect) {
  // onclick below is an assignment, so it replaces cleanly, but the touch
  // listeners are added — and this runs again on every navigation, on elements
  // as broad as the main content area. They stacked: a long press fired every
  // listener ever attached, each holding whichever song list it was given at
  // the time, and the last one to run decided what had been selected. Harmless
  // while nothing read that list; wrong the moment "All" did. One set of
  // listeners per element now, reading the current list off the element.
  el._msSongList = songList;
  // The Songs tab opts out: holding a row there started a selection by accident
  // far more often than on purpose, the same way it did on the Artists tab.
  // Inside an album, an artist, a genre or a playlist it is how a batch of
  // songs gets picked, so it stays. Read at press time, not closed over, since
  // one element serves several views.
  el._msAllowSelect = (allowSelect !== false);
  if (!_songRowsBound || !_songRowsBound.has(el)) {
    if (_songRowsBound) _songRowsBound.add(el);
    var _lpTimer = null;

    el.addEventListener('touchstart', function(e) {
      if (_msMode || el._msAllowSelect === false) return;
      var row = e.target.closest('.song-row[data-id]');
      if (!row || _msOwnerOf(row) !== el) return;
      var rowId = row.dataset.id;
      _lpTimer = setTimeout(function() {
        _lpTimer = null;
        _msEnter(rowId, el, el._msSongList);
      }, 480);
    }, { passive: true });

    el.addEventListener('touchend', function() {
      if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
    }, { passive: true });

    el.addEventListener('touchmove', function() {
      if (_lpTimer) { clearTimeout(_lpTimer); _lpTimer = null; }
    }, { passive: true });
  }

  el.onclick = function(e) {
    var owned = e.target.closest('.song-row[data-id]');
    if (owned && _msOwnerOf(owned) !== el) return;   // a nearer binding owns it
    if (_msMode) {
      var row = e.target.closest('.song-row[data-id]');
      if (row) { _msToggle(row.dataset.id); return; }
      return;
    }
    var fav = e.target.closest('[data-fav]');
    if (fav) {
      var s = songMap[fav.dataset.fav];
      if (s) {
        s.fav = !s.fav; _countsCache = null; _spCache = null; saveLibraryLater();
        fav.innerHTML = heartSvg(s.fav, 20);
        fav.className = 'song-fav' + (s.fav ? ' active' : '');
      }
      return;
    }
    var menuBtn = e.target.closest('[data-song-menu]');
    if (menuBtn) { showSongMenu(menuBtn.dataset.songMenu, el._msSongList, menuBtn.dataset.songKey); return; }
    var row = e.target.closest('.song-row[data-id]');
    if (row) {
      var s = songMap[row.dataset.id];
      if (s) {
        // Every launch blanks .url (loadLibrary) because a converted address
        // does not survive the process. It is rebuilt from the song's own
        // content URI on demand, which is what playSong does — so reading .url
        // raw here turned a tap into "re-import your folder" for a song that
        // played perfectly well once the album was started and skipped into.
        if (!ensureSongUrl(s)) { showToast('Re-import your music folder to enable playback'); return; }
        playSong(s, el._msSongList || songList);
      }
    }
  };
}

// ─── Mini Player ───

function updateMiniPlayer() {
  // Marks the body while Now Playing is up, so the A-Z strip — which is fixed
  // and would otherwise sit on top of it — stays with the list it belongs to.
  // Set from here because this runs on every tick, so it stays right whichever
  // of the several ways Now Playing was opened or closed.
  try {
    document.body.classList.toggle('np-open', !!showNowPlaying);
  } catch (e) {}
  if (!_mpEl) {
    _mpEl       = document.getElementById('miniPlayer');
    _mpTitleEl  = document.getElementById('miniTitle');
    _mpArtistEl = document.getElementById('miniArtist');
    _mpArtEl    = document.getElementById('miniArt');
    _mpPlayBtn  = document.getElementById('miniPlayBtn');
    _mpBar      = document.getElementById('miniProgressBar');
    _mpEq       = document.getElementById('miniEqBars');
  }
  var mp = _mpEl;
  if (!currentSong) {
    mp.classList.add('hidden');
    if (_mpEq) _mpEq.classList.add('hidden');
    return;
  }
  if (showNowPlaying) { mp.classList.add('hidden'); return; }
  mp.classList.remove('hidden');

  var uri = currentSong.albumArtUri;
  var songChanged = currentSong.id !== _miniLastSongId;

  if (songChanged) {
    _miniLastSongId = currentSong.id;
    _mpTitleEl.textContent = currentSong.title;
    _mpArtistEl.textContent = currentSong.artist;
    var customMiniArt = currentSong.art && currentSong.art.startsWith('data:') ? currentSong.art : '';
    var cached = uri && artCache[uri];
    var miniSrc = customMiniArt || cached || '';
    _mpArtEl.innerHTML = miniSrc
      ? '<img src="' + miniSrc + '" style="width:44px;height:44px;object-fit:cover;border-radius:10px;flex-shrink:0;">'
      : artHTML(currentSong.album || currentSong.title, 44);
    if (!customMiniArt && uri && !cached) loadCurrentSongArt(currentSong);
  }

  _mpPlayBtn.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
  var pct = duration > 0 ? (currentTime / duration * 100) : 0;
  _mpBar.style.width = pct + '%';

  if (_mpEq) {
    if (isPlaying) {
      _mpEq.classList.remove('hidden', 'paused');
    } else {
      _mpEq.classList.remove('hidden');
      _mpEq.classList.add('paused');
    }
  }
}

// ─── Synced Lyrics ───

var lyricsLines = [];
var currentLyricIdx = -1;
var lyricsVisible = false;
var _lyricItems = null; // cached NodeList, reset when lyrics rebuild

// parseLRC lives in text-utils.js.

function _lyricsScrollTo(container, targetTop) {
  var start = container.scrollTop;
  var change = Math.max(0, targetTop) - start;
  if (Math.abs(change) < 2) return;
  var startTime = null;
  function step(ts) {
    if (!startTime) startTime = ts;
    var p = Math.min((ts - startTime) / 380, 1);
    var ease = p < 0.5 ? 2 * p * p : -1 + (4 - 2 * p) * p;
    container.scrollTop = start + change * ease;
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function updateSyncedLyrics(time) {
  if (!lyricsVisible || lyricsLines.length === 0) return;
  // Binary search for current line (lyricsLines is sorted by time)
  var lo = 0, hi = lyricsLines.length - 1, newIdx = -1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (lyricsLines[mid].time <= time) { newIdx = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  if (newIdx === currentLyricIdx) return;
  currentLyricIdx = newIdx;

  // Cache NodeList — it's stable between builds (only rebuilt in applyLyricsToNPPanel)
  if (!_lyricItems) {
    var container = document.getElementById('syncedLyricsContainer');
    if (!container) return;
    _lyricItems = container.querySelectorAll('.lyric-line');
  }
  var items = _lyricItems;
  for (var j = 0; j < items.length; j++) {
    items[j].className = j === currentLyricIdx ? 'lyric-line active' : j < currentLyricIdx ? 'lyric-line past' : 'lyric-line future';
  }
  if (currentLyricIdx >= 0 && items[currentLyricIdx]) {
    var el = items[currentLyricIdx];
    var con = el.parentNode;
    if (con) _lyricsScrollTo(con, el.offsetTop - con.clientHeight / 2 + el.clientHeight / 2);
  }
}

function buildSyncedLyricsHTML() {
  if (lyricsLines.length === 0) return '';
  var html = '<div class="synced-lyrics-scroll" id="syncedLyricsContainer">';
  html += '<div class="lyrics-spacer"></div>';
  for (var i = 0; i < lyricsLines.length; i++) {
    var cls = 'lyric-line future';
    html += '<div class="' + cls + '" data-idx="' + i + '" data-time="' + lyricsLines[i].time + '">' + escHtml(lyricsLines[i].text) + '</div>';
  }
  html += '<div class="lyrics-spacer"></div>';
  html += '</div>';
  return html;
}

// ─── Now Playing ───

function heartSvg(filled, size) {
  size = size || 28;
  var p = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z';
  if (filled) {
    return '<svg class="np-heart-svg fav-filled" viewBox="0 0 24 24" width="' + size + '" height="' + size + '">'
      + '<path d="' + p + '" fill="#ff2d55"/>'
      + '<ellipse cx="8.2" cy="7.8" rx="2.4" ry="1.5" fill="rgba(255,255,255,0.3)" transform="rotate(-35 8.2 7.8)"/>'
      + '</svg>';
  }
  return '<svg class="np-heart-svg" viewBox="0 0 24 24" width="' + size + '" height="' + size + '">'
    + '<path d="' + p + '" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.5"/>'
    + '</svg>';
}

/**
 * Swipe the album art sideways to change track.
 *
 * The lyrics sit on top of the art and scroll vertically, so the direction has
 * to be settled before anything is claimed: once a drag is going up or down it
 * is left entirely alone, and only a clearly sideways one is taken. A tap is
 * untouched either way, so tapping still shows and hides the lyrics.
 */
var _npArtSwiped = false;
// Where the current touch on the Now Playing panel began.
//
// These lived inside renderNowPlaying, so changing track rebuilt the panel
// mid-gesture and handed touchend a fresh closure with both set to zero. The
// swipe was then measured from the corner of the screen instead of from the
// finger: a swipe left read as mostly downward and closed the panel, and a
// swipe right read as a big rightward drag and skipped back a second time.
var _swipeX = 0, _swipeY = 0, _swipeBlocked = false;
function initNpArtSwipe(el) {
  var startX = 0, startY = 0, dx = 0;
  var decided = false, horizontal = false;
  var SLOP = 10;      // movement before a direction is called
  var TRIGGER = 55;   // travel needed to actually change track

  el.addEventListener('touchstart', function(e) {
    // Clear it here rather than trusting a click to consume it: preventing the
    // default on touchmove usually means no click follows at all, and a flag
    // left set swallowed the next real tap on the artwork.
    _npArtSwiped = false;
    if (e.touches.length !== 1) { decided = true; horizontal = false; return; }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    dx = 0;
    decided = false;
    horizontal = false;
    el.style.transition = '';
  }, { passive: true });

  el.addEventListener('touchmove', function(e) {
    if (decided && !horizontal) return;
    if (e.touches.length !== 1) return;
    var tdx = e.touches[0].clientX - startX;
    var tdy = e.touches[0].clientY - startY;
    if (!decided) {
      if (Math.abs(tdx) < SLOP && Math.abs(tdy) < SLOP) return;
      decided = true;
      // Ties go to the lyrics. Scrolling them is the more common intent, and a
      // stolen scroll is far more annoying than a swipe that needs repeating.
      horizontal = Math.abs(tdx) > Math.abs(tdy);
      if (!horizontal) return;
    }
    dx = tdx;
    // Only now claim the gesture, so the lyrics keep their vertical scrolling.
    if (e.cancelable) e.preventDefault();
    el.style.transform = 'translateX(' + (dx * 0.35) + 'px)';
  }, { passive: false });

  function settle() {
    el.style.transition = 'transform 0.18s ease';
    el.style.transform = '';
    setTimeout(function() { el.style.transition = ''; }, 200);
  }

  el.addEventListener('touchend', function() {
    if (!horizontal) { decided = false; return; }
    var travelled = dx;
    decided = false;
    horizontal = false;
    settle();
    if (Math.abs(travelled) < TRIGGER) return;
    _npArtSwiped = true;
    _haptic([14, 25, 14]);
    if (travelled < 0) handleNext();
    else handlePrev();
  }, { passive: true });

  el.addEventListener('touchcancel', function() {
    decided = false;
    horizontal = false;
    settle();
  }, { passive: true });
}

/**
 * What the repeat capsule says.
 *
 * The two outer controls were a pair of arrow symbols with no label, and which
 * arrow meant repeat and which meant shuffle was anybody's guess — so was
 * whether either was currently on, since the only difference was the colour of
 * a glyph you had to recognise first. They are capsules with the word written
 * in them now, filled in when the mode is active.
 */
function repeatPillLabel() {
  return repeatMode === 'one' ? 'Repeat 1' : 'Repeat';
}

/**
 * Make the control row fit without moving anything or cropping a word.
 *
 * Repeat and Shuffle sit either side of the transport, next to the forward
 * and back buttons, and that is where they stay: it is the layout the app is
 * used with, and it is the one that reads properly in landscape on a screen.
 *
 * They are words rather than symbols on purpose -- two unlabelled arrows meant
 * guessing which was which, and whether either was on. So the words cannot be
 * shortened either, and the old fixed 62px capsule was exactly the width of
 * "Repeat 1" and a crop of anything wider. Android scales text in a WebView
 * with the system font size setting, so at 115% and up the word was being cut
 * in half, on the phones of the people who most need to read it.
 *
 * What gives instead is the space around them. The capsules take the width
 * their text actually needs, both the same so the play button stays centred
 * and does not shift as the label cycles under the thumb. If the row is still
 * wider than the screen, the whole row scales down together -- every control
 * in proportion, the layout intact, the words whole. A floor stops it
 * shrinking past the point of being hittable; below that the row simply keeps
 * its minimum and the screen's padding absorbs the rest.
 */
function _npFitControls() {
  var row = document.querySelector('.np-main-controls');
  if (!row) return;
  var rep = document.getElementById('npRepeat');
  var shuf = document.getElementById('npShuffle');
  if (!rep || !shuf) return;

  row.style.removeProperty('transform');
  row.style.removeProperty('width');

  // Equal capsules, each as wide as the wider label needs. setProperty with
  // priority because the rule says `width: auto !important`, which an
  // ordinary inline style loses to.
  rep.style.removeProperty('width');
  shuf.style.removeProperty('width');
  var widest = Math.ceil(Math.max(rep.getBoundingClientRect().width,
                                  shuf.getBoundingClientRect().width));
  if (widest > 0) {
    rep.style.setProperty('width', widest + 'px', 'important');
    shuf.style.setProperty('width', widest + 'px', 'important');
  }

  // Nothing in the row shrinks on its own, so overflow is the honest signal.
  var need = row.scrollWidth;
  var have = row.clientWidth;
  if (need > have + 1 && have > 0) {
    // 0.82 keeps the smallest control above a usable size; past that the row
    // is as small as it is going to get.
    var k = Math.max(0.82, have / need);
    row.style.setProperty('transform', 'scale(' + k.toFixed(3) + ')');
    row.style.setProperty('transform-origin', 'center');
  }
}

function renderNowPlaying() {
  if (!currentSong) return;
  var np = document.getElementById('nowPlaying');
  showNowPlaying = true;
  np.classList.remove('hidden');
  document.getElementById('miniPlayer').classList.add('hidden');

  lyricsLines = parseLRC(currentSong.syncedLyrics);
  currentLyricIdx = -1;
  lyricsVisible = lyricsLines.length > 0;

  var artUri = currentSong.albumArtUri || '';
  // Custom data: art (user changed it) takes priority over the MediaStore cache
  var artData = (currentSong.art && currentSong.art.startsWith('data:')) ? currentSong.art
              : (artUri && artCacheHD[artUri]) ? artCacheHD[artUri]
              : (artUri && artCache[artUri]) ? artCache[artUri]
              : '';
  var artContent = artData
    ? '<img id="npArtImgEl" src="' + artData + '" style="width:100%;height:100%;object-fit:cover;display:block;">'
    : artHTML(currentSong.album || currentSong.title, 300, false, 'xxl');

  var hasLyrics = lyricsLines.length > 0 || !!(currentSong.lyrics && currentSong.lyrics.trim());
  var lyricsOverlayHtml = '';
  if (lyricsLines.length > 0) {
    lyricsOverlayHtml = buildSyncedLyricsHTML();
  } else if (currentSong.lyrics && currentSong.lyrics.trim()) {
    lyricsOverlayHtml = '<div class="plain-lyrics-scroll"><div class="lyrics-text">'
      + escHtml(currentSong.lyrics).replace(/\\n/g, '<br>').replace(/\n/g, '<br>')
      + '</div></div>';
  }

  var html = '<div class="np-bg-blur" id="npBgBlur"' + (artData ? ' style="background-image:url(' + artData + ')"' : '') + '></div>'
    + '<div id="npAmbient"></div>'
    + '<div class="np-content">'
    + '<div class="np-header">'
    + '<button id="npClose" title="Back" aria-label="Back">'
    +   '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" '
    +   'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    +   '<path d="M15 5l-7 7 7 7"/></svg>'
    + '</button>'
    + '<div class="np-header-center"><div class="np-label">Playing From</div>'
    + '<div class="np-header-album" id="npAlbumBtn">' + escHtml(currentSong.album && currentSong.album !== 'Unknown Album' ? currentSong.album : currentSong.artist) + '</div></div>'
    + '<button id="npMenuBtn" title="More">&#8942;</button>'
    + '</div>'
    + '<div class="np-art-full" id="npArtImg">'
    + artContent
    + '<div class="np-art-lyrics' + (hasLyrics ? '' : ' np-art-lyrics-hidden') + '" id="npArtLyrics">'
    + lyricsOverlayHtml
    + '</div>'
    + '</div>'
    + '<div class="np-info-row">'
    + '<button id="npFav" class="np-fav-btn' + (currentSong.fav ? ' fav-active' : '') + '">' + heartSvg(currentSong.fav) + '</button>'
    + '<div class="np-info-text">'
    + '<div class="np-title-marquee" id="npTitleMarquee"><span class="np-song-title" id="npTitleInner">' + escHtml(currentSong.title)
    + (currentSong.feat ? '<span class="feat"> ft. ' + escHtml(currentSong.feat) + '</span>' : '')
    + '</span></div>'
    + '<div class="np-song-artist" id="npArtistBtn">' + escHtml(currentSong.artist) + '</div>'
    + '</div>'
    + '</div>'
    + '<div class="np-controls">'
    + '<div class="np-progress">'
    + '<div class="np-seek-wrap">'
    + '<div class="np-seek-track"><div class="np-seek-fill" id="npSeekFill" style="width:' + (duration > 0 ? (currentTime/duration*100).toFixed(1) : 0) + '%"></div></div>'
    + '<input type="range" id="npSeek" min="0" max="' + (duration || 0) + '" value="' + currentTime + '" step="0.1">'
    + '</div>'
    + '<div class="np-times"><span>' + fmtTime(currentTime) + '</span><span>' + fmtTime(duration) + '</span></div>'
    + '</div>'
    // Transport on its own line, the two mode buttons under it. Sharing one
    // row meant the labels had to fit in a fixed 62px beside the transport,
    // and Android's font size setting scales text in a WebView: at 115% and
    // up "Repeat 1" was already being cut off, and anyone who turns text up
    // is the last person who should be given a clipped word. Their own row
    // gives them the width to grow and the height to be hit, and spends some
    // of the empty space that sat under the controls.
    // Repeat and Shuffle belong either side of the transport, next to the
    // forward and back buttons, and they stay there. _npFitControls() makes
    // the row fit around them rather than moving them.
    + '<div class="np-main-controls">'
    + '<button id="npRepeat" class="np-pill' + (repeatMode !== 'off' ? ' active' : '')
    + '" aria-pressed="' + (repeatMode !== 'off') + '">' + repeatPillLabel() + '</button>'
    + '<button id="npPrev" class="np-ctrl np-skip" aria-label="Previous track">&#9198;</button>'
    + '<button class="np-play-btn' + (isPlaying ? ' is-playing' : '') + '" id="npPlay"'
    + ' aria-label="' + (isPlaying ? 'Pause' : 'Play') + '">' + (isPlaying ? '&#10074;&#10074;' : '&#9654;') + '</button>'
    + '<button id="npNext" class="np-ctrl np-skip" aria-label="Next track">&#9197;</button>'
    + '<button id="npShuffle" class="np-pill' + (isShuffled ? ' active' : '')
    + '" aria-pressed="' + isShuffled + '">Shuffle</button>'
    + '</div>'
    + '';

  html += '</div>';  // end np-controls
  html += '</div>';  // end np-content

  np.innerHTML = html;
  _npFitControls();
  _lyricItems = null; // new DOM nodes — invalidate cached NodeList
  if (lyricsVisible) updateSyncedLyrics(currentTime); // jump to current position immediately

  // Cache NP elements used on every timeupdate tick
  _npSeekEl  = document.getElementById('npSeek');
  _npFillEl  = document.getElementById('npSeekFill');
  _npTime0El = np.querySelector('.np-times span');

  // Enable marquee scrolling only if title actually overflows its container.
  // Use rAF so the browser has laid out before we measure.
  requestAnimationFrame(function() {
    var marqueeEl = document.getElementById('npTitleMarquee');
    var innerEl = document.getElementById('npTitleInner');
    if (marqueeEl && innerEl && innerEl.scrollWidth > marqueeEl.offsetWidth + 4) {
      var dist = innerEl.scrollWidth - marqueeEl.offsetWidth;
      marqueeEl.style.setProperty('--np-scroll-dist', '-' + dist + 'px');
      marqueeEl.classList.add('is-scrolling');
    }
  });

  // Extract album art colors for ambient glow (use cached art if available, else wait for HD)
  if (artData) sampleAndApplyArtColors(artData);

  // Load HD art in-place — skip if user already set custom art (don't overwrite data: URL)
  if (artUri && !(currentSong.art && currentSong.art.startsWith('data:'))) {
    fetchHdArt(artUri).then(function(data) {
      applyHdArtToNP(artUri, data);
      if (data && currentSong && currentSong.albumArtUri === artUri) updateMediaSession();
    });
  }

  document.getElementById('npClose').onclick = function() {
    showNowPlaying = false; np.classList.add('hidden');
    _npSeekEl = null; _npFillEl = null; _npTime0El = null;
    updateMiniPlayer();
  };
  var npArtEl = document.getElementById('npArtImg');
  if (npArtEl) {
    npArtEl.onclick = function() {
      // A swipe ends in a click too, so a gesture that changed track must not
      // also toggle the lyrics on its way out.
      if (_npArtSwiped) { _npArtSwiped = false; return; }
      var ov = document.getElementById('npArtLyrics');
      if (ov) ov.classList.toggle('np-art-lyrics-hidden');
    };
    npArtEl.style.cursor = 'pointer';
    initNpArtSwipe(npArtEl);
  }
  document.getElementById('npPlay').onclick = togglePlay;
  document.getElementById('npPrev').onclick = handlePrev;
  document.getElementById('npNext').onclick = handleNext;
  // Haptic feedback on touch — fires before click for instant response
  document.getElementById('npPlay').addEventListener('touchstart', function() { _haptic(55); }, { passive: true });
  document.getElementById('npPrev').addEventListener('touchstart', function() { _haptic(35); }, { passive: true });
  document.getElementById('npNext').addEventListener('touchstart', function() { _haptic(35); }, { passive: true });
  // The other controls on this screen buzzed for nothing, which read as the
  // tap not landing. Lighter than the transport: these change a setting
  // rather than the music.
  ['npRepeat', 'npShuffle', 'npFav'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('touchstart', function() { _haptic(25); }, { passive: true });
  });
  document.getElementById('npMenuBtn').onclick = function() { openNowPlayingMenu(); };
  document.getElementById('npRepeat').onclick = function() {
    repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
    var btn = document.getElementById('npRepeat');
    if (!btn) return;
    btn.classList.toggle('active', repeatMode !== 'off');
    btn.setAttribute('aria-pressed', repeatMode !== 'off');
    btn.textContent = repeatPillLabel();
  };
  document.getElementById('npShuffle').onclick = function() {
    isShuffled = !isShuffled;
    if (isShuffled && queue.length > 1) {
      // Reshuffle remaining unplayed songs (Fisher-Yates), keep current song in place
      var curIdx = _queueIndexOf(currentSong);
      var played = queue.slice(0, curIdx + 1);
      var remaining = queue.slice(curIdx + 1);
      for (var i = remaining.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = remaining[i]; remaining[i] = remaining[j]; remaining[j] = tmp;
      }
      queue = played.concat(remaining);
    }
    var btn = document.getElementById('npShuffle');
    if (btn) {
      btn.classList.toggle('active', isShuffled);
      btn.setAttribute('aria-pressed', isShuffled);
    }
  };
  document.getElementById('npFav').onclick = function() {
    // By id alone this silently did nothing whenever a rescan had replaced the
    // playing song's entry: no toast, no heart, nothing to say why. The key
    // finds the song again.
    var s = songFromRow(currentSong.id, currentSong);
    if (!s) return;
    s.fav = !s.fav; currentSong.fav = s.fav; _countsCache = null; saveLibrary();
    var btn = document.getElementById('npFav');
    if (btn) { btn.innerHTML = heartSvg(s.fav); btn.classList.toggle('fav-active', s.fav); }
  };
  var _seekEl = document.getElementById('npSeek');
  _seekEl.addEventListener('touchstart', function() { _npSeeking = true; }, { passive: true });
  _seekEl.addEventListener('touchend', function(e) {
    seekTo(parseFloat(e.target.value));
    _npSeeking = false;
    _lastNotifKey = '';
    updateMediaSession();
  });
  _seekEl.oninput = function(e) {
    var val = parseFloat(e.target.value);
    if (_npFillEl && duration > 0) _npFillEl.style.width = (val / duration * 100).toFixed(1) + '%';
    if (_npTime0El) _npTime0El.textContent = fmtTime(val);
  };

  // Tap album name at top → go to that album
  var npAlbumBtnEl = document.getElementById('npAlbumBtn');
  if (npAlbumBtnEl && currentSong) {
    var _tapAlbum  = (currentSong.album && currentSong.album !== 'Unknown Album') ? currentSong.album : null;
    // A freshly downloaded file often has no album tag, and the line above
    // then shows the ARTIST instead — see the header markup. It used to get no
    // click handler at all in that case, so the one thing on screen under
    // "Playing From" was dead: you played a download, reached for the name
    // above it, and nothing happened until you tagged the record by hand.
    // Whatever the line is showing is now what tapping it opens.
    var _tapArtistFallback = !_tapAlbum ? (currentSong.artist || '') : '';
    if (_tapAlbum || _tapArtistFallback) {
      npAlbumBtnEl.onclick = function() {
        showNowPlaying = false;
        var npEl = document.getElementById('nowPlaying');
        if (npEl) npEl.classList.add('hidden');
        _npSeekEl = null; _npFillEl = null; _npTime0El = null;
        _prevTab = currentTab; // remember which tab to return to on back
        if (_tapAlbum) {
          selectedAlbum  = { name: _tapAlbum, artist: getBestAlbumArtistKey(_tapAlbum, currentSong) };
          selectedArtist = null;
          currentTab = 'albums';
        } else {
          selectedAlbum  = null;
          selectedArtist = _tapArtistFallback;
          currentTab = 'artists';
        }
        updateMiniPlayer();
        render();
      };
    }
  }

  // Tap artist name → go to that artist's page
  var npArtistBtnEl = document.getElementById('npArtistBtn');
  if (npArtistBtnEl && currentSong && currentSong.artist) {
    var _tapArtistName = currentSong.artist;
    npArtistBtnEl.onclick = function() {
      showNowPlaying = false;
      var npEl = document.getElementById('nowPlaying');
      if (npEl) npEl.classList.add('hidden');
      _npSeekEl = null; _npFillEl = null; _npTime0El = null;
      selectedArtist = _tapArtistName;
      selectedAlbum  = null;
      currentTab = 'artists';
      updateMiniPlayer();
      render();
    };
  }

  // Wire synced lyric line clicks if already showing (re-open NP case)
  var syncContainer = document.getElementById('syncedLyricsContainer');
  if (syncContainer) {
    bindSyncedLyricsClicks(np);
    updateSyncedLyrics(currentTime);
  }

  // Auto-fetch lyrics from LRClib (free, real synced timestamps).
  // No Gemini here — it no longer returns lyrics, and single-song calls during a
  // batch tagging run would eat the shared rate limit and trigger 429s.
  // _lyricsFetched flag prevents re-firing on every renderNowPlaying() call.
  if (!lyricsVisible && !currentSong.lyrics && !currentSong._lyricsFetched) {
    currentSong._lyricsFetched = true;
    var fetchSong = currentSong;
    fetchLRCLibLyrics(fetchSong).then(function(result) {
      if (result) {
        if (result.syncedLyrics) fetchSong.syncedLyrics = result.syncedLyrics;
        if (result.plainLyrics)  fetchSong.lyrics       = result.plainLyrics;
        saveLibraryLater();
      }
      applyLyricsToNPPanel(fetchSong);
    });
  }

  // Swipe gestures: down to close, left/right to skip (but not in lyrics scroll)
  np.ontouchstart = function(e) {
    // The album art has its own gesture handler, which decides direction as the
    // finger moves rather than from the start and end points alone. Letting
    // this one run as well fired handleNext twice for one swipe, and a sideways
    // swipe that drifted downward finished with |dy| > |dx| here and closed the
    // panel — which is how a skip ended up dropping back to the mini player.
    _swipeBlocked = !!(e.target.closest('#npArtImg')
      || e.target.closest('.synced-lyrics-scroll') || e.target.closest('.plain-lyrics-scroll')
      || e.target.closest('input[type=range]'));
    _swipeX = e.touches[0].clientX;
    _swipeY = e.touches[0].clientY;
  };
  np.ontouchend = function(e) {
    if (_swipeBlocked) return;
    var dx = e.changedTouches[0].clientX - _swipeX;
    var dy = e.changedTouches[0].clientY - _swipeY;
    if (Math.abs(dy) > Math.abs(dx)) {
      if (dy > 80) { showNowPlaying = false; np.classList.add('hidden'); _npSeekEl = null; _npFillEl = null; _npTime0El = null; updateMiniPlayer(); }
    } else {
      if (dx < -60) handleNext();
      else if (dx > 60) handlePrev();
    }
  };
}

// ─── Share helpers ───────────────────────────────────────────────────────────

function shareSongs(songList, label) {
  var uris = songList.map(function(s) { return s.contentUri; }).filter(Boolean);
  if (!uris.length) { showToast('No shareable file found'); return; }
  NativeBridge.shareFiles(uris, label || 'Share Music').catch(function(e) {
    showToast('Share failed: ' + (e && e.message ? e.message : e));
  });
}

// Show a QR code that lets another phone on the same WiFi download the actual MP3(s).
// songs: array of song objects from the library.
function showShareQrModal(songs, label) {
  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;';

  var card = document.createElement('div');
  card.style.cssText = 'background:var(--bg-secondary);border-radius:20px;padding:24px;width:100%;max-width:340px;display:flex;flex-direction:column;align-items:center;gap:14px;';

  var title = document.createElement('div');
  title.style.cssText = 'font-weight:700;font-size:16px;text-align:center;';
  title.textContent = label || songs[0].title;
  card.appendChild(title);

  var qrWrap = document.createElement('div');
  qrWrap.style.cssText = 'width:240px;height:240px;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;';
  var spinner = document.createElement('div');
  spinner.textContent = 'Starting…';
  spinner.style.cssText = 'color:#555;font-size:14px;';
  qrWrap.appendChild(spinner);
  card.appendChild(qrWrap);

  var hint = document.createElement('div');
  hint.style.cssText = 'font-size:12px;color:var(--text-faint);text-align:center;line-height:1.5;';
  hint.textContent = 'Both phones must be on the same WiFi.\nScan with camera to download.';
  card.appendChild(hint);

  var closeBtn = document.createElement('button');
  closeBtn.style.cssText = 'padding:10px 32px;border-radius:24px;border:none;background:var(--primary);color:#fff;font-size:15px;font-weight:600;';
  closeBtn.textContent = 'Close';
  function dismiss() {
    NativeBridge.stopShareServer();
    if (overlay.parentNode) document.body.removeChild(overlay);
  }
  closeBtn.onclick = dismiss;
  overlay.onclick = function(e) { if (e.target === overlay) dismiss(); };
  card.appendChild(closeBtn);

  overlay.appendChild(card);
  document.body.appendChild(overlay);

  // Build song list for the server
  var serverSongs = songs.map(function(s) {
    var fn = s.fn || '';
    var dot = fn.lastIndexOf('.');
    var ext = dot > 0 ? fn.slice(dot) : '.mp3';
    var title = (s.title || fn.slice(0, dot > 0 ? dot : undefined) || 'song').replace(/[\\/:*?"<>|]/g, '_');
    return { contentUri: s.contentUri, fileName: title + ext };
  }).filter(function(s) { return s.contentUri; });

  if (!serverSongs.length) {
    hint.textContent = 'No shareable file found (content URI missing).';
    return;
  }

  NativeBridge.startShareServer(serverSongs).then(function(r) {
    var url = r.url;
    // Generate QR natively
    return NativeBridge.generateQrCode(url, 600).then(function(dataUrl) {
      var qrImg = document.createElement('img');
      qrImg.style.cssText = 'width:240px;height:240px;border-radius:12px;object-fit:contain;';
      qrImg.src = dataUrl;
      qrWrap.innerHTML = '';
      qrWrap.appendChild(qrImg);
      hint.textContent = songs.length === 1
        ? 'Scan to download "' + songs[0].title + '".\nBoth phones must be on same WiFi.'
        : 'Scan to open the album download page.\nBoth phones must be on same WiFi.';
    });
  }).catch(function(e) {
    hint.textContent = 'Failed: ' + (e && e.message ? e.message : e);
    spinner.textContent = '✕';
  });
}

// ─── Context Bottom Sheet ───

function closeBottomSheet() {
  document.getElementById('bottomSheet').classList.add('hidden');
  document.getElementById('bsOverlay').classList.add('hidden');
}

/**
 * The Now Playing overflow menu.
 *
 * Speed, add-to-playlist, the equalizer and the tag editor used to sit as
 * buttons around the artwork. Moving them behind one menu leaves the player
 * itself to the artwork and the transport, and none of them are things you
 * reach for mid-song. Every one still does exactly what its button did.
 */
function openNowPlayingMenu() {
  refreshRingtoneStatus();
  if (!currentSong) return;
  // Hold the song the menu was opened on. The track can change while the sheet
  // is up, and setting the ringtone to whatever happened to start next would be
  // its own small disaster.
  var menuSong = currentSong;
  var eqOn = eqGains.some(function(g) { return g !== 0; });
  openBottomSheet(
    '<div class="bs-info"><div class="bs-name">' + escHtml(currentSong.title) + '</div>'
    + '<div class="bs-meta">' + escHtml(currentSong.artist) + '</div></div>',
    [
      // Both of these take menuSong for the reason given above, and the tag
      // editor gets the stable key as well. An id is good only for the session
      // that minted it, and not even all of that: a rescan that cannot match a
      // file to its existing entry builds a new object with a new id and drops
      // the old one, so the song playing right now can be holding an id that no
      // longer resolves. Looked up by id alone that reads as "no longer in the
      // library" — said about a song audibly playing. The key finds it.
      { icon: '&#9998;', label: 'Tag editor',
        action: function() { openSongEditModal(menuSong.id, menuSong); } },
      { icon: '&#9835;', label: 'Add to playlist',
        action: function() { showAddToPlaylistSheet(menuSong); } },
      { icon: '&#9776;', label: 'Up next \u2014 queue',
        action: function() { openQueuePanel(); } },
      'divider',
      { icon: '&#9201;', label: 'Playback speed \u2014 ' + playbackRate + '\u00d7',
        action: function() { cyclePlaybackSpeed(); } },
      { icon: '&#127898;', label: 'Equalizer' + (eqOn ? ' \u2014 on' : ''),
        action: function() { openEqPanel(); } },
      { icon: '&#128266;', label: 'Volume boost \u2014 ' + loudInfo().label,
        action: function() { openLoudnessSheet(); } },
      { icon: '&#9200;', label: 'Sleep timer'
          + (sleepLabel() ? ' \u2014 ' + sleepLabel() : ''),
        action: function() { openSleepTimerSheet(); } },
      'divider',
      { icon: songIsRingtone(menuSong, 'ringtone') ? '&#10003;' : '&#128241;',
        label: 'Use as ringtone',
        badge: songIsRingtone(menuSong, 'ringtone') ? '\u2713 in use' : '',
        action: function() { openRingtoneTrimmer(menuSong, 'ringtone'); } },
      { icon: songIsRingtone(menuSong, 'notification') ? '&#10003;' : '&#128276;',
        label: 'Use as notification sound',
        badge: songIsRingtone(menuSong, 'notification') ? '\u2713 in use' : '',
        action: function() { openRingtoneTrimmer(menuSong, 'notification'); } },
      { icon: songIsRingtone(menuSong, 'alarm') ? '&#10003;' : '&#9200;',
        label: 'Use as alarm',
        badge: songIsRingtone(menuSong, 'alarm') ? '\u2713 in use' : '',
        action: function() { openRingtoneTrimmer(menuSong, 'alarm'); } }
    ]
  );
}

/**
 * Make a song the ringtone, notification sound or alarm.
 *
 * Android guards all three behind "modify system settings", which is a switch
 * on a settings screen rather than a permission a prompt can grant. The first
 * time, say what the screen is for and let it be declined — being dropped into
 * Android's settings with no explanation is how a request like this gets taken
 * for something it is not.
 */
var RINGTONE_KINDS = {
  ringtone:     'ringtone',
  notification: 'notification sound',
  alarm:        'alarm sound'
};

// A ringtone somebody asked for that is waiting on Android's permission switch.
var _pendingRingtone = null;

// Which song each of the three sounds is using, as content URIs. Read from
// Android rather than remembered here, because the setting can be changed in
// Android's own settings and a note kept in the app would go stale and then
// lie about it. Refreshed when the menu opens; the menu is drawn from
// whatever the last answer was, so the first open after a change may be a
// moment behind rather than blocking on a native call.
var _ringtoneStatus = { ringtone: '', notification: '', alarm: '' };

// What the two sides of the comparison actually held, last time we asked.
// Shown in Ringtone & Alerts. Nobody needs to read a content URI to use a
// music player, but when the mark is wrong these are the only two values
// that say why, and they beat another round of guessing.
var _ringtoneDebug = {};

// The note also lives on disk. The native answer is the better source when it
// is available, but it has been wrong on at least one real phone, and the one
// thing worse than a mark that lags is a mark that disappears on restart.
var RT_STATUS_LS = 'mymusic_ringtone_status';

function _loadRingtoneStatus() {
  try {
    var raw = localStorage.getItem(RT_STATUS_LS);
    if (!raw) return;
    var saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    ['ringtone', 'notification', 'alarm'].forEach(function(k) {
      if (typeof saved[k] === 'string') _ringtoneStatus[k] = saved[k];
    });
  } catch (e) {}
}

function _saveRingtoneStatus() {
  try { localStorage.setItem(RT_STATUS_LS, JSON.stringify(_ringtoneStatus)); } catch (e) {}
}

function refreshRingtoneStatus() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative() ||
      !NativeBridge.getRingtoneStatus) return;
  NativeBridge.getRingtoneStatus().then(function(st) {
    if (!st) return;
    var changed = false;
    ['ringtone', 'notification', 'alarm'].forEach(function(k) {
      var state = st[k + 'State'];
      var next;
      if (state === 'ours')          next = st[k] || '';
      else if (state === 'replaced') next = '';          // something else holds it
      else if (state === 'none')     next = '';          // we never set one
      // "unreadable", or an older build that sends no state at all: keep what
      // we already believe. A failed read is not an answer, and treating it as
      // one is how the mark used to vanish the moment the menu was opened.
      else                           next = _ringtoneStatus[k];
      if (typeof next !== 'string') next = '';
      if (next !== _ringtoneStatus[k]) { _ringtoneStatus[k] = next; changed = true; }
      _ringtoneDebug[k] = { state: state || 'unknown',
                            set: st[k + 'Set'] || '', now: st[k + 'Now'] || '' };
    });
    if (changed) _saveRingtoneStatus();
    // The menu is built the instant this is asked for, so the answer always
    // arrives after it is on screen. Without this, the first open after
    // setting a ringtone shows no mark and the mark only turns up on the
    // second — which reads exactly like the feature not working.
    if (changed && _bsIsNowPlayingMenu()) openNowPlayingMenu();
  }).catch(function() {});
}

// The Now Playing menu is a bottom sheet, and the sheet is shared by half
// the app. Rebuilding it blindly would redraw somebody's playlist picker.
function _bsIsNowPlayingMenu() {
  var sheet = document.getElementById('bottomSheet');
  if (!sheet || sheet.classList.contains('hidden')) return false;
  return !!document.querySelector('#bsHeader .bs-name');
}

// Setting one is the one moment the app knows the answer without asking.
// Recording it here means the mark is there the very first time the menu is
// opened afterwards, rather than a round trip later.
function noteRingtoneLocally(song, kind) {
  if (!song || !RINGTONE_KINDS[kind]) return;
  _ringtoneStatus[kind] = song.contentUri || '';
  _saveRingtoneStatus();
}

function clearRingtoneLocally(kind) {
  if (!RINGTONE_KINDS[kind]) return;
  _ringtoneStatus[kind] = '';
  _saveRingtoneStatus();
}

// One song, written two ways. MediaStore answers to both "external" and
// "external_primary" for the one volume, and Android can put the user on the
// authority, so the row id is the part worth comparing.
function _rtUriKey(uri) {
  if (!uri) return '';
  var m = String(uri).match(/^content:\/\/(?:\d+@)?media\/[^/]+\/(.*)$/);
  return m ? 'media/' + m[1] : String(uri);
}

// True when this song is what that sound currently plays — whether it was
// set whole or trimmed, since the clip carries the song it came from.
function songIsRingtone(song, kind) {
  if (!song || !song.contentUri) return false;
  var mine = _ringtoneStatus[kind];
  if (!mine) return false;
  return mine === song.contentUri || _rtUriKey(mine) === _rtUriKey(song.contentUri);
}

// ─── "Hey Google, play … from My Music" ───
//
// Android hands over a string of words it thinks it heard and nothing else.
// There is no id, no field, no indication of whether the words are a song, an
// artist or an album, and the words themselves have been through speech
// recognition — which does not know that Stack Bundles is a name, and will
// cheerfully return "stack bundle", "stackbundles" or "stacked bundles".
//
// So the matching has to be forgiving in the ways speech goes wrong and strict
// in the ways that matter. Playing the wrong song is a small annoyance;
// playing something random because nothing matched is worse than saying so,
// which is why there is a floor below which nothing plays.

// Said when someone wants music but does not care which.
var VOICE_ANY = /^(music|songs?|some music|some songs?|anything|something|shuffle|random|play)$/;

// Words the assistant leaves in that are about the request, not the music.
// The trailing half has to allow being at the start too: "play from my
// music" is left as nothing but the source once "play" has gone, and that is
// a request to shuffle, not a song called "from my music".
var VOICE_TRIM = /^(play|start|put on|listen to)\s+|(^|\s+)(from|on|in|using|with)\s+(my music|the app|this app)$/g;

function voiceNormalize(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    // Accents: "Beyoncé" has to match what the recogniser heard as "beyonce".
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    // Keep digits: "2Pac" and "Blink 182" are not the same without them.
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function voiceTokens(s) {
  var n = voiceNormalize(s);
  return n ? n.split(' ') : [];
}

// How well one name answers the words that were heard, 0 to 1.
function voiceScore(name, query) {
  var a = voiceNormalize(name), b = voiceNormalize(query);
  if (!a || !b) return 0;
  if (a === b) return 1;

  var best = 0;

  // One contains the other: "loon" heard for "loon la lean aka young", or the
  // recogniser padding a short name out. Worth less the more is left over, or
  // "i" would match every song with an I in the title.
  if (a.indexOf(b) === 0 || b.indexOf(a) === 0) {
    best = Math.max(best, 0.9 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)));
  } else if (a.indexOf(b) >= 0 || b.indexOf(a) >= 0) {
    best = Math.max(best, 0.75 * (Math.min(a.length, b.length) / Math.max(a.length, b.length)));
  }

  var at = a.split(' '), bt = b.split(' ');
  var i;

  // The whole of what was said, in order, at the front of the name. This is
  // what a feature credit looks like: nobody says "feat. Carl Thomas" out
  // loud, so "I'll Be There" has to reach "I'll Be There (feat. Carl
  // Thomas)". Counted in words rather than letters, because a credit is
  // several words of characters and would otherwise drown the title.
  if (bt.length <= at.length) {
    var pre = true;
    for (i = 0; i < bt.length; i++) if (at[i] !== bt[i]) { pre = false; break; }
    // The square root keeps a short query off a long name — one word of five
    // stays under the floor — while a title with a credit on it clears.
    if (pre) best = Math.max(best, 0.95 * Math.sqrt(bt.length / at.length));
  }

  // Word overlap, which is what survives a recogniser dropping or adding a
  // word. Measured against whichever side has more words, so matching two
  // words of a ten-word title does not read as a good answer.
  var seen = {};
  for (i = 0; i < at.length; i++) seen[at[i]] = true;
  var hit = 0;
  for (i = 0; i < bt.length; i++) if (seen[bt[i]]) hit++;
  if (hit) best = Math.max(best, 0.85 * (hit / Math.max(at.length, bt.length)));

  // Spaces heard where there are none and the other way about: "stackbundles"
  // for "stack bundles", or initials run together — "notorious big" for "The
  // Notorious B.I.G.", which shares only one whole word with it and would
  // otherwise score almost nothing.
  var aj = a.replace(/ /g, ''), bj = b.replace(/ /g, '');
  if (aj === bj) {
    best = Math.max(best, 0.95);
  } else if (aj.indexOf(bj) >= 0 || bj.indexOf(aj) >= 0) {
    best = Math.max(best, 0.75 * (Math.min(aj.length, bj.length) / Math.max(aj.length, bj.length)));
  }

  return best;
}

// Below this, nothing plays and the app says so. Chosen against the kinds of
// mistake a recogniser actually makes rather than picked from the air: a
// dropped word out of three still clears it, an unrelated name does not.
var VOICE_FLOOR = 0.55;

function voiceParse(raw) {
  var q = String(raw == null ? '' : raw).toLowerCase().trim();
  // Strip the request words, repeatedly: "play some music from my music".
  var prev = null;
  while (prev !== q) { prev = q; q = q.replace(VOICE_TRIM, '').trim(); }
  q = q.replace(/^some\s+/, '').trim();

  var out = { query: q, title: '', artist: '' };
  // "X by Y" is the one piece of structure speech reliably carries.
  var by = q.match(/^(.*?)\s+by\s+(.*)$/);
  if (by && by[1].trim() && by[2].trim()) {
    out.title = by[1].trim();
    out.artist = by[2].trim();
  }
  return out;
}

/**
 * Work out what was asked for. Returns one of
 *   { kind: 'shuffle' }
 *   { kind: 'artist'|'album'|'song', score, name, song, songs }
 *   null  — nothing close enough
 *
 * Separate from the playing so it can be tested against real libraries
 * without a speaker.
 */
function voiceResolve(raw, lib) {
  var all = lib || songs || [];
  var p = voiceParse(raw);
  if (!p.query || VOICE_ANY.test(p.query)) return { kind: 'shuffle' };
  if (!all.length) return null;

  var best = null;
  var consider = function(kind, name, score, extra) {
    if (score < VOICE_FLOOR) return;
    // Kinds break a tie, they do not win one: someone saying a name alone
    // usually means the artist, but an exact song title beats a loose
    // artist match.
    var rank = { artist: 3, album: 2, song: 1 }[kind];
    if (!best || score > best.score + 1e-9 ||
        (Math.abs(score - best.score) < 1e-9 && rank > best.rank)) {
      best = { kind: kind, name: name, score: score, rank: rank,
               song: extra && extra.song, songs: extra && extra.songs };
    }
  };

  // "X by Y" first: when both halves land, it is far better evidence than
  // either half alone.
  if (p.title && p.artist) {
    var bySong = null, byScore = 0;
    for (var i = 0; i < all.length; i++) {
      var ts = voiceScore(all[i].title, p.title);
      var as = voiceScore(all[i].artist, p.artist);
      if (ts < 0.5 || as < 0.5) continue;
      var combined = (ts + as) / 2;
      if (combined > byScore) { byScore = combined; bySong = all[i]; }
    }
    if (bySong) consider('song', bySong.title, Math.min(1, byScore + 0.1), { song: bySong });
  }

  // Artists and albums are scored once per name, not once per song, or a
  // prolific artist would out-vote an exact album title by sheer count.
  var artistBest = {}, albumBest = {};
  for (var j = 0; j < all.length; j++) {
    var s = all[j];
    if (s.artist && artistBest[s.artist] === undefined) {
      artistBest[s.artist] = voiceScore(s.artist, p.query);
    }
    if (s.album && albumBest[s.album] === undefined) {
      albumBest[s.album] = voiceScore(s.album, p.query);
    }
    consider('song', s.title, voiceScore(s.title, p.query), { song: s });
  }
  var name;
  for (name in artistBest) if (Object.prototype.hasOwnProperty.call(artistBest, name)) {
    consider('artist', name, artistBest[name], null);
  }
  for (name in albumBest) if (Object.prototype.hasOwnProperty.call(albumBest, name)) {
    consider('album', name, albumBest[name], null);
  }

  if (!best) return null;

  if (best.kind === 'artist') {
    best.songs = all.filter(function(s) { return s.artist === best.name; });
  } else if (best.kind === 'album') {
    best.songs = all.filter(function(s) { return s.album === best.name; });
  }
  if ((best.kind === 'artist' || best.kind === 'album') && !best.songs.length) return null;
  return best;
}

// Act on it. Kept apart from voiceResolve so that what plays and what was
// understood can be checked separately.
/**
 * Taking over music that was already playing when this page started.
 *
 * Two ways that happens. A spoken request is played by the media browser
 * service with the app closed, and opening the app afterwards should show
 * that song rather than an empty screen. And the Android player deliberately
 * outlives the WebView, so a reclaimed or crashed page comes back to music
 * still going -- which until now left the app looking stopped while sound
 * came out of it.
 *
 * One shot. It is consumed the first time the song it refers to is reached,
 * so an ordinary play of that same song later loads and restarts it as it
 * should. Anything else would make a song unrepeatable.
 */
var _adoptUri = '';

function _adoptPlaying(song) {
  if (!_adoptUri || !song) return false;
  var mine = song.contentUri || song.url || '';
  if (mine !== _adoptUri) return false;
  _adoptUri = '';          // once, for this song only
  return true;
}

function _checkAlreadyPlaying() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative ||
      !NativeBridge.isNative() || !NativeBridge.getEngagedUri) return;
  NativeBridge.getEngagedUri().then(function(uri) {
    // Only when this page is not already playing something of its own:
    // adopting over a song the person started here would be wrong.
    if (uri && !currentSong) _adoptUri = uri;
  }).catch(function() {});
}

function voicePlay(raw) {
  var hit = voiceResolve(raw, songs);

  if (!hit) {
    showToast('Could not find "' + String(raw || '').trim() + '" in your library', 4000);
    return null;
  }

  if (hit.kind === 'shuffle') {
    if (!songs.length) { showToast('No music in your library yet', 3000); return null; }
    var pool = songs.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var k = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[k]; pool[k] = t;
    }
    isShuffled = true;
    playSong(pool[0], pool);
    showToast('Shuffling your library', 2500);
    return hit;
  }

  if (hit.kind === 'song') {
    playSong(hit.song, songs);
    showToast('▶ ' + hit.song.title, 2500);
    return hit;
  }

  // An artist or an album: play it from the top, in its own order.
  playSong(hit.songs[0], hit.songs);
  showToast('▶ ' + hit.name + ' — ' + hit.songs.length +
            (hit.songs.length === 1 ? ' song' : ' songs'), 2500);
  return hit;
}

// The native side parks the words and tells the page to come and get them,
// rather than pushing them in. A cold start has no page to push to — the
// activity is up long before the library has loaded — so the page asks when
// it is ready, and asking is what clears it. One request, played once.
function checkPendingVoiceSearch() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative() ||
      !NativeBridge.getPendingVoiceSearch) return;
  NativeBridge.getPendingVoiceSearch().then(function(res) {
    if (res && res.query) voicePlay(res.query);
  }).catch(function() {});
}

document.addEventListener('mymusicVoiceSearch', function() { checkPendingVoiceSearch(); });

// ─── Ringtone trimmer ───
//
// A ringtone is a few seconds of a song, and which few seconds matters more
// than which song. Pointing Android at a four-minute file and hoping it opens
// on the right bar is not choosing a ringtone.
//
// The clip is cut here rather than natively because the whole file is already
// reachable from the page — playback goes through Capacitor's file bridge, so
// fetch() and decodeAudioData() give real samples, and the same samples draw
// the waveform you are dragging over. The native side only has to write bytes.
//
// It writes a NEW file rather than flagging the song. setAsRingtone below
// explains why flagging the song is a trap: the library scan excludes
// ringtone-flagged files, so the song would disappear from My Music. A clip is
// not the song, so it can carry the flag safely and show up in Android's own
// picker under its own name.

var RT_MAX_CLIP_S = 40;      // Android stops being reasonable past about this
var RT_DEFAULT_CLIP_S = 30;

var _rtBuffer = null;        // decoded source, kept while the sheet is open
var _rtPreview = null;       // the preview's audio context
var _rtPreviewSrc = null;

function rtFormatTime(s) {
  s = Math.max(0, s);
  var m = Math.floor(s / 60);
  var r = s - m * 60;
  return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
}

// Peaks for the drawing, one pair per pixel column. Reading every sample of a
// five-minute track for a 320px picture is thousands of times more work than
// the picture can show.
function rtPeaks(buffer, columns) {
  var ch = buffer.getChannelData(0);
  var per = Math.max(1, Math.floor(ch.length / columns));
  var out = [];
  for (var c = 0; c < columns; c++) {
    var start = c * per;
    var end = Math.min(ch.length, start + per);
    var peak = 0;
    // Stepping rather than reading every sample: at this zoom the difference
    // is invisible and the saving is the difference between instant and not.
    var step = Math.max(1, Math.floor((end - start) / 400));
    for (var i = start; i < end; i += step) {
      var v = ch[i] < 0 ? -ch[i] : ch[i];
      if (v > peak) peak = v;
    }
    out.push(peak);
  }
  return out;
}

function rtDrawWave(canvas, peaks, startFrac, endFrac) {
  var ctx = canvas.getContext('2d');
  var w = canvas.width, h = canvas.height;
  var mid = h / 2;
  ctx.clearRect(0, 0, w, h);
  var colW = w / peaks.length;
  for (var i = 0; i < peaks.length; i++) {
    var frac = i / peaks.length;
    var inside = frac >= startFrac && frac <= endFrac;
    ctx.fillStyle = inside ? '#00a89e' : 'rgba(136,144,160,0.38)';
    var barH = Math.max(1.5, peaks[i] * (h * 0.88));
    ctx.fillRect(i * colW, mid - barH / 2, Math.max(1, colW - 0.5), barH);
  }
}

// 16-bit PCM in a RIFF wrapper. Every Android build can play one, which an
// encoder's output is not guaranteed to be, and it needs no encoder at all.
function rtEncodeWav(buffer, fromSec, toSec) {
  var rate = buffer.sampleRate;
  var chans = Math.min(2, buffer.numberOfChannels);
  var first = Math.floor(fromSec * rate);
  var last = Math.min(buffer.length, Math.floor(toSec * rate));
  var frames = Math.max(0, last - first);
  var bytes = frames * chans * 2;

  var out = new ArrayBuffer(44 + bytes);
  var view = new DataView(out);
  var str = function(off, s) {
    for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');  view.setUint32(4, 36 + bytes, true);
  str(8, 'WAVE');  str(12, 'fmt ');
  view.setUint32(16, 16, true);          // PCM header length
  view.setUint16(20, 1, true);           // PCM, uncompressed
  view.setUint16(22, chans, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * chans * 2, true);
  view.setUint16(32, chans * 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, bytes, true);

  var data = [];
  for (var c = 0; c < chans; c++) data.push(buffer.getChannelData(c));
  var off = 44;
  // A hard cut at either end clicks. Twenty milliseconds is under the ear's
  // notice and long enough to stop it.
  var ramp = Math.min(Math.floor(rate * 0.02), Math.floor(frames / 2));
  for (var f = 0; f < frames; f++) {
    var gain = 1;
    if (ramp > 0) {
      if (f < ramp) gain = f / ramp;
      else if (f >= frames - ramp) gain = (frames - 1 - f) / ramp;
    }
    for (var cc = 0; cc < chans; cc++) {
      var sample = data[cc][first + f] * gain;
      if (sample > 1) sample = 1; else if (sample < -1) sample = -1;
      view.setInt16(off, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
      off += 2;
    }
  }
  return out;
}

function rtToBase64(arrayBuffer) {
  var b = new Uint8Array(arrayBuffer);
  var chunk = 0x8000;      // building one giant string argument blows the stack
  var parts = [];
  for (var i = 0; i < b.length; i += chunk) {
    parts.push(String.fromCharCode.apply(null, b.subarray(i, i + chunk)));
  }
  return btoa(parts.join(''));
}

function rtStopPreview() {
  if (_rtPreviewSrc) { try { _rtPreviewSrc.stop(); } catch (e) {} _rtPreviewSrc = null; }
}

function openRingtoneTrimmer(song, kind) {
  var what = RINGTONE_KINDS[kind] || kind;
  if (!song || !song.url) { setSongAs(song, kind); return; }

  var overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:420;';
  var card = document.createElement('div');
  card.className = 'rt-card';
  card.innerHTML =
      '<div class="rt-title">Trim your ' + escHtml(what) + '</div>'
    + '<div class="rt-song">' + escHtml(song.title || 'This song') + '</div>'
    // The in-use pill. Always here, in both states, and it is the switch as
    // well as the sign — on to turn it off, off to turn it on. A button that
    // only appears once something is true reads as a button that is broken,
    // which is exactly how the old conditional "Remove" button read.
    + '<button class="rt-pill" id="rtPill" type="button"></button>'
    + '<div class="rt-stage" id="rtStage">'
    +   '<div class="rt-loading" id="rtLoading">Reading the song…</div>'
    +   '<canvas id="rtWave" class="rt-wave hidden"></canvas>'
    +   '<div class="rt-handle hidden" id="rtH1" data-h="1"></div>'
    +   '<div class="rt-handle hidden" id="rtH2" data-h="2"></div>'
    + '</div>'
    + '<div class="rt-times"><span id="rtFrom">0:00.0</span>'
    +   '<span id="rtLen" class="rt-len"></span>'
    +   '<span id="rtTo">0:00.0</span></div>'
    + '<div class="rt-actions">'
    +   '<button class="rt-btn" id="rtPreview" disabled>&#9654; Preview</button>'
    +   '<button class="rt-btn" id="rtWhole" disabled>Whole song</button>'
    + '</div>'
    + '<div class="rt-actions rt-actions-main">'
    +   '<button class="rt-btn rt-cancel" id="rtCancel">Cancel</button>'
    +   '<button class="rt-btn rt-ok" id="rtSave" disabled>Set as ' + escHtml(what) + '</button>'
    + '</div>';
  document.body.appendChild(overlay);
  document.body.appendChild(card);

  var closed = false;
  function close() {
    if (closed) return;
    closed = true;
    rtStopPreview();
    _rtBuffer = null;
    overlay.remove();
    card.remove();
  }
  overlay.onclick = close;
  card.querySelector('#rtCancel').onclick = close;

  // ── The pill ──
  var pill = card.querySelector('#rtPill');
  var pillBusy = false;

  function renderPill() {
    var on = songIsRingtone(song, kind);
    pill.classList.toggle('on', on);
    if (pillBusy) {
      pill.textContent = 'Working…';
      pill.disabled = true;
      return;
    }
    // Short enough to stay on one line on a small screen at a large system
    // font. Naming the kind here as well cost three lines on a 300px-wide
    // phone, and the card's own title already says which of the three this
    // is, so the pill does not repeat it.
    pill.innerHTML = on
      ? '<span class="rt-pill-mark">✓</span><span class="rt-pill-state">In use</span>'
        + '<span class="rt-pill-hint">tap to remove</span>'
      : '<span class="rt-pill-mark">○</span><span class="rt-pill-state">Not in use</span>'
        + '<span class="rt-pill-hint">' + (_rtBuffer ? 'tap to set' : 'reading the song…') + '</span>';
    // Turning it off never needs the audio; turning it on does.
    pill.disabled = !on && !_rtBuffer;
  }
  renderPill();

  pill.onclick = function() {
    if (pillBusy) return;
    if (songIsRingtone(song, kind)) {
      // Put back what was there before this song took the place, which is what
      // "remove" means to the person asking. Where there is nothing to put
      // back, resetRingtoneKind hands over to Android's picker rather than
      // guessing at a default.
      pillBusy = true; renderPill();
      var done = resetRingtoneKind(kind);
      var after = function() { pillBusy = false; if (!closed) renderPill(); };
      if (done && done.then) done.then(after, after); else after();
    } else {
      doSet();
    }
  };

  var from = 0, to = RT_DEFAULT_CLIP_S, dur = 0, peaks = null;
  var canvas = card.querySelector('#rtWave');
  var h1 = card.querySelector('#rtH1'), h2 = card.querySelector('#rtH2');
  var elFrom = card.querySelector('#rtFrom'), elTo = card.querySelector('#rtTo');
  var elLen = card.querySelector('#rtLen');

  function redraw() {
    if (!peaks || !dur) return;
    rtDrawWave(canvas, peaks, from / dur, to / dur);
    h1.style.left = (from / dur * 100) + '%';
    h2.style.left = (to / dur * 100) + '%';
    elFrom.textContent = rtFormatTime(from);
    elTo.textContent = rtFormatTime(to);
    elLen.textContent = (to - from).toFixed(1) + 's';
  }

  function setEdge(which, seconds) {
    if (which === 1) {
      from = Math.max(0, Math.min(seconds, dur - 1));
      if (to <= from + 1) to = Math.min(dur, from + 1);
      // Dragging the start past the length limit takes the end with it rather
      // than refusing to move, which reads as the handle being stuck.
      if (to - from > RT_MAX_CLIP_S) to = from + RT_MAX_CLIP_S;
    } else {
      to = Math.min(dur, Math.max(seconds, from + 1));
      if (to - from > RT_MAX_CLIP_S) from = Math.max(0, to - RT_MAX_CLIP_S);
    }
    redraw();
  }

  function dragger(handle, which) {
    var move = function(clientX) {
      var r = canvas.getBoundingClientRect();
      var frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      setEdge(which, frac * dur);
    };
    handle.addEventListener('touchmove', function(e) {
      e.preventDefault(); move(e.touches[0].clientX);
    }, { passive: false });
    handle.addEventListener('mousedown', function() {
      var mm = function(e) { move(e.clientX); };
      var mu = function() {
        document.removeEventListener('mousemove', mm);
        document.removeEventListener('mouseup', mu);
      };
      document.addEventListener('mousemove', mm);
      document.addEventListener('mouseup', mu);
    });
  }

  card.querySelector('#rtPreview').onclick = function() {
    if (!_rtBuffer) return;
    rtStopPreview();
    try {
      if (!_rtPreview) _rtPreview = new (window.AudioContext || window.webkitAudioContext)();
      if (_rtPreview.state === 'suspended') _rtPreview.resume();
      var src = _rtPreview.createBufferSource();
      src.buffer = _rtBuffer;
      src.connect(_rtPreview.destination);
      src.start(0, from, to - from);
      _rtPreviewSrc = src;
    } catch (e) {
      showToast('Could not play the preview', 2500);
    }
  };

  card.querySelector('#rtWhole').onclick = function() {
    close();
    setSongAs(song, kind);   // the old instant path, whole file, no new file
  };

  // Setting no longer closes the dialog. The pill above flips to "in use"
  // where you are already looking, which is the whole point: the old flow set
  // it, shut, and left you to go back in and hunt for a mark that had to
  // survive a native round trip to exist at all.
  function doSet() {
    if (!_rtBuffer || pillBusy) return;
    var btn = card.querySelector('#rtSave');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    pillBusy = true; renderPill();
    rtStopPreview();

    function settle() {
      pillBusy = false;
      if (closed) return;
      btn.disabled = false;
      btn.textContent = 'Set as ' + what;
      renderPill();
    }

    var wav;
    try {
      wav = rtEncodeWav(_rtBuffer, from, to);
    } catch (e) {
      settle();
      showToast('Could not cut that clip', 3000);
      return;
    }
    var name = (song.title || 'Clip').replace(/[^\w \-]+/g, '').slice(0, 40) || 'Clip';
    var secs = (to - from).toFixed(0);
    NativeBridge.saveRingtoneClip(rtToBase64(wav), name, kind,
                                  song.contentUri || '').then(function(res) {
      if (res && res.needsPermission) {
        settle();
        showToast('Android needs permission first — use "Use as ' + what + '" once to grant it', 6000);
        return;
      }
      // The plugin now reads the setting back before answering. A false here
      // means Android declined the change without raising an error, and
      // saying "done" to that is how a feature looks broken rather than
      // refused.
      if (res && res.verified === false) {
        settle();
        showToast('Android would not take that clip as your ' + what
          + ' — try "Whole song", or set it from Android’s own settings', 6500);
        return;
      }
      noteRingtoneLocally(song, kind);
      settle();
      showToast('✓ ' + secs + 's of ' + (song.title || 'that song')
        + ' is now your ' + what, 4000);
    }).catch(function(err) {
      settle();
      showToast('Could not set the ' + what + ': '
        + (err && err.message ? err.message : String(err)), 5000);
    });
  }

  card.querySelector('#rtSave').onclick = doSet;

  // Read the file and decode it. Everything above is waiting on this.
  fetch(song.url).then(function(r) { return r.arrayBuffer(); }).then(function(buf) {
    var ctx = new (window.AudioContext || window.webkitAudioContext)();
    return new Promise(function(resolve, reject) {
      // The callback form, because the promise form is the newer of the two
      // and this runs in whatever WebView the phone shipped with.
      ctx.decodeAudioData(buf, resolve, reject);
    });
  }).then(function(decoded) {
    if (closed) return;
    _rtBuffer = decoded;
    dur = decoded.duration;
    to = Math.min(dur, RT_DEFAULT_CLIP_S);
    card.querySelector('#rtLoading').remove();
    canvas.classList.remove('hidden');
    h1.classList.remove('hidden');
    h2.classList.remove('hidden');
    var stage = card.querySelector('#rtStage');
    canvas.width = Math.max(160, Math.round(stage.clientWidth * 2));   // crisp on a phone
    canvas.height = 200;
    peaks = rtPeaks(decoded, Math.min(320, Math.round(stage.clientWidth)));
    dragger(h1, 1);
    dragger(h2, 2);
    ['rtPreview', 'rtWhole', 'rtSave'].forEach(function(id) {
      card.querySelector('#' + id).disabled = false;
    });
    renderPill();   // "reading the song…" becomes "tap to use this cut"
    redraw();
  }).catch(function() {
    if (closed) return;
    // Decoding can fail on a codec the WebView will not take. Falling back to
    // the whole file is worse than trimming and far better than nothing.
    close();
    showToast('Could not read that file to trim it — setting the whole song', 4000);
    setSongAs(song, kind);
  });
}

function setSongAs(song, kind) {
  var what = RINGTONE_KINDS[kind] || kind;
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative() || !NativeBridge.setAsRingtone) {
    showToast('Only available in the Android app', 3000);
    return;
  }
  if (!song || !song.contentUri) {
    showToast('That song has no file Android can use', 3000);
    return;
  }
  NativeBridge.setAsRingtone(song.contentUri, kind).then(function(res) {
    if (res && res.needsPermission) {
      var ok = confirm(
        'To set a ' + what + ', Android needs to let My Music change system settings.\n\n' +
        'Open that screen now? Turn on "Allow modifying system settings" and come back — ' +
        'it will finish by itself.'
      );
      if (ok) {
        // Finish the job on the way back rather than making them find the menu
        // again. A second press that looks exactly like the first is how
        // somebody decides the feature is broken and stops using it.
        _pendingRingtone = { song: song, kind: kind };
        NativeBridge.openWriteSettingsScreen();
      }
      return;
    }
    if (res && res.verified === false) {
      showToast('Android would not take that song as your ' + what
        + ' — set it from Android’s own settings', 6000);
      return;
    }
    noteRingtoneLocally(song, kind);
    showToast('✓ ' + song.title + ' is now your ' + what);
  }).catch(function(err) {
    showToast('Could not set the ' + what + ': ' + (err && err.message ? err.message : String(err)), 5000);
  });
}

// ─── Putting a ringtone back ───
//
// Setting one is a single tap and sits next to the trimmer's save button, so
// it gets done by accident. Until now there was no way back out of the app:
// Android has no public "what did this phone ship with" to reset to, so the
// app remembers what was there before it first changed each kind and offers
// that. Where there is nothing remembered, Android's own picker is the honest
// answer — it has the phone's ringtones, its default, and Silent.
function resetRingtoneKind(kind) {
  if (!_ringtoneGuard(kind) || !NativeBridge.resetRingtone) return null;
  var what = RINGTONE_KINDS[kind] || kind;
  // Returned so a caller holding something on screen — the trimmer's pill —
  // can wait for the answer before redrawing itself.
  return NativeBridge.resetRingtone(kind).then(function(res) {
    if (res && res.needsPermission) { _ringtonePermissionToast(); return; }
    if (res && res.restored) {
      clearRingtoneLocally(kind);
      showToast(res.silent
        ? '\u2713 Your ' + what + ' is silent again, as it was'
        : '\u2713 Your ' + what + ' is back to what it was before', 4000);
      return;
    }
    // Nothing remembered — either My Music never changed this one, or it has
    // already been put back once. Hand over to Android rather than pretending.
    showToast('Nothing of ours to undo \u2014 pick one instead', 2500);
    pickRingtoneKind(kind);
  }).catch(function(err) {
    showToast('Could not change the ' + what + ': ' + (err && err.message ? err.message : String(err)), 5000);
  });
}

function openRingtoneKindSheet(kind) {
  var what = RINGTONE_KINDS[kind] || kind;
  openBottomSheet(what.charAt(0).toUpperCase() + what.slice(1), [
    { icon: '&#8634;', label: 'Put back what I had before',
      action: function() { resetRingtoneKind(kind); } },
    { icon: '&#128241;', label: 'Choose one on this phone',
      action: function() { pickRingtoneKind(kind); } },
    { icon: '&#128263;', label: 'Silent \u2014 no ' + what,
      action: function() { silenceRingtoneKind(kind); } }
  ]);
}

// The song behind a sound, by its content URI, for the sheet's subtitles.
function _ringtoneSongName(kind) {
  var uri = _ringtoneStatus[kind];
  if (!uri) return '';
  var want = _rtUriKey(uri);
  for (var i = 0; i < songs.length; i++) {
    if (songs[i].contentUri === uri || _rtUriKey(songs[i].contentUri) === want) {
      return songs[i].title || songs[i].name || '';
    }
  }
  return 'a song from My Music';
}

function openRingtoneResetSheet() {
  refreshRingtoneStatus();
  var rows = ['ringtone', 'notification', 'alarm'].map(function(kind) {
    var name = _ringtoneSongName(kind);
    return {
      icon: name ? '&#10003;'
                 : (kind === 'ringtone' ? '&#128241;' : kind === 'notification' ? '&#128276;' : '&#9200;'),
      label: (kind === 'ringtone' ? 'Ringtone'
            : kind === 'notification' ? 'Notification sound' : 'Alarm sound')
            + (name ? ' — ' + name : ''),
      badge: name ? '✓ in use' : '',
      action: function() { openRingtoneKindSheet(kind); }
    };
  });
  // Last resort when the mark still looks wrong on some phone: the two values
  // being compared, in plain sight, rather than another round of guessing at
  // what a device did with a URI.
  rows.push('divider');
  rows.push({ icon: '&#8505;', label: 'What Android says is set',
              action: showRingtoneDetails });
  openBottomSheet('Ringtone & alerts', rows);
}

function showRingtoneDetails() {
  var lines = ['ringtone', 'notification', 'alarm'].map(function(kind) {
    var d = _ringtoneDebug[kind] || {};
    return (RINGTONE_KINDS[kind] || kind).toUpperCase() + '\n'
      + '  My Music set: ' + (d.set || '(nothing)') + '\n'
      + '  Android has:  ' + (d.now || '(nothing / silent)') + '\n'
      + '  Reading:      ' + (d.state || 'not asked yet') + '\n'
      + '  Song shown:   ' + (_ringtoneSongName(kind) || '(none)');
  });
  alert('Ringtone & alerts\n\n' + lines.join('\n\n')
    + '\n\n"ours" means My Music set it and it is still in place.');
}

// Shared by all three: nothing here is worth saying twice.
function _ringtoneGuard(kind) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) {
    showToast('Only available in the Android app', 3000);
    return false;
  }
  return true;
}

function _ringtonePermissionToast() {
  showToast('Turn on "Allow modifying system settings" for My Music first', 5000);
}

function pickRingtoneKind(kind) {
  if (!_ringtoneGuard(kind) || !NativeBridge.pickRingtone) return;
  var what = RINGTONE_KINDS[kind] || kind;
  NativeBridge.pickRingtone(kind).then(function(r) {
    if (r && r.needsPermission) { _ringtonePermissionToast(); return; }
    if (r && r.picked) {
      clearRingtoneLocally(kind);
      showToast(r.silent ? '\u2713 Your ' + what + ' is now silent'
                         : '\u2713 Your ' + what + ' is set', 3000);
    }
  }).catch(function(err) {
    showToast('Could not open the picker: ' + (err && err.message ? err.message : String(err)), 4000);
  });
}

function silenceRingtoneKind(kind) {
  if (!_ringtoneGuard(kind) || !NativeBridge.setRingtoneSilent) {
    showToast('Update the app to use this', 3000);
    return;
  }
  var what = RINGTONE_KINDS[kind] || kind;
  NativeBridge.setRingtoneSilent(kind).then(function(r) {
    if (r && r.needsPermission) { _ringtonePermissionToast(); return; }
    clearRingtoneLocally(kind);
    showToast('\u2713 No ' + what + ' \u2014 silent', 3500);
  }).catch(function(err) {
    showToast('Could not silence the ' + what + ': ' + (err && err.message ? err.message : String(err)), 4000);
  });
}

// Called when the app comes back to the front. One attempt only — if the switch
// is still off, say so rather than asking again, which would be a loop.
function retryPendingRingtone() {
  if (!_pendingRingtone) return;
  var p = _pendingRingtone;
  _pendingRingtone = null;
  var what = RINGTONE_KINDS[p.kind] || p.kind;
  // Android takes a moment to register the switch after that screen closes.
  setTimeout(function() {
    NativeBridge.setAsRingtone(p.song.contentUri, p.kind).then(function(res) {
      if (res && res.needsPermission) {
        showToast('Not set — "Allow modifying system settings" is still off', 5000);
        return;
      }
      noteRingtoneLocally(p.song, p.kind);
      showToast('✓ ' + p.song.title + ' is now your ' + what, 4000);
    }).catch(function() {
      showToast('Could not set the ' + what, 4000);
    });
  }, 700);
}

// Step through the speeds. Lives here rather than in the render so the menu can
// call it without depending on a button being on screen.
function cyclePlaybackSpeed() {
  var idx = SPEEDS.indexOf(playbackRate);
  playbackRate = SPEEDS[(idx + 1) % SPEEDS.length];
  audio.playbackRate = playbackRate;
  pushPlaybackPosition(true);
  showToast('Speed ' + playbackRate + '\u00d7', 1500);
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && duration > 0) {
    try {
      navigator.mediaSession.setPositionState({
        duration: duration, playbackRate: playbackRate, position: currentTime
      });
    } catch(e) {}
  }
}

/**
 * A yes/no question in the app's own clothes, instead of the system's.
 *
 * window.confirm draws a white Android box with a serif-ish system font in the
 * middle of a dark app, which looks like something went wrong rather than
 * something is being asked. This is the same question in the same card the
 * editors use. Resolves true for the confirming button, false for Cancel,
 * backdrop, Escape or the back gesture.
 *
 * It is a promise rather than a return value, because a styled dialog cannot
 * block the way the system one does. Callers await it.
 */
function askConfirm(opts) {
  opts = opts || {};
  return new Promise(function(resolve) {
    var overlay = document.createElement('div');
    overlay.className = 'ac-overlay';
    overlay.innerHTML =
      '<div class="ac-card" role="dialog" aria-modal="true">'
      + '<div class="ac-body">'
      + (opts.title ? '<h3 class="ac-title">' + escHtml(opts.title) + '</h3>' : '')
      + (opts.message ? '<p class="ac-text">' + escHtml(opts.message) + '</p>' : '')
      + '</div>'
      + '<div class="ac-actions">'
      + '<button type="button" class="ac-btn ac-cancel">'
      + escHtml(opts.cancelLabel || 'Cancel') + '</button>'
      + '<button type="button" class="ac-btn ac-ok' + (opts.danger ? ' ac-danger' : '') + '">'
      + escHtml(opts.okLabel || 'OK') + '</button>'
      + '</div></div>';

    var done = false;
    function finish(answer) {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.add('ac-closing');
      // Let it fade rather than vanish, but never leave it behind if the
      // animation does not run at all.
      setTimeout(function() {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }, 160);
      resolve(answer);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    }

    overlay.querySelector('.ac-cancel').onclick = function() { finish(false); };
    overlay.querySelector('.ac-ok').onclick = function() { finish(true); };
    overlay.onclick = function(e) { if (e.target === overlay) finish(false); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    // Nothing is focused on purpose. Focusing the safe button put a ring
    // around it on a touch screen, which reads as that button being selected
    // and about to happen. Escape and the back gesture already cover the
    // keyboard case, and a phone has no stray Enter to guard against.
  });
}

function openBottomSheet(headerHTML, items) {
  document.getElementById('bsHeader').innerHTML = headerHTML;
  var itemsEl = document.getElementById('bsItems');
  itemsEl.innerHTML = '';
  items.forEach(function(item) {
    if (item === 'divider') {
      var d = document.createElement('div');
      d.className = 'bs-divider';
      itemsEl.appendChild(d);
      return;
    }
    var row = document.createElement('div');
    row.className = 'bs-item';
    // An optional pill on the right of the row, for state the label should
    // not have to carry in words — "in use", and anything like it later.
    row.innerHTML = '<span class="bs-icon">' + item.icon + '</span><span class="bs-label">'
      + escHtml(item.label) + '</span>'
      + (item.badge ? '<span class="bs-badge">' + escHtml(item.badge) + '</span>' : '');
    if (item.badge) row.classList.add('has-badge');
    row.onclick = function() { closeBottomSheet(); item.action(); };
    itemsEl.appendChild(row);
  });
  // Init lazy art inside header if any
  initLazyArt(document.getElementById('bsHeader'));
  document.getElementById('bottomSheet').classList.remove('hidden');
  document.getElementById('bsOverlay').classList.remove('hidden');
}

function playNext(songList) {
  if (!songList || !songList.length) return;
  if (!currentSong || !queue.length) { playSong(songList[0], songList); return; }
  var idx = _queueIndexOf(currentSong);
  if (idx === -1) { queue = queue.concat(songList); }
  else { queue.splice.apply(queue, [idx + 1, 0].concat(songList)); }
  showToast('Playing next: ' + songList.length + ' song' + (songList.length !== 1 ? 's' : ''));
}

function addToQueue(songList) {
  if (!songList || !songList.length) return;
  if (!currentSong || !queue.length) { playSong(songList[0], songList); return; }
  queue = queue.concat(songList);
  showToast('Added ' + songList.length + ' song' + (songList.length !== 1 ? 's' : '') + ' to queue');
}

function showArtistMenu(artistName) {
  var artistAlbums = getArtistAlbums(artistName);
  var artistSongs  = getArtistSongs(artistName);

  // Build mini collage header
  var count = Math.max(artistAlbums.length, 1);
  var cells = [];
  for (var i = 0; i < 4; i++) {
    var album = artistAlbums[i % count];
    var uri = album ? (album.albumArtUri || '') : '';
    var g = getGrad(album ? album.name : artistName);
    var init = (album ? album.name : artistName).split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase();
    cells.push('<div class="bs-collage-cell">'
      + '<div style="width:100%;height:100%;background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:12px;font-weight:700;color:rgba(255,255,255,0.8);">' + escHtml(init) + '</div>'
      + (uri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(uri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '')
      + '</div>');
  }
  var headerHTML = '<div class="bs-collage">' + cells.join('') + '</div>'
    + '<div class="bs-info">'
    + '<div class="bs-name">' + escHtml(artistName) + '</div>'
    + '<div class="bs-meta">' + artistAlbums.length + ' ' + (artistAlbums.length === 1 ? 'Album' : 'Albums') + ' &bull; ' + artistSongs.length + ' Songs</div>'
    + '</div>';

  // Offered here as well as on the main list. Standing on the Unknown Artist
  // page is exactly when somebody wants this, and the header dots open this
  // menu rather than the main one, so leaving it off meant looking for it in
  // the one place it was not.
  var untagged = isUnknownArtistName(artistName) ? albumsMissingArtist().length : 0;
  var extras = [];
  if (untagged > 0) {
    // Both of these belong here, not only on the main list. Standing on the
    // Unknown Artist page is when somebody wants them, and clearing out the
    // dead files first is what makes the lookup worth running.
    extras.push({ icon: '&#129529;', label: 'Find dead files',
      action: function() { runDeadFileSweep(); } });
    extras.push({ icon: '&#10024;', label: 'Look up ' + untagged + ' untagged album' + (untagged === 1 ? '' : 's'),
      action: function() { runBulkArtistFill(); } });
    extras.push('divider');
  }

  openBottomSheet(headerHTML, extras.concat([
    { icon: '&#9654;',  label: 'Play',              action: function() { if (artistSongs.length) playInOrder(artistSongs); } },
    { icon: '&#8631;',  label: 'Play next',          action: function() { playNext(artistSongs); } },
    { icon: '&#8644;',  label: 'Add to queue',       action: function() { addToQueue(artistSongs); } },
    { icon: '&#8645;',  label: 'Shuffle',            action: function() {
        if (!artistSongs.length) return;
        isShuffled = true;
        var sh = shuffleList(artistSongs);
        playSong(sh[0], sh);
    }},
    'divider',
    { icon: '&#9998;',  label: 'Tag editor',          action: function() { selectedArtist = artistName; render(); showToast('Tap ⋮ on any song to edit its tags'); } },
    { icon: '&#128257;', label: 'Share all songs',    action: function() { shareSongs(artistSongs, artistName); } },
    { icon: '&#128465;', label: 'Delete all songs',   action: function() { deleteSongsFromDevice(artistSongs); } },
  ]));
}

function showAlbumMenu(album) {
  var albumSongs = getAlbumSongs(album.name, album.artist);
  var first = albumSongs[0] || {};
  var uri = first.albumArtUri || '';
  var g = getGrad(album.name);
  var init = album.name.split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase();
  var headerHTML = '<div class="bs-art-single">'
    + '<div style="width:100%;height:100%;position:absolute;top:0;left:0;background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:16px;font-weight:700;color:#fff;">' + escHtml(init) + '</div>'
    + (uri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(uri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '')
    + '</div>'
    + '<div class="bs-info">'
    + '<div class="bs-name">' + escHtml(album.name) + '</div>'
    + '<div class="bs-meta">' + escHtml(album.artist) + ' &bull; ' + albumSongs.length + ' Songs</div>'
    + '</div>';
  openBottomSheet(headerHTML, [
    { icon: '&#9654;', label: 'Play',         action: function() { if (albumSongs.length) playInOrder(albumSongs); } },
    { icon: '&#8631;', label: 'Play next',    action: function() { playNext(albumSongs); } },
    { icon: '&#8644;', label: 'Add to queue', action: function() { addToQueue(albumSongs); } },
    { icon: '&#8645;', label: 'Shuffle',      action: function() {
        if (!albumSongs.length) return;
        isShuffled = true;
        var sh = shuffleList(albumSongs);
        playSong(sh[0], sh);
    }},
    'divider',
    { icon: '&#9998;',   label: 'Tag editor',       action: function() { openEditModal(album.name, album.artist); } },
    { icon: '&#9835;',   label: 'Go to artist',     action: function() {
        selectedAlbum = null;
        selectedArtist = artistPageNameFor(album.name, album.artist);
        _exitSearchTo('artists');
        render();
      } },
    { icon: '&#128257;', label: 'Share album',    action: function() { shareSongs(albumSongs, album.name); } },
    { icon: '&#9638;',   label: 'Share QR code', action: function() { showShareQrModal(albumSongs, album.name); } },
    { icon: '&#128465;', label: 'Delete all songs',  action: function() { deleteSongsFromDevice(albumSongs); } },
  ]);
}

function showAddToPlaylistSheet(song) {
  var items = playlists.map(function(pl) {
    return {
      icon: '&#9835;',
      label: pl.name + ' (' + pl.songIds.length + ')',
      action: function() {
        var key = song.contentUri || song.fn;
        if (key && pl.songIds.indexOf(key) === -1) { pl.songIds.push(key); savePlaylists(); }
        showToast('Added to ' + pl.name);
      }
    };
  });
  items.push({
    icon: '&#43;',
    label: 'New playlist…',
    action: function() {
      var name = prompt('Playlist name:');
      if (!name || !name.trim()) return;
      var pl = { id: 'pl_' + Date.now(), name: name.trim(),
                 songIds: [song.contentUri || song.fn] };
      playlists.push(pl);
      savePlaylists();
      showToast('Added to ' + pl.name);
    }
  });
  openBottomSheet('<div class="bs-info"><div class="bs-name">Add to playlist</div><div class="bs-meta">' + escHtml(song.title) + '</div></div>', items);
}

function showSongMenu(songId, songList, songKey) {
  var song = songFromRow(songId, songKey);
  if (!song) { showToast('That song is no longer in the library', 2500); return; }
  var uri = song.albumArtUri || '';
  var g = getGrad(song.album || song.title);
  var init = (song.album || song.title).split(' ').map(function(w){return w[0]||'';}).join('').substring(0,2).toUpperCase();
  var headerHTML = '<div class="bs-art-single">'
    + '<div style="width:100%;height:100%;position:absolute;top:0;left:0;background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:14px;font-weight:700;color:#fff;">' + escHtml(init) + '</div>'
    + (uri ? '<div class="art-lazy" data-lazy-uri="' + escHtml(uri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>' : '')
    + (song.art ? '<img src="' + escHtml(song.art) + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;" onerror="this.style.display=\'none\'">' : '')
    + '</div>'
    + '<div class="bs-info">'
    + '<div class="bs-name">' + escHtml(song.title) + (song.feat ? '<span style="font-size:12px;color:var(--text-dim);"> ft. ' + escHtml(song.feat) + '</span>' : '') + '</div>'
    + '<div class="bs-meta">' + escHtml(song.artist) + ' &bull; ' + escHtml(song.album) + '</div>'
    + '</div>';
  var isFav = song.fav;
  openBottomSheet(headerHTML, [
    { icon: '&#9654;', label: 'Play',              action: function() { if (song.url) playSong(song, songList || queue); else showToast('Re-import folder to play'); } },
    { icon: '&#8631;', label: 'Play next',         action: function() { playNext([song]); } },
    { icon: '&#8644;', label: 'Add to queue',      action: function() { addToQueue([song]); } },
    { icon: isFav ? '&#10084;' : '&#9825;', label: isFav ? 'Remove from favorites' : 'Add to favorites',
      action: function() { song.fav = !song.fav; _countsCache = null; saveLibraryLater(); showToast(song.fav ? 'Added to favorites' : 'Removed from favorites'); } },
    { icon: '&#9835;', label: 'Add to playlist',   action: function() { showAddToPlaylistSheet(song); } },
    'divider',
    { icon: '&#9998;', label: 'Tag editor',        action: function() { openSongEditModal(song.id, song.contentUri || song.fn); } },
    { icon: '&#10068;', label: 'Why won’t this play?', action: function() {
        showToast('Checking the file…', 2000);
        explainUnplayable(song).then(function(msg) {
          showToast(msg || 'Nothing wrong with the file that I can see.', 8000);
        });
      } },
    { icon: '&#9835;', label: 'Go to album',       action: function() {
        selectedArtist = null;
        selectedAlbum = { name: song.album, artist: getBestAlbumArtistKey(song.album, song) };
        _exitSearchTo('albums');
        render();
      } },
    { icon: '&#9834;', label: 'Go to artist',      action: function() {
        selectedAlbum = null;
        selectedArtist = song.artist;
        _exitSearchTo('artists');
        render();
      } },
    'divider',
    { icon: '&#128257;', label: 'Share audio',   action: function() { shareSongs([song], song.title); } },
    { icon: '&#9638;',   label: 'Share QR code', action: function() { showShareQrModal([song]); } },
    { icon: '&#128465;', label: 'Delete from device', action: function() { deleteSongsFromDevice([song]); } },
  ]);
}

document.getElementById('bsOverlay').onclick = closeBottomSheet;

// The ceiling curve. Straight below the knee so that everything under it is
// passed through exactly, then a tanh bend that cannot reach past the ceiling
// however hard it is hit.
function loudCurve() {
  var n = 16384, c = new Float32Array(n), span = LOUD_CEIL - LOUD_KNEE;
  for (var i = 0; i < n; i++) {
    var x = (i / (n - 1)) * 2 - 1;
    var a = Math.abs(x), s = x < 0 ? -1 : 1;
    c[i] = a <= LOUD_KNEE ? x : s * (LOUD_KNEE + span * Math.tanh((a - LOUD_KNEE) / span));
  }
  return c;
}

// Off has to mean off. Both of these nodes sit in the path at all times, so
// switching the boost off has to make them do nothing rather than leave a
// limiter squashing every peak above -4dB with the feature apparently
// disabled — which is what the first version did. A compressor at ratio 1 is
// unity, and a waveshaper with a null curve shapes nothing; measured against
// a bare context, the pair is then bit-for-bit transparent.
function _loudSetChain(on) {
  if (!_loudCap || !_loudShape) return;
  try {
    _loudCap.threshold.value = on ? -4 : 0;
    _loudCap.ratio.value     = on ? 20 : 1;
    _loudShape.curve         = on ? loudCurve() : null;
  } catch (e) {}
}

// Move the lift, smoothly — a step change in gain is an audible click.
function applyLoudness() {
  _nativeSendBoost();
  if (!_audioCtx || !_loudGain) return;
  var db = loudInfo().db;
  var target = loudGainValue(db);
  _loudSetChain(db > 0);
  try {
    _loudGain.gain.cancelScheduledValues(_audioCtx.currentTime);
    _loudGain.gain.setTargetAtTime(target, _audioCtx.currentTime, 0.05);
  } catch (e) {
    _loudGain.gain.value = target;
  }
}

function setLoudness(key) {
  loudLevel = loudInfo(key).key;
  applyLoudness();
  try {
    localStorage.setItem('eqSettings', JSON.stringify({
      gains: eqGains, xfade: crossfadeDur, loud: loudLevel
    }));
  } catch (e) {}
}

// Four levels, all four on screen at once. Tapping through them in a ring to
// reach the one you want means hearing the three you did not, at whatever
// volume they land on, which is a poor way to treat someone's ears.
function openLoudnessSheet() {
  var rows = LOUD_LEVELS.map(function(lvl) {
    var here = lvl.key === loudLevel;
    return {
      icon: here ? '&#10003;' : '&#128266;',
      label: lvl.label + (lvl.db ? ' (+' + lvl.db + ' dB)' : '') + (here ? ' — on now' : ''),
      action: function() {
        if (lvl.key === loudLevel) return;
        setLoudness(lvl.key);
        showToast(lvl.db
          ? 'Volume boost: ' + lvl.label + ' (+' + lvl.db + ' dB)'
          : 'Volume boost off', 2000);
      }
    };
  });
  openBottomSheet('Volume boost', rows);
}

// ─── Sleep timer ───
//
// It fades rather than stopping dead. Someone who is still awake should get a
// warning they can act on, and someone who is asleep should not be woken by
// the silence landing all at once.
var SLEEP_FADE_MS = 8000;
var _sleepAt = 0;          // when to stop, or 0 for not set
var _sleepEndOfTrack = false;
var _sleepTick = null;
var _sleepFading = false;

function sleepRemainingMs() {
  if (!_sleepAt) return 0;
  return Math.max(0, _sleepAt - Date.now());
}

function sleepLabel() {
  if (_sleepEndOfTrack) return 'End of track';
  if (!_sleepAt) return '';
  var mins = Math.ceil(sleepRemainingMs() / 60000);
  return mins <= 1 ? 'under a minute' : mins + ' min';
}

function cancelSleepTimer(quiet) {
  var had = _sleepAt || _sleepEndOfTrack;
  _sleepAt = 0;
  _sleepEndOfTrack = false;
  if (_sleepTick) { clearInterval(_sleepTick); _sleepTick = null; }
  if (_sleepFading) {
    _sleepFading = false;
    try { audio.volume = volume; } catch (e) {}
  }
  if (had && !quiet) showToast('Sleep timer off', 2000);
  return had;
}

function _sleepStop() {
  // Fade the element's own volume, not the graph's gain: that one belongs to
  // the crossfade, and borrowing it would have the two writing over each
  // other at exactly the moment a track is changing.
  _sleepFading = true;
  var from = (typeof volume === 'number') ? volume : 1;
  var t0 = Date.now();
  var step = setInterval(function() {
    if (!_sleepFading) { clearInterval(step); return; }
    var p = Math.min(1, (Date.now() - t0) / SLEEP_FADE_MS);
    try { audio.volume = from * (1 - p); } catch (e) {}
    if (p >= 1) {
      clearInterval(step);
      _sleepFading = false;
      try { if (!audio.paused) togglePlay(); } catch (e) {}
      try { audio.volume = volume; } catch (e) {}   // leave it as it was found
      cancelSleepTimer(true);
      showToast('Sleep timer — stopped', 3000);
    }
  }, 120);
}

function setSleepTimer(minutes) {
  cancelSleepTimer(true);
  if (!minutes) { showToast('Sleep timer off', 2000); return; }
  if (minutes === 'track') {
    _sleepEndOfTrack = true;
    showToast('Sleep timer — stops after this track', 2500);
    return;
  }
  _sleepAt = Date.now() + minutes * 60000;
  // Checked against a deadline rather than counted down, so the phone
  // sleeping, or the clock moving, cannot stretch it.
  _sleepTick = setInterval(function() {
    if (!_sleepAt) { clearInterval(_sleepTick); _sleepTick = null; return; }
    if (Date.now() >= _sleepAt - SLEEP_FADE_MS && !_sleepFading) {
      clearInterval(_sleepTick); _sleepTick = null;
      _sleepStop();
    }
  }, 1000);
  showToast('Sleep timer — ' + minutes + ' min', 2500);
}

// Called when a track ends, before the next one starts.
function sleepCheckTrackEnd() {
  if (!_sleepEndOfTrack) return false;
  _sleepEndOfTrack = false;
  showToast('Sleep timer — stopped', 3000);
  return true;   // caller does not advance
}

function openSleepTimerSheet() {
  var rows = [15, 30, 45, 60].map(function(m) {
    return { icon: '&#9200;', label: m + ' minutes',
      action: function() { setSleepTimer(m); } };
  });
  rows.push({ icon: '&#9835;', label: 'End of this track',
    action: function() { setSleepTimer('track'); } });
  if (_sleepAt || _sleepEndOfTrack) {
    rows.push('divider');
    rows.push({ icon: '&#10005;', label: 'Turn off' + (sleepLabel() ? ' (' + sleepLabel() + ' left)' : ''),
      action: function() { cancelSleepTimer(); } });
  }
  openBottomSheet('Sleep timer', rows);
}

// ─── Playback ───

function initAudioCtx() {
  // createMediaElementSource needs a real media element. With the native
  // engine the sound never passes through here, so building the graph would
  // only throw into the catch below and leave a suspended context behind.
  if (audio && audio.nativeEngine) return;
  if (_audioCtx) {
    if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(function(){});
    return;
  }
  try {
    _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    _gainMain = _audioCtx.createGain();
    _gainPre  = _audioCtx.createGain();
    _gainPre.gain.value = 0;

    _eqNodes = EQ_FREQS.map(function(freq, i) {
      var node = _audioCtx.createBiquadFilter();
      node.type = EQ_TYPES[i];
      node.frequency.value = freq;
      node.gain.value = eqGains[i];
      return node;
    });
    for (var i = 1; i < _eqNodes.length; i++) _eqNodes[i - 1].connect(_eqNodes[i]);

    // Boost, then cap. The order is the whole point: lifting before the
    // limiter means the limiter catches whatever the lift pushed too far, so
    // the boost can be as large as it likes without ever distorting. Lifting
    // after it would just clip.
    _loudGain = _audioCtx.createGain();
    _loudGain.gain.value = loudGainValue(loudInfo().db);
    _loudCap = _audioCtx.createDynamicsCompressor();
    _loudShape = _audioCtx.createWaveShaper();
    // A limiter rather than a compressor: no soft knee, and a ratio steep
    // enough that nothing meaningfully passes it. Fast enough to catch a drum
    // transient, slow enough on the way back not to breathe on sustained
    // notes.
    //
    // It cannot do the job alone. A ratio of 20 is steep but finite and the
    // node has no lookahead, so the first milliseconds of a hit are out
    // before the gain comes down. Measured at +12dB, a bare click left here
    // at 1.531 and a drum pattern at 1.010 — both past full scale, both
    // clipped by the device. Shortening the attack does not help: at half a
    // millisecond the click still measured 1.297. Nothing that reacts to the
    // signal can catch a transient it has not heard yet.
    //
    // So the limiter handles the body of the sound and a waveshaper handles
    // the ceiling, because a curve is instantaneous by nature. The curve is
    // exactly y = x below LOUD_KNEE and bends to LOUD_CEIL above it, so quiet
    // audio passes through untouched (measured: 0.00% added distortion at
    // 0.15 amplitude) while a full-scale click lands at 0.979. An earlier
    // attempt curved the whole range instead of just the top and measured
    // 5-6% distortion with the boost switched off — hence the knee.
    _loudCap.attack.value  = 0.002;
    _loudCap.release.value = 0.12;
    _loudCap.knee.value    = 0;
    _loudShape.oversample  = '4x';
    _loudSetChain(loudInfo().db > 0);

    _eqNodes[_eqNodes.length - 1].connect(_loudGain);
    _loudGain.connect(_loudCap);
    _loudCap.connect(_loudShape);
    _loudShape.connect(_audioCtx.destination);
    _gainMain.connect(_eqNodes[0]);
    _gainPre.connect(_eqNodes[0]);

    _srcMain = _audioCtx.createMediaElementSource(audio);
    _srcMain.connect(_gainMain);
    _srcPre  = _audioCtx.createMediaElementSource(audioPreload);
    _srcPre.connect(_gainPre);
  } catch(e) { _audioCtx = null; }
}

/**
 * Make the audio path able to actually produce sound, and say whether it is
 * safe to crossfade.
 *
 * The <audio> element is routed through the Web Audio graph by
 * createMediaElementSource, so audio.play() advancing currentTime says nothing
 * about whether anything reaches the speakers. That is the "seek bar moves but
 * there is no sound" state. Two things silence the graph and both used to
 * stick until the app was restarted:
 *
 *  - The gain was written in exactly two places, both behind `crossfadeDur > 0`.
 *    Code only ever dropped it to 0; the only thing that raised it was a
 *    scheduled ramp completing. Nothing — play, pause, seek, track change —
 *    ever put it back, so a fade that did not finish left it at 0 for good.
 *
 *  - Android suspends the AudioContext on audio-focus loss without pausing the
 *    element, so `_systemPaused` stayed false and neither resume handler fired.
 *    A suspended context also has a frozen clock, so scheduling a fade against
 *    it pinned the gain at 0 and the ramp never ran.
 *
 * Pass `wantFade` when about to crossfade. A false return means the caller must
 * not schedule one — the gain has already been set to full instead.
 */
function prepareAudioOutput(wantFade) {
  initAudioCtx();
  if (!_audioCtx || !_gainMain) return false;
  if (_audioCtx.state === 'suspended') _audioCtx.resume().catch(function(){});
  // Only a running context has a moving clock. Fading against a frozen one is
  // what left the gain at zero with the track playing on inaudibly.
  if (!wantFade || _audioCtx.state !== 'running') {
    _gainMain.gain.cancelScheduledValues(_audioCtx.currentTime);
    _gainMain.gain.setValueAtTime(1, _audioCtx.currentTime);
    return false;
  }
  return true;
}

function applyEqGains() {
  _nativeSendEq();
  if (!_eqNodes.length) return;
  _eqNodes.forEach(function(node, i) { node.gain.value = eqGains[i]; });
  localStorage.setItem('eqSettings', JSON.stringify({ gains: eqGains, xfade: crossfadeDur, loud: loudLevel }));
}

// Appearance only: paints the filled part of a band's track from the centre out
// to the thumb, so how far it is pushed — and which way — reads at a glance.
// The value itself is the slider's own; nothing here touches it.
function eqPaint(slider, v) {
  var pct = (eqSnap(v) - EQ_MIN) / (EQ_MAX - EQ_MIN) * 100;
  slider.style.setProperty('--eq-a', Math.min(50, pct) + '%');
  slider.style.setProperty('--eq-b', Math.max(50, pct) + '%');
}

function openEqPanel() {
  var overlay = document.createElement('div');
  overlay.id = 'eqOverlay';
  overlay.className = 'eq-overlay';

  var presetKeys = Object.keys(EQ_PRESETS);
  var presetHtml = presetKeys.map(function(name) {
    var isActive = JSON.stringify(EQ_PRESETS[name]) === JSON.stringify(eqGains);
    return '<button class="eq-preset-chip' + (isActive ? ' active' : '') + '" data-preset="' + escHtml(name) + '">' + escHtml(name) + '</button>';
  }).join('');

  var bandHtml = EQ_FREQS.map(function(freq, i) {
    var hz = freq >= 1000 ? (freq / 1000) + 'k' : freq + '';
    return '<div class="eq-band-row">'
      + '<div class="eq-band-head">'
      +   '<span class="eq-band-name">' + escHtml(EQ_NAMES[i]) + '</span>'
      +   '<span class="eq-band-val' + (eqSnap(eqGains[i]) === 0 ? ' is-default' : '')
      +     '" id="eqVal' + i + '">' + escHtml(eqWord(eqGains[i])) + '</span>'
      + '</div>'
      + '<input type="range" class="eq-slider" data-band="' + i + '"'
      +   ' min="' + EQ_MIN + '" max="' + EQ_MAX + '" step="' + EQ_STEP + '" value="' + eqSnap(eqGains[i]) + '"'
      +   ' aria-label="' + escHtml(EQ_NAMES[i]) + ' (' + hz + ' Hz)">'
      + '</div>';
  }).join('');

  overlay.innerHTML = '<div class="eq-panel">'
    + '<div class="eq-header"><span class="eq-title">Equalizer</span>'
    + '<button class="eq-close-btn" id="eqCloseBtn">&#10005;</button></div>'
    + '<div class="eq-presets">' + presetHtml + '</div>'
    + '<div class="eq-bands-v">' + bandHtml + '</div>'
    + '<div class="eq-xfade-row">'
    + '<span class="eq-xfade-label">Crossfade</span>'
    + '<input type="range" id="eqXfadeSlider" min="0" max="8" step="0.5" value="' + crossfadeDur + '" style="flex:1;accent-color:var(--primary);">'
    + '<span id="eqXfadeVal" style="min-width:36px;text-align:right;font-size:13px;">' + (crossfadeDur === 0 ? 'Off' : crossfadeDur + 's') + '</span>'
    + '</div>'
    + '</div>';

  document.body.appendChild(overlay);

  overlay.querySelectorAll('.eq-slider').forEach(function(sl) { eqPaint(sl, sl.value); });

  overlay.querySelectorAll('.eq-slider').forEach(function(slider) {
    slider.oninput = function() {
      var band = parseInt(slider.dataset.band);
      var next = eqSnap(slider.value);
      var moved = next !== eqGains[band];
      eqGains[band] = next;
      eqPaint(slider, next);
      var valEl = document.getElementById('eqVal' + band);
      if (valEl) {
        valEl.textContent = eqWord(next);
        valEl.classList.toggle('is-default', next === 0);
      }
      if (moved) _haptic(12);   // one tick per notch, so the step can be felt
      applyEqGains();
      overlay.querySelectorAll('.eq-preset-chip').forEach(function(c) {
        c.classList.toggle('active', JSON.stringify(EQ_PRESETS[c.dataset.preset]) === JSON.stringify(eqGains));
      });
    };
  });

  overlay.querySelectorAll('.eq-preset-chip').forEach(function(chip) {
    chip.onclick = function() {
      var preset = EQ_PRESETS[chip.dataset.preset];
      if (!preset) return;
      eqGains = preset.slice();
      applyEqGains();
      overlay.querySelectorAll('.eq-slider').forEach(function(slider) {
        var band = parseInt(slider.dataset.band);
        slider.value = eqGains[band];
        eqPaint(slider, eqGains[band]);
        var valEl = document.getElementById('eqVal' + band);
        if (valEl) {
          valEl.textContent = eqWord(eqGains[band]);
          valEl.classList.toggle('is-default', eqSnap(eqGains[band]) === 0);
        }
      });
      overlay.querySelectorAll('.eq-preset-chip').forEach(function(c) { c.classList.remove('active'); });
      chip.classList.add('active');
    };
  });

  var xfadeSlider = document.getElementById('eqXfadeSlider');
  var xfadeVal = document.getElementById('eqXfadeVal');
  xfadeSlider.oninput = function() {
    crossfadeDur = parseFloat(xfadeSlider.value);
    xfadeVal.textContent = crossfadeDur === 0 ? 'Off' : crossfadeDur + 's';
    localStorage.setItem('eqSettings', JSON.stringify({ gains: eqGains, xfade: crossfadeDur, loud: loudLevel }));
  };

  document.getElementById('eqCloseBtn').onclick = function() { overlay.remove(); };
  overlay.onclick = function(e) { if (e.target === overlay) overlay.remove(); };
}

// Play a list from the top, in its own order.
//
// Every "Shuffle" action in the app sets isShuffled = true, and until now
// nothing ever set it back. Shuffle is also restored from saved state at
// startup, so one tap of the shuffle button — or the shuffle FAB on the Songs
// tab, which is easy to catch by accident — left it on for good, across every
// later session. playSong reshuffles whatever follows the chosen song when it
// is on, so "Play" on an album gave you track 1 and then a scramble, which is
// not what the word means and is impossible to connect to a button you pressed
// days ago.
//
// Pressing Play states the order you want, so it turns shuffle off. The
// shuffle button itself is untouched: that is the way you say otherwise.
function playInOrder(list) {
  if (!list || !list.length) return;
  isShuffled = false;
  playSong(list[0], list);
}

function playSong(song, songList) {
  if (currentSong && !_historyJump) {
    _playHistory.push(currentSong.fn);
    if (_playHistory.length > 200) _playHistory.shift();
  }
  _historyJump = false;
  _systemPaused = false;
  watchForResume(false); // a new song supersedes whatever was interrupted
  currentSong = song;
  song.playCount = (song.playCount || 0) + 1;
  song.lastPlayed = Date.now();
  preloadedUrl = '';
  preloadedSong = null;
  _miniLastSongId = '';
  _lastNotifKey = ''; // force notification refresh for new song
  loadCurrentSongArt(song);
  saveLibraryLater();
  queue = songList || songs;
  // If shuffle is active and we just loaded a new unshuffled list, reshuffle everything
  // after the selected song so the shuffle indicator stays honest.
  if (isShuffled && queue.length > 1) {
    var _ci = _queueIndexOf(song);
    var _remaining = queue.slice(_ci + 1);
    for (var _i = _remaining.length - 1; _i > 0; _i--) {
      var _j = Math.floor(Math.random() * (_i + 1));
      var _t = _remaining[_i]; _remaining[_i] = _remaining[_j]; _remaining[_j] = _t;
    }
    queue = queue.slice(0, _ci + 1).concat(_remaining);
  }
  // AFTER the reshuffle above, which is the order actually played. Saving
  // before it stored the list as it arrived and the restored queue then
  // diverged from the one you had been listening to. Debounced, and a no-op
  // for a queue small enough that saveUIState already keeps it.
  saveBigQueueLater();
  currentTime = 0;
  duration = song.dur || 0;
  if (ensureSongUrl(song)) {
    _diagStart(false, audioPreload.readyState);
    isPlaying = true;
    if (prepareAudioOutput(crossfadeDur > 0)) {
      _gainMain.gain.cancelScheduledValues(_audioCtx.currentTime);
      _gainMain.gain.setValueAtTime(0, _audioCtx.currentTime);
      _gainMain.gain.linearRampToValueAtTime(1, _audioCtx.currentTime + crossfadeDur);
    }
    if (_adoptPlaying(song)) {
      // Already playing this exact file -- walked in on it rather than
      // starting it. Loading it again would restart the song under the
      // person, which is the one thing they would notice.
      isPlaying = true;
      updateMediaSession();
    } else {
      audio.src = song.url;
      audio.playbackRate = playbackRate;
      audio.play().catch(function(err) { _playRejected(err, render); });
      updateMediaSession();
    }
  } else {
    isPlaying = false;
    showToast('Re-import folder to play');
  }
  if (showNowPlaying) renderNowPlaying();
  else render();
  // The previous song's file is free now, so any tag write that was blocked on
  // it can go through.
  flushPendingTagWrites();
  // Same gap as the handoff in handleNext, but this path opened its file cold,
  // so wait until that file is ready before fetching the next one — arming now
  // would have the two competing, and the song being waited on must win.
  _armPreloadWhenReady();
}

// Update every play/pause indicator in the UI to match isPlaying.
// Call this any time isPlaying changes — togglePlay, audio events, sleep timer, etc.
function syncPlaybackUI() {
  updateMiniPlayer();
  if (showNowPlaying) {
    var btn = document.getElementById('npPlay');
    if (btn) {
      btn.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
      btn.classList.toggle('is-playing', isPlaying);
    }
  }
  document.querySelectorAll('.eq-bars').forEach(function(el) {
    el.classList.toggle('paused', !isPlaying);
  });
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  // Keep native notification in sync with play/pause state
  updateMediaSession();
}

function togglePlay() {
  if (!currentSong) return;
  _haptic(10);
  if (isPlaying) {
    _ourPause = true;
    audio.pause();
    // _ourPause cleared in the pause event handler after it fires
    isPlaying = false;
    watchForResume(false); // a deliberate pause is not an interruption
  } else {
    // After the WebView has been killed and rebuilt, the song is back but its
    // address and the element's source are not. Rebuild both rather than
    // returning silently, which is what made the app look frozen.
    if (!attachCurrentSong()) {
      showToast('Could not reopen that file — try Rescan Library', 3500);
      return;
    }
    _systemPaused = false;
    watchForResume(false);
    prepareAudioOutput(false);
    isPlaying = true;
    audio.play().catch(function(err) { _playRejected(err); });
  }
  pushPlaybackPosition(true);
  syncPlaybackUI();
}

function handleNext() {
  if (!ensureQueue()) return;
  // "Stop at the end of this track" means this one finishes and nothing
  // follows — checked before repeat, which would otherwise start it again.
  if (sleepCheckTrackEnd()) { isPlaying = false; render(); return; }
  _haptic([14, 25, 14]);
  if (repeatMode === 'one') {
    audio.currentTime = 0;
    audio.play().catch(function(err) { _playRejected(err); });
    return;
  }
  var idx = _queueIndexOf(currentSong);
  var atEnd = idx >= queue.length - 1;
  if (atEnd && repeatMode === 'off') { isPlaying = false; render(); return; }
  // Reaching the end with shuffle on used to wrap to queue[0] of the same
  // shuffled array, so the second time round an album or playlist played in
  // exactly the order it had the first time, and the third, and the fourth.
  // Shuffle that sounds like a fixed order is the complaint "it keeps going
  // through the same songs" — and no amount of native playback would have
  // changed it, because the order is decided here.
  //
  // Shuffling again on the wrap means each pass is its own order. The
  // preloaded song may no longer be the one coming up; the handoff below
  // compares ids and falls back to a normal load when they differ, so there
  // is nothing to undo here.
  if (atEnd && isShuffled && queue.length > 1) queue = shuffleList(queue);
  var nextIdx = atEnd ? 0 : idx + 1;
  var song = queue[nextIdx];
  // Gapless: if next song is already buffered, swap src immediately.
  // The `!isShuffled` that used to guard this went with the old peekNextSong
  // guard — see the note there. The queue is already shuffled, so the buffered
  // song is the right one in both modes.
  if (preloadedSong && preloadedSong.id === song.id && preloadedUrl) {
    _diagStart(true, audioPreload.readyState);
    var savedUrl = preloadedUrl;
    preloadedUrl = '';
    preloadedSong = null;
    // This path skips playSong, which is where the history for Previous is
    // kept. Without this, every gapless handoff was missing from the trail and
    // Previous jumped to whatever came before the last *manual* pick.
    if (currentSong && !_historyJump) {
      _playHistory.push(currentSong.fn);
      if (_playHistory.length > 200) _playHistory.shift();
    }
    _historyJump = false;
    currentSong = song;
    // Likewise the play count and the last-played stamp, which are what Top
    // Tracks and Recently Played are built from. A song reached by a handoff
    // rather than by a tap was never being counted as played at all.
    song.playCount = (song.playCount || 0) + 1;
    song.lastPlayed = Date.now();
    saveLibraryLater();
    currentTime = 0;
    duration = song.dur || 0;
    isPlaying = true;
    _miniLastSongId = '';
    // This path used to touch neither the context nor the gain, so a handoff
    // into a suspended context played on in silence with nothing to recover it.
    if (prepareAudioOutput(crossfadeDur > 0)) {
      _gainMain.gain.cancelScheduledValues(_audioCtx.currentTime);
      _gainMain.gain.setValueAtTime(0, _audioCtx.currentTime);
      _gainMain.gain.linearRampToValueAtTime(1, _audioCtx.currentTime + crossfadeDur);
    }
    audio.src = savedUrl;
    audio.playbackRate = playbackRate;
    audio.play().catch(function(err) { _playRejected(err); });
    loadCurrentSongArt(song);
    updateMediaSession();
    if (showNowPlaying) renderNowPlaying();
    else render();
    flushPendingTagWrites(); // gapless handoff skips playSong, so flush here too
    // The handoff consumes the preload, and before v1.9.38 nothing re-armed it
    // until a timeupdate found the new track past 4 seconds — which flicking
    // never reaches, so every press after the first opened a file cold.
    //
    // v1.9.38 re-armed it right here, on the reasoning that the track now
    // playing came out of the preload and was therefore already buffered, so
    // nothing would compete. That reasoning was wrong. `audio.src = savedUrl`
    // above is an assignment to the MAIN element, and assigning src always
    // starts a fresh load — the preloaded copy lives in a different element
    // and is not handed over. So the skip opened two files at once through
    // the local server, and the main thread carried both. The audio itself
    // rides a separate thread and played on, while the seek bar and the
    // counter sat still for three or four seconds until the main thread came
    // up for air. Reported exactly that way: "I hear it but the seconds don't
    // move."
    //
    // Measured both ways with a file that costs real time to open: the counter
    // first moved at 286ms fetching the next immediately against 263ms waiting
    // for canplay, and the longest main-thread gap was 17ms against 22ms. The
    // concurrent read is not what freezes the display, so this stays as it is
    // — flicking is served warm — and the reasoning above is corrected rather
    // than the behaviour changed. Whether an Android content:// read through
    // the local server behaves like an HTTP one here is NOT established.
    maybePreloadNext();
  } else {
    playSong(song, queue);
  }
}

function handlePrev() {
  if (!ensureQueue()) return;
  _haptic([14, 25, 14]);
  if (currentTime > 3) { seekTo(0); return; }
  preloadedUrl = '';
  preloadedSong = null;
  _historyJump = true; // don't push current song when going backwards
  if (_playHistory.length > 0) {
    var prevFn = _playHistory.pop();
    var prevSong = queue.find(function(s) { return s.fn === prevFn; })
                || songs.find(function(s) { return s.fn === prevFn; });
    if (prevSong) { playSong(prevSong, queue); return; }
  }
  // Fallback when history is empty: go to previous index in queue
  var idx = _queueIndexOf(currentSong);
  playSong(queue[idx <= 0 ? queue.length - 1 : idx - 1], queue);
}

audio.addEventListener('timeupdate', function() {
  currentTime = audio.currentTime;
  if (_diag.on && currentTime > 0) _diagMark('move');
  // A track advancing through a suspended context is the silent-playback state.
  // Catching it here means it recovers on its own within a second, whatever
  // suspended it, instead of waiting to be noticed and restarted.
  if (isPlaying && _audioCtx && _audioCtx.state === 'suspended') {
    _audioCtx.resume().catch(function(){});
  }
  // The preload used to arm only in the last 8 seconds, which is all a gapless
  // auto-advance needs. But pressing Next happens anywhere in a track — at 0:29
  // of 5:09 there was nothing buffered and the file had to be opened cold,
  // which is the pause you feel. Arming it once the current track is properly
  // under way costs one buffered file and makes a manual Next as quick as the
  // end-of-track handoff. Still 8 seconds out as well, in case the queue
  // changed in between.
  if (duration > 0 && (currentTime > 4 || (duration - currentTime) < 8)) maybePreloadNext();
  if (showNowPlaying) {
    if (_npSeekEl && !_npSeeking) { _npSeekEl.value = currentTime; }
    if (_npFillEl && duration > 0 && !_npSeeking) _npFillEl.style.width = (currentTime / duration * 100).toFixed(1) + '%';
    if (_npTime0El) _npTime0El.textContent = fmtTime(currentTime);
    updateSyncedLyrics(currentTime);
  }
  pushPlaybackPosition(false);
  // Update lock screen position state every ~2 seconds
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && duration > 0 && Math.floor(currentTime) % 2 === 0) {
    try { navigator.mediaSession.setPositionState({ duration: duration, playbackRate: playbackRate, position: Math.min(currentTime, duration) }); } catch(e) {}
  }
  updateMiniPlayer();
});
audio.addEventListener('loadedmetadata', function() {
  _diagMark('meta');          // the seek bar becomes usable here
  duration = audio.duration;
  if (_npSeekEl) _npSeekEl.max = duration || 0;
  if (currentSong && (!currentSong.dur || currentSong.dur < 1)) {
    currentSong.dur = audio.duration;
    saveLibraryLater();
  }
});
audio.addEventListener('ended', handleNext);

// Sync UI when the OS changes playback state externally — phone call interruption,
// Bluetooth disconnect, headphone unplug, media-session notification button, etc.
audio.addEventListener('play', function() {
  if (isPlaying) return; // already handled by our own code
  _systemPaused = false;
  watchForResume(false); // playing again — nothing left to wait for
  isPlaying = true;
  syncPlaybackUI();
});
audio.addEventListener('pause', function() {
  var wasOurs = _ourPause;
  _ourPause = false; // always clear first — was never cleared when user paused (isPlaying=false already)
  if (!isPlaying) return; // user-pause: togglePlay already set isPlaying=false, nothing left to do
  if (!wasOurs) {
    _systemPaused = true;   // OS paused us (call, BT, another app)
    watchForResume(true);   // and tell us when that is over
  }
  isPlaying = false;
  syncPlaybackUI();
});
/**
 * The same file, asked for by its real path instead of its content URI.
 *
 * This is the one that rescues "format not supported" on a file every other app
 * on the phone plays.
 *
 * Playback goes through Capacitor's local server, which works out the
 * Content-Type of what it serves from the URL path alone — and a content:// URI
 * turns into a path like /_capacitor_content_/media/external/audio/media/1234,
 * which has no file extension on the end. So the type comes back empty for
 * every song, and Chromium is left to identify the file from its bytes. It
 * manages that for most of them and gives up on the rest, which is why some
 * songs will not play here while Muzio, which decodes them natively and never
 * involves a Content-Type at all, plays them all.
 *
 * The file's real path ends in .mp3 or .m4a, so asking for it that way hands
 * the type over and the same file plays.
 *
 * Kept as a fallback rather than the primary URL: the content URI is the route
 * Android actually guarantees, while reading by path depends on the media
 * permission reaching that particular file. Nothing that works today changes.
 */
function altPlaybackUrl(song) {
  if (!song || !song.nativePath) return '';
  try {
    var p = String(song.nativePath).replace(/^file:\/\//, '');
    if (!/\.[a-z0-9]{2,5}$/i.test(p)) return ''; // no extension, nothing gained
    return window.Capacitor.convertFileSrc(p) || '';
  } catch (e) { return ''; }
}

// Which URLs have already been tried for a song, so each is attempted once and
// the song is only declared unplayable when every route has failed.
var _audioRetried = Object.create(null);

function _nextPlaybackUrl(song) {
  var tried = _audioRetried[song.id];
  if (!tried) {
    tried = _audioRetried[song.id] = Object.create(null);
    if (song.url) tried[song.url] = true;
  }
  var candidates = [];
  // A stored URL can be stale — a blob: from a previous session, or an older
  // localhost format — so a freshly built content URL is worth one go.
  if (song.contentUri) {
    try { candidates.push(window.Capacitor.convertFileSrc(song.contentUri)); } catch (e) {}
  }
  var alt = altPlaybackUrl(song);
  if (alt) candidates.push(alt);

  for (var i = 0; i < candidates.length; i++) {
    if (candidates[i] && !tried[candidates[i]]) {
      tried[candidates[i]] = true;
      return candidates[i];
    }
  }
  return '';
}

audio.addEventListener('error', function() {
  if (!currentSong) return;
  isPlaying = false;
  syncPlaybackUI();

  var next = _nextPlaybackUrl(currentSong);
  if (next) {
    currentSong.url = next;
    audio.src = next;
    audio.playbackRate = playbackRate;
    isPlaying = true;
    audio.play().catch(function(err) {
      if (err && err.name === 'AbortError') return;
      reportUnplayable(currentSong);
    });
    return;
  }

  reportUnplayable(currentSong);
});

// Say *why* a file won't play instead of just that it won't. A byte count at or
// near zero means the download never finished, so the file is truncated rather
// than merely an unsupported format — that distinction decides whether it is
// worth re-downloading the track or simply deleting it.
function reportUnplayable(song) {
  var code = (audio.error && audio.error.code) || 0;
  var reason;
  // size is -1 when MediaStore did not report one — only trust a real byte count.
  if (song && typeof song.size === 'number' && song.size >= 0 && song.size < 16384) {
    reason = song.size === 0
      ? 'file is empty (0 bytes)'
      : 'incomplete download (' + (song.size < 1024 ? song.size + ' bytes' : Math.round(song.size / 1024) + ' KB') + ')';
  } else if (code === 3) { reason = 'file is damaged';
  } else if (code === 4) { reason = 'format not supported';
  } else if (code === 2) { reason = 'file could not be read';
  } else                 { reason = 'file could not be played'; }
  // Name the format. "Format not supported" on its own says nothing about which
  // format, which is the only thing that would explain why this one file is
  // different from the thousands that play.
  var m = song && song.fn ? String(song.fn).match(/\.([a-z0-9]{1,5})$/i) : null;
  var ext = m ? ' (.' + m[1].toLowerCase() + ')' : '';
  showToast('Can\u2019t play \u2014 ' + reason + ext + '. Tap \u22ee to delete it.', 4500);

  // The WebView gives one error code for everything it could not start, so that
  // message is a guess. Go and look at the file, and replace it with the truth.
  explainUnplayable(song).then(function(better) {
    if (better) showToast(better, 7000);
  });
}

/**
 * Formats Android decodes and the WebView never has. A song in one of these is
 * not damaged and not mis-tagged — the app simply cannot play it, and saying so
 * plainly beats implying the file is at fault.
 */
var _WEBVIEW_CANNOT_PLAY = /^(AMR|WMA|APE|AIFF)/i;

/**
 * Why a song really would not play, read off the file itself.
 *
 * Resolves to a sentence worth showing, or '' when there is nothing to add
 * beyond what was already said.
 */
function explainUnplayable(song) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()
      || !NativeBridge.inspectAudioFile || !song) {
    return Promise.resolve('');
  }
  return NativeBridge.inspectAudioFile(song.contentUri, song.nativePath).then(function(d) {
    if (!d) return '';
    var name = song.title || song.fn || 'That song';

    // Nothing there to play. The library entry outlived the file \u2014 a download
    // that was cleaned up, or a card that is not in the phone.
    //
    // This used to be "it did not open and pathExists is false", which said
    // "the file is gone" far too readily. pathExists is false when there was no
    // path to look at, and false again under scoped storage for a file sitting
    // right there that the app may not reach by path \u2014 so on a phone it is
    // false for plenty of songs that are perfectly fine, and any passing failure
    // to open one was enough to declare it deleted.
    //
    // Only FileNotFoundException means what this sentence claims: MediaStore
    // still lists the song and the file behind it is not there. A path we
    // genuinely checked and genuinely did not find says the same thing.
    if (!d.opens && (d.openErrorType === 'FileNotFoundException'
                     || (d.pathChecked && !d.pathExists))) {
      return name + ' is not on the phone any more. The file is gone but the '
           + 'library still lists it \u2014 \u22ee on the artist list, Find dead files, '
           + 'clears these out.';
    }
    if (d.pathExists && d.pathSize === 0) {
      return name + ' is an empty file (0 bytes). The download never started.';
    }
    if (!d.opens) {
      var why = d.openError ? ' \u2014 ' + String(d.openError).replace(/\.?$/, '.') : '.';
      // Being refused and failing to read are different things, and saying
      // "Android will not let the app read it" about a card that hiccuped
      // sends people looking through permissions for a fault that is not there.
      if (d.openErrorType === 'SecurityException') {
        return 'Android will not let the app read ' + name + why;
      }
      return name + ' would not open just now' + why
           + ' The file may still be there \u2014 worth trying again.';
    }

    // It is there and readable, so what is it? A download that failed \u0447\u0430\u0441\u0442\u043e
    // saves the error page under the name you asked for.
    var sig = String(d.signature || '');
    if (sig && sig.indexOf('not audio') !== -1) {
      return name + ' is not really a song \u2014 it is ' + sig.replace(', not audio', '')
           + ' saved with a music file\u2019s name. The download failed and saved the '
           + 'error instead.';
    }
    if (sig === 'unrecognised') {
      return name + ' does not start like any audio file. It is most likely a '
           + 'download that was cut off part way.';
    }

    // Android's own extractor is what every other player on this phone uses.
    var dur = parseInt(d.androidDuration, 10);
    if (d.androidError || !dur) {
      return name + ' looks like ' + (sig || 'audio') + ', but Android cannot read it '
           + 'either \u2014 the file is damaged, not the wrong format.';
    }

    // Android can play it and we cannot. Either it is a format the browser
    // engine has never supported \u2014 which is not a fault in the file and not
    // something the app can talk its way out of \u2014 or it is a real bug here.
    if (_WEBVIEW_CANNOT_PLAY.test(sig)) {
      return name + ' is ' + sig + '. Android plays it, this app cannot: '
           + sig.split(' ')[0] + ' is not a format the browser engine the app is '
           + 'built on can decode.';
    }
    return name + ' is ' + sig + ' and Android says it plays ('
         + Math.round(dur / 1000) + 's). The app could not, which is a bug \u2014 '
         + 'please report it.';
  }).catch(function() { return ''; });
}

/**
 * Tell the lock screen where the track actually is.
 *
 * The system draws its scrubber by extrapolating from the last position it was
 * given. That position used to be sent once per song and never again, so the
 * bar worked from an anchor that went stale the moment anything did not go
 * exactly to plan — a seek, a stall, or playing at anything but 1x.
 */
var _lastPosPush = 0;
function pushPlaybackPosition(force) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  if (!NativeBridge.updatePlaybackPosition || !currentSong) return;
  var now = Date.now();
  if (!force && now - _lastPosPush < 2000) return;
  _lastPosPush = now;
  NativeBridge.updatePlaybackPosition({
    playing:  isPlaying,
    position: Math.round(currentTime * 1000),
    duration: Math.round((duration || 0) * 1000),
    speed:    playbackRate
  });
}

/**
 * Make the song left over from last time actually playable.
 *
 * Restoring used to set currentSong, currentTime and duration and stop there.
 * The <audio> element was never given a source and never seeked, so the app
 * showed the track and its position while the element held nothing: pressing
 * play rejected immediately and the song would not start, let alone carry on
 * where it left off.
 *
 * It runs again once the library scan has run, because loading from IndexedDB
 * clears every url and only the scan puts them back.
 */
var _restoreSongFn = null;
var _restoreSongTime = 0;
// Enough of the song to show it before the library is loaded. See saveUIState.
var _restoreSongSnap = null;

/**
 * Put a queue back behind the song that is playing.
 *
 * Next and Previous walk `queue`, which lives only in memory. A relaunch — or
 * Android quietly recreating the activity after another app took over — brought
 * the song back but not the list it came from, so both buttons returned at the
 * first line and did nothing. The song still played, and playing it again was
 * the only thing that worked, which reads as "it will only repeat".
 *
 * Names, not ids: ids are regenerated on every launch, so they cannot be used
 * to match anything saved. Falls back to the whole library, which is exactly
 * what playSong() uses when it is handed no list.
 */
function rebuildQueue(fns, current) {
  if (fns && fns.length && songs.length) {
    var byName = Object.create(null);
    for (var i = songs.length - 1; i >= 0; i--) byName[songs[i].fn] = songs[i];
    var out = [];
    for (var j = 0; j < fns.length; j++) {
      var s = byName[fns[j]];
      if (s) out.push(s);
    }
    // Only worth having if what is playing is actually in it — otherwise Next
    // would jump somewhere unrelated instead of carrying on.
    for (var k = 0; k < out.length; k++) {
      if (out[k].id === current.id) return out;
    }
  }
  return songs;
}

// Only ever fills an empty queue. A queue that exists but does not contain the
// current song is a real state the skip handlers already deal with, and is left
// alone here.
function ensureQueue() {
  if (!currentSong) return false;
  if (!queue.length) queue = rebuildQueue(_restoreQueueFns, currentSong);
  return queue.length > 0;
}

function primeRestoredSong() {
  if (!_restoreSongFn) return;
  var match = null;
  for (var i = 0; i < songs.length; i++) {
    if (songs[i].fn === _restoreSongFn) { match = songs[i]; break; }
  }

  // Not in the library yet. On the first pass that is the ordinary case for a
  // big library: only the preview is loaded, and the song may be past it. The
  // saved snapshot is enough to put the player back now rather than after
  // IndexedDB has handed over everything, and it carries the content URI, so
  // the song can be played from it too. This call runs again once the library
  // is whole, and the real song replaces this one below.
  if (!match) {
    if (_restoreSongSnap && !currentSong) {
      var prov = {};
      Object.keys(_restoreSongSnap).forEach(function(k) { prov[k] = _restoreSongSnap[k]; });
      prov.id = genId();
      prov.url = '';
      prov.fav = false;
      prov.playCount = 0;
      // Marked so the swap below can tell it has been standing in, and so
      // nothing mistakes it for a song that belongs to the library.
      prov._provisional = true;
      currentSong = prov;
      currentTime = _restoreSongTime;
      duration    = prov.dur || 0;
      ensureSongUrl(prov);
      // Without a queue there is no next song to get ready, and Next has to
      // open the file from scratch — the delay this whole stand-in exists to
      // avoid. _queueIndexOf finds the stand-in by filename, so a queue built
      // from what IS loaded works even though the stand-in is not in it.
      ensureQueue();
      updateMiniPlayer();
    }
    return;
  }

  // The real song is here. Carry over anything the stand-in has been doing —
  // if it started playing, its position is the live one and resetting it to
  // the saved time would jump the track backwards under the user.
  var standIn = currentSong && currentSong._provisional;

  // You may have tapped a song while the library was still loading, and that
  // choice outranks anything saved from last time. Adopting `match` here would
  // overwrite it — and the guard further down then returns without touching
  // audio.src, so the file you picked went on playing while the player, the
  // mini player and Next all showed the song from last session. That is the
  // "it jumps to another song" you get when you open the app and tap straight
  // away; it took going back to a tab and picking something else to agree
  // again. Nothing to restore in that case: you have already chosen.
  if (currentSong && !standIn && currentSong.fn !== match.fn) {
    _restoreSongFn = null;
    return;
  }

  var liveTime = standIn ? currentTime : null;
  currentSong = match;
  currentTime = (standIn && (isPlaying || audio.src)) ? liveTime : _restoreSongTime;
  duration    = match.dur || duration || 0;
  if (!queue.length) queue = rebuildQueue(_restoreQueueFns, match);
  // A queue too big for localStorage was saved to IndexedDB instead. Fetch it
  // and put the real order back, rather than leaving Next to walk the library
  // in date-added order and serve up the same recent songs again.
  if (_restoreBigQueue && !_restoreQueueFns) {
    _restoreBigQueue = false;
    loadBigQueue().then(function(fns) {
      if (!fns || !fns.length || !currentSong) return;
      var rebuilt = rebuildQueue(fns, currentSong);
      // rebuildQueue falls back to `songs` when the playing song is not in the
      // list it built; that is the very state being fixed, so only take it if
      // it really is the saved order.
      if (rebuilt !== songs) { queue = rebuilt; maybePreloadNext(); }
    });
  }
  // The stand-in had no place in the queue, so nothing was ever got ready
  // behind it. Now that the real song is in, arm it.
  if (standIn) maybePreloadNext();
  // Never disturb playback that has already started.
  if (isPlaying || audio.src) { _restoreSongFn = null; return; }
  // Rebuilt from the song's own content URI when the reload blanked it, so the
  // restored song is ready to play immediately instead of only after a scan
  // has got round to handing the addresses back out.
  if (!ensureSongUrl(match)) return;   // no URI to rebuild from — try again later
  _restoreSongFn = null;
  audio.src = match.url;
  audio.playbackRate = playbackRate;
  var target = _restoreSongTime;
  if (target > 0) {
    // currentTime only sticks once the element knows how long the track is.
    audio.addEventListener('loadedmetadata', function once() {
      audio.removeEventListener('loadedmetadata', once);
      try { audio.currentTime = target; } catch (e) {}
    });
  }
}

/**
 * The song's playable address, rebuilt if the WebView has lost it.
 *
 * Every song plays from a localhost URL the WebView mints out of a content://
 * URI, and that URL does not survive a reload — both the localStorage load and
 * the IndexedDB load blank it, and it is only handed back by the startup scan.
 *
 * Android kills this WebView whenever it wants the memory back, which another
 * app opening a camera or a video does readily. Coming back, the activity is
 * recreated and the page reloads. The mini player still shows the song, because
 * that much is restored from saved state, but its URL is gone with the old
 * WebView — and togglePlay() returned silently on an empty URL, so the song sat
 * there and the play button did nothing at all. No error, no toast, nothing to
 * do but force-quit: the app looked frozen.
 *
 * Nothing had to be waited for. The URI the URL is minted from is stored on the
 * song, so it can be rebuilt on the spot.
 */
function ensureSongUrl(song) {
  if (!song) return '';
  if (song.url) return song.url;
  var cap = typeof window !== 'undefined' && window.Capacitor;
  if (!cap || !cap.convertFileSrc) return '';
  try {
    if (song.contentUri) {
      song.url = cap.convertFileSrc(song.contentUri) || '';
    } else if (song.nativePath) {
      song.url = cap.convertFileSrc(song.nativePath.replace('file://', '')) || '';
    }
  } catch (e) {}
  return song.url || '';
}

/**
 * Point the audio element at the current song if it is not already loaded.
 *
 * The element is part of the page, so a reload leaves it empty even once the
 * song and its URL are back. Calling play() on an empty element does nothing,
 * which is the second half of the same frozen state.
 */
function attachCurrentSong() {
  if (!currentSong) return false;
  if (!ensureSongUrl(currentSong)) return false;
  if (audio.src) return true;
  audio.src = currentSong.url;
  audio.playbackRate = playbackRate;
  var target = currentTime || 0;
  if (target > 0) {
    audio.addEventListener('loadedmetadata', function once() {
      audio.removeEventListener('loadedmetadata', once);
      try { audio.currentTime = target; } catch (e) {}
    });
  }
  return true;
}

/**
 * Handle a rejected audio.play().
 *
 * play() rejects with AbortError when a newer load replaces the one it was
 * waiting on, which is exactly what skipping tracks quickly does. The newer
 * track is playing perfectly well, so treating that as a failure and clearing
 * isPlaying left the button showing paused over audio that was running.
 */
function _playRejected(err, onRealFailure) {
  if (err && err.name === 'AbortError') return;
  isPlaying = false;
  if (onRealFailure) onRealFailure();
  else syncPlaybackUI();
}

function seekTo(seconds) {
  currentTime = seconds;
  audio.currentTime = seconds;
  // Re-anchor at once: a seek is exactly the moment an extrapolated position
  // stops matching the track.
  pushPlaybackPosition(true);
}

// ─── File Import ───

function handleFileImport(files) {
  var hadSongsBefore = songs.length > 0;
  var newSongs = [];
  var matched = 0;
  var added = 0;

  for (var i = 0; i < files.length; i++) {
    var file = files[i];
    var ext = file.name.split('.').pop().toLowerCase();
    if (['mp3','m4a','flac','ogg','wav','aac','wma','opus','mp4','webm'].indexOf(ext) === -1) continue;

    var url = URL.createObjectURL(file);
    var existing = songs.find(function(s) { return s.fn === file.name; });

    if (existing) {
      if (existing.url && existing.url.startsWith('blob:')) URL.revokeObjectURL(existing.url);
      existing.url = url;
      matched++;
    } else {
      var parsed = parseFileName(file.name);
      newSongs.push({
        id: genId(), fn: file.name, url: url,
        title: parsed.title, artist: parsed.artist, album: 'Unknown Album',
        year: '', genre: '', track: 0, art: '', lyrics: '', syncedLyrics: '', dur: 0,
        tagging: false, fav: false, type: '', feat: parsed.feat
      });
      added++;
    }
  }

  if (newSongs.length > 0) songs = songs.concat(newSongs);

  newSongs.forEach(function(s) {
    songMap[s.id] = s; // keep map current before debounced save fires
    var tempAudio = new Audio();
    tempAudio.preload = 'metadata';
    tempAudio.src = s.url;
    tempAudio.onloadedmetadata = function() {
      s.dur = tempAudio.duration;
      saveLibraryLater();
      tempAudio.src = '';
      tempAudio.onloadedmetadata = null;
    };
  });

  var msg = '';
  if (added > 0 && matched > 0) msg = added + ' new + ' + matched + ' reconnected';
  else if (added > 0) msg = 'Found ' + added + ' songs!';
  else if (matched > 0) msg = matched + ' songs ready to play!';
  else if (files.length > 0) msg = 'No audio files found (' + files.length + ' files checked)';
  if (msg) showToast(msg, 3000);

  saveLibrary();
  render();

  if (added > 0 && !hadSongsBefore) {
    setTimeout(function() { showScanMorePrompt(songs.length); }, 1500);
  }

}

// ─── Tag Editor AI Fill ───

/**
 * Turn the halo on an AI Fill button on or off.
 *
 * On when the record is missing something AI Fill could supply, off when it is
 * not. The ring is a signal rather than decoration: a permanent one is
 * invisible inside a week, and pressing for a song whose tags are already
 * right wastes a lookup and risks replacing good tags with a database's guess.
 *
 * Called when an editor opens and again after a fill, so the ring goes quiet
 * the moment it has nothing left to offer.
 */
var _AI_FILLABLE = ['artist', 'album', 'albumArtist', 'year', 'genre'];

function _aiBtnSuggest(btn, song) {
  if (!btn) return;
  var wanted = false;
  if (song) {
    for (var i = 0; i < _AI_FILLABLE.length; i++) {
      var v = song[_AI_FILLABLE[i]];
      v = (v === null || v === undefined) ? '' : String(v).trim();
      // "Unknown artist" and friends are placeholders MediaStore puts in, not
      // answers, so a song carrying one still has the gap AI Fill is for.
      if (!v || /^unknown( artist| album)?$/i.test(v)) { wanted = true; break; }
    }
  }
  btn.classList.toggle('is-suggesting', wanted && !btn.disabled);
}

/**
 * The genre MusicBrainz files an artist under, when it has never heard of the
 * release itself.
 *
 * Small labels and mixtapes are frequently missing from the database while the
 * artist is present. Giving up at the release meant losing a genre that was
 * there for the asking.
 */
var _MB_UA = { 'User-Agent': 'MyMusic/2.0 (music-player-tagger)' };

/**
 * Every MusicBrainz request, one at a time and a second apart.
 *
 * MusicBrainz asks applications for no more than one request a second, and
 * answers 503 when that is exceeded. One AI Fill fires two or three: the
 * release search, then the release group, then sometimes the artist — each one
 * the moment the last resolved, microseconds apart.
 *
 * That is why the year was the field that needed three or four taps while the
 * album name came straight back. The name and the album artist are in the
 * search result, so the first request — the only one not sent on the heels of
 * another — answers them. The year is not: first-release-date exists only on
 * the full release group, which is the second request, the one that gets
 * turned away. When it was, there was no retry and nothing else carrying a
 * year, so the field simply stayed empty. The genre never showed the problem
 * because it has three chances: the release group, the artist, and Gemini in
 * parallel.
 *
 * So requests queue behind one another with a gap, and a 503 is waited out and
 * tried again rather than thrown away. One fill takes a couple of seconds
 * instead of being fast and wrong three times over.
 *
 * Resolves to parsed JSON, or null — every caller already treats null as "no
 * answer", so nothing here can throw into a fill.
 */
var MB_MIN_GAP_MS = 1100;  // their limit is one a second; the margin is for clock drift
var MB_RETRIES    = 2;
var MB_MAX_BACKOFF_MS = 5000;

var _mbChain  = Promise.resolve();
var _mbLastAt = 0;
var _mbCache  = Object.create(null);

function _mbWait(ms) {
  return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

function _mbAttempt(url, timeoutMs, tries) {
  _mbLastAt = Date.now();  // measured from when it is sent, not when it returns
  var ctrl = new AbortController();
  var tid  = setTimeout(function() { ctrl.abort(); }, timeoutMs);
  return fetch(url, { signal: ctrl.signal, headers: _MB_UA }).then(function(res) {
    clearTimeout(tid);
    if (res.ok) return res.json().catch(function() { return null; });
    // 503 is how MusicBrainz says "too fast"; 429 is the usual spelling of it.
    if ((res.status === 503 || res.status === 429) && tries < MB_RETRIES) {
      var after = parseFloat(res.headers.get('Retry-After'));
      var wait  = after > 0 ? after * 1000 : MB_MIN_GAP_MS * (tries + 2);
      return _mbWait(Math.min(wait, MB_MAX_BACKOFF_MS)).then(function() {
        return _mbAttempt(url, timeoutMs, tries + 1);
      });
    }
    return null;
  }, function() {
    clearTimeout(tid);
    // Nothing reached MusicBrainz, so no allowance was spent and the next
    // request in the queue has nothing to wait for. Clearing this is what keeps
    // a fill on a phone with no signal failing in an instant, the way it always
    // did, instead of sitting through a gap and a retry for every request.
    //
    // A connection that drops is not a rate limit, so it is not retried either:
    // the retry above exists for a service asking to be slowed down, and
    // spending seconds on a request that cannot leave the handset would cost
    // more than the problem it was added to fix.
    _mbLastAt = 0;
    return null;
  });
}

// Bounded, because a bulk fill over a few thousand albums would otherwise hold
// every answer it ever got. Oldest out first; losing one only costs a repeat.
var MB_CACHE_MAX = 400;
var _mbCacheKeys = [];

function _mbRemember(url, data) {
  if (Object.prototype.hasOwnProperty.call(_mbCache, url)) return;
  _mbCache[url] = data;
  _mbCacheKeys.push(url);
  while (_mbCacheKeys.length > MB_CACHE_MAX) delete _mbCache[_mbCacheKeys.shift()];
}

function _mbFetch(url, timeoutMs) {
  // Answers are kept for the session. Tagging runs album by album, so the same
  // release group and the same artist are asked for again and again — and a
  // remembered answer costs neither a wait nor a request.
  if (Object.prototype.hasOwnProperty.call(_mbCache, url)) {
    return Promise.resolve(_mbCache[url]);
  }
  var run = _mbChain.then(function() {
    if (Object.prototype.hasOwnProperty.call(_mbCache, url)) return _mbCache[url];
    var gap = MB_MIN_GAP_MS - (Date.now() - _mbLastAt);
    return (gap > 0 ? _mbWait(gap) : Promise.resolve()).then(function() {
      return _mbAttempt(url, timeoutMs || 12000, 0);
    }).then(function(data) {
      if (data) _mbRemember(url, data);  // a rate-limited miss must not be remembered
      return data;
    });
  });
  // The queue moves on whether this one worked or not.
  _mbChain = run.then(function() {}, function() {});
  return run;
}

// The highest-voted tag that is actually a genre. MusicBrainz tags are free
// text, so "american", "90s" and "female vocalists" sit in the same list.
function _mbTopGenreTag(tags) {
  var list = (tags || []).slice()
    .sort(function(a, b) { return (b.count || 0) - (a.count || 0); })
    .filter(function(t) { return _mbIsGenreTag(t.name); });
  if (!list.length || !list[0].name) return '';
  // MusicBrainz tags are lowercase free text. Capitalising the first letter and
  // nothing else turned "r&b" into "R&b" and "edm" into "Edm".
  return canonicalGenre(list[0].name);
}

// A four-digit year out of a MusicBrainz date, which may be "2022",
// "2022-12" or "2022-12-09". 1970 is the epoch value a tagger writes when it
// had no date at all, so it is not a year.
function _mbYear(dateStr) {
  var y = String(dateStr || '').replace(/^(\d{4}).*/, '$1');
  return (/^\d{4}$/.test(y) && y !== '1970') ? y : '';
}

function _mbArtistTagGenre(mbid) {
  if (!mbid) return Promise.resolve('');
  return _mbFetch('https://musicbrainz.org/ws/2/artist/' + encodeURIComponent(mbid) + '?inc=tags&fmt=json')
    .then(function(ad) { return _mbTopGenreTag(ad && ad.tags); })
    .catch(function() { return ''; });
}

/**
 * Look up a release group in full.
 *
 * A release search returns a cut-down release group — an id, a title and a
 * primary type — and nothing else. The two things actually wanted from it,
 * the original release date and the genre tags, come back only from a lookup
 * on the release group itself.
 *
 * This is why the year was unreliable. Without first-release-date the year
 * fell back to the date on the individual release the search happened to
 * return, which for anything popular is one pressing among dozens: a reissue,
 * a regional edition, or an entry carrying no date at all. Asking the release
 * group gives the date the record actually came out.
 *
 * Resolves to null rather than rejecting, so a lookup that fails leaves the
 * search result to be used exactly as it was before.
 */
function _mbReleaseGroup(mbid) {
  if (!mbid) return Promise.resolve(null);
  return _mbFetch('https://musicbrainz.org/ws/2/release-group/' + encodeURIComponent(mbid) + '?inc=tags&fmt=json', 8000)
    .catch(function() { return null; });
}

function _mbArtistOnlyGenre(artistName) {
  var name = String(artistName || '').trim();
  if (!name) return null;
  var url = 'https://musicbrainz.org/ws/2/artist?query='
          + encodeURIComponent('artist:"' + name.replace(/"/g, '') + '"')
          + '&fmt=json&limit=1';
  return _mbFetch(url, 10000)
    .then(function(d) {
      var a = d && d.artists && d.artists[0];
      // The same confidence bar the release search uses, so a loose name match
      // cannot hand back somebody else's genre.
      if (!a || !a.id || (a.score || 0) < 85) return null;
      return _mbArtistTagGenre(a.id).then(function(g) {
        return g ? { genre: g } : null;
      });
    })
    .catch(function() { return null; });
}

// Query MusicBrainz (free, no key) for album metadata — year, albumArtist, releaseType, genre.
// Returns a partial result object (only populated fields) or null on failure / no match.
function lookupMusicBrainz(song) {
  var artist = (song.artist || '').replace(/^unknown( artist)?$/i, '').trim();
  var album  = (song.album  || '').replace(/^unknown album$/i,     '').trim();
  if (!artist && !album) return Promise.resolve(null);

  var parts = [];
  if (artist) parts.push('artist:"' + artist.replace(/"/g, '') + '"');
  if (album)  parts.push('release:"' + album.replace(/"/g, '')  + '"');

  // No inc= here: it is a parameter of a lookup, not of a search. A release
  // search already carries the artist credit and a stub release group, and
  // anything more has to be fetched on its own below.
  // Five rather than three. They all arrive in this one response, so the extra
  // two cost nothing, and each is another chance at a date when the best match
  // turns out not to carry one.
  var url = 'https://musicbrainz.org/ws/2/release?query='
          + encodeURIComponent(parts.join(' AND '))
          + '&fmt=json&limit=5';

  return _mbFetch(url, 12000).then(function(data) {
    if (!data || !data.releases || !data.releases.length) return _mbArtistOnlyGenre(artist);

    // Pick the highest-confidence result; skip results with score < 75 to avoid
    // applying wrong metadata from an unrelated release.
    var rel = null;
    for (var ri = 0; ri < data.releases.length; ri++) {
      if ((data.releases[ri].score || 100) >= 75) { rel = data.releases[ri]; break; }
    }
    // Nothing scored well enough. An underground release will not be in the
    // database at all, but its artist usually is, and their genre is better
    // than nothing.
    if (!rel) return _mbArtistOnlyGenre(artist);

    var result = {};

    // Album name: use the real title from MusicBrainz database (no underscores, proper casing)
    if (rel.title) result.album = rel.title;

    // Album artist from artist-credit array; capture artist MBID for genre fallback
    var ac = rel['artist-credit'];
    var artistMbid = '';
    if (ac && ac.length) {
      result.albumArtist = ac.map(function(c) {
        return (c.artist ? c.artist.name : '') + (c.joinphrase || '');
      }).join('').trim();
      if (ac[0] && ac[0].artist) artistMbid = ac[0].artist.id || '';
    }

    // Dates on the individual releases — pressings, so any one of them may be a
    // reissue years after the fact, and plenty carry no date at all. Only used
    // if the release group cannot be reached.
    //
    // The earliest across every result is taken rather than the date on the one
    // chosen for its metadata. A record's best-matching entry is frequently a
    // later edition with the original sitting right beside it in the same
    // response, and often the chosen one has no date while another does — so
    // asking only that one threw away a year that had already been fetched.
    var relYear = '';
    data.releases.forEach(function(r) {
      var y = _mbYear(r.date);
      if (y && (!relYear || y < relYear)) relYear = y;
    });
    var rgStub  = rel['release-group'] || null;

    return _mbReleaseGroup(rgStub ? rgStub.id : '').then(function(rgFull) {
      var rg = rgFull || rgStub;
      if (rg) {
        // The year the record came out, which is what the release group is for.
        var y = _mbYear(rg['first-release-date']);
        if (y) result.year = y;

        var pt = (rg['primary-type'] || '').toLowerCase();
        if      (pt === 'album')  result.releaseType = 'Album';
        else if (pt === 'single') result.releaseType = 'Single';
        else if (pt === 'ep')     result.releaseType = 'EP';

        // MusicBrainz marks mixtapes as a secondary type
        var sec = (rg['secondary-types'] || []).map(function(s) { return (s + '').toLowerCase(); });
        if (sec.indexOf('mixtape/street') !== -1 || sec.indexOf('mixtape') !== -1) {
          result.releaseType = 'Mixtape';
        }

        var g = _mbTopGenreTag(rg.tags);
        if (g) result.genre = g;
      }

      // Better the pressing's date than no year at all.
      if (!result.year && relYear) result.year = relYear;

      // Genre fallback: artist-level tags, populated far more often than a
      // release group's own.
      if (!result.genre && artistMbid) {
        return _mbArtistTagGenre(artistMbid).then(function(ag) {
          if (ag) result.genre = ag;
          return Object.keys(result).length ? result : null;
        });
      }
      return Object.keys(result).length ? result : null;
    });
  }).catch(function() { return null; });
}

// ─── Cover art ───
//
// Deliberately separate from AI Fill, and never folded into it. AI Fill has
// never touched artwork and people rely on that; a lookup that quietly
// replaced a cover somebody chose by hand would be a bad surprise, and one
// that did it to a whole album at once would be worse. This is asked for by
// name, one song or one album at a time.
//
// The source is the Cover Art Archive, which is the artwork half of
// MusicBrainz — already used here for tags, free, and needing no key. A
// release carries an id, that id is what the archive files covers under, and
// those ids are already fetched during a tag lookup.
//
// Coverage is good for records that were properly released and poor for the
// rest. Measured against this library: every one of nine real albums had a
// cover, mainstream and underground alike, while three mixtape-ish releases
// had none — two were not in MusicBrainz at all and one was there with no
// artwork uploaded. So the miss is expected, it is not a fault, and what
// happens next matters as much as the lookup: see searchCoverArtOnWeb.

// 1200 is the largest the Cover Art Archive generates, and picked files are
// squared to 512, so a found cover is now the sharpest art in the library
// rather than the softest.
var COVER_ART_SIZE = 1200;

/**
 * How far out of square a picture may be before it is cropped rather than
 * stretched, as a fraction of its longest side.
 *
 * Squaring a picture costs something either way: cut the long sides off, or
 * stretch the short one. Which is right depends on how far out it is. A scan
 * that is 600 by 550 is a cover with a little slop around it — stretching that
 * shut is nine percent on one axis, which nobody can see, and keeps the whole
 * picture including whatever sits in the corners. Cutting 50 pixels off each
 * side of it takes the end of the album title and the parental advisory mark
 * with them. A picture half as tall as it is wide is not a cover with slop
 * around it, it is a frame with something else in it, and stretching that
 * would be plainly wrong.
 *
 * The same number lives in MediaStorePlugin.java for the native side. A test
 * fails if the two ever differ, because a cover that changed shape between
 * being picked and being fetched would be exactly the thing this is for.
 */
var ART_SQUARE_TOLERANCE = 0.15;

/**
 * Where to read a source rectangle from, to square a picture of w by h.
 *
 * Returns the whole picture when it is close enough to square to stretch, and
 * a centred square when it is not. Both the phone picker and the preview use
 * it, so a cover chosen from the gallery is treated exactly the way a cover
 * found on the archive is.
 */
function artSquareSource(w, h) {
  var longest = Math.max(w, h), shortest = Math.min(w, h);
  if (w === h || longest - shortest <= longest * ART_SQUARE_TOLERANCE) {
    return { sx: 0, sy: 0, sw: w, sh: h };
  }
  return {
    sx: (w - shortest) / 2, sy: (h - shortest) / 2,
    sw: shortest, sh: shortest
  };
}

/**
 * The MusicBrainz ids for a song's release, or null.
 *
 * A separate search from the tag lookup's, because that one asks for whatever
 * best matches and this one only wants something confident enough to put a
 * picture on. _mbFetch does the queueing, the one-a-second spacing, the retry
 * and the caching, so a lookup right after a tag fill costs nothing.
 */
function _coverArtIds(song) {
  var artist = (song.albumArtist || song.artist || '')
                 .replace(/^unknown( artist)?$/i, '').trim();
  var album  = (song.album || '').replace(/^unknown album$/i, '').trim();
  // Without an album there is nothing to look a cover up by: a title alone
  // matches whichever record happens to share the name.
  if (!album) return Promise.resolve(null);

  var parts = ['release:"' + album.replace(/"/g, '') + '"'];
  if (artist) parts.push('artist:"' + artist.replace(/"/g, '') + '"');
  var url = 'https://musicbrainz.org/ws/2/release?query='
          + encodeURIComponent(parts.join(' AND '))
          + '&fmt=json&limit=5';

  return _mbFetch(url, 12000).then(function(data) {
    if (!data || !data.releases || !data.releases.length) return null;
    // Stricter than the tag lookup's 75. A wrong year is an annoyance to
    // correct; the wrong picture on a record is obvious and irritating, and
    // worth missing a few covers to avoid.
    for (var i = 0; i < data.releases.length; i++) {
      var r = data.releases[i];
      if ((r.score || 100) >= 90) {
        return {
          release: r.id || '',
          group: (r['release-group'] || {}).id || '',
          title: r.title || album
        };
      }
    }
    return null;
  }).catch(function() { return null; });
}

/**
 * Find a cover for a song. Resolves { data, from } with a JPEG data URL, or
 * null when there is no cover to be had. Never rejects: every outcome here is
 * ordinary, and the caller offers the web search either way.
 */
function lookupCoverArt(song) {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()
      || !NativeBridge.fetchImage) {
    return Promise.resolve(null);
  }
  return _coverArtIds(song).then(function(ids) {
    if (!ids) return null;
    // The release group first: it is the record itself rather than one
    // particular pressing of it, so it carries the cover people picture when
    // they think of the album. The individual release is the fallback, and is
    // where a cover lives when only one pressing has artwork.
    var bases = [];
    if (ids.group)   bases.push('https://coverartarchive.org/release-group/' + ids.group);
    if (ids.release) bases.push('https://coverartarchive.org/release/' + ids.release);
    if (!bases.length) return null;

    // The archive only knows three thumbnail sizes: 250, 500 and 1200. Ask it
    // for any other number — this asked for 600 — and it does not complain, it
    // quietly serves the raw file somebody uploaded instead. That original is
    // routinely *worse* than the thumbnails made from it: for Donell Jones'
    // "My Heart" it is 35 KB against 58 KB for the 1200, and it is whatever
    // shape the uploader's scan happened to be. So ask for a size that exists.
    var tries = [];
    var b;
    for (b = 0; b < bases.length; b++) tries.push(bases[b] + '/front-1200');
    // Only once both have come back empty is the original worth a look: a few
    // records predate the archive's thumbnailing and have nothing else.
    for (b = 0; b < bases.length; b++) tries.push(bases[b] + '/front');

    function attempt(i) {
      if (i >= tries.length) return Promise.resolve(null);
      return NativeBridge.fetchImage(tries[i], COVER_ART_SIZE).then(function(res) {
        if (res && res.found && res.data) return { data: res.data, title: ids.title };
        return attempt(i + 1);
      }, function() { return attempt(i + 1); });
    }
    return attempt(0);
  }).catch(function() { return null; });
}

/**
 * The "where should this cover come from" menu, shared by all three editors.
 *
 * There are three places art can be changed — the per-song tag editor, the
 * album editor and the editor for a selection of songs — and the first version
 * of this only reached the first of them. The album editor is the one place a
 * cover most obviously belongs, since a cover is a property of a record rather
 * than of one track, so missing it made the feature look absent.
 *
 * Each editor keeps art differently: the tag editor holds it in a closure, the
 * other two in _pendingArtBase64 with their own preview element. So the menu
 * takes what to do rather than doing it, and the three callers stay as they
 * are in every other respect.
 */
function openCoverArtMenu(song, opts) {
  var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();
  var items = [];

  if (isNat && NativeBridge.fetchImage) {
    items.push({
      icon: '&#10022;', label: 'Find cover art',
      action: function() {
        showToast('Looking for the cover…', 2000);
        lookupCoverArt(song).then(function(found) {
          if (!found) {
            // Plenty of records are not in the database at all, so this is an
            // ordinary outcome rather than a failure. Offer the search.
            return askConfirm({
              title: 'No cover found for this one',
              message: 'Nothing in the database matched it confidently enough.',
              okLabel: 'Search the web', cancelLabel: 'Not now'
            }).then(function(yes) {
              if (yes) searchCoverArtOnWeb(song);
            });
          }
          // One question, and only the one that protects work already done:
          // is it all right to replace a cover that is already here. The shape
          // and the size are the app's problem, not something to hand back to
          // the person as a decision — the plugin squares and sizes a found
          // cover exactly as the picker squares and sizes a chosen one, so
          // there is nothing left to warn about.
          var ask = (opts.hasArt && opts.hasArt())
            ? askConfirm({
                title: 'There is already a cover here',
                message: 'Replace it with the one just found?',
                okLabel: 'Replace', cancelLabel: 'Keep mine'
              })
            : Promise.resolve(true);
          return ask.then(function(yes) {
            if (!yes) return;
            opts.apply(found.data);
            showToast('Cover found — Save to keep it', 3000);
          });
        });
      }
    });
  }

  items.push({
    icon: '&#128269;', label: 'Search the web for it',
    action: function() { searchCoverArtOnWeb(song); }
  });
  items.push({
    // A framed picture, not a camera: this opens the gallery to pick a file
    // that is already there, it does not take a photo.
    icon: '&#128444;&#65039;', label: 'Choose from phone',
    action: function() { opts.choosePhoto(); }
  });

  openBottomSheet('<div class="bs-info"><div class="bs-name">Cover art</div>'
    + '<div class="bs-meta">' + escHtml(opts.subtitle || song.album || song.title || '')
    + '</div></div>', items);
}

/**
 * Open a picture search for this record in Chrome.
 *
 * What this replaces is typing the album name into Google by hand, so it is
 * the same search, already typed, on the images tab. Chrome by name because
 * the results get opened and saved from there afterwards and that is the
 * browser those steps are done in; an in-app browser would be a dead end, and
 * whichever browser Android picks might be too.
 */
function searchCoverArtOnWeb(song) {
  var bits = [];
  var who = (song.albumArtist || song.artist || '').replace(/^unknown( artist)?$/i, '').trim();
  var what = (song.album || '').replace(/^unknown album$/i, '').trim();
  if (who)  bits.push(who);
  if (what) bits.push(what);
  if (!bits.length && song.title) bits.push(song.title);
  if (!bits.length) { showToast('Nothing to search for — fill in the artist or album first', 3000); return; }

  var url = 'https://www.google.com/search?tbm=isch&q='
          + encodeURIComponent(bits.join(' ') + ' album cover');

  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative() && NativeBridge.openExternal) {
    NativeBridge.openExternal(url, NativeBridge.CHROME).catch(function() {
      showToast('Could not open the browser', 3000);
    });
  } else {
    window.open(url, '_blank');
  }
}

/**
 * The song as the editor currently shows it, not as it was stored.
 *
 * AI Fill was handed the song object the editor was opened with, so it always
 * searched the OLD tags. Correcting a misspelt album in the box and pressing
 * AI Fill again looked up the misspelling again and came back with nothing —
 * reported as the button being "stubborn": you had typed the record's exact
 * name and it still said no. Whatever is in the boxes is the user's best
 * information about the record, so that is what gets searched.
 *
 * Falls back to the stored value per field, so a box the editor does not have
 * behaves as it always did.
 */
function _songFromEditor(song) {
  function box(id, fallback) {
    var el = document.getElementById(id);
    if (!el) return fallback || '';
    var v = String(el.value || '').trim();
    return v || fallback || '';
  }
  var edited = {};
  Object.keys(song).forEach(function(k) { edited[k] = song[k]; });
  edited.title       = box('teTitle',       song.title);
  edited.artist      = box('teArtist',      song.artist);
  edited.album       = box('teAlbum',       song.album);
  edited.albumArtist = box('teAlbumArtist', song.albumArtist);
  edited.year        = box('teYear',        song.year);
  edited.genre       = box('teGenre',       song.genre);
  return edited;
}

// Primary AI Fill: MusicBrainz first (free, always), Gemini fills remaining gaps if key set.
/**
 * What to say after an AI Fill.
 *
 * The year is the field that most often cannot be found, and an empty year box
 * looks exactly like one that was never filled — so when it does not come back,
 * say so rather than leaving it to be guessed at.
 */
function fillResultToast(r) {
  var got = [r.year, r.genre, r.releaseType].filter(Boolean).join(' · ');
  return '✓ ' + (got || 'Filled') + (r.year ? '' : ' — no year found');
}

function aiFill(song) {
  // Both lookups get the tidied album name, not the raw one.
  //
  // The editor showed "II" while the search was still being run on
  // "Album_-_II", which matches no release anywhere — so a famous album came
  // back with no year, and the genre only arrived because the artist fallback
  // caught it. Whatever the file was named, the lookups should be asked about
  // the record.
  var lookupSong = song;
  var tidyAlbum = cleanFilenameAlbum(song.album || '');
  if (tidyAlbum !== (song.album || '')) {
    lookupSong = {};
    Object.keys(song).forEach(function(k) { lookupSong[k] = song[k]; });
    lookupSong.album = tidyAlbum;
  }

  // Run both at once. They do not depend on each other — the merge below is
  // what decides precedence — and asking one after the other made every fill
  // wait out the database before the model had even been asked.
  var mbP  = lookupMusicBrainz(lookupSong).catch(function() { return null; });
  var gemP = apiKey ? callGeminiTag(lookupSong).catch(function() { return null; })
                    : Promise.resolve(null);

  return Promise.all([mbP, gemP]).then(function(both) {
    var mb = both[0], gem = both[1];
    // MusicBrainz wins on overlapping fields (database > AI guess)
    var merged = {};
    if (gem) Object.keys(gem).forEach(function(k) { if (gem[k]) merged[k] = gem[k]; });
    if (mb)  Object.keys(mb).forEach(function(k)  { if (mb[k])  merged[k] = mb[k];  });

    // The music database says who a release is credited to, but calls that the
    // album artist — a release has no separate per-track artist for it to give.
    // So a song with no artist at all stayed that way unless the AI happened to
    // answer, which is exactly the case that matters: an album that arrived
    // untagged has no artist anywhere to borrow from, and the database is the
    // only thing that knows. Whoever the record is by is the right answer for
    // the tracks on it.
    // Whichever of the two answered, the genre is spelled the same way the rest
    // of the library spells it. The model is asked for a specific subgenre and
    // writes it however it likes; the database writes lowercase free text.
    if (merged.genre) merged.genre = canonicalGenre(merged.genre);

    if (!merged.artist && merged.albumArtist) merged.artist = merged.albumArtist;

    // Last resort, and only for a song that has no artist of its own: the album
    // title often names the artist outright. A bootleg compilation is in no
    // database, so this is the only thing that answers for one.
    if (!merged.artist && isUnknownArtistName(song.artist)) {
      var fromTitle = artistFromAlbumName(lookupSong.album);
      if (fromTitle) merged.artist = fromTitle;
    }
    return merged;
  });
}

// Try each model in _GEMINI_MODELS order; cache the first one that responds successfully.
// Ask the API which models this key can actually use, rather than guessing from a
// hardcoded list that goes stale every time Google renames or retires one. The
// list below is kept only as a fallback for when this call itself fails.
/**
 * Send a request to the Gemini API with the key attached the documented way.
 *
 * The key used to go on the URL as ?key=. Google is retiring that: keys issued
 * by AI Studio since mid-2026 begin "AQ." instead of "AIza" and are refused on
 * the query parameter outright, and standard AIza keys stop working in
 * September 2026. The x-goog-api-key header carries both kinds.
 *
 * The query parameter survives only as a fallback. A custom header needs a CORS
 * preflight, and if a WebView on some device cannot get one through, an older
 * key should still work rather than the app simply stopping.
 */
function _geminiFetch(url, init, key) {
  init = init || {};
  var opts = {}, k;
  for (k in init) opts[k] = init[k];
  opts.headers = {};
  for (k in (init.headers || {})) opts.headers[k] = init.headers[k];
  opts.headers['x-goog-api-key'] = key;
  return fetch(url, opts).catch(function(err) {
    if (err && err.name === 'TypeError') {
      var sep = url.indexOf('?') === -1 ? '?' : '&';
      return fetch(url + sep + 'key=' + encodeURIComponent(key), init);
    }
    throw err;
  });
}

/**
 * The shapes the Interactions API might want its request in.
 *
 * This endpoint is new enough that it is absent from Google's published
 * discovery document, so its exact field names cannot be confirmed from
 * anywhere authoritative. Rather than commit to one guess and ship a break,
 * the plausible shapes are tried in order: Google names the field it did not
 * like, which is how a wrong guess is told apart from a real failure, and the
 * shape it accepts is remembered.
 */
function _geminiInteractionBodies(model, text) {
  return [
    { model: model, input: text },
    { model: model, input: [{ role: 'user', content: [{ type: 'text', text: text }] }] },
    { model: model, contents: [{ parts: [{ text: text }] }] }
  ];
}

// Google complaining about the request body, rather than about the key, the
// model, or the quota. Only this means "try the next shape".
function _geminiIsBodyComplaint(msg) {
  return /Invalid JSON payload|Unknown name|Cannot find field|Invalid value at|is required|Proto field/i.test(msg || '');
}

/**
 * Ask one model for text, over whichever endpoint it will answer on.
 *
 * :generateContent is tried first because it is what every existing model
 * takes. A model that refuses it says so by name — "This model only supports
 * Interactions API" — and the same request goes to /interactions instead. The
 * endpoint that worked is remembered so the refusal is paid for only once.
 */
function _geminiCall(model, key, text, wantJson, signal) {
  function post(url, body) {
    return _geminiFetch(url, {
      method: 'POST',
      signal: signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }, key).then(function(res) {
      return res.text().then(function(raw) {
        var d = null; try { d = JSON.parse(raw); } catch(e) {}
        // The interactions endpoint answers with a single-element array.
        if (Array.isArray(d)) d = d[0];
        var msg = (d && d.error && d.error.message) ? d.error.message : raw.substring(0, 200);
        return { status: res.status, data: d, raw: raw, msg: msg };
      });
    });
  }

  function remember(name, value, key2) {
    if (name !== value) { try { localStorage.setItem(key2, value); } catch(e) {} }
    return value;
  }

  function viaInteractions(bodyIdx, mayFallBack) {
    var bodies = _geminiInteractionBodies(model, text);
    if (bodyIdx >= bodies.length) {
      var gone = new Error('The Interactions API would not accept any request this app knows how to make');
      gone.status = 400;
      return Promise.reject(gone);
    }
    return post(_GEMINI_INTERACTIONS, bodies[bodyIdx]).then(function(r) {
      if (r.status === 200) {
        _geminiTransport = remember(_geminiTransport, 'interactions', 'gemini_transport');
        if (_geminiBodyIdx !== bodyIdx) {
          _geminiBodyIdx = bodyIdx;
          try { localStorage.setItem('gemini_body_idx', String(bodyIdx)); } catch(e) {}
        }
        return { data: r.data, raw: r.raw };
      }
      if (r.status === 400 && _geminiIsBodyComplaint(r.msg)) return viaInteractions(bodyIdx + 1, mayFallBack);
      // The remembered endpoint was learned from a different model. Ask the
      // other one before calling this a failure, rather than holding a model
      // to a choice that was never made for it.
      if (mayFallBack && (r.status === 400 || r.status === 404)) return viaGenerateContent(false);
      var err = new Error(r.msg);
      err.status = r.status;
      throw err;
    });
  }

  function viaGenerateContent(mayFallBack) {
    return post(_GEMINI_BASE + model + ':generateContent', {
      contents: [{ parts: [{ text: text }] }],
      generationConfig: { responseMimeType: wantJson ? 'application/json' : 'text/plain' }
    }).then(function(r) {
      if (r.status === 200) {
        _geminiTransport = remember(_geminiTransport, 'generate', 'gemini_transport');
        return { data: r.data, raw: r.raw };
      }
      if (mayFallBack !== false && /Interactions API/i.test(r.msg)) {
        return viaInteractions(_geminiBodyIdx, false);
      }
      var err = new Error(r.msg);
      err.status = r.status;
      throw err;
    });
  }

  return (_geminiTransport === 'interactions')
    ? viaInteractions(_geminiBodyIdx, true)
    : viaGenerateContent(true);
}

/**
 * The generated text, wherever this response happens to keep it.
 *
 * The two endpoints answer in different shapes, and rather than hardcode one
 * and break on the next change, the known paths are tried in turn and a plain
 * walk over the response is the last resort.
 */
function _geminiExtractText(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.output_text === 'string' && data.output_text) return data.output_text;

  var c = data.candidates && data.candidates[0];
  if (c && c.content && c.content.parts) {
    var joined = c.content.parts.map(function(part) {
      return (part && typeof part.text === 'string') ? part.text : '';
    }).join('');
    if (joined) return joined;
  }

  var steps = data.steps || (data.interaction && data.interaction.steps);
  if (Array.isArray(steps)) {
    var acc = '';
    steps.forEach(function(st) {
      if (!st) return;
      var content = st.content || st.model_output || st.modelOutput;
      if (!content) return;
      (Array.isArray(content) ? content : [content]).forEach(function(item) {
        if (item && typeof item.text === 'string' && (!item.type || /text/i.test(item.type))) {
          acc += item.text;
        }
      });
    });
    if (acc) return acc;
  }

  var found = [];
  (function walk(node, depth) {
    if (!node || depth > 8 || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(function(n) { walk(n, depth + 1); }); return; }
    if (typeof node.text === 'string' && node.text) found.push(node.text);
    Object.keys(node).forEach(function(k) {
      if (k !== 'text' && node[k] && typeof node[k] === 'object') walk(node[k], depth + 1);
    });
  })(data, 0);
  return found.join('');
}

// The interactions endpoint is not asked for a JSON mime type, so its answer
// can arrive wrapped in a markdown fence or with a sentence around it.
function _geminiParseJson(text) {
  var t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); } catch(e) {}
  var first = t.search(/[[{]/);
  var last = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (first !== -1 && last > first) {
    try { return JSON.parse(t.substring(first, last + 1)); } catch(e2) {}
  }
  return null;
}

function _geminiListModels(key) {
  return _geminiFetch(_GEMINI_LIST, null, key).then(function(res) {
    return res.text().then(function(raw) {
      var d = null; try { d = JSON.parse(raw); } catch(e) {}
      if (!res.ok) {
        var m = (d && d.error && d.error.message) ? d.error.message : raw.substring(0, 200);
        var err = new Error(m);
        err.status = res.status;
        return Promise.reject(err);
      }
      return (d && d.models) || [];
    });
  });
}

// Reject a key that cannot possibly work before spending a network round trip on
// it. A key pasted on a phone is far more often truncated by the paste than
// rejected by Google, and "cut short" is an answer the person can act on, where
// Google's reply for the same mistake is only "API key not valid".
// Both shapes of key Google issues. "AQ." keys are the new auth keys AI Studio
// hands out now; "AIza" keys are the older standard ones, which Google retires
// in September 2026. Anything else is not a key, and saying which is which is
// the difference between a useful message and a wrong one.
var _GEMINI_KEY_RE = /(AQ\.[0-9A-Za-z._-]{20,120}|AIza[0-9A-Za-z_-]{35})/;

// Describe a key that cannot be one, before spending a network round trip on
// it. This is only ever an observation: the key is sent to Google regardless,
// because this app already once refused a perfectly good key for not matching
// a shape Google had quietly changed.
function _geminiKeyShapeProblem(key) {
  key = String(key || '');
  if (!key) return 'No key entered.';
  if (/^AQ\.[0-9A-Za-z._-]{20,120}$/.test(key)) return '';
  if (/^AIza[0-9A-Za-z_-]{35}$/.test(key)) return '';
  var head = key.substring(0, 12).replace(/[^\x20-\x7E]/g, '?');
  var cause = /^https?:/i.test(key)
    ? 'That is a web address. A long-press copies the link of the row the key sits in rather than the key itself \u2014 use the copy button beside the key.'
    : 'Copy it again with the copy button beside the key.';
  return 'This does not look like a Gemini key. What is saved is ' + key.length +
    ' characters starting with \u201c' + head + '\u201d. A key starts with either AQ. or AIza. ' + cause +
    ' It will still be tried, in case Google has changed the format again.';
}

// Pull the key out of whatever was pasted. A paste made on a phone arrives with
// a label around it, a stray quote, or an invisible formatting character that
// trim() does not touch and that nobody can see in the box \u2014 any of which
// would leave a perfectly good key looking malformed.
function _geminiCleanKey(raw) {
  var s = String(raw || '')
    .replace(/[\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/\s+/g, '');
  var m = _GEMINI_KEY_RE.exec(s);
  return m ? m[0] : s;
}

// Turn Google's wording into something that names the actual next step. The raw
// text is still shown underneath, so nothing is hidden by this.
function _geminiExplain(err) {
  if (!err) return 'Unknown error.';
  if (err.name === 'TypeError' || err.name === 'AbortError') {
    return 'Could not reach Google. Check WiFi or mobile data, then try again.';
  }
  var msg = err.message || String(err);
  // Google answers "API key not valid" for anything it does not recognise. When
  // what was saved was not shaped like a key either, that says more about why.
  if (err.shape && /API[_ ]key not valid|API_KEY_INVALID/i.test(msg)) {
    return err.shape + '\n\nGoogle also rejected it.';
  }
  // "Requests from this Android client application are blocked" \u2014 the key
  // was locked to an app or a website in Google Cloud, and this app cannot
  // present the credentials it wants.
  if (/Requests from this|client application|referer|IP address/i.test(msg)) {
    return 'This key is locked to a particular app or website, so it will not answer here. Make a plain key at aistudio.google.com/apikey with "Create API key", and do not add any restrictions to it.';
  }
  if (/has not been used in project|SERVICE_DISABLED|is disabled|are blocked|is blocked/i.test(msg)) {
    return 'The key is fine, but its Google project does not have the Gemini API switched on. Easiest fix: go to aistudio.google.com/apikey, press "Create API key", and let it make its own project rather than picking one of yours.';
  }
  if (/API[_ ]key not valid|API_KEY_INVALID/i.test(msg)) {
    return 'Google rejected this key. Copy it again from aistudio.google.com/apikey — press the copy button, do not select it by hand.';
  }
  if (/API key expired|key.*expired/i.test(msg)) {
    return 'This key has expired. Create a new one at aistudio.google.com/apikey.';
  }
  if (/restrict/i.test(msg)) {
    return 'This key is restricted to certain apps or websites, so it will not answer here. Make a plain key at aistudio.google.com/apikey instead.';
  }
  if (/quota|RESOURCE_EXHAUSTED/i.test(msg) || err.status === 429) {
    return 'This key has used up its free requests for now. It should work again later.';
  }
  if (/billing|consumer.*not.*enabled/i.test(msg)) {
    return 'Google is asking for billing on this key’s project. A key made at aistudio.google.com/apikey uses the free tier and does not need it.';
  }
  if (/unregistered callers|without established identity/i.test(msg)) {
    return 'The key did not reach Google with the request. Set the key again from the menu.';
  }
  return msg;
}

// Rank the models a key can use, best first. Flash models are preferred: they are
// fast and the free tier allows far more of them.
function _geminiRankModels(models) {
  var usable = models.filter(function(m) {
    return m.supportedGenerationMethods &&
           m.supportedGenerationMethods.indexOf('generateContent') !== -1;
  }).map(function(m) {
    return String(m.name || '').replace(/^models\//, '');
  }).filter(function(n) {
    // deep-research models answer only on the interactions endpoint and take
    // minutes to reply; they are the wrong tool for tagging one song.
    return n && !/embedding|aqa|vision|image|tts|audio|live|realtime|native|deep.?research|computer.?use|robotics/i.test(n);
  });
  function score(n) {
    var s = 0;
    // A Gemini model is what is being asked for. Whatever else sits on an
    // account — a research preview, another family entirely — is a worse bet
    // for tagging a whole library, however new it looks.
    if (/gemini/i.test(n))  s += 2000;
    if (/flash/i.test(n))   s += 1000;
    if (/lite/i.test(n))    s -= 300;
    if (/preview|experiment|thinking|[-_]exp(?:[-_]|$)/i.test(n)) s -= 800;
    // The version, and only the version. A date in a name — "05-2026" — used
    // to be read as version 5.2026 and scored above everything else on the
    // account, which is how a dated preview beat gemini-2.5-flash outright.
    var v = /(\d+)\.(\d+)/.exec(n);
    if (v) s += Math.min((+v[1]) * 10 + (+v[2]), 99);
    else {
      var major = /gemini-(\d+)/i.exec(n);
      if (major) s += Math.min((+major[1]) * 10, 99);
    }
    return s;
  }
  usable.sort(function(a, b) { return score(b) - score(a); });
  return usable;
}

// A key is rejected outright, rather than blamed on the model, so an invalid key
// is not reported as "no usable model" after pointlessly probing every candidate.
function _geminiIsKeyError(status, msg) {
  if (status === 401 || status === 403) return true;
  // Matched on the phrases Google actually uses for a key or project fault. A
  // bare /permission/ once matched here too, which quietly swallowed errors
  // about one model and reported them as a dead key.
  return /API[_ ]key not valid|API_KEY_INVALID|API key expired|PERMISSION_DENIED|SERVICE_DISABLED|has not been used in project|unregistered callers/i
    .test(msg || '');
}

/**
 * Find a model that genuinely answers generateContent for this key.
 *
 * The listing cannot be taken at its word: models advertise support for
 * generateContent and then refuse it — "This model only supports Interactions
 * API" — so each candidate is proved with a real request and the first that
 * answers is remembered.
 *
 * The listing is an aid, not a requirement. It used to be the only source of
 * candidates, which made one failed request — a blocked network, a project with
 * the API switched off — end the whole check without a single model ever being
 * tried. Its models now go in front of the built-in list rather than replacing
 * it, so the check still runs when the listing does not.
 */
function _geminiFindWorkingModel(key) {
  if (_geminiModel) return Promise.resolve(_geminiModel);
  // What the key looks like is advice, not a verdict. The key is always sent to
  // Google, because the day Google issues a key in a different shape this check
  // would otherwise refuse a working one with no way to overrule it. The
  // observation is kept only to explain a refusal Google words unhelpfully.
  var shape = _geminiKeyShapeProblem(key);

  return _geminiListModels(key).then(function(models) {
    return { cands: _geminiRankModels(models), listErr: null };
  }, function(err) {
    // Only an unmistakably dead key ends things here. A 403 on the listing is
    // not one: the new AQ. auth keys carry scoped permissions and may simply
    // not be allowed to list models, and treating that as a verdict would
    // abandon the check without ever asking the model itself.
    if (/API[_ ]key not valid|API_KEY_INVALID|API key expired/i.test(err.message || '')) {
      if (shape) err.shape = shape;
      throw err;
    }
    return { cands: [], listErr: err };
  }).then(function(r) {
    var cands = r.cands.slice();
    _GEMINI_MODELS.forEach(function(m) {
      if (cands.indexOf(m) === -1) cands.push(m);
    });
    var lastErr = r.listErr;
    var tried = 0;

    function attempt(i) {
      if (i >= cands.length) {
        var done = lastErr || new Error('No usable model found for this key');
        if (tried > 1) done.message = done.message + ' (tried ' + tried + ' models)';
        return Promise.reject(done);
      }
      var model = cands[i];
      tried++;
      return _geminiCall(model, key, 'Reply with the single word: ready', false).then(function() {
        _geminiModel = model;
        try { localStorage.setItem('gemini_model', model); } catch(e) {}
        return model;
      }, function(err) {
        if (err && err.name === 'TypeError') {
          // A dropped connection on one probe is not a verdict on the key.
          if (!lastErr) lastErr = err;
          return attempt(i + 1);
        }
        if (_geminiIsKeyError(err.status, err.message)) {
          if (shape) err.shape = shape;
          return Promise.reject(err);
        }
        // The first failure is the one worth reporting. Later candidates come
        // from the built-in list and answer "model not found", which says
        // nothing about why the key itself did not work.
        if (!lastErr) lastErr = err;
        // 400 and 404 mean this particular model will not serve us — move on.
        if (err.status === 400 || err.status === 404) return attempt(i + 1);
        return Promise.reject(err);
      });
    }
    return attempt(0);
  });
}

function _geminiRequest(prompt, modelIdx, _retried) {
  if (!apiKey) return Promise.resolve(null);
  if (_geminiModel || modelIdx) return _geminiRequestFromList(prompt, modelIdx, _retried);
  return _geminiFindWorkingModel(apiKey)
    .then(function() { return _geminiRequestFromList(prompt, 0, _retried); })
    .catch(function() { return _geminiRequestFromList(prompt, 0, _retried); });
}

function _geminiRequestFromList(prompt, modelIdx, _retried) {
  if (!apiKey) return Promise.resolve(null);
  modelIdx = modelIdx || 0;
  if (modelIdx >= _GEMINI_MODELS.length) return Promise.reject(new Error('No working Gemini model found'));
  var model = _geminiModel || _GEMINI_MODELS[modelIdx];
  var ctrl = new AbortController();
  var tid = setTimeout(function() { ctrl.abort(); }, 60000);

  return _geminiCall(model, apiKey, prompt, true, ctrl.signal).then(function(res) {
    clearTimeout(tid);
    var text = _geminiExtractText(res.data);
    if (!text) {
      var cand = res.data && res.data.candidates && res.data.candidates[0];
      var blocked = res.data && res.data.promptFeedback && res.data.promptFeedback.blockReason;
      if (blocked) return Promise.reject(new Error('Blocked: ' + blocked));
      return Promise.reject(new Error('Empty response (finish: ' +
        ((cand && cand.finishReason) || '?') + ')'));
    }
    // This model works — cache it so we skip the discovery next time.
    if (!_geminiModel) { _geminiModel = model; localStorage.setItem('gemini_model', model); }
    var parsed = _geminiParseJson(text);
    if (parsed === null) return Promise.reject(new Error('Bad JSON: ' + text.substring(0, 80)));
    return parsed;
  }, function(err) {
    clearTimeout(tid);
    if (err && err.name === 'AbortError') return Promise.reject(new Error('Timed out after 60s — check internet connection'));
    if (err && err.name === 'TypeError') return Promise.reject(new Error('Network error — can\'t reach Gemini. Is mobile data/WiFi on?'));

    var msg = err.message || String(err);
    // A model that is gone, renamed, or will not serve this key is not a
    // failure of the request — try the next one, unless one is already known
    // to work, in which case the error is real.
    if (!_geminiModel && (err.status === 404 ||
        /deprecated|only supports|no longer available|Please update|not found/i.test(msg))) {
      return _geminiRequestFromList(prompt, modelIdx + 1, _retried);
    }
    if (err.status === 429) {
      if (_retried) return Promise.reject(new Error('HTTP 429: ' + msg));
      return new Promise(function(resolve) { setTimeout(resolve, 22000); })
        .then(function() { return _geminiRequestFromList(prompt, modelIdx, true); });
    }
    if (err.status) return Promise.reject(new Error('HTTP ' + err.status + ': ' + msg));
    return Promise.reject(err);
  });
}

function callGeminiTag(song, _retried) {
  if (!apiKey) return Promise.resolve({});
  var ctx = '';
  if (song.title  && !/^unknown/i.test(song.title))  ctx += 'Title: '  + song.title  + '\n';
  if (song.artist && !/^unknown/i.test(song.artist)) ctx += 'Artist: ' + song.artist + '\n';
  if (song.album  && !/^unknown/i.test(song.album))  ctx += 'Album: '  + song.album  + '\n';
  // 1970 = Unix epoch / corrupt ID3 date — treat as missing
  if (song.year && String(song.year).trim() !== '1970') ctx += 'Year: ' + song.year + '\n';
  // Genre intentionally omitted from context — let Gemini determine it fresh from title/artist/album
  if (song.track) ctx += 'Track: ' + song.track + '\n';

  var prompt = _GEMINI_EXPERTISE
    + (ctx ? 'Known file tags (may be incomplete or wrong):\n' + ctx + '\n' : '')
    + 'Filename: ' + (song.fn || '') + '\n\n'
    + _GEMINI_TAG_RULES
    + '\nReturn ONLY a JSON object with exactly these keys — no markdown, no explanation:\n'
    + '{"title":"","artist":"","album":"","albumArtist":"","trackNumber":"","year":"","genre":"","releaseType":"","featuredArtists":""}';

  return _geminiRequest(prompt);
}

// ─── Edit Modals ───

function openSongEditModal(songId, songKey) {
  var song = songFromRow(songId, songKey);
  if (!song) { showToast('That song is no longer in the library', 2500); return; }
  var modal = document.getElementById('editModal');
  var overlay = document.getElementById('editOverlay');
  var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();

  // Art fallback
  var g = getGrad(song.album || song.title || '');
  var init = (song.album || song.title || '?').split(' ').map(function(w) { return w[0] || ''; }).join('').substring(0, 2).toUpperCase() || '?';

  // Build release-type chips outside the HTML string to avoid leading-+ syntax error
  var typeChipsHtml = ['Album','Mixtape','EP','Single'].map(function(t) {
    return '<button class="te-chip' + ((song.type || 'Album') === t ? ' active' : '') + '" data-type="' + t + '">' + t + '</button>';
  }).join('');
  var artSrc = isNat
    ? (song.art && (song.art.startsWith('http://localhost') || song.art.startsWith('data:')) ? song.art : '')
    : (song.art || '');

  // Full-screen mode: add tag-editor class, hide the dim overlay
  modal.classList.add('tag-editor');
  modal.classList.remove('hidden');
  overlay.classList.add('hidden');

  modal.innerHTML =
    '<div class="te-header">'
  +   '<button class="te-ai-btn" id="teAiBtn">&#10024; AI Fill</button>'
  +   '<span class="te-title">Tag editor</span>'
  +   '<button class="te-close-btn" id="teClose">&times;</button>'
  + '</div>'
  + '<div class="te-body">'
  +   '<div class="te-art-section">'
  +     '<div class="te-art-wrap" id="teArtWrap">'
  +       '<div class="te-art-bg" style="background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ')">' + escHtml(init) + '</div>'
  +       (artSrc ? '<img class="te-art-img" id="teArtImg" src="' + escHtml(artSrc) + '" onerror="this.style.display=\'none\'">' : '')
  +       '<button type="button" class="te-art-pencil" id="teArtPencil" title="Change art" aria-label="Change art">&#9998;</button>'
  +     '</div>'
  +     '<input type="file" id="teArtFile" accept="image/*" style="display:none">'
  +   '</div>'
  +   '<div class="te-fields">'
  +     '<div class="te-field"><div class="te-label">Title</div>'
  +       '<input class="te-input" id="teTitle" value="' + escHtml(song.title) + '">'
  +       '<div class="te-ai-hint" id="teTitleHint"></div></div>'
  +     '<div class="te-field"><div class="te-label">Artist</div>'
  +       '<input class="te-input" id="teArtist" value="' + escHtml(song.artist) + '">'
  +       '<div class="te-ai-hint" id="teArtistHint"></div></div>'
  +     '<div class="te-field"><div class="te-label">Album</div>'
  +       '<input class="te-input" id="teAlbum" value="' + escHtml(cleanFilenameAlbum(song.album)) + '">'
  +       '<div class="te-ai-hint" id="teAlbumHint"></div></div>'
  +     '<div class="te-field"><div class="te-label">Album Artist</div>'
  +       '<input class="te-input" id="teAlbumArtist" value="' + escHtml(song.albumArtist || '') + '">'
  +       '<div class="te-ai-hint" id="teAlbumArtistHint"></div></div>'
  +     '<div class="te-row">'
  +       '<div class="te-field"><div class="te-label">Year</div>'
  +         '<input class="te-input" id="teYear" value="' + escHtml(song.year || '') + '" placeholder="Not set">'
  +         '<div class="te-ai-hint" id="teYearHint"></div></div>'
  +       '<div class="te-field"><div class="te-label">Genre</div>'
  +         '<input class="te-input" id="teGenre" value="' + escHtml(cleanFileGenre(song.genre)) + '" placeholder="Hip-Hop">'
  +         '<div class="te-ai-hint" id="teGenreHint"></div></div>'
  +     '</div>'
  +     '<div class="te-row">'
  +       '<div class="te-field"><div class="te-label">Track #</div>'
  +         '<input class="te-input" id="teTrack" type="number" value="' + (song.track || '') + '" placeholder="1" min="1">'
  +         '<div class="te-ai-hint" id="teTrackHint"></div></div>'
  +       '<div class="te-field"><div class="te-label">Featured</div>'
  +         '<input class="te-input" id="teFeat" value="' + escHtml(song.feat || '') + '" placeholder="Artist name">'
  +         '<div class="te-ai-hint" id="teFeatHint"></div></div>'
  +     '</div>'
  +     '<div class="te-field"><div class="te-label">Release Type</div>'
  +       '<div class="te-type-row">' + typeChipsHtml
  +         '<button class="te-resync" id="teResyncBtn" title="Look this song up and fetch its lyrics, timed if a timed version exists">'
  +         '</button>'
  +       '</div>'
  +     '</div>'
  +     '<div class="te-field"><div class="te-label">Lyrics</div>'
  +       '<textarea class="te-lyrics" id="teLyrics" placeholder="Paste lyrics here (supports [mm:ss.xx] LRC format)…" rows="5">'
  +       escHtml(song.syncedLyrics || song.lyrics || '') + '</textarea></div>'
  +   '</div>'
  + '</div>'
  + '<div class="te-footer">'
  +   '<button class="te-btn-cancel" id="teCancelBtn">Cancel</button>'
  +   '<button class="te-btn-delete" id="teDeleteBtn" style="background:#c0392b;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-size:15px;font-weight:600;cursor:pointer;">&#128465; Delete</button>'
  +   '<button class="te-btn-save" id="teSaveBtn">Save</button>'
  + '</div>';

  var selectedType = song.type || 'Album';
  var pendingArt = null; // data: URL when user picks a replacement image

  // Release-type chips
  var activeChip = modal.querySelector('.te-chip[data-type="' + selectedType + '"]');
  if (activeChip) activeChip.classList.add('active');
  modal.querySelectorAll('.te-chip').forEach(function(btn) {
    btn.onclick = function() {
      if (activeChip) activeChip.classList.remove('active');
      selectedType = btn.dataset.type;
      btn.classList.add('active');
      activeChip = btn;
    };
  });

  // Resynchronize — fetch lyrics that carry timestamps.
  //
  // Lyrics only follow the song when they are stored in LRC form, with a
  // [mm:ss.xx] stamp on each line. Lyrics that came off the file's own tags, or
  // that LRCLIB only had a plain version of, have no stamps and simply sit
  // there while the song plays. Worse, the automatic fetch in Now Playing gives
  // up on a song the moment it has any lyrics at all, so one plain copy meant
  // that song would never be offered a timed one again. This is the way out of
  // that: ask again, on purpose, for this song.
  var resyncBtn = document.getElementById('teResyncBtn');
  // One button, two jobs, so it says which one it is about to do. With an empty
  // box there is nothing to resynchronize and the word would mean nothing to
  // somebody looking for a way to get lyrics at all; with lyrics already in it,
  // "get lyrics" would read as though it were about to replace them.
  function resyncLabel() {
    var box = document.getElementById('teLyrics');
    var has = box && box.value.trim();
    return '\u21bb ' + (has ? 'Resynchronize' : 'Get lyrics');
  }
  if (resyncBtn) {
    resyncBtn.innerHTML = resyncLabel();
    var lyricsTa = document.getElementById('teLyrics');
    // Typing or pasting changes which job it is, so the label follows along.
    if (lyricsTa) lyricsTa.addEventListener('input', function() {
      if (!resyncBtn.disabled) resyncBtn.innerHTML = resyncLabel();
    });
  }
  if (resyncBtn) resyncBtn.onclick = function() {
    var ta = document.getElementById('teLyrics');
    // Read the names off the form, not off the song: a title the user has just
    // corrected is the one worth searching with.
    var probe = {
      title:       (document.getElementById('teTitle').value || '').trim(),
      artist:      (document.getElementById('teArtist').value || '').trim(),
      albumArtist: (document.getElementById('teAlbumArtist').value || '').trim()
    };
    if (!probe.title || !(probe.artist || probe.albumArtist)) {
      showToast('Needs a title and an artist to search with');
      return;
    }
    resyncBtn.disabled = true;
    resyncBtn.innerHTML = '\u21bb Searching…';
    var done = function(msg) {
      resyncBtn.disabled = false;
      resyncBtn.innerHTML = resyncLabel();   // the box may have just been filled
      if (msg) showToast(msg, 3000);
    };
    fetchLRCLibLyrics(probe).then(function(result) {
      if (result && result.syncedLyrics) {
        if (ta) ta.value = result.syncedLyrics;
        done('Timed lyrics found — press Save');
      } else if (result && result.plainLyrics) {
        // No timed version exists. If the box already holds lyrics, leave them:
        // swapping them for another copy that also will not move loses any
        // wording the user corrected and gains nothing. If the box is empty
        // there is nothing to lose and having the words beats having none, so
        // the same button doubles as a plain fetch.
        if (ta && !ta.value.trim()) {
          ta.value = result.plainLyrics;
          done('Found lyrics, but no timed version — press Save');
        } else {
          done('Only an untimed version exists for this one');
        }
      } else {
        // A failed lookup and a failed connection come back the same way here,
        // and "check the title and artist" would send someone editing tags that
        // were never the problem.
        done(navigator.onLine === false
          ? 'No connection — looking up lyrics needs the internet'
          : 'No lyrics found — check the title and artist');
      }
    }).catch(function() { done('Could not reach the lyrics service'); });
  };

  // Show a cover in the editor, wherever it came from.
  function showPendingArt(dataUrl) {
    pendingArt = dataUrl;
    var wrap = document.getElementById('teArtWrap');
    if (!wrap) return;
    var img = wrap.querySelector('.te-art-img');
    if (img) {
      img.style.display = '';
      img.src = dataUrl;
    } else {
      img = document.createElement('img');
      img.className = 'te-art-img';
      img.src = dataUrl;
      wrap.insertBefore(img, wrap.querySelector('.te-art-pencil'));
    }
  }

  // Is there already a cover here? Replacing one is never done without asking:
  // these are often picked by hand, and getting a worse one back automatically
  // would be a poor trade.
  function hasArtAlready() {
    return !!(pendingArt || (song.art && song.art.indexOf('data:') === 0) || song.albumArtUri);
  }

  function confirmReplaceArt() {
    if (!hasArtAlready()) return true;
    return confirm('This song already has a cover.\n\nReplace it with the one just found?');
  }

  // The pencil used to be a label that went straight to the file picker. It
  // offers the other two ways of getting a cover now, with that same picker
  // kept as the last entry — the one that always works.
  document.getElementById('teArtPencil').onclick = function() {
    // Search what the boxes say, not what was stored — correcting the album
    // name and then asking for the cover searched the old name, so a record
    // as well known as "Born Again" could come back with nothing.
    openCoverArtMenu(_songFromEditor(song), {
      subtitle: song.title || song.fn || '',
      hasArt: hasArtAlready,
      apply: showPendingArt,
      choosePhoto: function() { document.getElementById('teArtFile').click(); }
    });
  };

  // Art file picker
  document.getElementById('teArtFile').onchange = function(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    // Picking a file is an explicit choice about this one song, so it replaces
    // what is there without asking — unlike a cover found by lookup.
    reader.onload = function(ev) { showPendingArt(ev.target.result); };
    reader.readAsDataURL(file);
  };

  document.getElementById('teClose').onclick = closeEditModal;
  document.getElementById('teCancelBtn').onclick = closeEditModal;
  document.getElementById('teDeleteBtn').onclick = function() {
    closeEditModal();
    deleteSongsFromDevice([song]);
  };

  function applyFormToSong() {
    song.title       = document.getElementById('teTitle').value.trim();
    song.artist      = document.getElementById('teArtist').value.trim();
    song.album       = document.getElementById('teAlbum').value.trim();
    song.albumArtist = document.getElementById('teAlbumArtist').value.trim();
    song.year        = document.getElementById('teYear').value.trim();
    song.genre       = canonicalGenre(document.getElementById('teGenre').value);
    song.track       = parseInt(document.getElementById('teTrack').value) || 0;
    song.feat        = document.getElementById('teFeat').value.trim();
    song.type        = selectedType;
    if (pendingArt) song.art = pendingArt;
    var lyricsVal = document.getElementById('teLyrics').value.trim();
    if (lyricsVal && parseLRC(lyricsVal).length > 0) {
      song.syncedLyrics = lyricsVal;
      song.lyrics = '';
    } else {
      song.syncedLyrics = '';
      song.lyrics = lyricsVal;
    }
  }

  function finishSave() {
    selectedArtist = null;
    selectedAlbum  = null;
    closeEditModal();
    saveLibrary();
    render();
    showToast('Saved ✓');
    if (showNowPlaying && currentSong && currentSong.id === song.id) {
      currentSong = song;
      renderNowPlaying();
    }
  }

  document.getElementById('teSaveBtn').onclick = function() {
    applyFormToSong();
    saveEdit(song);
    finishSave();
    // On native, persist tags to the actual file immediately
    var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();
    if (!isNat || !song.contentUri) return;
    // If user picked new art, write it; otherwise read the existing art from MediaStore
    var artPromise = (song.art && song.art.startsWith('data:'))
      ? Promise.resolve(song.art)
      : song.albumArtUri
        ? NativeBridge.readAlbumArt(song.albumArtUri, 500).catch(function() { return ''; })
        : Promise.resolve('');
    artPromise.then(function(artBase64) {
      return writeSongFileTags({
        contentUri:   song.contentUri,
        title:        song.title        || '',
        artist:       song.artist       || '',
        album:        song.album        || '',
        year:         song.year         || '',
        genre:        song.genre        || '',
        albumArtist:  song.albumArtist  || '',
        track:        song.track        || 0,
        lyrics:       song.syncedLyrics || song.lyrics || '',
        artBase64:    artBase64         || '',
      });
    }).catch(function() {});  // file write is best-effort; in-app save already confirmed
  };

  // Not gated on a Gemini key. aiFill asks MusicBrainz first, which is free and
  // needs no key, and only uses Gemini to fill what is left — the album editor
  // has always wired its button unconditionally for that reason. Gated here,
  // the button rendered and did nothing on a phone with no key, which is every
  // phone since the app's identity changed, because a backup does not carry the
  // key and the new install starts without one.
  {
    var teAiBtn = document.getElementById('teAiBtn');
    if (teAiBtn) {
      // Ring it if this song is missing anything worth filling.
      _aiBtnSuggest(teAiBtn, song);
      teAiBtn.onclick = function() {
        teAiBtn.disabled = true; teAiBtn.textContent = 'Looking up…';
        teAiBtn.classList.remove('is-suggesting');
        aiFill(_songFromEditor(song)).then(function(result) {
          teAiBtn.disabled = false; teAiBtn.innerHTML = '&#10004; Done';
          var filled = 0;
          [
            { id: 'teTitle',       val: String(result.title           || '').trim() },
            { id: 'teArtist',      val: String(result.artist          || '').trim() },
            { id: 'teAlbum',       val: cleanFilenameAlbum(String(result.album || '').trim()) },
            { id: 'teAlbumArtist', val: String(result.albumArtist     || '').trim() },
            { id: 'teYear',        val: String(result.year            || '').trim() },
            { id: 'teGenre',       val: String(result.genre           || '').trim() },
            { id: 'teFeat',        val: String(result.featuredArtists || '').trim() },
            { id: 'teTrack',       val: result.trackNumber ? String(result.trackNumber) : '' },
          ].forEach(function(f) {
            if (!f.val) return;
            var el = document.getElementById(f.id);
            if (!el) return;
            el.value = f.val;
            el.classList.add('te-ai-filled');
            setTimeout(function() { el.classList.remove('te-ai-filled'); }, 1200);
            filled++;
          });
          if (result.releaseType && ['Album','Mixtape','EP','Single'].indexOf(result.releaseType) !== -1) {
            selectedType = result.releaseType;
            modal.querySelectorAll('.te-chip').forEach(function(b) {
              b.classList.toggle('active', b.dataset.type === result.releaseType);
            });
          }
          if (filled > 0) {
            showToast(fillResultToast(result));
          } else {
            // "Already complete — nothing to fill" was said in two very
            // different situations: the record genuinely had every field, and
            // the lookups found nothing at all. The second is not completeness
            // and saying so sent people hunting for a fault in their tags.
            // Tell them apart, and when there is no key say that the AI half
            // never ran — MusicBrainz alone often has no answer for a mixtape
            // or a bootleg.
            var stillEmpty = ['teArtist', 'teAlbum', 'teYear', 'teGenre'].filter(function(id) {
              var el = document.getElementById(id);
              return el && !String(el.value || '').trim();
            }).length;
            if (!stillEmpty) {
              showToast('Already complete — nothing to fill', 3000);
            } else if (!apiKey) {
              showToast('Nothing found in the music database. Add a free Gemini key '
                        + 'in the menu and AI Fill can answer too.', 6000);
            } else {
              showToast('Nothing found for this one. Check the album name and '
                        + 'artist spelling, then try again.', 5000);
            }
          }
        }).catch(function(err) {
          teAiBtn.disabled = false; teAiBtn.innerHTML = '&#10024; AI Fill';
          // The gaps are still there, so the ring comes back and says so.
          _aiBtnSuggest(teAiBtn, song);
          showToast('Fill error: ' + (err && err.message ? err.message : String(err)), 5000);
        });
      };
    }
  }

}

var _artPickPreviewEl = null;
(function() {
  var artInput = document.getElementById('albumArtPickerInput');
  artInput.addEventListener('change', function(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    artInput.value = '';
    var reader = new FileReader();
    reader.onload = function(ev) {
      var raw = ev.target.result;
      var img2 = new Image();
      img2.onload = function() {
        // The same number a found cover is stored at, so a cover chosen from
        // the phone and a cover found on the archive are the same size and the
        // same quality and cannot look out of place beside each other. 512 was
        // below the 600 the big now-playing view asks for, so a picked cover
        // was being enlarged for that one screen and going soft in it.
        var sz = COVER_ART_SIZE;
        var canvas2 = document.createElement('canvas');
        canvas2.width = sz; canvas2.height = sz;
        var ctx2 = canvas2.getContext('2d');
        // The same rule a found cover goes through. This used to crop to the
        // short side whatever the picture was, which quietly took the ends off
        // a cover that was only a little wider than it was tall.
        var src = artSquareSource(img2.width, img2.height);
        ctx2.drawImage(img2, src.sx, src.sy, src.sw, src.sh, 0, 0, sz, sz);
        var b64 = canvas2.toDataURL('image/jpeg', 0.92);
        _pendingArtBase64 = b64;
        var el = _artPickPreviewEl || document.getElementById('editArtPreview') || document.getElementById('bEditArtPreview');
        if (el) el.innerHTML = '<img src="' + b64 + '" style="width:100%;height:100%;object-fit:cover;">';
        _artPickPreviewEl = null;
      };
      img2.onerror = function() {
        _pendingArtBase64 = raw;
        var el = _artPickPreviewEl || document.getElementById('editArtPreview') || document.getElementById('bEditArtPreview');
        if (el) el.innerHTML = '<img src="' + raw + '" style="width:100%;height:100%;object-fit:cover;">';
        _artPickPreviewEl = null;
      };
      img2.src = raw;
    };
    reader.readAsDataURL(f);
  });
}());

function _pickArt(previewEl) {
  _artPickPreviewEl = previewEl || null;
  document.getElementById('albumArtPickerInput').click();
}

/**
 * Put a cover into the album and bulk editors, the same way picking a file
 * does — the pending art plus the preview tile — so a cover that was found
 * and a cover that was chosen are saved by identical code from here on.
 *
 * No resizing: these arrive already square and already sized by the plugin,
 * where picked files come off a camera roll at whatever shape they happen to
 * be and need the canvas pass above.
 */
function _applyPickedArt(dataUrl, previewEl) {
  if (!dataUrl) return;
  _pendingArtBase64 = dataUrl;
  var el = previewEl || document.getElementById('editArtPreview')
                     || document.getElementById('bEditArtPreview');
  if (el) {
    el.innerHTML = '<img src="' + dataUrl + '" style="width:100%;height:100%;object-fit:cover;">';
  }
}

function openEditModal(albumName, artistName) {
  _pendingArtBase64 = '';
  var albumSongs = getAlbumSongs(albumName, artistName);
  var first = albumSongs[0] || {};
  var modal = document.getElementById('editModal');
  var overlay = document.getElementById('editOverlay');

  // Don't pre-fill "Unknown Artist" — leave blank so the guard `if (newArtist)` in the
  // save handler won't overwrite correctly-tagged songs when the user saves without typing.
  var editArtistVal = (artistName && artistName !== 'Unknown Artist') ? artistName : '';

  modal.innerHTML = '<div class="edit-modal-header"><div><h3>Edit Album</h3>'
    + '<p>Changes apply to all ' + albumSongs.length + ' songs</p></div>'
    + '<button id="editClose">&times;</button></div>'
    + '<div class="edit-modal-body">'
    + '<div style="display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-pack:center;justify-content:center;margin-bottom:16px;">'
    + '<div style="position:relative;width:120px;height:120px;">'
    + '<div id="editArtPreview" style="width:120px;height:120px;border-radius:14px;overflow:hidden;background:var(--bg-secondary);display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:40px;">&#127925;</div>'
    + '<button id="editArtPenBtn" style="position:absolute;bottom:-6px;right:-6px;width:34px;height:34px;border-radius:50%;background:var(--accent);border:2px solid var(--bg);color:#fff;font-size:15px;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.4);">&#9998;</button>'
    + '</div></div>'
    + '<div class="edit-field"><label>Artist</label><input id="editArtist" value="' + escHtml(editArtistVal) + '" placeholder="e.g. Eminem"></div>'
    + '<div class="edit-field"><label>Album Artist</label><input id="editAlbumArtist" value="' + escHtml(first.albumArtist || '') + '" placeholder="e.g. Various Artists"></div>'
    // Tidied on the way in, not only when AI Fill runs. Opening the editor and
    // pressing save is the common path, and it used to store the name exactly as
    // the uploader left it.
    + '<div class="edit-field"><label>Album / Mixtape Name</label><input id="editAlbum" value="' + escHtml(cleanFilenameAlbum(albumName)) + '"></div>'
    + '<div class="edit-row">'
    + '<div class="edit-field"><label>Year</label><input id="editYear" value="' + escHtml(first.year || '') + '" placeholder="Not set"></div>'
    + '<div class="edit-field"><label>Genre</label><input id="editGenre" value="' + escHtml(cleanFileGenre(first.genre)) + '" placeholder="Hip-Hop"></div>'
    + '</div>'
    + '<div class="edit-field"><label>Release Type</label><div class="type-buttons">'
    + ['Album','Mixtape','EP','Single'].map(function(t) {
        var cls = (first.type || 'Album') === t ? ' active-' + t.toLowerCase() : '';
        return '<button class="type-btn' + cls + '" data-type="' + t + '">' + t + '</button>';
      }).join('')
    + '</div></div>'
    + '</div>'
    + '<div class="edit-modal-footer">'
    + '<button class="btn-cancel" id="editCancelBtn">Cancel</button>'
    + '<button class="te-ai-btn" id="editAiBtn">&#10024; AI Fill</button>'
    + '<button class="btn-save" id="editSaveBtn">&#10003; Save All</button>'
    + '</div>';

  modal.classList.remove('hidden');
  overlay.classList.remove('hidden');

  var selectedType = first.type || 'Album';
  var activeTypeBtn = modal.querySelector('.type-btn[data-type="' + selectedType + '"]');
  if (activeTypeBtn) activeTypeBtn.className = 'type-btn active-' + selectedType.toLowerCase();
  modal.querySelectorAll('.type-btn').forEach(function(btn) {
    btn.onclick = function() {
      if (activeTypeBtn) activeTypeBtn.className = 'type-btn';
      selectedType = btn.dataset.type;
      btn.className = 'type-btn active-' + selectedType.toLowerCase();
      activeTypeBtn = btn;
    };
  });

  document.getElementById('editClose').onclick = closeEditModal;
  document.getElementById('editCancelBtn').onclick = closeEditModal;
  overlay.onclick = closeEditModal;

  // Load existing album art into preview
  var artPreview = document.getElementById('editArtPreview');
  if (artPreview && first.albumArtUri && typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
    NativeBridge.readAlbumArt(first.albumArtUri, 300).then(function(b64) {
      var el = document.getElementById('editArtPreview');
      if (el && b64) el.innerHTML = '<img src="' + b64 + '" style="width:100%;height:100%;object-fit:cover;">';
    }).catch(function() {});
  } else if (artPreview && first.art && first.art.startsWith('data:')) {
    artPreview.innerHTML = '<img src="' + first.art + '" style="width:100%;height:100%;object-fit:cover;">';
  }

  document.getElementById('editArtPenBtn').onclick = function() {
    // A cover belongs to the record, so this is the likeliest place to want
    // one looked up — and the place the first version of this missed.
    openCoverArtMenu(first, {
      subtitle: albumName || first.album || '',
      hasArt: function() { return !!(_pendingArtBase64 || first.albumArtUri
                                     || (first.art && first.art.indexOf('data:') === 0)); },
      apply: function(dataUrl) { _applyPickedArt(dataUrl, document.getElementById('editArtPreview')); },
      choosePhoto: function() { _pickArt(document.getElementById('editArtPreview')); }
    });
  };

  var editAiBtn = document.getElementById('editAiBtn');
  if (editAiBtn) {
    _aiBtnSuggest(editAiBtn, first);
    editAiBtn.onclick = function() {
      editAiBtn.disabled = true; editAiBtn.textContent = 'Looking up…';
      editAiBtn.classList.remove('is-suggesting');
      aiFill(first).then(function(r) {
        editAiBtn.disabled = false; editAiBtn.innerHTML = '&#10004; Done';
        var filled = 0;
        function fill(id, val) {
          if (!val) return;
          var el = document.getElementById(id);
          if (!el) return;
          var cur = el.value.trim();
          if (cur) {
            // Genre and album always overwrite — AI Fill is explicitly requested
            if (id === 'editGenre' || id === 'editAlbum') { /* fall through */ }
            else if (id === 'editYear' && cur === '1970') { /* overwrite 1970 placeholder */ }
            else return;
          }
          el.value = val; filled++;
        }
        fill('editArtist',      String(r.artist      || '').trim());
        fill('editAlbumArtist', String(r.albumArtist || '').trim());
        fill('editAlbum',       cleanFilenameAlbum(String(r.album || '').trim()));
        fill('editYear',        String(r.year        || '').trim());
        fill('editGenre',       String(r.genre       || '').trim());
        // Auto-populate albumArtist from artist when still blank
        var _aaEl = document.getElementById('editAlbumArtist');
        var _arEl = document.getElementById('editArtist');
        if (_aaEl && !_aaEl.value.trim() && _arEl && _arEl.value.trim()) {
          _aaEl.value = _arEl.value.trim(); filled++;
        }
        var rtype = String(r.releaseType || '').trim();
        if (rtype && ['Album','Mixtape','EP','Single'].indexOf(rtype) !== -1) {
          if (activeTypeBtn) activeTypeBtn.className = 'type-btn';
          selectedType = rtype;
          activeTypeBtn = modal.querySelector('.type-btn[data-type="' + rtype + '"]');
          if (activeTypeBtn) { activeTypeBtn.className = 'type-btn active-' + rtype.toLowerCase(); filled++; }
        }
        if (filled > 0) {
          showToast(fillResultToast(r));
        } else {
          showToast('Already complete — nothing to fill', 3000);
        }
      }).catch(function(err) {
        editAiBtn.disabled = false; editAiBtn.innerHTML = '&#10024; AI Fill';
        _aiBtnSuggest(editAiBtn, first);
        showToast('Fill error: ' + (err && err.message ? err.message : String(err)), 5000);
      });
    };
  }

  document.getElementById('editSaveBtn').onclick = function() {
    var newArtist      = document.getElementById('editArtist').value.trim();
    var newAlbumArtist = document.getElementById('editAlbumArtist').value.trim();
    var newAlbum       = document.getElementById('editAlbum').value.trim();
    var newYear        = document.getElementById('editYear').value.trim();
    var newGenre       = canonicalGenre(document.getElementById('editGenre').value);

    // albumSongs is already computed in the outer openEditModal scope — use it
    // directly so we update exactly the same songs that were shown in the dialog.
    albumSongs.forEach(function(s) {
      // A guest credit belongs to the song, not to the album. Now that
      // "Sheek Louch/Dave East" is filed under the album rather than off on its
      // own, saving the album would have overwritten it with "Sheek Louch" and
      // dropped Dave East from the only place he is named.
      if (newArtist && _leadCredit(s.artist) !== newArtist) s.artist = newArtist;
      s.albumArtist = newAlbumArtist;
      if (newAlbum)       s.album       = newAlbum;
      if (newYear)        s.year        = newYear;
      if (newGenre)       s.genre       = newGenre;
      s.type = selectedType;
      if (_pendingArtBase64) s.art = _pendingArtBase64;
    });
    saveEditsBatch(albumSongs);

    if (selectedAlbum) {
      // Re-key to what the album is filed under now, which is the album artist
      // — not the Artist field. The two differ on every album that has an album
      // artist set, and pointing at the wrong one left the album page empty the
      // moment it was saved.
      var _keySong = albumSongs[0];
      selectedAlbum = {
        name:   newAlbum || albumName,
        artist: _keySong ? albumArtistKeyOf(_keySong) : (newAlbumArtist || newArtist || artistName)
      };
    }
    var _artSnap = _pendingArtBase64; // snapshot before closeEditModal() clears it
    closeEditModal();
    saveLibrary();
    render();

    // On native, write tags to every song file in the album sequentially
    var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();
    if (!isNat) return;

    var toWrite = albumSongs.filter(function(s) { return s.contentUri; });
    if (!toWrite.length) return;

    function writeNext(i) {
      if (i >= toWrite.length) return;  // file write is best-effort; in-app save already confirmed
      var s = toWrite[i];
      var artPromise = _artSnap
        ? Promise.resolve(_artSnap)
        : (s.albumArtUri
          ? NativeBridge.readAlbumArt(s.albumArtUri, 500).catch(function() { return ''; })
          : Promise.resolve(s.art && s.art.startsWith('data:') ? s.art : ''));

      artPromise.then(function(artBase64) {
        return writeSongFileTags({
          contentUri:  s.contentUri,
          title:       s.title,
          artist:      s.artist,
          album:       s.album,
          year:        s.year        || '',
          genre:       s.genre       || '',
          albumArtist: s.albumArtist || '',
          track:       s.track       || 0,
          lyrics:      s.syncedLyrics || s.lyrics || '',
          artBase64:   artBase64     || '',
        });
      }).then(function() {
        writeNext(i + 1);
      }).catch(function() {
        writeNext(i + 1);
      });
    }
    // One dialog for the album, then the writes. The loop below is unchanged:
    // if consent is refused or unavailable each write still falls back to its
    // own prompt, which is what happened for every file before this.
    requestBatchWriteConsent(toWrite).then(function() { writeNext(0); });
  };
}

function openBulkEditModal(songArr) {
  _pendingArtBase64 = '';
  var modal = document.getElementById('editModal');
  var overlay = document.getElementById('editOverlay');

  modal.innerHTML = '<div class="edit-modal-header"><div><h3>&#9998; Edit ' + songArr.length + ' Songs</h3>'
    + '<p>Leave blank to keep each song\'s existing value</p></div>'
    + '<button id="bEditClose">&times;</button></div>'
    + '<div class="edit-modal-body">'
    + '<div style="display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-pack:center;justify-content:center;margin-bottom:16px;">'
    + '<div style="position:relative;width:120px;height:120px;">'
    + '<div id="bEditArtPreview" style="width:120px;height:120px;border-radius:14px;overflow:hidden;background:var(--bg-secondary);display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;font-size:40px;">&#127925;</div>'
    + '<button id="bEditArtPenBtn" style="position:absolute;bottom:-6px;right:-6px;width:34px;height:34px;border-radius:50%;background:var(--accent);border:2px solid var(--bg);color:#fff;font-size:15px;display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;align-items:center;-webkit-box-pack:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.4);">&#9998;</button>'
    + '</div></div>'
    + '<div class="edit-field"><label>Artist</label><input id="bEditArtist" placeholder="e.g. 2Pac"></div>'
    + '<div class="edit-field"><label>Album Artist</label><input id="bEditAlbumArtist" placeholder="e.g. 2Pac"></div>'
    + '<div class="edit-field"><label>Album</label><input id="bEditAlbum" placeholder="Album name"></div>'
    + '<div class="edit-row">'
    + '<div class="edit-field"><label>Year</label><input id="bEditYear" placeholder="Not set" type="number"></div>'
    + '<div class="edit-field"><label>Genre</label><input id="bEditGenre" placeholder="Hip-Hop"></div>'
    + '</div></div>'
    + '<div class="edit-modal-footer">'
    + '<button class="btn-cancel" id="bEditCancel">Cancel</button>'
    + '<button class="btn-save" id="bEditSave">&#10003; Save ' + songArr.length + ' Songs</button>'
    + '</div>';

  modal.classList.remove('hidden');
  overlay.classList.remove('hidden');

  function closeModal() { _pendingArtBase64 = ''; modal.classList.add('hidden'); overlay.classList.add('hidden'); modal.innerHTML = ''; }
  document.getElementById('bEditClose').onclick = closeModal;
  document.getElementById('bEditCancel').onclick = closeModal;
  overlay.onclick = closeModal;

  document.getElementById('bEditArtPenBtn').onclick = function() {
    var lead = songArr[0] || {};
    openCoverArtMenu(lead, {
      subtitle: songArr.length + ' songs',
      hasArt: function() { return !!_pendingArtBase64; },
      apply: function(dataUrl) { _applyPickedArt(dataUrl, document.getElementById('bEditArtPreview')); },
      choosePhoto: function() { _pickArt(document.getElementById('bEditArtPreview')); }
    });
  };

  document.getElementById('bEditSave').onclick = function() {
    var newArtist      = document.getElementById('bEditArtist').value.trim();
    var newAlbumArtist = document.getElementById('bEditAlbumArtist').value.trim();
    var newAlbum       = document.getElementById('bEditAlbum').value.trim();
    var newYear        = document.getElementById('bEditYear').value.trim();
    var newGenre       = document.getElementById('bEditGenre').value.trim();
    if (!newArtist && !newAlbumArtist && !newAlbum && !newYear && !newGenre && !_pendingArtBase64) {
      showToast('Fill in at least one field or pick album art'); return;
    }
    songArr.forEach(function(s) {
      // Keep a guest credit intact — see the album editor for why.
      if (newArtist && _leadCredit(s.artist) !== newArtist) s.artist = newArtist;
      if (newAlbumArtist) s.albumArtist = newAlbumArtist;
      if (newAlbum)       s.album       = newAlbum;
      if (newYear)        s.year        = newYear;
      if (newGenre)       s.genre       = newGenre;
      if (_pendingArtBase64) s.art = _pendingArtBase64;
    });
    saveEditsBatch(songArr);
    var _artSnap = _pendingArtBase64; // snapshot before closeModal() clears it
    closeModal();
    // Write file tags on native sequentially (fire-and-forget after modal close)
    var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();
    if (isNat) {
      var toWrite = songArr.filter(function(s) { return s.contentUri; });
      var writeNext = function(i) {
        if (i >= toWrite.length) return;
        var s = toWrite[i];
        writeSongFileTags({
          contentUri: s.contentUri, title: s.title,
          artist: s.artist, album: s.album, year: s.year || '',
          genre: s.genre || '', albumArtist: s.albumArtist || '',
          track: s.track || 0, lyrics: s.syncedLyrics || s.lyrics || '',
          artBase64: _artSnap || '',
        }).then(function() { writeNext(i + 1); }).catch(function() { writeNext(i + 1); });
      };
      // Same one-dialog-then-write as the album editor above.
      requestBatchWriteConsent(toWrite).then(function() { writeNext(0); });
    }
    saveLibrary();
    render();
    showToast('Updated ' + songArr.length + ' song' + (songArr.length !== 1 ? 's' : ''));
  };
}

function closeEditModal() {
  _pendingArtBase64 = '';
  var m = document.getElementById('editModal');
  m.classList.add('hidden');
  m.classList.remove('tag-editor');
  document.getElementById('editOverlay').classList.add('hidden');
  // Defensive cleanup — close any lingering overlays so they can't block the tab bar
  var bs = document.getElementById('bottomSheet');
  var bsOv = document.getElementById('bsOverlay');
  if (bs)   bs.classList.add('hidden');
  if (bsOv) bsOv.classList.add('hidden');
  var om = document.getElementById('overflowMenu');
  if (om) om.remove();
}

// ─── Drawer ───

function toggleDrawer(show) {
  document.getElementById('drawer').classList.toggle('hidden', !show);
  document.getElementById('drawerOverlay').classList.toggle('hidden', !show);
  if (show) _backupNoteRefresh();
}

/**
 * Say how long it has been since the last backup, and nudge after a month.
 *
 * What did the damage here was not the crash. It was that the last backup was
 * two months old when the crash came, so two months of tagging went with it.
 * A backup nobody is reminded of is a backup that quietly goes stale, and the
 * cost of that only ever shows up on the worst day.
 *
 * Deliberately quiet: a line of text in the menu, where someone is already
 * looking at the backup buttons, and one toast after a month. No dialog, and
 * nothing on startup that has to be dismissed.
 */
var _BACKUP_AT_KEY    = 'mymusic_last_backup_at';
var _BACKUP_SINCE_KEY = 'mymusic_backup_clock_from';
var _BACKUP_NAG_KEY   = 'mymusic_backup_nagged_at';
var _BACKUP_STALE_MS  = 30 * 24 * 60 * 60 * 1000;   // a month
var _BACKUP_NAG_GAP   = 7 * 24 * 60 * 60 * 1000;    // and at most weekly

function _backupRecord() {
  try { localStorage.setItem(_BACKUP_AT_KEY, String(Date.now())); } catch (e) {}
}

function _backupLastAt() {
  try {
    var v = parseInt(localStorage.getItem(_BACKUP_AT_KEY) || '0', 10);
    return isFinite(v) && v > 0 ? v : 0;
  } catch (e) { return 0; }
}

/**
 * When the clock started for someone who has never backed up here.
 *
 * Without this a fresh install is nagged on day one, and so is anyone who
 * updates into this version having backed up faithfully for months -- neither
 * has a recorded backup, and both would be told their backup is stale. The
 * first launch sets the mark instead, so the month is counted from then.
 */
function _backupClockFrom() {
  try {
    var v = parseInt(localStorage.getItem(_BACKUP_SINCE_KEY) || '0', 10);
    if (isFinite(v) && v > 0) return v;
    var now = Date.now();
    localStorage.setItem(_BACKUP_SINCE_KEY, String(now));
    return now;
  } catch (e) { return Date.now(); }
}

function _backupAgeText() {
  var at = _backupLastAt();
  if (!at) return 'No backup saved yet';
  var days = Math.floor((Date.now() - at) / 86400000);
  if (days <= 0)  return 'Last backup: today';
  if (days === 1) return 'Last backup: yesterday';
  if (days < 31)  return 'Last backup: ' + days + ' days ago';
  var months = Math.round(days / 30);
  return 'Last backup: about ' + months + ' month' + (months !== 1 ? 's' : '') + ' ago';
}

function _backupNoteRefresh() {
  var el = document.getElementById('backupAgeNote');
  if (!el) return;
  el.textContent = _backupAgeText();
  // Only colour it once it is actually old, so the line is ordinary until it
  // is worth looking at.
  var at = _backupLastAt();
  el.style.color = (at && (Date.now() - at) > _BACKUP_STALE_MS) ? 'var(--accent)' : '';
}

/** One toast, once it has been a month, and at most once a week after that. */
function _backupNudge() {
  var since = _backupLastAt() || _backupClockFrom();
  if ((Date.now() - since) < _BACKUP_STALE_MS) return;
  try {
    var last = parseInt(localStorage.getItem(_BACKUP_NAG_KEY) || '0', 10);
    if (isFinite(last) && (Date.now() - last) < _BACKUP_NAG_GAP) return;
    localStorage.setItem(_BACKUP_NAG_KEY, String(Date.now()));
  } catch (e) {}
  showToast(_backupLastAt()
    ? 'It has been over a month since your last backup. Menu → Export Backup.'
    : 'Worth saving a backup of your tags and playlists — Menu → Export Backup.', 7000);
}

setTimeout(_backupNudge, 9000);

// ─── Queue Panel ───

function openQueuePanel() {
  var panel = document.getElementById('queuePanel');
  // Replace listEl with a fresh clone to drop any accumulated event listeners
  var oldList = document.getElementById('queueList');
  var listEl = oldList.cloneNode(false);
  oldList.parentNode.replaceChild(listEl, oldList);
  if (!queue || !queue.length) { showToast('Queue is empty'); return; }

  var curIdx = currentSong ? _queueIndexOf(currentSong) : -1;

  function renderQueueRows() {
    var rows = [];
    queue.forEach(function(s, i) {
      var isCurrent = i === curIdx;
      rows.push('<div class="queue-row' + (isCurrent ? ' queue-now' : '') + '" data-queue-idx="' + i + '">'
        + '<div class="queue-drag-handle" data-drag-handle>&#8942;&#8942;</div>'
        + '<div class="queue-row-num">' + (isCurrent ? '&#9654;' : (i + 1)) + '</div>'
        + '<div class="queue-row-art art-lazy" data-lazy-uri="' + escHtml(s.albumArtUri || '') + '">'
        + '<div style="width:100%;height:100%;background:linear-gradient(135deg,#2a3040,#1a1f2e);display:flex;align-items:center;justify-content:center;font-size:16px;">&#9835;</div>'
        + '</div>'
        + '<div class="queue-row-info">'
        + '<div class="queue-row-title">' + escHtml(s.title) + '</div>'
        + '<div class="queue-row-artist">' + escHtml(s.artist) + '</div>'
        + '</div>'
        + '<div class="queue-row-dur">' + fmtTime(s.dur || 0) + '</div>'
        + (isCurrent ? '' : '<button class="queue-remove-btn" data-remove-idx="' + i + '" title="Remove">&#215;</button>')
        + '</div>');
    });
    listEl.innerHTML = rows.join('');
    initLazyArt(listEl);
    // Bind remove buttons
    listEl.querySelectorAll('.queue-remove-btn').forEach(function(btn) {
      btn.onclick = function(e) {
        e.stopPropagation();
        var removeIdx = parseInt(btn.dataset.removeIdx);
        if (!isNaN(removeIdx) && removeIdx !== curIdx) {
          queue.splice(removeIdx, 1);
          curIdx = currentSong ? _queueIndexOf(currentSong) : -1;
          renderQueueRows();
        }
      };
    });
  }

  renderQueueRows();

  listEl.onclick = function(e) {
    if (e.target.closest('[data-drag-handle]')) return;
    var row = e.target.closest('[data-queue-idx]');
    if (!row) return;
    var idx = parseInt(row.dataset.queueIdx);
    if (!isNaN(idx) && queue[idx]) {
      closeQueuePanel();
      playSong(queue[idx], queue);
    }
  };

  // Touch drag-to-reorder
  var _dragIdx = -1, _dragEl = null, _lastOverIdx = -1;
  listEl.addEventListener('touchstart', function(e) {
    var handle = e.target.closest('[data-drag-handle]');
    if (!handle) return;
    var row = handle.closest('[data-queue-idx]');
    if (!row) return;
    _dragIdx = parseInt(row.dataset.queueIdx);
    _dragEl = row;
    row.classList.add('dragging');
  }, { passive: true });

  listEl.addEventListener('touchmove', function(e) {
    if (_dragIdx < 0 || !_dragEl) return;
    e.preventDefault();
    var y = e.touches[0].clientY;
    var rows = listEl.querySelectorAll('[data-queue-idx]');
    var overIdx = -1;
    rows.forEach(function(r) {
      var rect = r.getBoundingClientRect();
      if (y >= rect.top && y <= rect.bottom) overIdx = parseInt(r.dataset.queueIdx);
    });
    if (overIdx !== -1 && overIdx !== _lastOverIdx) {
      _lastOverIdx = overIdx;
      listEl.querySelectorAll('.drag-over').forEach(function(r) { r.classList.remove('drag-over'); });
      if (overIdx !== _dragIdx) {
        var overEl = listEl.querySelector('[data-queue-idx="' + overIdx + '"]');
        if (overEl) overEl.classList.add('drag-over');
      }
    }
  }, { passive: false });

  listEl.addEventListener('touchend', function() {
    if (_dragIdx < 0) return;
    if (_lastOverIdx !== -1 && _lastOverIdx !== _dragIdx) {
      var moved = queue.splice(_dragIdx, 1)[0];
      var insertAt = _lastOverIdx > _dragIdx ? _lastOverIdx - 1 : _lastOverIdx;
      queue.splice(insertAt, 0, moved);
      curIdx = currentSong ? _queueIndexOf(currentSong) : -1;
      renderQueueRows();
    } else if (_dragEl) {
      _dragEl.classList.remove('dragging');
      listEl.querySelectorAll('.drag-over').forEach(function(r) { r.classList.remove('drag-over'); });
    }
    _dragIdx = -1; _dragEl = null; _lastOverIdx = -1;
  }, { passive: true });

  panel.classList.remove('hidden');
  if (curIdx > 2) {
    setTimeout(function() {
      var currentRow = listEl.querySelector('.queue-now');
      if (currentRow) currentRow.scrollIntoView({ block: 'center' });
    }, 80);
  }
}

function closeQueuePanel() {
  document.getElementById('queuePanel').classList.add('hidden');
}

document.getElementById('queueCloseBtn').onclick = closeQueuePanel;
document.getElementById('queueClearBtn').onclick = function() {
  if (!currentSong) { queue = []; closeQueuePanel(); return; }
  queue = [currentSong];
  closeQueuePanel();
  showToast('Queue cleared');
};

// ─── Search ───

// Which kind of result the search is showing. 'all' lists every kind in turn.
var searchFilter = 'all';
var _searchQuery = '';

/**
 * How well a search query matches one field, as a rank: 2 for a whole word,
 * 1 for the start of one, 0 for no match at a word boundary.
 *
 * Plain substring matching is why searching "Nas" led with "Aijuswanaseing"
 * and "Against All Odds — Tragedy Khadafi/Nasheim Myrick" instead of Illmatic:
 * the letters n-a-s sit inside both, so both counted as his own records and
 * then sorted to the top alphabetically. Matching only whole words fixes that
 * but breaks typing, since "illm" would find nothing until the last three
 * letters arrive.
 *
 * Ranking keeps both. What has been typed so far still finds the record, and
 * a real name outranks a coincidence rather than being buried under it.
 */
// Plain "does the typed text appear in this field at all", which is how the
// song list has always matched. Guards the empty query, which would otherwise
// be inside everything.
function _hasSub(field, ql) {
  return !!field && !!ql && String(field).toLowerCase().indexOf(ql) !== -1;
}

function _matchRank(field, qKey) {
  if (!field || qKey.length < 3) return 0;
  var hay = _wordKey(field);
  if (hay.indexOf(qKey) !== -1) return 2;              // ' nas ' inside ' illmatic nas '
  if (hay.indexOf(qKey.slice(0, -1)) !== -1) return 1; // ' nas' — the start of a word
  return 0;
}

/**
 * The albums a search turns up, best first.
 *
 * Four tiers, because "Nas" has to mean Illmatic before it means anything
 * else: records filed under that exact name, then names that merely start the
 * same way ("Nasheim Myrick"), then records they only guest on, and last
 * anything the typed text merely appears inside. Within a tier the oldest
 * comes first, the same order the artist's own page uses, so a search lands on
 * the run of albums rather than in the middle of it.
 *
 * That last tier is only ever reached through the ARTIST, never the album
 * title, and that distinction is the whole point. The artist list matches on
 * any part of a word, so searching "pac" puts 2Pac on the screen — and then
 * listed no album of his at all, because "pac" does not start a word in
 * "2pac". The artist was right there with nothing of his to open.
 *
 * Matching the album TITLE the same loose way would undo something decided
 * deliberately: searching "Nas" must not turn up Musiq Soulchild's
 * "Aijuswanaseing" because the letters n-a-s happen to sit inside it. An
 * artist is a name somebody typed on purpose; a title is a sentence, and
 * three letters land in the middle of one by accident all the time. So the
 * loose test is applied only where the artist list already applies it, which
 * can never add a record the search was not already showing the artist for.
 *
 * Keyed by what the album is actually filed under, so tapping a result opens
 * the record rather than an album that does not exist under that name.
 */
function searchAlbumMatches(q) {
  var qKey = _wordKey(q);
  var ql = String(q || '').toLowerCase();
  var seen = {};
  var out = [];
  songs.forEach(function(s) {
    var artistKey = albumGroupKeyOf(s);
    // The artist's own records: the album is filed under them, or their name is
    // in the title. "2Pac" finding one album because it happens to be the only
    // title with "2pac" in it is not what anybody means by searching a name.
    var ownRank = Math.max(_matchRank(s.album, qKey), _matchRank(artistKey, qKey));
    // Records they only appear on. Songs and artists already turn these up;
    // albums being the one kind that did not was an oversight, and following a
    // guest verse to the record it lives on is half the point of a search.
    var guestHit = _matchRank(s.artist, qKey) > 0 || _matchRank(s.feat, qKey) > 0;
    // Exactly the test the artist list uses, on exactly the field it uses it
    // on. If the search is showing you this artist, it can show you their
    // records. Deliberately NOT applied to the album title — see above.
    var artistSubHit = _hasSub(s.artist, ql) || _hasSub(artistKey, ql);
    var rank;
    if (ownRank)           rank = ownRank;  // 2 = their record, 1 = name starts the same
    else if (guestHit)     rank = 0;        // a verse on somebody else's record
    else if (artistSubHit) rank = -1;       // an artist the search is already listing
    else return;
    var key = s.album + '|||' + artistKey;
    var at = seen[key];
    if (at === undefined) {
      seen[key] = out.length;
      out.push({ name: s.album, artist: artistKey, albumArtUri: s.albumArtUri,
                 art: s.art, rank: rank, year: s.year });
    } else {
      var prev = out[at];
      if (rank > prev.rank) prev.rank = rank; // a later track proves it is theirs
      if (!prev.year && s.year) prev.year = s.year;
    }
  });
  return out.sort(function(a, b) {
    if (a.rank !== b.rank) return b.rank - a.rank;
    var ya = parseInt(a.year) || 9999;
    var yb = parseInt(b.year) || 9999;
    if (ya !== yb) return ya - yb;
    return a.name.localeCompare(b.name);
  });
}

/**
 * The microphone in the search box.
 *
 * Android's own recogniser does the listening, not the browser's: the Web
 * Speech API in a WebView depends on which Chrome happens to be installed and
 * does nothing at all where it is not, which is the worst way for a
 * microphone to fail. The system dialog is also the one people already know.
 *
 * Hidden until Android confirms it has something to listen with, because a
 * button that sometimes does nothing is worse than no button. That answer is
 * asked for once and remembered.
 *
 * What comes back is typed into the box rather than searched straight off, so
 * a word it misheard can be corrected instead of having to be said again. The
 * search runs as though it had been typed, which means it goes through the
 * same matching as everything else.
 */
var _micUsable = null;   // null = not asked yet

function _wireSearchMic(input) {
  var btn = document.getElementById('searchMicBtn');
  if (!btn) return;
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative
      || !NativeBridge.isNative() || !NativeBridge.listen) {
    btn.classList.add('hidden');
    return;
  }
  if (_micUsable === false) { btn.classList.add('hidden'); return; }
  btn.classList.remove('hidden');

  btn.onclick = function() {
    if (btn.classList.contains('listening')) return;   // already listening
    btn.classList.add('listening');
    _haptic(35);
    NativeBridge.listen('Say a song, artist or album').then(function(r) {
      btn.classList.remove('listening');
      if (!r || r.unavailable) {
        // Remembered, so the button goes for good rather than failing again.
        _micUsable = false;
        btn.classList.add('hidden');
        showToast('This phone has no voice input set up', 3000);
        return;
      }
      _micUsable = true;
      if (!r.heard || !r.text) return;   // cancelled, or nothing made out
      input.value = r.text;
      doSearch(r.text);
      // Left focused so a misheard word can be fixed without saying it again.
      input.focus();
    });
  };
}

function doSearch(q) {
  _searchQuery = q || '';
  if (!q) { render(); return; }
  var ql = q.toLowerCase();
  // ' nas '. Punctuation-only queries reduce to nothing, in which case
  // _matchRank returns 0 for everything and the plain substring pass below
  // still answers.
  var qKey = _wordKey(q);
  var main = document.getElementById('mainContent');

  var allSongMatches = songs.filter(function(s) {
    return s.title.toLowerCase().indexOf(ql) !== -1
      || (s.artist && s.artist.toLowerCase().indexOf(ql) !== -1)
      || (s.album && s.album.toLowerCase().indexOf(ql) !== -1)
      || (s.feat && s.feat.toLowerCase().indexOf(ql) !== -1)
      || (s.genre && s.genre.toLowerCase().indexOf(ql) !== -1)
      || (s.albumArtist && s.albumArtist.toLowerCase().indexOf(ql) !== -1);
  });

  // Ordered the same way as the albums below: a whole-word match on the name
  // first, then the start of one, then the rest. Encounter order put whoever
  // happened to be earliest in the library on top, so "Nas" could lead with
  // "Nasheim Myrick". Within a rank the bigger artist comes first — searching
  // a name usually means the artist you have most of.
  var artistsSeen = {};
  var allArtistMatches = [];
  songs.forEach(function(s) {
    if (!artistsSeen[s.artist] && s.artist.toLowerCase().indexOf(ql) !== -1) {
      artistsSeen[s.artist] = true;
      allArtistMatches.push(s.artist);
    }
  });
  var _artistRank = {};
  allArtistMatches.forEach(function(n) {
    _artistRank[n] = _matchRank(n, qKey) * 1000000 + Math.min(getArtistSongs(n).length, 999999);
  });
  allArtistMatches.sort(function(a, b) {
    if (_artistRank[a] !== _artistRank[b]) return _artistRank[b] - _artistRank[a];
    return a.localeCompare(b);
  });

  var allAlbumMatches = searchAlbumMatches(q);

  var total = allArtistMatches.length + allAlbumMatches.length + allSongMatches.length;
  if (!total) {
    main.innerHTML = '<div class="empty-state"><div class="empty-icon">&#128269;</div><p>No results for &ldquo;' + escHtml(q) + '&rdquo;</p></div>';
    return;
  }

  // Artists, then albums, then songs. Searching a name is nearly always
  // looking for the person or the record, and burying those under twenty song
  // rows means scrolling past the answer to reach it.
  var chips = [
    ['all',     'All',     total],
    ['artists', 'Artists', allArtistMatches.length],
    ['albums',  'Albums',  allAlbumMatches.length],
    ['songs',   'Songs',   allSongMatches.length]
  ];
  var parts = ['<div class="filter-chips">'];
  chips.forEach(function(c) {
    if (c[0] !== 'all' && !c[2]) return; // nothing of that kind to show
    parts.push('<button class="chip' + (searchFilter === c[0] ? ' active' : '')
      + '" data-search-filter="' + c[0] + '">' + c[1]
      + '<span class="count">' + c[2] + '</span></button>');
  });
  parts.push('</div>');

  var show = function(kind) { return searchFilter === 'all' || searchFilter === kind; };
  // How many of each kind the mixed list shows before offering the rest. Kept
  // short so every kind is reachable without scrolling past one of them — an
  // artist with 47 albums would otherwise bury the songs entirely.
  // Albums are cards, five to a row, so ten fills two rows exactly — anything
  // past that is behind "See all".
  var ALL_CAPS = { artists: 5, albums: 10, songs: 20 };
  var cap  = function(kind) { return searchFilter === kind ? 200 : ALL_CAPS[kind]; };

  function sectionHeader(label, shown, all) {
    var more = all > shown
      ? ' <span style="float:right;font-size:12px;color:var(--primary);font-weight:400;">' + all + ' total</span>'
      : '';
    return '<div class="search-section-header">' + label + more + '</div>';
  }

  function seeAll(kind, shown, all) {
    if (all <= shown) return '';
    return '<div class="search-see-all"><button class="chip" data-search-filter="' + kind + '">'
         + 'See all ' + all + ' ' + kind + '</button></div>';
  }

  var artistMatches = allArtistMatches.slice(0, cap('artists'));
  if (show('artists') && artistMatches.length) {
    parts.push(sectionHeader('Artists', artistMatches.length, allArtistMatches.length));
    artistMatches.forEach(function(name) {
      var artistAlbums = getArtistAlbums(name);
      var artUri = artistAlbums.length ? artistAlbums[0].albumArtUri : '';
      var artEl = artUri
        ? '<div class="art-lazy" data-lazy-uri="' + escHtml(artUri) + '" data-round="1" data-size="48" style="width:48px;height:48px;flex-shrink:0;border-radius:50%;overflow:hidden;">' + artHTML(name, 48, true) + '</div>'
        : artHTML(name, 48, true);
      var cnt = getArtistSongs(name).length;
      // Albums as well as songs, the same as the main artists list. "137 songs"
      // on its own says nothing about how much of an artist is actually here.
      var albCnt = getArtistAlbums(name).length;
      parts.push('<div class="search-result-row" data-search-artist="' + escHtml(name) + '">'
        + artEl
        + '<div class="song-info"><div class="song-title">' + escHtml(name) + '</div>'
        + '<div class="song-meta">' + albCnt + ' album' + (albCnt !== 1 ? 's' : '')
        + ' &bull; ' + cnt + ' song' + (cnt !== 1 ? 's' : '') + '</div></div>'
        + '</div>');
    });
    parts.push(seeAll('artists', artistMatches.length, allArtistMatches.length));
  }

  var albumMatches = allAlbumMatches.slice(0, cap('albums'));
  if (show('albums') && albumMatches.length) {
    parts.push(sectionHeader('Albums', albumMatches.length, allAlbumMatches.length));
    // Cards with the cover at a size worth looking at, the same shape the
    // artist page uses, rather than a 48px thumbnail in a list row.
    // Five to a row in the mixed list, so ten albums read as a block instead of
    // two cards and a long scroll down. The Albums tab has the whole page to
    // itself, so it spreads out to three across and keeps the artist and song
    // count under each cover.
    var roomy = searchFilter === 'albums';
    parts.push('<div class="album-scroll search-album-scroll' + (roomy ? ' search-album-roomy' : '') + '">');
    albumMatches.forEach(function(a) {
      var g = getGrad(a.name);
      var init = escHtml(a.name.split(' ').map(function(w){ return w[0] || ''; }).join('').substring(0, 2).toUpperCase());
      var custom = (a.art && a.art.indexOf('data:') === 0) ? a.art : '';
      // The initials size is set in CSS rather than inline, because the card is
      // 5-across in the mixed list and 3-across on the Albums tab and 42px
      // would spill out of the smaller one.
      var artEl = '<div class="search-album-init" style="background:linear-gradient(135deg,' + g[0] + ',' + g[1] + ');">' + init + '</div>'
        + (custom
            ? '<img src="' + custom + '" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;">'
            : a.albumArtUri
              ? '<div class="art-lazy" data-lazy-uri="' + escHtml(a.albumArtUri) + '" data-fill="1" style="position:absolute;top:0;left:0;right:0;bottom:0;"></div>'
              : '');
      var cnt = getAlbumSongs(a.name, a.artist).length;
      parts.push('<div class="album-scroll-item" data-search-album="' + escHtml(a.name) + '" data-search-album-artist="' + escHtml(a.artist) + '">'
        + '<div class="album-scroll-art">' + artEl + '</div>'
        + '<div class="album-scroll-name">' + escHtml(a.name) + '</div>'
        + '<div class="album-scroll-year">' + escHtml(a.artist) + ' &bull; ' + cnt + ' song' + (cnt !== 1 ? 's' : '') + '</div>'
        + '</div>');
    });
    parts.push('</div>');
    parts.push(seeAll('albums', albumMatches.length, allAlbumMatches.length));
  }

  var songMatches = allSongMatches.slice(0, cap('songs'));
  if (show('songs') && songMatches.length) {
    parts.push(sectionHeader('Songs', songMatches.length, allSongMatches.length));
    songMatches.forEach(function(s) {
      parts.push(songRowHTML(s, currentSong && currentSong.id === s.id, true));
    });
    parts.push(seeAll('songs', songMatches.length, allSongMatches.length));
  }

  main.innerHTML = parts.join('');
  initLazyArt(main);
  bindSongRows(main, songMatches);

  main.querySelectorAll('[data-search-filter]').forEach(function(btn) {
    btn.onclick = function() {
      searchFilter = btn.dataset.searchFilter;
      doSearch(_searchQuery);
    };
  });

  main.querySelectorAll('[data-search-artist]').forEach(function(row) {
    row.onclick = function() {
      selectedArtist = row.dataset.searchArtist;
      selectedAlbum = null;
      _exitSearchTo('artists');
      render();
    };
  });

  main.querySelectorAll('[data-search-album]').forEach(function(row) {
    row.onclick = function() {
      selectedAlbum = { name: row.dataset.searchAlbum, artist: row.dataset.searchAlbumArtist };
      selectedArtist = null;
      _exitSearchTo('albums');
      render();
    };
  });
}

// ─── Event Bindings ───

document.querySelectorAll('.tabs button').forEach(function(btn) {
  btn.onclick = function() {
    // Picking a tab is leaving the search for good — close it before the
    // redraw, or the guard in render() that protects a search from background
    // redraws would keep it open and the tab would never appear.
    _searchReturn = null;
    _searchQuery = '';
    var _sb = document.getElementById('searchBar');
    if (_sb) _sb.classList.add('hidden');
    var _si = document.getElementById('searchInput');
    if (_si) _si.value = '';
    currentTab = btn.dataset.tab;
    selectedArtist = null;
    selectedAlbum = null;
    selectedGenre = null;
    saveUIState();  // save immediately before render so Android kill can't lose it
    document.querySelectorAll('.tabs button').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    // A different tab is a different list, so it starts at its own top rather
    // than halfway down wherever the last one happened to be. Before the
    // render, so the list draws the window it is actually going to show.
    var _mc = document.getElementById('mainContent');
    if (_mc) _mc.scrollTop = 0;
    render();
  };
});

document.getElementById('searchBtn').onclick = function() {
  var bar = document.getElementById('searchBar');
  bar.classList.toggle('hidden');
  var input = document.getElementById('searchInput');
  _searchReturn = null;   // a fresh search, or closing one
  if (!bar.classList.contains('hidden')) {
    input.value = '';
    _searchQuery = '';
    searchFilter = 'all';
    input.focus();
    input.oninput = function() { doSearch(input.value); };
    _wireSearchMic(input);
    // Enter means "I have finished typing" — put the keyboard away so the
    // results are not left behind it.
    input.onkeydown = function(e) {
      if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); input.blur(); }
    };
  } else {
    _searchQuery = '';
    render();
  }
};

document.getElementById('miniPlayerContent').onclick = function() { renderNowPlaying(); };
document.getElementById('miniPrevBtn').onclick = function(e) { e.stopPropagation(); handlePrev(); };
document.getElementById('miniPlayBtn').onclick = function(e) { e.stopPropagation(); togglePlay(); };
document.getElementById('miniNextBtn').onclick = function(e) { e.stopPropagation(); handleNext(); };

// Swipe-up on mini player opens Now Playing
(function() {
  var mp = document.getElementById('miniPlayer');
  var _mpY = 0;
  mp.addEventListener('touchstart', function(e) { _mpY = e.touches[0].clientY; }, { passive: true });
  mp.addEventListener('touchend', function(e) {
    var dy = e.changedTouches[0].clientY - _mpY;
    if (dy < -40) renderNowPlaying();
  }, { passive: true });
})();

document.getElementById('fabBtn').onclick = function() {
  if (currentTab === 'songs') {
    if (songs.length === 0) return;
    isShuffled = true;
    var allSongs = songs.slice();
    for (var _i = allSongs.length - 1; _i > 0; _i--) { var _j = Math.floor(Math.random() * (_i + 1)); var _t = allSongs[_i]; allSongs[_i] = allSongs[_j]; allSongs[_j] = _t; }
    playSong(allSongs[0], allSongs);
  } else {
    if (!pickFolderWithHandle()) document.getElementById('folderInput').click();
  }
};
document.getElementById('importFilesBtn').onclick = function() { toggleDrawer(false); document.getElementById('fileInput').click(); };
document.getElementById('importFolderBtn').onclick = function() {
  toggleDrawer(false);
  if (!pickFolderWithHandle()) document.getElementById('folderInput').click();
};
document.getElementById('fileInput').onchange = function(e) { if (e.target.files) handleFileImport(e.target.files); e.target.value = ''; };
document.getElementById('folderInput').onchange = function(e) {
  if (e.target.files && e.target.files.length > 0) {
    showToast('Found ' + e.target.files.length + ' files, loading...', 3000);
    handleFileImport(e.target.files);
  } else {
    showToast('No files found — try selecting your Music folder directly', 4000);
  }
  e.target.value = '';
};

document.getElementById('menuBtn').onclick = function() { toggleDrawer(true); };
document.getElementById('drawerOverlay').onclick = function() { toggleDrawer(false); };



// The key's state is kept in the menu rather than announced in a toast that
// disappears. Whether tagging is ready should be answerable at a glance, and by
// a screenshot, without having to catch a message.
function _setGeminiStatus(state, detail) {
  var lbl = document.getElementById('apiKeyLabel');
  var note = document.getElementById('apiKeyDetail');
  try {
    localStorage.setItem('gemini_key_status', state);
    // A re-check keeps the previous note on screen until it has an answer.
    if (state !== 'testing') {
      if (detail) localStorage.setItem('gemini_key_note', detail);
      else localStorage.removeItem('gemini_key_note');
    }
  } catch(e) {}

  if (note && state !== 'testing') {
    // The reason is printed into the menu rather than a title attribute. There
    // is nothing to hover with on a phone, so a tooltip is invisible on the
    // only device this app runs on: the failure could be neither read nor
    // screenshotted, which is exactly what was needed to diagnose it.
    if (detail && state !== 'none') {
      note.textContent = detail;
      note.classList.remove('hidden');
    } else {
      note.textContent = '';
      note.classList.add('hidden');
    }
  }

  if (!lbl) return;
  if (state === 'none') {
    lbl.textContent = 'Set Gemini API Key';
    lbl.style.color = '';
    return;
  }
  var tail = apiKey ? ' \u2026' + apiKey.slice(-6) : '';
  if (state === 'testing') {
    lbl.textContent = 'Gemini Key' + tail + ' \u2014 checking\u2026';
    lbl.style.color = 'var(--text-dim)';
  } else if (state === 'ok') {
    lbl.textContent = 'Gemini Key \u2713 ready' + tail;
    lbl.style.color = 'var(--primary)';
  } else {
    lbl.textContent = 'Gemini Key \u26a0 not working' + tail;
    lbl.style.color = 'var(--amber, #e0a030)';
  }
}

// What went wrong, in words worth acting on, with Google's own text kept
// underneath so the real cause is never lost behind the friendly version.
function _geminiFailNote(err) {
  var plain = _geminiExplain(err);
  var raw = (err && err.message) ? err.message : String(err);
  var code = (err && err.status) ? 'HTTP ' + err.status + ' — ' : '';
  return (raw && raw !== plain) ? (plain + '\n\n' + code + raw) : (code + plain);
}

function _testGeminiKey(val) {
  _setGeminiStatus('testing');
  showToast('Checking key\u2026', 2000);
  // A new key can belong to a different project exposing a different set of
  // models, so any remembered choice is discarded before checking.
  _geminiModel = '';
  try { localStorage.removeItem('gemini_model'); } catch(e) {}
  return _geminiFindWorkingModel(val).then(function(model) {
    _setGeminiStatus('ok', 'Auto-tagging is on, using ' + model + '.');
    showToast('\u2713 Key works \u2014 using ' + model, 4000);
  }).catch(function(err) {
    _setGeminiStatus('fail', _geminiFailNote(err));
    showToast('Key check failed \u2014 the reason is in this menu', 5000);
  });
}

// A key is never stored as it arrived. Copying one on a phone picks up a
// newline, a label, or an invisible character often enough that it is worth
// pulling the key out of the paste rather than handing it back as invalid.
function _saveGeminiKey(val) {
  val = _geminiCleanKey(val);
  apiKey = val;
  if (!val) {
    localStorage.removeItem('gemini_api_key');
    localStorage.removeItem('gemini_model');
    _geminiModel = '';
    _setGeminiStatus('none');
    showToast('API key cleared');
    return;
  }
  localStorage.setItem('gemini_api_key', val);
  _testGeminiKey(val);
}

// Setting the key used to be a one-line prompt() box. A 39-character key does
// not fit in it, so there was no way to see whether what landed there was the
// whole key, and for several rounds the wrong string was pasted with nothing on
// screen to show it. This puts the key somewhere it can be read, says what is
// wrong with it as it is typed, and offers the clipboard rather than asking for
// a hand-made selection, which is what kept going wrong.
// Android's clipboard, asked for natively first: an Android WebView does not
// implement navigator.clipboard.readText(), so the web API is only useful when
// this same page is opened in a real browser.
function _readClipboard() {
  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative() && NativeBridge.readClipboard) {
    return NativeBridge.readClipboard();
  }
  if (navigator.clipboard && navigator.clipboard.readText) {
    return navigator.clipboard.readText();
  }
  return Promise.reject(new Error('No clipboard access'));
}

function openApiKeyModal() {
  var overlay = document.getElementById('editOverlay');
  var modal = document.getElementById('editModal');
  modal.innerHTML =
    '<div class="edit-modal-header">' +
      '<div><h3>Gemini API Key</h3><p>Free — powers the auto-tagging</p></div>' +
      '<button id="akClose">&times;</button>' +
    '</div>' +
    '<div class="edit-modal-body">' +
      '<ol class="ak-steps">' +
        '<li>Open Google AI Studio below.</li>' +
        '<li>Press <b>Create API key</b>.</li>' +
        '<li>Press the <b>copy button</b> next to the key. Do not long-press it — that copies the link of the row instead of the key.</li>' +
        '<li>Come back here and press <b>Paste</b>.</li>' +
      '</ol>' +
      '<button class="ak-open" id="akOpen">Open Google AI Studio</button>' +
      '<div class="edit-field" style="margin-top:16px;">' +
        '<label>Your key</label>' +
        '<textarea id="akInput" class="ak-input" rows="3" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="AQ.… or AIza…"></textarea>' +
      '</div>' +
      '<button class="ak-open ak-paste" id="akPaste">Paste from clipboard</button>' +
      '<div class="ak-verdict" id="akVerdict"></div>' +
    '</div>' +
    '<div class="edit-modal-footer">' +
      '<button class="btn-cancel" id="akCancel">Cancel</button>' +
      '<button class="btn-save" id="akSave">Save &amp; check</button>' +
    '</div>';
  overlay.classList.remove('hidden');
  modal.classList.remove('hidden');

  var input = modal.querySelector('#akInput');
  var verdict = modal.querySelector('#akVerdict');
  // A key already known to be malformed is not offered back. Putting it in the
  // box invites Save to be pressed on the very string that does not work.
  input.value = (apiKey && !_geminiKeyShapeProblem(apiKey)) ? apiKey : '';

  function review() {
    var raw = input.value;
    if (!raw.trim()) {
      verdict.textContent = '';
      verdict.className = 'ak-verdict';
      return;
    }
    var key = _geminiCleanKey(raw);
    var problem = _geminiKeyShapeProblem(key);
    if (problem) {
      verdict.textContent = problem;
      verdict.className = 'ak-verdict bad';
    } else {
      verdict.textContent = 'Looks right — ' + key.length + ' characters, starts with ' +
        (key.indexOf('AQ.') === 0 ? 'AQ.' : 'AIza') + '. Press Save & check.';
      verdict.className = 'ak-verdict good';
    }
  }
  input.oninput = review;
  review();

  // Look at the clipboard as soon as the screen opens and say what is on it.
  // Pasting was the step that kept going wrong, and until now nobody could see
  // what had been copied — naming it turns guesswork into a readout.
  if (!input.value) {
    _readClipboard().then(function(txt) {
      if (!txt) return;
      var found = _geminiCleanKey(txt);
      if (!_geminiKeyShapeProblem(found)) {
        input.value = found;
        review();
        verdict.textContent = 'Found a key on your clipboard and filled it in. Press Save & check.';
        verdict.className = 'ak-verdict good';
        return;
      }
      var head = txt.trim().substring(0, 16).replace(/[^\x20-\x7E]/g, '?');
      verdict.textContent = 'What is on your clipboard is not a key: ' + txt.trim().length +
        ' characters starting with “' + head + '”. ' +
        (/^https?:/i.test(txt.trim())
          ? 'That is a web address. A long-press copies the link of the row the key sits in — use the copy button beside the key instead.'
          : 'Copy the key again with the copy button beside it.');
      verdict.className = 'ak-verdict bad';
    }).catch(function() { /* nothing readable; the box still works by hand */ });
  }

  function close() {
    modal.classList.add('hidden');
    overlay.classList.add('hidden');
    modal.innerHTML = '';
  }
  modal.querySelector('#akClose').onclick = close;
  modal.querySelector('#akCancel').onclick = close;

  modal.querySelector('#akOpen').onclick = function() {
    var url = 'https://aistudio.google.com/apikey';
    if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
      NativeBridge.openExternal(url).catch(function() {
        showToast('Could not open the browser', 3000);
      });
    } else {
      window.open(url, '_blank');
    }
  };

  modal.querySelector('#akPaste').onclick = function() {
    _readClipboard().then(function(txt) {
      if (!txt) {
        showToast('Nothing on the clipboard yet', 3000);
        return;
      }
      input.value = _geminiCleanKey(txt);
      review();
    }).catch(function() {
      showToast('Long-press the box above and choose Paste', 4000);
      input.focus();
    });
  };

  modal.querySelector('#akSave').onclick = function() {
    var val = input.value;
    close();
    _saveGeminiKey(val);
  };
}

document.getElementById('setApiKeyBtn').onclick = function() {
  toggleDrawer(false);
  openApiKeyModal();
};

// Restore the last known state on launch, so the menu still answers the question
// after a restart. A key saved before this existed is re-checked in the
// background so it does not sit on an unknown state.
(function() {
  if (!apiKey) { _setGeminiStatus('none'); return; }
  // Repair a key stored before it was being cleaned, so an invisible character
  // picked up while copying does not need a retype to shake off.
  var tidy = _geminiCleanKey(apiKey);
  if (tidy && tidy !== apiKey) {
    apiKey = tidy;
    try { localStorage.setItem('gemini_api_key', tidy); } catch(e) {}
  }
  var saved = localStorage.getItem('gemini_key_status');
  if (saved === 'ok') {
    _setGeminiStatus('ok', localStorage.getItem('gemini_key_note') || '');
    return;
  }
  // A failure is shown straight away so the menu is never blank, and then
  // checked again anyway. A check that failed once \u2014 no signal, a project
  // still warming up \u2014 used to be remembered forever, leaving a key that
  // had started working reported as broken until it was set again by hand.
  if (saved === 'fail') _setGeminiStatus('fail', localStorage.getItem('gemini_key_note') || '');
  else _setGeminiStatus('testing');
  setTimeout(function() { _testGeminiKeyQuietly(); }, 1500);
})();

// Same check without the toasts, for the automatic one on launch.
function _testGeminiKeyQuietly() {
  if (!apiKey) return;
  _geminiFindWorkingModel(apiKey).then(function(model) {
    _setGeminiStatus('ok', 'Auto-tagging is on, using ' + model + '.');
  }).catch(function(err) {
    _setGeminiStatus('fail', _geminiFailNote(err));
  });
}

// ─── Rate & Share ───

// Open a link the way the API-key sheet does: the native browser when there
// is one, a new tab otherwise.
function _openLink(url) {
  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
    NativeBridge.openExternal(url).catch(function() {
      showToast('Could not open the browser', 3000);
    });
  } else {
    window.open(url, '_blank');
  }
}

// An Android WebView has no navigator.clipboard.writeText, so fall back to a
// hidden textarea and execCommand, which it does have.
function _copyText(text) {
  function viaTextarea() {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    showToast(ok ? 'Link copied' : 'Could not copy the link', ok ? 1800 : 3000);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() {
      showToast('Link copied', 1800);
    }, viaTextarea);
  } else {
    viaTextarea();
  }
}

function _sheetHeader(title, note) {
  return '<div class="bs-title">' + escHtml(title) + '</div>'
       + '<div class="bs-meta" style="white-space:normal;line-height:1.5;">' + escHtml(note) + '</div>';
}

/**
 * "Rate My Music".
 *
 * There is no app store to send anyone to. The only rating this app has is a
 * GitHub star, and GitHub needs a free account — a real wall for anyone who
 * is not a developer. People were being told "give me a star", landing on a
 * page they did not recognise, and giving up.
 *
 * So say what it is BEFORE sending them rather than after. Someone who reads
 * this and taps through knows what they are signing up for; someone who does
 * not can send a thank-you instead, which costs them nothing and still says
 * the app was worth opening.
 */
function showRateSheet() {
  toggleDrawer(false);
  openBottomSheet(
    _sheetHeader('Rate This App',
      'A star is this app\u2019s version of a like \u2014 it is how people find it. ' +
      'It needs a free GitHub account, which takes about a minute.'),
    [
      { icon: '&#11088;', label: 'Star it on GitHub',
        action: function() { _openLink('https://github.com/' + GITHUB_REPO); } },
      { icon: '&#128172;', label: 'Just say thanks instead',
        action: function() {
          _openLink('https://github.com/' + GITHUB_REPO
                    + '/issues/new?title=' + encodeURIComponent('Thanks!'));
        } },
    ]);
}

/**
 * "Share My Music" — hand somebody the app itself.
 *
 * The existing QR code shares SONGS over Wi-Fi and needs both phones on the
 * same network. This one is just the download page, so it works anywhere.
 */
function showShareAppSheet() {
  toggleDrawer(false);
  var url = 'https://github.com/' + GITHUB_REPO + '/releases/latest';
  openBottomSheet(
    _sheetHeader('Share This App',
      'Send somebody My Music itself \u2014 not your songs. They can install it '
      + 'straight from this, with no account.'),
    [
      // The QR is first because the common case is somebody standing in front
      // of you: they point a camera at the screen and the download starts.
      { icon: '&#9638;',   label: 'Show a QR code to scan',
        action: function() { showAppQrModal(url); } },
      { icon: '&#128279;', label: 'Copy the download link',
        action: function() { _copyText(url); } },
      { icon: '&#127758;', label: 'Open the download page',
        action: function() { _openLink(url); } },
    ]);
}

// A QR of a plain URL. Unlike showShareQrModal this starts no server and
// needs no Wi-Fi — there is nothing to serve, just a link to carry.
function showAppQrModal(url) {
  var overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;';
  var card = document.createElement('div');
  card.style.cssText = 'background:var(--bg-secondary);border-radius:20px;padding:24px;width:100%;max-width:340px;display:flex;flex-direction:column;align-items:center;gap:14px;';

  var title = document.createElement('div');
  title.style.cssText = 'font-weight:700;font-size:16px;text-align:center;';
  title.textContent = 'Install My Music';
  card.appendChild(title);

  var qrWrap = document.createElement('div');
  qrWrap.style.cssText = 'width:240px;height:240px;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;color:#333;';
  qrWrap.textContent = '…';
  card.appendChild(qrWrap);

  var hint = document.createElement('div');
  hint.style.cssText = 'font-size:12px;color:var(--text-faint);text-align:center;line-height:1.5;';
  hint.textContent = 'Point a phone camera at this to download the app.\nNo Wi-Fi sharing or account needed.';
  card.appendChild(hint);

  var closeBtn = document.createElement('button');
  closeBtn.style.cssText = 'padding:10px 32px;border-radius:24px;border:none;background:var(--primary);color:#fff;font-size:15px;font-weight:600;';
  closeBtn.textContent = 'Close';
  function dismiss() { if (overlay.parentNode) document.body.removeChild(overlay); }
  closeBtn.onclick = dismiss;
  overlay.onclick = function(e) { if (e.target === overlay) dismiss(); };
  card.appendChild(closeBtn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative() && NativeBridge.generateQrCode) {
    NativeBridge.generateQrCode(url, 600).then(function(dataUrl) {
      var img = document.createElement('img');
      img.style.cssText = 'width:240px;height:240px;border-radius:12px;object-fit:contain;';
      img.src = dataUrl;
      qrWrap.innerHTML = '';
      qrWrap.appendChild(img);
    }).catch(function() {
      qrWrap.textContent = 'QR unavailable';
      hint.textContent = url;
    });
  } else {
    qrWrap.textContent = 'QR unavailable';
    hint.textContent = url;
  }
}

document.getElementById('rateAppBtn').onclick = showRateSheet;
(function() {
  var d = document.getElementById('diagBtn');     if (d) d.onclick = showDiagSheet;
  var g = document.getElementById('engineBtn');  if (g) g.onclick = showEngineSheet;
  var f = document.getElementById('drawerFooter'); if (f) f.onclick = _diagUnlockTap;
})();
document.getElementById('shareAppBtn').onclick = showShareAppSheet;

document.getElementById('clearLibBtn').onclick = function() {
  toggleDrawer(false);
  // The old wording was "Clear your entire library? This cannot be undone."
  // which reads as though it deletes the music. It does not — the files stay
  // on the phone and Rescan Library builds the list back. What it really
  // destroys is every correction made since: tags, covers found by hand, play
  // counts, favourites and playlists. That is the part worth warning about,
  // and the part Export Backup can save first.
  if (confirm(
      'Clear your library list?\n\n' +
      'Your music files are NOT deleted — they stay on your phone, and ' +
      'Rescan Library builds the list back.\n\n' +
      'But you WILL lose every tag you fixed, every cover you added, your ' +
      'play counts, favourites and playlists. That cannot be undone.\n\n' +
      'Use Export Backup first if you want to keep them.')) {
    audio.pause();
    isPlaying = false;
    songs = [];
    songMap = Object.create(null);
    _countsCache = null;
    currentSong = null;
    queue = [];
    _playHistory = [];
    selectedArtist = null;
    selectedAlbum = null;
    currentTab = 'artists';
    localStorage.removeItem('muzio_library');
    localStorage.removeItem('muzio_library_count');
    localStorage.removeItem('muzio_library_totals');
    localStorage.removeItem('muzio_ui_state');
    clearDirHandle();
    render();
    showToast('Library cleared');
  }
};

document.getElementById('rescanLibBtn').onclick = function() {
  toggleDrawer(false);
  songs = []; songMap = Object.create(null); _countsCache = null;
  nativeScanning = false; nativeScanError = ''; nativeScanCount = 0;
  nativeAutoScan();
};

// ─── Profile ───

var _profileName = localStorage.getItem('muzio_profile_name') || '';
var _profilePhoto = localStorage.getItem('muzio_profile_photo') || '';

function _renderProfile() {
  var nameEl = document.getElementById('profileNameDisplay');
  if (nameEl) nameEl.textContent = _profileName || 'User';

  // "Tap to edit name • tap photo to change" earns its place exactly once —
  // the first time, when there is nothing on screen to suggest either is
  // tappable. Once a name or a photo has been set, the line has taught what
  // it had to teach and is just two rows of grey text above the menu. The
  // pencil button beside it stays, and still says the same thing.
  var sub = document.querySelector('.profile-sub');
  if (sub) sub.classList.toggle('hidden', !!(_profileName || _profilePhoto));

  var inner = document.getElementById('profileAvatarInner');
  if (!inner) return;
  if (_profilePhoto) {
    inner.innerHTML = '<img src="' + _profilePhoto + '" style="width:100%;height:100%;object-fit:cover;">';
  } else {
    inner.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="4" fill="rgba(255,255,255,0.45)"/><path d="M4 20c0-4 3.582-7 8-7s8 3 8 7" stroke="rgba(255,255,255,0.45)" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';
  }
}

// Exact same approach as the Pong game: persistent hidden file input,
// FileReader → canvas 128px JPEG → localStorage
(function() {
  var photoInput = document.getElementById('profilePhotoInput');
  photoInput.addEventListener('change', function(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    photoInput.value = '';  // reset so same file can be picked again
    var reader = new FileReader();
    reader.onload = function(ev) {
      var raw = ev.target.result;
      var img2 = new Image();
      img2.onload = function() {
        var sz = 128;
        var canvas2 = document.createElement('canvas');
        canvas2.width = sz; canvas2.height = sz;
        var ctx2 = canvas2.getContext('2d');
        var min = Math.min(img2.width, img2.height);
        ctx2.drawImage(img2, (img2.width - min) / 2, (img2.height - min) / 2, min, min, 0, 0, sz, sz);
        var dataUrl = canvas2.toDataURL('image/jpeg', 0.7);
        _profilePhoto = dataUrl;
        try { localStorage.setItem('muzio_profile_photo', dataUrl); } catch(er) {}
        _renderProfile();
        showToast('Photo saved', 1500);
      };
      img2.onerror = function() {
        _profilePhoto = raw;
        try { localStorage.setItem('muzio_profile_photo', raw); } catch(er) {}
        _renderProfile();
        showToast('Photo saved', 1500);
      };
      img2.src = raw;
    };
    reader.readAsDataURL(f);
  });

  document.getElementById('profileAvatarBtn').onclick = function() {
    photoInput.click();
  };
}());

function _openProfileNameEdit() {
  var area = document.getElementById('profileTextArea');
  if (!area || area.querySelector('input')) return;
  // Hide all rows without replacing them — preserves onclick bindings
  var greetDiv = area.querySelector('.profile-greeting');
  var nameDiv  = area.querySelector('.profile-name');
  var subDiv   = area.querySelector('.profile-sub');
  if (greetDiv) greetDiv.style.display = 'none';
  if (nameDiv)  nameDiv.style.display  = 'none';
  if (subDiv)   subDiv.style.display   = 'none';
  var inp = document.createElement('input');
  inp.type = 'text'; inp.value = _profileName; inp.placeholder = 'Your name'; inp.maxLength = 40;
  inp.style.cssText = 'width:100%;background:rgba(255,255,255,0.08);border:1px solid var(--primary);border-radius:8px;color:var(--text-primary);font-size:16px;font-weight:700;padding:6px 10px;box-sizing:border-box;outline:none;';
  area.insertBefore(inp, area.firstChild);
  inp.focus(); inp.select();
  function _restore() {
    inp.remove();
    if (greetDiv) greetDiv.style.display = '';
    if (nameDiv)  nameDiv.style.display  = '';
    if (subDiv)   subDiv.style.display   = '';
  }
  function _saveName() {
    _profileName = inp.value.trim();
    localStorage.setItem('muzio_profile_name', _profileName);
    _restore();
    _renderProfile();
  }
  inp.onblur = _saveName;
  inp.onkeydown = function(e) {
    if (e.key === 'Enter') inp.blur();
    if (e.key === 'Escape') { _restore(); }
  };
}
document.getElementById('profileEditBtn').onclick = _openProfileNameEdit;
document.getElementById('profileNameDisplay').onclick = _openProfileNameEdit;
_renderProfile();

// ─── Backup ───

document.getElementById('exportBackupBtn').onclick = function() {
  toggleDrawer(false);

  // Every stage leaves a note that survives the app being killed, because
  // when Android takes the app away there is nothing left to ask. See
  // _exportStage. The numbers go in too: they are the only way to know how
  // large any of this actually is on a real library rather than guessing.
  _exportStage('starting');

  // The edits are already here. loadAllEdits() used to be called at this
  // point, which walked every record in the store and built a second complete
  // copy of the lot -- on top of _editsMap, which is a live mirror of exactly
  // the same data, kept up to date as edits are saved and removed. On a large
  // library that walk is thousands of records deserialised one at a time on
  // the main thread: the freeze, and the memory, both before a single byte is
  // written. Reading what is already in hand costs neither.
  var editsMap = _editsMap;
  var editKeys = Object.keys(editsMap);
  _exportStage('edits read', editKeys.length + ' edits');

  // Yield between stages. Each of these walks the whole library, and doing
  // them back to back holds the main thread long enough for Android to decide
  // the app has stopped responding.
  setTimeout(function() {
    try {
      var favList = songs.filter(function(s) { return s.fav; }).map(function(s) {
        return { fn: s.fn, title: s.title, artist: s.artist || '' };
      });
      _exportStage('favourites built', favList.length + ' favourites');

      setTimeout(function() {
        try {
          // How often and how recently each song has been played. These live on
          // the song records rather than in the edits store, so a backup without
          // them restored every tag you had fixed and still came back with
          // "Most played" empty. Keyed the same way edits are.
          var stats = Object.create(null);
          songs.forEach(function(s) {
            if (!s.playCount && !s.lastPlayed) return;
            var key = s.contentUri || s.fn;
            if (!key) return;
            stats[key] = { playCount: s.playCount || 0, lastPlayed: s.lastPlayed || 0 };
          });
          var statKeys = Object.keys(stats);
          _exportStage('play counts built', statKeys.length + ' counts');

          setTimeout(function() {
            _doWriteBackup(editsMap, editKeys, stats, statKeys, favList);
          }, 0);
        } catch (err) {
          _exportStage('failed building play counts', String(err && err.message));
          showToast('Backup failed \u2014 could not read your play counts', 4000);
        }
      }, 0);
    } catch (err) {
      _exportStage('failed building favourites', String(err && err.message));
      showToast('Backup failed \u2014 could not read your favourites', 4000);
    }
  }, 0);
};

function _doWriteBackup(editsMap, editKeys, stats, statKeys, favList) {
  var head = {
    // 2 adds `stats`, 3 adds `eq`. Older files still import -- everything in
    // them is read the same way, and what they predate is simply absent.
    version: 3,
    exported: new Date().toISOString(),
    profileName: _profileName,
    profilePhoto: _profilePhoto || '',
    playlists: loadPlaylists(),
    favorites: favList,
    // The equaliser, the crossfade length and the volume boost. These were the
    // one thing a restored backup could not bring back, which mattered most in
    // the case a backup is for: the app set up again from scratch, everything
    // else returned, and the sound not as it was.
    eq: { gains: eqGains.slice(), xfade: crossfadeDur, loud: loudLevel },
  };

  var fileName = 'my-music-backup-' + new Date().toISOString().slice(0, 10) + '.json';

  // Written in pieces. `edits` and `stats` hold one entry per song touched, so
  // on a large library they are nearly all of the file -- they go out in
  // batches of keys rather than as one value, and nothing here ever holds the
  // finished backup. See saveTextFileStreamed.
  var parts = [];
  parts.push(function() {
    var h = JSON.stringify(head);
    _exportStage('header built', h.length + ' chars');
    return h.slice(0, h.length - 1) + ',"edits":{';   // drop the closing brace
  });
  function mapParts(obj, keys) {
    for (var i = 0; i < keys.length; i += 200) {
      (function(start) {
        parts.push(function() {
          var out = '';
          var end = Math.min(start + 200, keys.length);
          for (var j = start; j < end; j++) {
            if (j > 0) out += ',';
            out += JSON.stringify(keys[j]) + ':' + JSON.stringify(obj[keys[j]]);
          }
          return out;
        });
      })(i);
    }
  }
  mapParts(editsMap, editKeys);
  parts.push(function() { return '},"stats":{'; });
  mapParts(stats, statKeys);
  parts.push(function() { return '}}'; });

  _exportStage('writing', parts.length + ' pieces');
  saveTextFileStreamed(fileName, 'application/json', parts, function(ok, where) {
    if (ok) {
      _exportStageClear();
      _backupRecord();
      _backupNoteRefresh();
      showToast('Backup saved to ' + where + ' \u2014 '
        + editKeys.length + ' edits, ' + favList.length + ' favorites, '
        + statKeys.length + ' play counts', 4000);
    } else {
      _exportStage('failed writing', String(where));
      showToast('Backup failed \u2014 ' + where, 4000);
    }
  });
};

// A freshly-created, detached <input type="file"> does not reliably open the
// picker in the Android WebView, so use the persistent one declared in index.html.
(function() {
  var backupInput = document.getElementById('backupImportInput');
  backupInput.addEventListener('change', function(e) {
    var f = e.target.files && e.target.files[0];
    backupInput.value = ''; // let the same file be picked again
    if (f) _doImportBackup(f);
  });
  document.getElementById('importBackupBtn').onclick = function() {
    toggleDrawer(false);
    backupInput.click();
  };
}());

function _doImportBackup(file) {
  var reader = new FileReader();
  reader.onload = function(ev) {
    try {
      var data = JSON.parse(ev.target.result);
      if (!data || typeof data !== 'object' || [1, 2, 3].indexOf(data.version) < 0) {
        showToast('Invalid backup file', 2500); return;
      }
      // Checked exactly as the settings are when they are read at startup, so
      // a hand-edited or truncated backup cannot leave the graph in a state
      // the sliders can't show.
      if (data.eq && typeof data.eq === 'object') {
        if (Array.isArray(data.eq.gains) && data.eq.gains.length === 5) {
          eqGains = data.eq.gains.map(eqSnap);
          applyEqGains();
        }
        if (typeof data.eq.xfade === 'number' && data.eq.xfade >= 0 && data.eq.xfade <= 8) {
          crossfadeDur = data.eq.xfade;
        }
        if (data.eq.loud && loudInfo(data.eq.loud).key === data.eq.loud) {
          loudLevel = data.eq.loud;
          applyLoudness();
        }
        try {
          localStorage.setItem('eqSettings', JSON.stringify({
            gains: eqGains, xfade: crossfadeDur, loud: loudLevel
          }));
        } catch (er) {}
      }
      if (data.profileName) {
        _profileName = data.profileName;
        localStorage.setItem('muzio_profile_name', _profileName);
      }
      if (data.profilePhoto) {
        _profilePhoto = data.profilePhoto;
        try { localStorage.setItem('muzio_profile_photo', _profilePhoto); } catch(er) {}
      }
      _renderProfile();
      // Playlists merge in; they are not assigned over the top. A backup is
      // restored after the fact, so any playlist made since it was taken is
      // not in it — and replacing the array deleted every one of those. It was
      // the one part of an import that could destroy work, while the edits,
      // favourites and play counts below have always merged.
      var plAdded = 0, plGrown = 0, plSongsAdded = 0;
      if (Array.isArray(data.playlists)) {
        var plById = Object.create(null), plByName = Object.create(null);
        var nameKey = function(n) { return String(n || '').trim().toLowerCase(); };
        playlists.forEach(function(pl) {
          if (!pl) return;
          if (pl.id) plById[pl.id] = pl;
          var n = nameKey(pl.name);
          if (n && !plByName[n]) plByName[n] = pl;
        });
        data.playlists.forEach(function(inc) {
          if (!inc || !Array.isArray(inc.songIds)) return;
          // The same playlist by id, or one the user has since recreated under
          // the same name — matching on the name as well is what stops an
          // import leaving two playlists called "Gym" side by side.
          var mine = (inc.id && plById[inc.id]) || plByName[nameKey(inc.name)];
          if (!mine) {
            var copy = {
              id: inc.id || ('pl_' + Date.now() + '_' + plAdded),
              name: String(inc.name || 'Playlist'),
              songIds: inc.songIds.filter(function(k) { return typeof k === 'string' && k; })
            };
            playlists.push(copy);
            plById[copy.id] = copy;
            var cn = nameKey(copy.name);
            if (cn && !plByName[cn]) plByName[cn] = copy;
            plAdded++;
            return;
          }
          // Union: keep what is there, in its order, and append only what the
          // backup has that it does not. Removing is never right here — a song
          // taken out of a playlist on purpose must not come back.
          if (!Array.isArray(mine.songIds)) mine.songIds = [];
          var have = Object.create(null);
          mine.songIds.forEach(function(k) { have[k] = true; });
          var grew = 0;
          inc.songIds.forEach(function(k) {
            if (typeof k !== 'string' || !k || have[k]) return;
            have[k] = true;
            mine.songIds.push(k);
            grew++;
          });
          if (grew) { plGrown++; plSongsAdded += grew; }
        });
        if (plAdded || plGrown) savePlaylists();
      }
      // Restore favorites by matching fn (unique file path) or title+artist
      var favRestoredCount = 0;
      if (Array.isArray(data.favorites) && data.favorites.length) {
        var favByFn = Object.create(null);
        var favByTA = Object.create(null);
        data.favorites.forEach(function(f) {
          if (f.fn) favByFn[f.fn] = true;
          if (f.title) favByTA[(f.title + '\0' + (f.artist || '')).toLowerCase()] = true;
        });
        songs.forEach(function(s) {
          var matched = (s.fn && favByFn[s.fn]) ||
            favByTA[(s.title + '\0' + (s.artist || '')).toLowerCase()];
          if (matched && !s.fav) { s.fav = true; favRestoredCount++; }
        });
        _countsCache = null;
      }
      // Play history, where the backup is new enough to carry it.
      var statsRestored = 0;
      if (data.stats && typeof data.stats === 'object') {
        songs.forEach(function(s) {
          var st = data.stats[s.contentUri] || data.stats[s.fn];
          if (!st) return;
          if ((st.playCount || 0) > (s.playCount || 0)) s.playCount = st.playCount;
          if ((st.lastPlayed || 0) > (s.lastPlayed || 0)) s.lastPlayed = st.lastPlayed;
          statsRestored++;
        });
      }
      var plNote = '';
      if (plAdded)  plNote += ', ' + plAdded + ' playlist' + (plAdded !== 1 ? 's' : '') + ' added';
      if (plGrown)  plNote += ', ' + plSongsAdded + ' song' + (plSongsAdded !== 1 ? 's' : '')
                            + ' into ' + plGrown + ' playlist' + (plGrown !== 1 ? 's' : '');

      if (data.edits && typeof data.edits === 'object') {
        openLibDb().then(function(db) {
          var tx = db.transaction(EDITS_STORE, 'readwrite');
          var store = tx.objectStore(EDITS_STORE);
          var keys = Object.keys(data.edits);
          keys.forEach(function(key) { store.put(data.edits[key], key); });
          tx.oncomplete = function() {
            Object.assign(_editsMap, data.edits);
            applyEditsToSongs();
            saveLibrary();
            render();
            showToast('Restored \u2014 ' + keys.length + ' edits, ' + favRestoredCount
              + ' favorites' + (statsRestored ? ', ' + statsRestored + ' play counts' : '')
              + plNote, 3500);
          };
          // Without this a failed write looks identical to a successful one, and
          // the favourites recovered above would be lost on the next restart.
          tx.onerror = function() {
            if (favRestoredCount) saveLibrary();
            render();
            showToast('Could not restore edits \u2014 ' + favRestoredCount + ' favorites restored', 4000);
          };
        }).catch(function() {
          if (favRestoredCount) saveLibrary();
          render();
          showToast('Could not open the library database to restore edits', 4000);
        });
      } else {
        if (favRestoredCount) saveLibrary();
        render();
        showToast('Backup restored \u2014 ' + favRestoredCount + ' favorites' + plNote, 3000);
      }
    } catch(e) { showToast('Could not read backup file', 2500); }
  };
  reader.readAsText(file);
}

// ─── Update check ───
// Sideloaded apps get no automatic updates, so the app asks GitHub itself whether
// a newer release exists and hands the APK to the browser to download.

var GITHUB_REPO = 'Dathaze20/Music-Player-Tagger';
var _appVersion = null; // { versionName, versionCode } once known

/**
 * Whether this is the side-by-side test build, which must never offer updates.
 *
 * The test build carries a low version number of its own, so the real app's
 * latest release always looks newer and the updater would offer it. Taking
 * that offer would download the real app's APK -- a different application id,
 * so it would land on the real app rather than this one, or refuse outright.
 * Either way it is the opposite of what the person pressing it wanted, and on
 * a phone holding both apps it is the one thing most likely to confuse which
 * is which.
 *
 * Read from the version name rather than a build flag because the suffix is
 * already there and already crosses the bridge, so nothing new has to be
 * plumbed to know it.
 */
function _isTestBuild() {
  return !!(_appVersion && /-native$/.test(String(_appVersion.versionName || '')));
}

// Turn "1.4.2" into the same ascending integer the release workflow builds, so a
// tag can be compared against the installed versionCode without parsing rules
// living in two places.
function _versionCodeFromTag(tag) {
  var m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec((tag || '').trim());
  if (!m) return null;
  return (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]);
}


// ─── Playback diagnostics ─────────────────────────────────────────────────
//
// Two attempts at "skipping isn't instant" have now been judged on a desktop,
// and both read the opposite of the truth on a phone: reopening a local file
// here costs nothing, so the delay being hunted does not exist in the one
// place it was being measured. v1.9.40 shipped on such a measurement and made
// the freeze worse.
//
// So this measures on the device instead. It is off until switched on, costs
// one boolean test per timeupdate while off, and records only timings —
// never a filename, a path, a tag, or anything about the library.
var _diag = { on: false, runs: [], cur: null, obs: null, worst: 0, unlock: 0 };

// Begin timing one track change. `hit` is whether the preload had the song
// ready; `pre` is how loaded that preloaded file was (0 = nothing, 4 = all).
function _diagStart(hit, pre) {
  if (!_diag.on) return;
  // A change that starts before the last one finished never got going. That
  // is worth keeping rather than discarding — it is the symptom itself.
  if (_diag.cur) { _diag.cur.block = Math.round(_diag.worst); _diag.cur.cut = true; _diagPush(_diag.cur); }
  _diag.cur = { t0: performance.now(), hit: !!hit, pre: pre, meta: null, can: null, move: null, block: 0, cut: false };
  _diag.worst = 0;
}

function _diagPush(run) {
  _diag.runs.push(run);
  if (_diag.runs.length > 80) _diag.runs.shift();
}

// meta = the duration is known, which is the moment the seek bar becomes
// usable. can = enough has arrived to play. move = the counter actually
// moved, which is what "it's going" looks like from the outside.
function _diagMark(key) {
  var c = _diag.cur;
  if (!c || c[key] != null) return;
  c[key] = Math.round(performance.now() - c.t0);
  if (key === 'move') { c.block = Math.round(_diag.worst); _diagPush(c); _diag.cur = null; }
}

function _diagCanPlay() { _diagMark('can'); }

// Android tells an app when it is running short, before it starts killing
// things. Taking that seriously is cheaper than being killed: everything
// dropped here is on disk already.
document.addEventListener('mymusicTrimMemory', function() {
  _artCacheTrim(0);
  for (var k in artCacheHD) if (Object.prototype.hasOwnProperty.call(artCacheHD, k)) delete artCacheHD[k];
});

function _diagAttach() {
  try {
    _diag.obs = new PerformanceObserver(function(list) {
      var es = list.getEntries();
      for (var i = 0; i < es.length; i++) if (es[i].duration > _diag.worst) _diag.worst = es[i].duration;
    });
    _diag.obs.observe({ entryTypes: ['longtask'] });
  } catch (e) { _diag.obs = null; }
  audio.addEventListener('canplay', _diagCanPlay);
}

function _diagDetach() {
  if (_diag.obs) { try { _diag.obs.disconnect(); } catch (e) {} _diag.obs = null; }
  audio.removeEventListener('canplay', _diagCanPlay);
}

function _diagMedian(nums) {
  var v = nums.filter(function(n) { return n != null; }).sort(function(a, b) { return a - b; });
  if (!v.length) return '-';
  return v[Math.floor(v.length / 2)];
}

function _diagReport() {
  var r = _diag.runs;
  if (!r.length) return 'No track changes recorded yet.';
  var ver = (_appVersion && _appVersion.versionName) ? 'v' + _appVersion.versionName : '?';
  var L = [];
  L.push('My Music ' + ver + ' - playback timings (ms)');
  L.push('changes recorded: ' + r.length);
  L.push('');
  L.push('seekbar = duration known, playable = enough arrived,');
  L.push('moving  = counter moved, freeze = longest screen stall');
  L.push('');
  L.push(' #  pre rdy  seekbar  playable  moving  freeze');
  for (var i = 0; i < r.length; i++) {
    var x = r[i];
    L.push(
      String(i + 1).padStart(2) + '  ' +
      (x.hit ? 'yes' : ' no') + '  ' + String(x.pre == null ? '-' : x.pre).padStart(1) + '  ' +
      String(x.meta == null ? '-' : x.meta).padStart(7) + '  ' +
      String(x.can  == null ? '-' : x.can ).padStart(8) + '  ' +
      String(x.move == null ? '-' : x.move).padStart(6) + '  ' +
      String(x.block).padStart(6) + (x.cut ? '   (cut short)' : ''));
  }
  L.push('');
  L.push('median  seekbar ' + _diagMedian(r.map(function(x) { return x.meta; }))
       + '  playable ' + _diagMedian(r.map(function(x) { return x.can; }))
       + '  moving '   + _diagMedian(r.map(function(x) { return x.move; }))
       + '  freeze '   + _diagMedian(r.map(function(x) { return x.block; })));
  var hits = r.filter(function(x) { return x.hit; }).length;
  L.push('served from the preload: ' + hits + ' of ' + r.length);
  L.push('cover cache: ' + Math.round(_artCacheBytes / 1048576) + ' MB in '
       + _artCacheCount + ' covers (ceiling '
       + Math.round(_ART_CACHE_BYTES_MAX / 1048576) + ' MB)');
  return L.join('\n');
}

// The switch. Changing engines means rebuilding the audio path from the
// ground up, so it takes effect on the next start rather than mid-song — which
// is also the honest thing to do to a song that is playing.
function showEngineSheet() {
  toggleDrawer(false);
  var now = NATIVE_ENGINE ? 'native' : 'web';
  var pick = function(which) {
    return function() {
      try { localStorage.setItem('mymusic_engine', which); } catch (e) {}
      if (which === now) { showToast('Already using this one'); return; }
      showToast('Switching \u2014 restarting the app', 2500);
      setTimeout(function() { window.location.reload(); }, 900);
    };
  };
  openBottomSheet(
    _sheetHeader('Playback Engine',
      'Which part of the app actually plays the sound. Android\u2019s own player '
      + 'is used now \u2014 it keeps the music going when you switch to another '
      + 'app. If anything at all goes wrong, come back here and choose the '
      + 'original: it is still there and unchanged.'),
    [
      { icon: now === 'web' ? '&#10003;' : '&#9675;',
        label: 'Original' + (now === 'web' ? ' (in use)' : ''),
        action: pick('web') },
      { icon: now === 'native' ? '&#10003;' : '&#9675;',
        label: 'Android player' + (now === 'native' ? ' (in use)' : ''),
        action: pick('native') },
    ]);
}

function showDiagSheet() {
  toggleDrawer(false);
  var n = _diag.runs.length;
  openBottomSheet(
    _sheetHeader('Playback Diagnostics',
      _diag.on
        ? 'Recording. Skip through about ten songs the way you normally would, '
          + 'then come back here and copy the results.'
        : 'This times what happens when a track changes, so the delay can be '
          + 'measured on your phone instead of guessed at. It records numbers '
          + 'only \u2014 no song names, no file paths.'),
    [
      { icon: _diag.on ? '&#9632;' : '&#9679;',
        label: _diag.on ? 'Stop recording' : 'Start recording',
        action: function() {
          _diag.on = !_diag.on;
          if (_diag.on) { _diag.runs = []; _diag.cur = null; _diag.worst = 0; _diagAttach(); }
          else _diagDetach();
          showToast(_diag.on ? 'Recording \u2014 now skip through some songs' : 'Stopped');
        } },
      { icon: '&#128203;', label: 'Copy results' + (n ? ' (' + n + ')' : ''),
        action: function() { _copyText(_diagReport()); } },
    ]);
}

// Hidden on purpose: this is a tool for chasing one bug, not a feature. Five
// taps on the version line in the menu reveals it.
function _diagUnlockTap() {
  if (++_diag.unlock < 5) return;
  _diag.unlock = 0;
  var b = document.getElementById('diagBtn');
  if (b) { b.classList.remove('hidden'); showToast('Playback Diagnostics added to this menu'); }
}

function _showAppVersion() {
  var el = document.getElementById('drawerFooter');
  if (!el) return;
  el.textContent = _appVersion && _appVersion.versionName
    ? 'My Music v' + _appVersion.versionName + (_isTestBuild() ? ' — test build' : '')
    : 'My Music';
}

// Ask GitHub which release is newest and whether it has a file to install.
//
// The whole list, not GitHub's "latest" pointer. "Latest" there means most
// recently created, which is not the same thing as the highest version — an
// edited or re-published release reorders it — and it says nothing about
// whether that release has an APK attached at all. Working out the highest
// version number that actually has a file on it is what "give me the newest"
// means, and it lands on the newest in one step however many came out since.
//
// Both the button and the quiet check on launch come through here, so there is
// one copy of the comparison rather than two that can disagree.
function fetchReleaseInfo(perPage) {
  return fetch('https://api.github.com/repos/' + GITHUB_REPO + '/releases?per_page=' + (perPage || 30), {
    headers: { 'Accept': 'application/vnd.github+json' },
    cache: 'no-store'   // a cached answer must never decide what the newest is
  }).then(function(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }).then(function(list) {
    if (!Array.isArray(list) || !list.length) throw new Error('no releases');
    return pickRelease(list, _appVersion ? _appVersion.versionCode : null);
  });
}

// Which release to offer, given what GitHub returned and what is installed.
// Kept apart from the fetch so it can be tested on its own.
function pickRelease(list, mineCode) {
  var best = null;      // highest version that has an APK
  var newest = null;    // highest version at all, APK or not
  var ahead = 0;        // how many releases are newer than the installed one
  (list || []).forEach(function(rel) {
    if (!rel || rel.draft || rel.prerelease) return;
    var code = _versionCodeFromTag(rel.tag_name);
    if (code === null) return;
    if (mineCode !== null && code > mineCode) ahead++;
    if (!newest || code > newest.code) newest = { code: code, rel: rel };
    var apk = (rel.assets || []).filter(function(a) {
      return /\.apk$/i.test(a.name || '');
    })[0];
    if (!apk) return;
    if (!best || code > best.code) best = { code: code, rel: rel, apk: apk };
  });
  return { mineCode: mineCode, best: best, newest: newest, ahead: ahead };
}

// Is a dismissal still standing? Separated from storage and the clock so the
// timing can be tested without waiting a day.
function updSnoozeActive(snooze, tag, now, windowMs) {
  if (!snooze || snooze.tag !== tag) return false;
  return (now - (snooze.at || 0)) < windowMs;
}

function checkForUpdates() {
  var btn   = document.getElementById('checkUpdateBtn');
  var label = document.getElementById('checkUpdateLabel');
  if (!label) return;
  if (_isTestBuild()) {
    showToast('This is the test build \u2014 it does not update. Your other app still does.', 4000);
    return;
  }
  var reset = function(text) {
    label.textContent = text || 'Check for Updates';
    if (btn) btn.disabled = false;
  };
  if (btn) btn.disabled = true;
  label.textContent = 'Checking…';

  fetchReleaseInfo(30).then(function(info) {
    var mineCode = info.mineCode, best = info.best, newest = info.newest, ahead = info.ahead;

    if (!newest || mineCode === null) {
      reset();
      showToast('Could not compare versions — open the release page to check', 4000);
      return;
    }
    if (newest.code <= mineCode) {
      reset();
      // Pressing the button answered the question, so the quiet check has no
      // reason to ask GitHub again today. Only here: "newest has no APK yet"
      // below is a state that can change within the hour, so that one is left
      // unrecorded on purpose and tried again next launch.
      _updStamp();
      _updAvailable = null;
      try { localStorage.removeItem(UPD_K_FOUND); } catch (e) {}
      _updMarkDrawer(null);
      showToast('You are on the latest version (v' + _appVersion.versionName + ')', 3000);
      return;
    }
    if (!best || best.code <= mineCode) {
      reset();
      showToast(newest.rel.tag_name + ' is out, but it has no APK attached yet', 4000);
      return;
    }
    reset('Update to ' + best.rel.tag_name);
    // Pressing the button is itself a check, so record it and remember what it
    // found: the automatic one has no reason to ask again today.
    _updStamp();
    var found = _updSummarise(best, ahead);
    _updWrite(UPD_K_FOUND, found);
    _updAvailable = found;
    _updMarkDrawer(found);
    _promptUpdate(best.rel, best.apk, ahead);
  }).catch(function() {
    reset();
    showToast('Could not reach GitHub — check your connection', 3500);
  });
}

// ─── Automatic update notice ───
//
// Nobody who installs this remembers to open the drawer and press a button, so
// an update nobody hears about is an update nobody gets. The app asks GitHub
// itself, quietly, and says so in a strip at the bottom of its own screen.
//
// Deliberately not an Android notification: that needs a permission, survives
// the app being closed and belongs to things that happened, not to things that
// are merely available. This is the app telling you something while you are
// already looking at it.
//
// It never downloads anything on its own. The strip offers the same dialog the
// button has always opened, which is where the download actually starts.

var UPD_CHECK_EVERY_MS  = 24 * 60 * 60 * 1000;  // at most one request a day
var UPD_SNOOZE_MS       = 24 * 60 * 60 * 1000;  // "Later" means later, not never
var UPD_FIRST_DELAY_MS  = 6000;                 // well clear of the launch
var UPD_NUDGE_MS        = 5000;                 // long enough to read twice
var UPD_NOTES_MARKER = '## In this version';
var UPD_NOTES_MAX = 8000;       // generous; the dialog renders far less
var UPD_K_CHECKED = 'muzio_upd_checked';
var UPD_K_FOUND   = 'muzio_upd_found';
var UPD_K_SNOOZED = 'muzio_upd_snoozed';

var _updRan = false;        // one automatic check per launch
var _updAvailable = null;   // the release to offer, once known

// "Checked today" is a claim about one build: nothing newer than THIS was out
// as of then. Installing an update throws the claim away with the build it was
// measured against, so the stamp carries the version it was taken on and a
// different version voids it.
//
// Recording only the time was wrong in a way that hid itself: after installing
// an update the app went blind for the rest of the day, and that is exactly the
// launch where the next release is most likely to be waiting. Someone updating
// on the day of a release would open the app again and again and be told
// nothing, while the button — which never had a window — found it every time.
function _updStamp() {
  _updWrite(UPD_K_CHECKED, {
    at: Date.now(),
    code: _appVersion ? _appVersion.versionCode : null
  });
}
function _updCheckedRecently() {
  var rec = _updRead(UPD_K_CHECKED);
  if (!rec || !_appVersion) return false;
  // Stamps written before this were a bare number with no version attached.
  // One extra check clears them for good, so they count as stale.
  if (typeof rec !== 'object' || typeof rec.at !== 'number') return false;
  if (rec.code !== _appVersion.versionCode) return false;
  var age = Date.now() - rec.at;
  // A clock pushed backwards would otherwise leave a stamp sitting in the
  // future, which no amount of waiting makes stale.
  return age >= 0 && age < UPD_CHECK_EVERY_MS;
}

function _updRead(key) {
  try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function _updWrite(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
}

// The notes the dialog will actually read, kept whole.
//
// Slicing the raw body to a fixed length was wrong in a way that would not have
// shown up for a while: the install preamble above the notes is already 466
// characters and only has to grow, and once it passes the cap the marker the
// dialog looks for is cut off and the dialog shows no notes at all. Keep the
// section itself, from its heading, so the cut can never land before it.
function _updNotes(body) {
  var raw = String(body || '');
  var at = raw.indexOf(UPD_NOTES_MARKER);
  var section = at === -1 ? raw : raw.slice(at);
  if (section.length <= UPD_NOTES_MAX) return section;
  // Only reachable with notes longer than a short essay, and said out loud
  // rather than left to look like the end of the list.
  return section.slice(0, UPD_NOTES_MAX)
    + '\n\n\u2026 notes shortened \u2014 see the release page for the rest';
}

// Just enough of a release to rebuild the dialog from, so a launch inside the
// day-long window needs no network call to know there is something waiting.
function _updSummarise(best, ahead) {
  return {
    code: best.code,
    tag: best.rel.tag_name,
    body: _updNotes(best.rel.body),
    apkUrl: best.apk.browser_download_url,
    apkSize: best.apk.size || 0,
    ahead: ahead
  };
}

// The drawer keeps saying so after the strip is dismissed, so a "Later" is not
// the last anyone hears of it.
function _updMarkDrawer(info) {
  // Before the early return below: the dot on the menu button does not depend
  // on the drawer's row existing, and it is the part that has to be right.
  _updMarkMenu(!!info);
  var btn = document.getElementById('checkUpdateBtn');
  var label = document.getElementById('checkUpdateLabel');
  if (!btn || !label) return;
  if (info) {
    btn.classList.add('has-update');
    label.textContent = 'Update to ' + info.tag;
  } else {
    btn.classList.remove('has-update');
    if (label.textContent.indexOf('Update to ') === 0) label.textContent = 'Check for Updates';
  }
}

function _updSnoozedFor(tag) {
  return updSnoozeActive(_updRead(UPD_K_SNOOZED), tag, Date.now(), UPD_SNOOZE_MS);
}

// The dot on the menu button. This is the part that stays: the nudge says it
// once and goes, and without this the news would go with it.
function _updMarkMenu(on) {
  var m = document.getElementById('menuBtn');
  if (m) m.classList.toggle('has-update', !!on);
}

function _updHideNudge(n) {
  if (!n || n.classList.contains('is-going')) return;
  n.classList.add('is-going');
  setTimeout(function() { if (n.parentNode) n.remove(); }, 260);
}

// A wide strip across the bottom that sits there until it is dealt with reads
// as a demand, and it is the wrong shape for what is actually being said. The
// news is small: there is a newer version, and it lives in the menu. So say it
// once, point at where it lives, and get out of the way after a few seconds —
// what is left behind is a dot on the menu button, which costs nobody anything
// and is still there tomorrow.
//
// Tapping it opens the same dialog the menu does, so noticing it and acting on
// it is one press, and nothing downloads without the press after that.
function maybeShowUpdateBanner() {
  var info = _updAvailable;
  if (!info) return;
  if (_updSnoozedFor(info.tag)) return;                    // asked to wait
  if (!document.body) return;

  // A launch shows the remembered answer first so the app works offline, then
  // asks GitHub. When the remembered answer has been overtaken, "one is
  // already up" is the wrong reason to stop: the one that is up names the old
  // version and carries it in its own closure, so tapping it installs that,
  // and you have to update a second time to come current. Put the right one
  // up instead.
  var up = document.getElementById('updNudge');
  if (up) {
    if (up.getAttribute('data-tag') === info.tag) return;  // already correct
    up.remove();
  }

  var mb = info.apkSize ? (info.apkSize / 1048576).toFixed(1) + ' MB' : '';
  var n = document.createElement('div');
  n.className = 'upd-nudge';
  n.id = 'updNudge';
  n.setAttribute('role', 'button');
  n.setAttribute('tabindex', '0');
  n.setAttribute('data-tag', info.tag);   // so a later answer can tell it apart
  n.innerHTML = '<span class="upd-nudge-icon">&#8635;</span>'
    + '<span class="upd-nudge-text">'
    +   '<span class="upd-nudge-title">' + escHtml(info.tag) + ' is available</span>'
    +   '<span class="upd-nudge-sub">Tap to update'
    +     (mb ? ' &bull; ' + escHtml(mb) : '') + '</span>'
    + '</span>';
  document.body.appendChild(n);

  var hide = setTimeout(function() { _updHideNudge(n); }, UPD_NUDGE_MS);
  var open = function() {
    clearTimeout(hide);
    _updHideNudge(n);
    // The same dialog the menu has always opened: release notes, then a
    // Download the user presses. Nothing downloads without that press.
    _promptUpdate(
      { tag_name: info.tag, body: info.body },
      { size: info.apkSize, browser_download_url: info.apkUrl },
      info.ahead
    );
  };
  n.onclick = open;
  n.onkeydown = function(e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
  };
}

// Decide what the app knows, from a fresh answer or a remembered one.
function _updApply(info) {
  if (!info || !_appVersion || info.code <= _appVersion.versionCode) {
    _updAvailable = null;
    _updMarkDrawer(null);
    // A remembered answer can be contradicted by the live one — a release
    // pulled, or one that turns out not to be newer after all. Leaving its
    // notice on screen would offer something that is no longer on offer.
    _updHideNudge(document.getElementById('updNudge'));
    return;
  }
  _updAvailable = info;
  _updMarkDrawer(info);
  maybeShowUpdateBanner();
}

function autoCheckForUpdates() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;  // only where it can install
  if (_updRan) return;
  if (_isTestBuild()) { _updRan = true; return; }   // see _isTestBuild
  // The installed version is read over the bridge and may not have arrived yet;
  // without it there is nothing to compare against, so come back once.
  if (!_appVersion) { setTimeout(autoCheckForUpdates, 3000); return; }
  _updRan = true;

  // What was found last time still stands, so the strip and the drawer work
  // offline and on every launch inside the window without asking again.
  var cached = _updRead(UPD_K_FOUND);
  if (cached && cached.code) _updApply(cached);

  if (_updCheckedRecently()) return;

  // Ten is far more than enough to find the highest version, and a third of
  // the payload of the list the button asks for.
  fetchReleaseInfo(10).then(function(res) {
    if (res.mineCode === null) return;   // nothing to compare against
    var installable = res.best && res.best.code > res.mineCode;
    // A release whose APK has not finished building yet is a state that
    // changes within minutes of it being tagged, so it is not an answer worth
    // holding on to for a day — same rule the button follows. Everything else
    // is settled, and recording it is what keeps this to one request a day.
    var settled = installable
      || !res.newest || res.newest.code <= res.mineCode;
    if (settled) _updStamp();

    if (!installable) {
      try { localStorage.removeItem(UPD_K_FOUND); } catch (e) {}
      _updApply(null);
      return;
    }
    var found = _updSummarise(res.best, res.ahead);
    _updWrite(UPD_K_FOUND, found);   // so the next launch inside the window needs no request
    _updApply(found);
  }).catch(function() {
    // No connection, GitHub having a bad day, a rate limit: none of that is
    // the user's problem and none of it is worth a word on screen. Try again
    // next launch rather than recording this as a check that happened.
  });
}

/**
 * The download, shown without taking the screen hostage.
 *
 * The update dialog used to own the phone while an APK came down: it said
 * "Keep this open until it finishes", and tap-to-dismiss was switched off so
 * you could not leave even by accident. For a 20 MB file on a slow connection
 * that is a minute of standing still, unable to play the music the app is for.
 *
 * Nothing about the download needs the dialog. It runs on a native thread and
 * finishes on its own whether anything is on screen or not. So the dialog can
 * be closed and this banner carries the progress instead — the same shape as
 * the "an update is available" nudge, so it reads as the same conversation
 * continuing rather than a new thing appearing.
 */
var _updDlPct = null;

function _updShowDownloadBanner(pct, bytes, total) {
  _updDlPct = pct;
  var n = document.getElementById('updDlBanner');
  if (!n) {
    n = document.createElement('div');
    n.className = 'upd-nudge upd-dl';
    n.id = 'updDlBanner';
    n.innerHTML =
        '<span class="upd-nudge-icon">&#8595;</span>'
      + '<span class="upd-nudge-text">'
      +   '<span class="upd-nudge-title" id="updDlTitle">Downloading update\u2026</span>'
      +   '<span class="upd-nudge-sub" id="updDlSub">Starting\u2026</span>'
      +   '<span class="upd-dl-track"><span class="upd-dl-bar" id="updDlBar"></span></span>'
      + '</span>';
    document.body.appendChild(n);
  }
  // Sit under the tabs rather than on top of them. The nudge can overlap them
  // because it says its piece and goes; this one is up for as long as the
  // download takes, and hiding the song counts for a minute is not on. Read
  // off the real element so a larger system font moves it too.
  var tabs = document.querySelector('.tabs');
  if (tabs) {
    var below = Math.round(tabs.getBoundingClientRect().bottom) + 8;
    if (below > 0) n.style.top = below + 'px';
  }
  var bar = document.getElementById('updDlBar');
  var sub = document.getElementById('updDlSub');
  if (bar) bar.style.width = pct + '%';
  if (sub) {
    sub.textContent = total
      ? pct + '%  \u00b7  ' + (bytes / 1048576).toFixed(1) + ' of ' + (total / 1048576).toFixed(1) + ' MB'
      : pct + '%';
  }
  // The menu row says it too, for anyone who opens the menu to look.
  var label = document.getElementById('checkUpdateLabel');
  if (label) label.textContent = 'Downloading\u2026 ' + pct + '%';
}

function _updFinishDownloadBanner(message) {
  _updDlPct = null;
  var n = document.getElementById('updDlBanner');
  if (n) {
    var title = document.getElementById('updDlTitle');
    var sub = document.getElementById('updDlSub');
    var bar = document.getElementById('updDlBar');
    if (title) title.textContent = message || 'Download finished';
    if (sub) sub.textContent = 'Opening the installer\u2026';
    if (bar) bar.style.width = '100%';
    setTimeout(function() { if (n.parentNode) n.remove(); }, 2600);
  }
  var label = document.getElementById('checkUpdateLabel');
  if (label && label.textContent.indexOf('Downloading') === 0) {
    label.textContent = 'Check for Updates';
  }
}

function _updFailDownloadBanner() {
  _updDlPct = null;
  var n = document.getElementById('updDlBanner');
  if (n && n.parentNode) n.remove();
  var label = document.getElementById('checkUpdateLabel');
  if (label && label.textContent.indexOf('Downloading') === 0) {
    label.textContent = 'Check for Updates';
  }
}

function _promptUpdate(rel, apk, ahead) {
  var mb = apk.size ? (apk.size / 1048576).toFixed(1) + ' MB' : '';
  // Being several behind is worth saying out loud, so it is clear this one
  // jump covers all of them rather than moving you along by one.
  var behind = (ahead > 1) ? ' • ' + ahead + ' releases newer than yours' : '';
  var body = (rel.body || '').split('## In this version')[1] || '';
  body = body.split('##')[0].trim().slice(0, 400);

  var overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:400;';
  var card = document.createElement('div');
  // A column with ONE scrolling part. The whole card used to be the scroller,
  // with Download the last thing inside it, so a release with a few lines of
  // notes pushed the button below the fold and the first thing you had to do
  // with an update was scroll to find how to take it. Only the notes scroll
  // now; the title and the buttons are pinned, so Download is on screen the
  // moment the dialog opens, whatever the notes say.
  card.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);'
    + 'width:min(90vw,380px);max-height:80vh;display:flex;flex-direction:column;'
    + 'overflow:hidden;background:var(--bg-card);'
    + 'border:1px solid var(--border);border-radius:18px;padding:20px;z-index:401;';
  card.innerHTML =
      '<div style="flex:none;">'
    +   '<div style="font-size:17px;font-weight:700;margin-bottom:4px;">Update available</div>'
    +   '<div style="font-size:13px;color:var(--text-dim);margin-bottom:14px;">'
    +   escHtml(rel.tag_name) + (mb ? ' &bull; ' + mb : '')
    +   ' &bull; you have v' + escHtml(_appVersion.versionName) + escHtml(behind) + '</div>'
    + '</div>'
    // min-height:0 is what lets a flex child actually shrink and scroll.
    + (body ? '<div style="flex:1 1 auto;min-height:0;overflow:auto;font-size:13px;'
              + 'color:var(--text-dim);white-space:pre-wrap;line-height:1.5;'
              + 'margin-bottom:16px;">' + escHtml(body) + '</div>' : '')
    + '<div style="flex:none;">'
    +   '<div style="font-size:12px;color:var(--text-faint);line-height:1.5;margin-bottom:16px;" id="updHint">'
    +   'Installs straight over this one — nothing is lost.</div>'
    +   '<div id="updProgressWrap" class="hidden" style="margin-bottom:16px;">'
    +     '<div style="height:6px;border-radius:3px;background:var(--bg-secondary);overflow:hidden;">'
    +       '<div id="updProgressBar" style="height:100%;width:0%;background:var(--primary);transition:width 0.2s;"></div>'
    +     '</div>'
    +     '<div id="updProgressText" style="font-size:12px;color:var(--text-dim);margin-top:8px;">Starting…</div>'
    +   '</div>'
    +   '<div style="display:flex;gap:10px;" id="updButtons">'
    +   '<button id="updLater" class="btn btn-secondary" style="flex:1;">Later</button>'
    +   '<button id="updNow" class="btn btn-primary" style="flex:1;">Download</button>'
    +   '</div>'
    + '</div>';

  function close() { overlay.remove(); card.remove(); }
  // Dismiss the dialog without touching the download. Used by the overlay and
  // by the button that replaces the Download row once one is under way.
  function hideButKeepDownloading() {
    close();
    if (_updDlPct !== null) {
      showToast('Still downloading — the installer opens when it is ready', 3000);
    }
  }
  overlay.onclick = close;
  document.body.appendChild(overlay);
  document.body.appendChild(card);
  card.querySelector('#updLater').onclick = close;
  card.querySelector('#updNow').onclick = startDownload;

  function startDownload() {
    var url = apk.browser_download_url;
    var native = typeof NativeBridge !== 'undefined' && NativeBridge.isNative()
              && NativeBridge.downloadAndInstallApk;
    if (!native) {
      // A browser tab has nothing to install into; the link is all there is.
      close();
      window.open(url, '_blank');
      return;
    }

    // Fetch it here rather than handing off to the browser. Chrome stalls an
    // APK at 100% waiting on a Safe Browsing verdict it may never get, and
    // getting past that is not something anyone should have to work out.
    var wrap = card.querySelector('#updProgressWrap');
    var bar  = card.querySelector('#updProgressBar');
    var text = card.querySelector('#updProgressText');
    var hint = card.querySelector('#updHint');
    var buttons = card.querySelector('#updButtons');
    // "Later" becomes the way out of a download that is already running: the
    // dialog goes, the download does not. Replacing the row rather than
    // leaving "Download" there stops anyone starting a second one.
    buttons.innerHTML = '<button id="updHide" class="btn btn-secondary" style="flex:1;">'
                      + 'Keep using the app</button>';
    buttons.querySelector('#updHide').onclick = hideButKeepDownloading;
    wrap.classList.remove('hidden');
    if (hint) hint.textContent = 'You can close this \u2014 it keeps downloading, '
                               + 'and the installer opens when it is done.';
    // Closing no longer cancels anything, so a stray tap costs nothing: the
    // download runs on a native thread and the banner carries the progress.
    overlay.onclick = hideButKeepDownloading;

    NativeBridge.downloadAndInstallApk(url, apk.name || 'MyMusic-update.apk', function(p) {
      var pct = (p && typeof p.percent === 'number') ? p.percent : 0;
      // The card may be gone — the user is allowed to close it now — so the
      // banner is the one that always gets told. Writing to a detached node
      // is harmless, which keeps this free of "is it still open" checks.
      bar.style.width = pct + '%';
      text.textContent = pct + '%  ·  ' + ((p.bytes || 0) / 1048576).toFixed(1)
        + ' of ' + ((p.total || 0) / 1048576).toFixed(1) + ' MB';
      _updShowDownloadBanner(pct, p.bytes || 0, p.total || 0);
    }).then(function(r) {
      if (r && r.needsPermission) {
        close();
        _updFailDownloadBanner();
        showToast('Allow My Music to install apps, then press Update again', 6000);
        NativeBridge.openInstallPermissionSettings();
        return;
      }
      text.textContent = 'Downloaded — opening the installer…';
      _updFinishDownloadBanner('Downloaded v' + (rel.tag_name || '').replace(/^v/, ''));
      setTimeout(close, 1500);
    }).catch(function(err) {
      _updFailDownloadBanner();
      var msg = (err && err.message) ? err.message : 'Update failed.';
      // The dialog may have been closed while this was running, in which case
      // a toast is the only place left to say so.
      if (!card.parentNode) { showToast('Update failed — ' + msg, 5000); return; }
      wrap.classList.add('hidden');
      var btns = card.querySelector('#updButtons');
      btns.innerHTML = '<button id="updLater2" class="btn btn-secondary" style="flex:1;">Later</button>'
                     + '<button id="updRetry" class="btn btn-primary" style="flex:1;">Retry</button>';
      btns.querySelector('#updLater2').onclick = close;
      btns.querySelector('#updRetry').onclick = startDownload;
      btns.classList.remove('hidden');
      overlay.onclick = close;
      if (hint) hint.textContent = msg;
    });
  }
}

// Show native-only drawer items once Capacitor is ready
function updateDrawerForPlatform() {
  var isNat = typeof NativeBridge !== 'undefined' && NativeBridge.isNative();
  var el;
  el = document.getElementById('rescanLibBtn');    if (el) el.classList.toggle('hidden', !isNat);
  el = document.getElementById('importFolderBtn'); if (el) el.classList.toggle('hidden', isNat);
  el = document.getElementById('importFilesBtn');  if (el) el.classList.toggle('hidden', isNat);
  // Updating in place only applies to the installed app; in a browser tab there is
  // nothing to update.
  el = document.getElementById('checkUpdateBtn');  if (el) el.classList.toggle('hidden', !isNat);
  // Ringtones are Android's, so the row means nothing in a browser tab.
  el = document.getElementById('ringtoneResetBtn'); if (el) el.classList.toggle('hidden', !isNat);
  if (isNat && !_appVersion) {
    NativeBridge.getAppVersion().then(function(v) {
      if (v) { _appVersion = v; _showAppVersion(); }
    });
  }
}

var _ringtoneResetBtn = document.getElementById('ringtoneResetBtn');
if (_ringtoneResetBtn) _ringtoneResetBtn.onclick = function() {
  toggleDrawer(false);
  openRingtoneResetSheet();
};

document.getElementById('checkUpdateBtn').onclick = function() {
  if (!_appVersion) {
    showToast('Still reading the app version — try again in a moment', 2500);
    return;
  }
  checkForUpdates();
};
document.addEventListener('deviceready', updateDrawerForPlatform, false);
setTimeout(updateDrawerForPlatform, 200);

// Every launch, not only the one where the first scan happened to find songs.
// Whether music survives leaving the app hangs on this, and the exemption can
// be taken back at any time without the app being told.
setTimeout(maybeShowBatteryBanner, 4000);

var appEl = document.getElementById('app');
appEl.addEventListener('dragover', function(e) { e.preventDefault(); });
appEl.addEventListener('drop', function(e) {
  e.preventDefault();
  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) handleFileImport(e.dataTransfer.files);
});

// ─── State Persistence (survives app-switch page reloads) ───

// A queue too big for localStorage goes beside the library in IndexedDB.
// Written only when the queue actually changes, never on the render-time save,
// because it can be fifteen thousand strings.
var BIG_QUEUE_KEY = 'queue';
var _bigQueueTimer = null;
function saveBigQueueLater() {
  clearTimeout(_bigQueueTimer);
  if (queue.length <= QUEUE_SAVE_MAX) return;   // localStorage covers this one
  var fns = queue.map(function(s) { return s.fn; });
  _bigQueueTimer = setTimeout(function() {
    openLibDb().then(function(db) {
      var tx = db.transaction(LIB_STORE, 'readwrite');
      tx.objectStore(LIB_STORE).put(fns, BIG_QUEUE_KEY);
    }).catch(function() {});
  }, 1200);
}
function loadBigQueue() {
  return openLibDb().then(function(db) {
    return new Promise(function(resolve) {
      var req = db.transaction(LIB_STORE, 'readonly')
                  .objectStore(LIB_STORE).get(BIG_QUEUE_KEY);
      req.onsuccess = function() { resolve(req.result || null); };
      req.onerror   = function() { resolve(null); };
    });
  }).catch(function() { return null; });
}

function saveUIState() {
  try {
    var state = {
      tab: currentTab,
      artist: selectedArtist,
      album: selectedAlbum,
      genre: selectedGenre,
      songFn: currentSong ? currentSong.fn : null,
      // Enough of the playing song to put the player back on screen without
      // the library. Coming back to the app, only the localStorage preview is
      // loaded at first — the first couple of thousand songs — so a song from
      // deeper in a big library was simply not found, and the mini player
      // could not appear until IndexedDB had handed over all 15,000. That is
      // the second of nothing the user sees on every return. A few hundred
      // bytes here removes the wait entirely.
      song: currentSong ? {
        fn: currentSong.fn, title: currentSong.title, artist: currentSong.artist,
        album: currentSong.album, albumArtist: currentSong.albumArtist || '',
        dur: currentSong.dur || 0, contentUri: currentSong.contentUri || '',
        nativePath: currentSong.nativePath || '', albumArtUri: currentSong.albumArtUri || '',
        genre: currentSong.genre || '', year: currentSong.year || '',
        track: currentSong.track || 0, feat: currentSong.feat || '',
        type: currentSong.type || ''
      } : null,
      queueFns: (queue.length && queue.length <= QUEUE_SAVE_MAX)
        ? queue.map(function(s) { return s.fn; }) : null,
      // Shuffling the Songs tab builds a queue of the whole library, which is
      // far past QUEUE_SAVE_MAX, so queueFns above was null and the shuffle was
      // thrown away on every restart. rebuildQueue then fell back to `songs` in
      // library order, and Next walked the songs either side of the current one
      // by date added — which is why reopening the app kept serving up the same
      // recently added tracks instead of carrying on through the shuffle. Too
      // big for localStorage, so it goes to IndexedDB, where the library
      // already lives.
      bigQueue: (queue.length > QUEUE_SAVE_MAX),
      // The trail for Back. Ids were useless across a restart; filenames are
      // not. Only the recent end is worth keeping.
      history: _playHistory.slice(-60),
      nowPlaying: showNowPlaying,
      albumFilter: albumFilter,
      sortMode: sortMode,
      albumSortMode: albumSortMode,
      albumArtistsOnly: albumArtistsOnly,
      currentPlaylistId: currentPlaylistId,
      time: currentTime,
      shuffled: isShuffled,
      repeat: repeatMode,
      vol: volume,
      muted: isMuted,
      speed: playbackRate
    };
    localStorage.setItem('muzio_ui_state', JSON.stringify(state));
  } catch (e) {}
}

function restoreUIState() {
  // Parse separately so a corrupt JSON string doesn't skip the whole restore
  var state = null;
  try {
    var raw = localStorage.getItem('muzio_ui_state');
    if (raw) state = JSON.parse(raw);
  } catch (e) {}
  if (!state) return;

  try {
    if (state.tab) currentTab = state.tab;
    // Only reopen an artist or album that still has songs. Restoring one whose
    // files have since been deleted would land the user on an empty ghost page.
    // Skipped while songs is empty, since the library may still be loading.
    if (state.artist && (!songs.length || getArtistSongs(state.artist).length)) {
      selectedArtist = state.artist;
    }
    if (state.album && (!songs.length || getAlbumSongs(state.album.name, state.album.artist).length)) {
      selectedAlbum = state.album;
    }
    if (state.genre) selectedGenre = state.genre;
    if (state.albumFilter) albumFilter = state.albumFilter;
    if (state.sortMode) sortMode = state.sortMode;
    if (state.albumSortMode) albumSortMode = state.albumSortMode;
    if (typeof state.albumArtistsOnly === 'boolean') albumArtistsOnly = state.albumArtistsOnly;
    if (state.currentPlaylistId) currentPlaylistId = state.currentPlaylistId;
    if (state.shuffled) isShuffled = state.shuffled;
    if (state.repeat) repeatMode = state.repeat;
    if (typeof state.vol === 'number') { volume = state.vol; audio.volume = volume; }
    isMuted = false;
    if (state.speed && SPEEDS.indexOf(state.speed) !== -1) { playbackRate = state.speed; audio.playbackRate = playbackRate; }

    if (state.songFn) {
      _restoreSongFn   = state.songFn;
      _restoreSongTime = state.time || 0;
      _restoreQueueFns = state.queueFns || null;
      _restoreBigQueue = !!state.bigQueue;
      if (Array.isArray(state.history)) _playHistory = state.history.slice(-60);
      // Only trusted when it is the song we are actually looking for, so a
      // stale snapshot from an older save can never be shown.
      _restoreSongSnap = (state.song && state.song.fn === state.songFn) ? state.song : null;
      primeRestoredSong();
    }

    if (state.tab && state.tab !== 'artists') {
      document.querySelectorAll('.tabs button').forEach(function(b) { b.classList.remove('active'); });
      var tabBtn = document.querySelector('.tabs button[data-tab="' + state.tab + '"]');
      if (tabBtn) tabBtn.classList.add('active');
    }

    // No render here. The caller renders once, immediately after this returns,
    // and painting the restored state twice in a row is one of the blinks the
    // user sees on a cold launch.

    if (state.nowPlaying && currentSong) {
      setTimeout(function() { renderNowPlaying(); }, 120);
    }
  } catch (e) {}
}

function _reconcileCurrentSongWithAudio() {
  if (!currentSong || !audio || !audio.currentSrc) return;
  if (currentSong.url && currentSong.url === audio.currentSrc) return;   // agree
  var playing = null;
  for (var i = 0; i < queue.length; i++) {
    if (queue[i] && queue[i].url && queue[i].url === audio.currentSrc) { playing = queue[i]; break; }
  }
  // No match means the element is on something the queue does not know about,
  // which is not a disagreement this can settle — leave it alone.
  if (!playing || playing.id === currentSong.id) return;
  currentSong = playing;
  currentTime = audio.currentTime || 0;
  duration = audio.duration || playing.dur || 0;
  _miniLastSongId = '';   // force the mini player to redraw with the right cover
}

// Give the covers back when the app is not on screen.
//
// Nothing is lost: every cover is also in IndexedDB, so coming back re-reads
// what it needs in about 5ms each, and only for the rows actually on screen.
// What it buys is not being the biggest thing in memory while the phone is in
// a pocket, which is when Android goes looking for something to kill and the
// music stops for no reason the user can see.
function releaseIdleMemory() {
  _artCacheTrim(_ART_CACHE_BYTES_IDLE);
  // The full-size covers are for the Now Playing screen, which is not being
  // looked at. The one in hand is reloaded on return by renderNowPlaying.
  for (var k in artCacheHD) if (Object.prototype.hasOwnProperty.call(artCacheHD, k)) delete artCacheHD[k];
}

document.addEventListener('visibilitychange', function() {
  if (document.hidden) {
    saveUIState();
    releaseIdleMemory();
    // Flush any pending debounced save so the library survives if the OS kills the process
    if (_saveLibraryTimer) { clearTimeout(_saveLibraryTimer); _saveLibraryTimer = null; saveLibrary(); }
  } else {
    // App came to foreground — re-render so the UI matches current state
    // (handles cases where Android briefly destroys and recreates the activity)
    _reconcileCurrentSongWithAudio();
    render();
    if (showNowPlaying && currentSong) renderNowPlaying();
    // Coming back is when a grant would just have been made on the system
    // screen — and when a revocation would first be worth saying.
    maybeShowBatteryBanner();
  }
});
window.addEventListener('beforeunload', saveUIState);
window.addEventListener('pagehide', saveUIState);

// ─── Init ───

restoreUIState();

// ─── First paint ───
// Straight away, with whatever is in memory: the part of the library that fits
// in localStorage goes up now, and IndexedDB corrects it a moment later.
//
// THREE releases have now tried to stop the counts climbing while you watch.
// Two held the first paint back and were reverted for buying the right counts
// with a second of empty screen. The third (v1.9.32) filled that second with
// an opening on the app icon; it measured perfectly in a browser and was worse
// on a real phone — the app showed through before the cover did, so it read as
// an extra transition rather than a smoother one, and the counts still moved
// afterwards.
//
// A fourth change touched only the launch theme — the splash background and
// the window background — on the reasoning that a dark splash in front of a
// dark app could only be smoother than a white one. On the phone it made the
// launch blink noticeably more, so that came out too and the theme is back to
// the single line it had.
//
// Whatever is wrong is in how this particular WebView paints a launch, and
// that is not something a desktop browser reproduces. Nothing here, in
// index.html, or in the launch theme should be touched again without a way to
// see what the device actually does — four attempts have now been measured as
// improvements and felt as regressions.
//
// What it is meant to do, and does: the icon, about a second of rendering,
// then the library.
render();

/**
 * Say so if the app came back from a WebView crash rather than being opened.
 *
 * Recovering quietly would hide the thing worth knowing. Android System
 * WebView updates itself through the Play Store, unasked and unseen, and a
 * bad one crashes every app built on it. Before this the app simply vanished
 * and Android offered to roll the update back -- which is its own hazard,
 * since going backwards can leave storage written by the newer version
 * unreadable. Now it comes back on its own, and says why.
 */
setTimeout(function() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.getLastWebViewCrash) return;
  NativeBridge.getLastWebViewCrash().then(function(r) {
    if (!r || !r.at) return;
    // Android distinguishes these and so should this. didCrash true is the
    // renderer falling over, which is a fault and usually a bad WebView
    // update. False is the system taking its memory back for something else,
    // which is not a fault at all and is ordinary on a phone holding a large
    // library with other apps running.
    //
    // Saying "a Play Store update" for both sent someone to check a thing
    // that was not the cause, and made a normal reclaim look like a bug.
    if (r.didCrash) {
      showToast('My Music restarted itself \u2014 the Android WebView it runs on '
        + 'crashed. Nothing was lost. If this keeps happening, it is a Play Store '
        + 'update to Android System WebView, not your music.', 10000);
    } else {
      showToast('My Music restarted itself \u2014 Android took its memory back for '
        + 'something else. Nothing was lost. This is normal, and more likely with '
        + 'a big library, a low battery, or another app playing.', 10000);
    }
  });
}, 2500);

/**
 * Say so if the last backup never finished.
 *
 * A backup that ends with Android closing the app leaves no error behind and
 * no message on screen -- the app is simply gone, and every cause looks the
 * same from the outside. The trail written during the export survives that,
 * so the stage it reached is still here at the next launch. Shown once, then
 * cleared, so it cannot nag after a later backup has worked.
 */
setTimeout(function() {
  var last = _exportStageLast();
  if (!last || !last.stage) return;
  showToast('Last backup did not finish \u2014 it stopped at: ' + last.stage
    + (last.detail ? ' (' + last.detail + ')' : ''), 9000);
}, 4000);

// Load edits store first so they're ready to apply on top of any data source.
// Then load the library from IDB (full metadata, no quota cap) and apply edits on top.
loadAllEdits().then(function(edits) {
  _editsMap = edits;
  // Apply on top of whatever localStorage loaded synchronously (fast startup path)
  applyEditsToSongs();
  scheduleStartupRender();
  return loadLibraryIDB();
}).then(function(saved) {
  if (saved && saved.length > 0 && saved.length >= songs.length) {
    songs = saved.map(function(s) {
      s.id = genId();
      s.url = '';
      s.tagging = false;
      s.fav = s.fav || false;
      return s;
    });
    songMap = Object.create(null);
    songs.forEach(function(s) { songMap[s.id] = s; });
    _countsCache = null; _artistsCache = null; _albumsCache = null;
    _artistSongsCache = null; _albumSongsCache = null; _spCache = null; _albumCreditMap = null;
  }
  applyEditsToSongs(); // always re-apply after IDB load
  _idbLoading = false;
  // IndexedDB has had its say, so whatever is in memory now is the best copy
  // there is and saving it can no longer lose anything — unless the read
  // itself failed, in which case the full library may still be sitting there
  // unseen and the preview must not be written over it.
  if (saved !== null) _libraryPreview = false;
  // If the loaded library is smaller than the true count (localStorage quota truncated it
  // or IDB was overwritten with a partial snapshot), trigger a full rescan to recover.
  var _storedCount = parseInt(localStorage.getItem('muzio_library_count') || '0');
  if (_storedCount > 0 && songs.length < _storedCount) _forceRescan = true;
  // The song that was playing is looked up by filename, and at the first
  // attempt the only songs loaded were the localStorage preview — the first two
  // thousand. Anything past that was simply not found, and nothing looked
  // again, so coming back to the app left the track unrestored. The full
  // library is here now.
  primeRestoredSong();
  repairGenres();   // once, silently, now the whole library is here
  scheduleStartupRender(); // the library is whole — redraw, once
  nativeAutoScan();
}).catch(function() {
  _idbLoading = false;
  applyEditsToSongs();
  nativeAutoScan();   // IndexedDB failed; the preview on screen is what there is
});

// Safety net. The bridge check below waits on IndexedDB, and IndexedDB can,
// rarely, simply never answer — a blocked upgrade, a request the browser
// dropped. Left to itself that would strand the launch with no scan at all, so
// after a few seconds the launch carries on without it.
setTimeout(function() {
  if (!_idbLoading) return;
  _idbLoading = false;
  nativeAutoScan();
}, 4000);

// Load persisted art from IndexedDB — after the first session all thumbnails are
// stored locally, so this fills artCache before the next render and art appears
// instantly with no pop-in, no matter how fast the user scrolls.
loadPersistedArt().then(function(cached) {
  var keys = Object.keys(cached);
  if (keys.length > 0) {
    // Expand cap before inserting so startup arts don't evict each other
    // (the cap is a byte budget now — see _artCacheTrim)
    keys.forEach(function(k) { artCacheSet(k, cached[k]); });
    scheduleStartupRender(); // re-render with full art cache — no more pop-in
  }
  // Start filling any missing URIs immediately (bridge may already be ready)
  backgroundLoadAllArt();
}).catch(function() {});

if (songs.length > 0 && !songs[0].url) {
  if (window.showDirectoryPicker && !isMobile()) {
    autoScanFromHandle().then(function(ok) {
      if (ok) return;
      scheduleStartupRender(); // only redraw if it would differ from what is up
    });
  }
}

// ─── Native APK: auto-scan on first launch ───

function nativeAutoScan() {
  if (typeof NativeBridge === 'undefined' || !NativeBridge.isNative()) return;
  if (nativeScanning) return;
  // IDB hasn't finished loading yet — nothing useful can be decided here.
  // The handful of launch timers below would otherwise each run against the
  // 2000-song localStorage preview: comparing that against MediaStore makes the
  // library look truncated, and every pass repainted the screen. The IDB
  // completion handler calls nativeAutoScan() explicitly once the real library
  // is in, so no launch is left unscanned.
  if (_idbLoading) return;

  // Already have songs — reconnect playback URLs, then silently query MediaStore
  // to detect a truncated library (muzio_library_count can't be trusted because
  // saveLibrary() may have been called while songs was still at 2000, resetting
  // the count). MediaStore is the only ground truth.
  if (songs.length > 0 && !_forceRescan) {
    // Launch housekeeping, and it only needs doing once. It used to run again
    // for every registration below — deviceready plus three timers — each pass
    // re-converting 15,000 URLs, re-querying MediaStore and repainting.
    if (_startupReconciled) return;
    _startupReconciled = true;

    // Refresh playback URL for every song that has a native source.
    // This fixes stale blob: URLs from a previous file-picker session and ensures
    // content:// URIs are always freshly converted via the Capacitor HTTP bridge.
    songs.forEach(function(s) {
      try {
        if (s.contentUri) {
          s.url = window.Capacitor.convertFileSrc(s.contentUri);
        } else if (s.nativePath) {
          s.url = window.Capacitor.convertFileSrc(s.nativePath.replace('file://', ''));
        }
      } catch(e) {}
    });
    primeRestoredSong();  // addresses are back, so the restored song can play
    // Through the guard: a URL is not something the screen shows, so unless the
    // restored song or the library itself changed with it, there is nothing here
    // worth repainting over.
    scheduleStartupRender();
    backgroundLoadAllArt();

    // Always query MediaStore on cold start — it's a fast DB call, not a
    // filesystem scan — so we can detect a truncated library even when the
    // stored count metadata was itself corrupted to the wrong value.
    NativeBridge.scanAllMusic(null).then(function(files) {
      if (!files || !files.length) return;

      // MediaStore has materially more songs than our library → we lost data.
      // Rebuild: merge scan results with whatever metadata we have in memory.
      if (files.length > Math.floor(songs.length * 1.05) + 10) {
        var _byUri = Object.create(null), _byFn = Object.create(null);
        songs.forEach(function(s) {
          if (s.contentUri) _byUri[s.contentUri] = s;
          if (s.fn)         _byFn[s.fn] = s;
        });
        songs = files.map(function(f) {
          var ns = NativeBridge.toSong(f);
          var ex = _byUri[ns.contentUri] || _byFn[ns.fn];
          if (!ex) return ns;
          ex.url         = ns.url         || ex.url;
          ex.contentUri  = ns.contentUri  || ex.contentUri;
          ex.nativePath  = ns.nativePath  || ex.nativePath;
          ex.albumArtUri = ns.albumArtUri || ex.albumArtUri;
          ex.dur         = ns.dur         || ex.dur;
          ex.dateAdded   = ns.dateAdded   || ex.dateAdded;
          if (typeof ns.size === 'number') ex.size = ns.size;
          return ex;
        });
        songMap = Object.create(null);
        songs.forEach(function(s) { if (!s.id) s.id = genId(); songMap[s.id] = s; });
        _countsCache = null; _artistsCache = null; _albumsCache = null;
        _artistSongsCache = null; _albumSongsCache = null; _spCache = null; _albumCreditMap = null;
        applyEditsToSongs();
        _libraryPreview = false;   // rebuilt from MediaStore: this is the full set
        saveLibrary();
        render();
        backgroundLoadAllArt();
        // Deliberately silent. This is recovery housekeeping, and announcing it
        // on every launch made a routine background step look like a warning.
        return;
      }

      // Library size looks right — just refresh missing art/metadata.
      var byUri = {}, byFn = {};
      songs.forEach(function(s) {
        if (s.contentUri) byUri[s.contentUri] = s;
        byFn[s.fn] = s;
      });
      // Art is on screen, so filling it in has to be redrawn. A missing date is
      // not on screen — it only changes where a song sorts — so backfilling it
      // is worth saving but not worth a repaint the user would see as a blink.
      var shown = 0, stored = 0;
      // Files on the phone that the library has never seen: a mixtape or an
      // album downloaded since last launch. A handful of new songs never comes
      // near the "materially bigger" threshold above, so until now the only way
      // to see them was to go and run a rescan by hand.
      var fresh = [];
      files.forEach(function(f) {
        var s = byUri[f.contentUri] || byFn[f.name];
        if (!s) {
          // Add only. Never the reverse: a card that has not mounted yet, or a
          // scan that came back short, would read as thousands of deletions,
          // and a song wrongly dropped takes its tags with it. A song that has
          // genuinely gone is cleared by the dead-file sweep instead.
          fresh.push(NativeBridge.toSong(f));
          return;
        }
        if (f.art && !s.art) { s.art = f.art; shown++; }
        if (f.albumArtUri && !s.albumArtUri) s.albumArtUri = f.albumArtUri;
        if (f.albumArtist && !s.albumArtist) s.albumArtist = f.albumArtist;
        if (f.genre && !s.genre) s.genre = canonicalGenre(f.genre);
        // Backfill: everything already in the library was stored with no date,
        // so without this only newly scanned files would ever have one and
        // "Date added" would stay useless for the whole existing library.
        if (f.dateAdded && !s.dateAdded) { s.dateAdded = f.dateAdded; stored++; }
      });
      _libraryPreview = false;   // checked against MediaStore and the size is right
      if (fresh.length) {
        fresh.forEach(function(ns) {
          if (!ns.id) ns.id = genId();
          songs.push(ns);
          songMap[ns.id] = ns;
        });
        _countsCache = null; _artistsCache = null; _albumsCache = null;
        _artistSongsCache = null; _albumSongsCache = null; _spCache = null; _albumCreditMap = null;
        applyEditsToSongs();   // a re-download gets its old corrections back
      }
      if (shown > 0 || stored > 0 || fresh.length) saveLibrary();
      if (shown > 0 || fresh.length) render();
      if (fresh.length) {
        showToast('Added ' + fresh.length + ' new song' + (fresh.length !== 1 ? 's' : ''), 2500);
      }
    }).catch(function() {});
    return;
  }
  _forceRescan = false;

  // First launch or rescan — show scanning screen and auto-scan
  nativeScanning = true;
  nativeScanCount = 0;
  nativeScanError = '';
  render();

  NativeBridge.scanAllMusic(function(count) {
    nativeScanCount = count;
    var el = document.getElementById('scanStatusText');
    if (el) el.textContent = 'Found ' + count + ' songs...';
  }).then(function(files) {
    nativeScanning = false;
    if (!files || files.length === 0) {
      nativeScanError = 'No music found. Make sure storage permission is allowed.';
      render();
      return;
    }
    var newSongs = files.map(function(f) { return NativeBridge.toSong(f); });

    // Merge with whatever is already in memory (IDB data, user edits, AI tags, lyrics).
    // Never replace — that wipes all saved metadata. MediaStore only owns: url, contentUri,
    // nativePath, albumArtUri, dur. Everything else comes from the saved library.
    var _byUri = Object.create(null), _byFn = Object.create(null);
    songs.forEach(function(s) {
      if (s.contentUri) _byUri[s.contentUri] = s;
      if (s.fn)         _byFn[s.fn]          = s;
    });
    songs = newSongs.map(function(ns) {
      var ex = _byUri[ns.contentUri] || _byFn[ns.fn];
      if (!ex) return ns; // genuinely new file
      ex.url         = ns.url         || ex.url;
      ex.contentUri  = ns.contentUri  || ex.contentUri;
      ex.nativePath  = ns.nativePath  || ex.nativePath;
      ex.albumArtUri = ns.albumArtUri || ex.albumArtUri;
      ex.dur         = ns.dur         || ex.dur;
      ex.dateAdded   = ns.dateAdded   || ex.dateAdded;
      if (typeof ns.size === 'number') ex.size = ns.size;
      return ex;
    });

    repointAfterScan();
    applyEditsToSongs(); // restore manual edits on top of fresh scan data
    primeRestoredSong();  // urls exist now, so the leftover song can be played
    _libraryPreview = false;   // a full scan is the whole library by definition
    saveLibrary();
    render();
    backgroundLoadAllArt();
    showToast('Loaded ' + newSongs.length + ' songs!', 3000);
    // Proactively request notification permission so the dialog appears on first launch
    if (typeof NativeBridge !== 'undefined' && NativeBridge.requestNotificationPermission) {
      NativeBridge.requestNotificationPermission().catch(function() {});
    }
    // Also checked on every launch and on every return to the app, below —
    // this call just brings it forward for someone who has only now finished
    // their first scan.
    setTimeout(maybeShowBatteryBanner, 3000);
  }).catch(function(e) {
    nativeScanning = false;
    var msg = e && e.message ? e.message : String(e);
    nativeScanError = msg || 'Scan failed — please grant storage permission and try again.';
    render();
  });
}

// Register on multiple events — Capacitor bridge load timing varies by device
document.addEventListener('deviceready', nativeAutoScan, false);
setTimeout(nativeAutoScan, 100);   // fast path: bridge usually ready within 100ms
setTimeout(nativeAutoScan, 500);   // fallback for slower bridge init
setTimeout(nativeAutoScan, 2000);  // last resort for slow devices

// Checked on every launch, not just the first: the old copy is a thing someone
// can still be opening weeks later, and the battery banner beside it only ever
// runs after a first-ever scan.
setTimeout(maybeShowLegacyAppBanner, 2500);

// The quiet update check. Late enough that the library, the artwork and the
// MediaStore pass are all done with the main thread, and it touches nothing on
// screen unless there is something to say.
setTimeout(autoCheckForUpdates, UPD_FIRST_DELAY_MS);

// A spoken request can be the reason the app is open at all, in which case
// the words were parked before this page existed. Late enough that the
// library is loaded, because there is nothing to search until it is, and
// early enough that it still feels like an answer.
// Before the voice pickup, so a spoken request the service already started
// is adopted rather than restarted when the page rebuilds its queue.
_checkAlreadyPlaying();
setTimeout(checkPendingVoiceSearch, 1200);

// Which song is which sound, read once at startup so the first time the menu
// is opened it already knows rather than finding out just after.
_loadRingtoneStatus();
setTimeout(refreshRingtoneStatus, 1500);

// Lock screen / notification controls
initMediaSession();

// Handle media control events fired by the native Android notification buttons
document.addEventListener('muzioMediaAction', function(e) {
  var action = e && e.detail && e.detail.action;
  if (action === 'prev')      handlePrev();
  else if (action === 'next') handleNext();
  else if (action === 'playPause') togglePlay();
  else if (action === 'seekTo') {
    var posMs = e.detail.positionMs;
    if (typeof posMs === 'number' && audio) {
      audio.currentTime = posMs / 1000;
      _lastNotifKey = ''; // force position update on next updateMediaSession call
      updateMediaSession();
    }
  } else if (action === 'resume') {
    // Android says the call ended and nothing else is using the speaker.
    resumeAfterInterruption();
  } else if (action === 'noisyPause') {
    // Android is about to move the sound to the loudspeaker.
    pauseForOutputChange();
  } else if (action === 'close') {
    if (isPlaying) togglePlay();
    _systemPaused = false;
    watchForResume(false);
    if (typeof NativeBridge !== 'undefined' && NativeBridge.isNative()) {
      NativeBridge.hideMediaNotification();
    }
  }
});


// ─── Hardware Back Button (Android) ───

// ─── Resume after audio interruption (call, BT, other app) ───
document.addEventListener('visibilitychange', function() {
  if (document.visibilityState !== 'visible') return;
  // Resume the graph whether or not the element was paused too. Android can
  // suspend the AudioContext on its own, and _systemPaused is only ever set
  // from the element's pause event, so gating this on it left a suspended
  // context running silently with no way back.
  resumeAfterInterruption();
  retryPendingRingtone();
  // A spoken request can arrive while the app is in the background, and the
  // nudge from the activity can land before the page is listening.
  checkPendingVoiceSearch();
});

if (typeof window.Capacitor !== 'undefined') {
  document.addEventListener('resume', function() {
    resumeAfterInterruption();
    retryPendingRingtone();
    checkPendingVoiceSearch();
    refreshRingtoneStatus();
  });
}

function handleHardwareBack() {
  // 1. Close any overlay / panel
  var eqOverlay = document.getElementById('eqOverlay');
  if (eqOverlay) { eqOverlay.remove(); return; }

  // 1. Close any overflow/context menu
  var overflowMenu = document.getElementById('overflowMenu');
  if (overflowMenu) { overflowMenu.remove(); return; }

  // 1b. Close bottom sheet
  var bs = document.getElementById('bottomSheet');
  if (bs && !bs.classList.contains('hidden')) { closeBottomSheet(); return; }

  // 1d. Close queue panel
  var queuePanel = document.getElementById('queuePanel');
  if (queuePanel && !queuePanel.classList.contains('hidden')) {
    queuePanel.classList.add('hidden');
    return;
  }

  // 2. Close edit modal
  var editModal = document.getElementById('editModal');
  if (editModal && !editModal.classList.contains('hidden')) {
    editModal.classList.add('hidden');
    document.getElementById('editOverlay').classList.add('hidden');
    return;
  }

  // 4. Close side drawer
  var drawer = document.getElementById('drawer');
  if (drawer && !drawer.classList.contains('hidden')) {
    toggleDrawer(false);
    return;
  }

  // 5. Close Now Playing
  if (showNowPlaying) {
    showNowPlaying = false;
    document.getElementById('nowPlaying').classList.add('hidden');
    _npSeekEl = null; _npFillEl = null; _npTime0El = null;
    updateMiniPlayer();
    return;
  }

  // 6. Close search bar
  var searchBar = document.getElementById('searchBar');
  if (searchBar && !searchBar.classList.contains('hidden')) {
    searchBar.classList.add('hidden');
    var si = document.getElementById('searchInput');
    if (si) si.value = '';
    _searchQuery = '';
    _searchReturn = null;
    render();
    return;
  }

  // 7. Go up one navigation level — back into the search that led here, if
  //    that is where this page was opened from.
  if (selectedAlbum) {
    selectedAlbum = null; if (_prevTab) { currentTab = _prevTab; _prevTab = null; }
    // An album opened from an artist page leaves that artist selected, so back
    // belongs on the artist page — not jumping the whole way out to the search
    // that led there. The search is still remembered for the next back.
    if (!selectedArtist && _restoreSearch()) return;
    render(); return;
  }
  if (selectedArtist) {
    selectedArtist = null;
    if (_restoreSearch()) return;
    render(); return;
  }
  if (selectedGenre) { selectedGenre = null; render(); return; }

  // 8. Nothing left to dismiss — leave the app. This backgrounds the task
  //    rather than destroying it, so the music keeps playing and coming back
  //    is instant; see exitApp in MediaStorePlugin.
  var plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MediaStore;
  if (plugin && plugin.exitApp) {
    plugin.exitApp();
  }
}

// Fired by MainActivity.onBackPressed() via getBridge().triggerJSEvent()
document.addEventListener('capacitorBackButton', handleHardwareBack);
