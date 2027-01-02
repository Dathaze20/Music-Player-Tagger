import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app  = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');
const css  = readFileSync(new URL('../www/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');

describe('repeat and shuffle keep their words, beside the transport', () => {
  it('stay next to the forward and back buttons, in that order', () => {
    // Their place in the row is the layout this app is used with, and the
    // one that reads properly in landscape on a TV. Nothing moves them.
    const row = app.slice(app.indexOf("'<div class=\"np-main-controls\">'"),
                          app.indexOf("html += '</div>';  // end np-controls"));
    const order = ['npRepeat', 'npPrev', 'npPlay', 'npNext', 'npShuffle']
      .map((id) => row.indexOf(id));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('has no second row to fall back to', () => {
    expect(app).not.toMatch(/npModeRow/);
    expect(app).not.toMatch(/np-mode-controls/);
  });

  it('takes the width the words need, never a fixed crop', () => {
    // A fixed 62px was exactly "Repeat 1" and a crop of anything wider, and
    // Android scales WebView text with the system font size setting.
    const rule = css.slice(css.indexOf('.np-main-controls .np-pill {\n  width: auto'));
    expect(rule).toMatch(/width: auto/);
    expect(rule).toMatch(/min-width: 6\.2em/);
    // and the old narrow-screen crop is gone
    const narrow = css.slice(css.indexOf('@media (max-width: 340px)'));
    expect(narrow.slice(0, 700)).not.toMatch(/\.np-pill \{[^}]*width: \d+px/);
  });

  it('both capsules end up the same width, so play stays centred', () => {
    // "Repeat 1" is wider than "Shuffle"; left alone the row is lopsided and
    // the play button shifts under the thumb as the label cycles.
    expect(app).toMatch(/Math\.max\(rep\.getBoundingClientRect\(\)\.width,/);
    // inline styles must carry priority: the rule says width: auto !important
    expect(app).toMatch(/setProperty\('width', widest \+ 'px', 'important'\)/);
  });

  it('scales the whole row down rather than cropping a word', () => {
    expect(app).toMatch(/var k = Math\.max\(0\.82, have \/ need\)/);
    expect(app).toMatch(/transform', 'scale\(/);
  });

  it('still says what it does, rather than becoming symbols', () => {
    // The words replaced unlabelled glyphs on purpose: which was which was a
    // guess. Running out of room is not a reason to take the words back.
    expect(app).toMatch(/repeatPillLabel\(\)/);
    expect(app).toMatch(/>Shuffle<\/button>/);
    expect(app).toMatch(/'Repeat 1' : 'Repeat'/);
  });
});

describe('touch targets meet Android 48x48', () => {
  const block = css.slice(css.indexOf('.now-playing #npClose'));

  it('back arrow and overflow menu', () => {
    expect(block).toMatch(/#npClose[\s\S]{0,60}#npMenuBtn \{[\s\S]{0,160}width: 48px/);
  });

  it('the favourite heart', () => {
    expect(css).toMatch(/\.now-playing #npFav \{[\s\S]{0,160}height: 48px/);
  });

  it('the album and artist names, which are buttons', () => {
    // 16px tall and tappable: missing it reads as the app ignoring you.
    const r = css.slice(css.indexOf('.now-playing #npAlbumBtn'));
    expect(r).toMatch(/padding-top: 17px/);
    // grown by padding so nothing visibly moves
    expect(r).toMatch(/margin-top: -17px/);
  });

  it('the seek bar', () => {
    expect(css).toMatch(/\.now-playing #npSeek \{[\s\S]{0,80}height: 48px/);
  });
});

describe('icons are line drawings, not emoji', () => {
  it('no emoji left in the menu', () => {
    // Emoji are drawn by the phone's own Android version in their own
    // colours, so the menu looked different on every device.
    const drawer = html.slice(html.indexOf('drawer-item'), html.indexOf('drawerFooter'));
    expect(drawer).not.toMatch(/&#1[23]\d{4};/);
    expect(drawer).not.toMatch(/&#11088;/);
  });

  it('every icon inherits the row colour', () => {
    const icons = html.match(/<span class="icon"><svg[^>]*>/g) || [];
    expect(icons.length).toBeGreaterThanOrEqual(12);
    icons.forEach((i) => expect(i).toMatch(/stroke="currentColor"/));
  });

  it('keeps every label word for word', () => {
    ['Add More Music', 'Pick Files', 'Rescan Library', 'Export Backup',
     'Import Backup', 'Ringtone &amp; Alerts', 'Rate This App',
     'Share This App', 'Clear Library'].forEach((w) => {
      expect(html).toContain(w);
    });
  });

  it('leaves the danger row reading red', () => {
    expect(css).toMatch(/\.drawer-item-danger \.icon \{ color: #ff8a80; \}/);
  });
});

describe('press feedback', () => {
  it('the mode buttons and the heart buzz too', () => {
    // They were silent, which reads as the tap not landing.
    expect(app).toMatch(/\['npRepeat', 'npShuffle', 'npFav'\]/);
    expect(app).toMatch(/_haptic\(25\)/);
  });

  it('lighter than the transport, which changes the music', () => {
    expect(app).toMatch(/_haptic\(55\)/);   // play
    expect(app).toMatch(/_haptic\(35\)/);   // skip
  });

  it('and show a pressed state, not only a buzz', () => {
    expect(css).toMatch(/\.np-main-controls \.np-pill:active \{[\s\S]{0,120}transform: scale\(0\.94\)/);
  });
});
