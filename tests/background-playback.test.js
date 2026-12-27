// Why music stopped when you left the app, and why it stayed broken quietly.
//
// Battery-optimisation exemption is the one setting that decides whether
// playback survives leaving the app. Asking for it was a one-shot: a flag was
// written the first time the banner was shown OR dismissed OR the exemption
// was found to be on, and after that the function returned on its first line
// and never asked Android again. It was also only called from inside the
// first scan's success branch, so on later launches it did not run at all.
//
// Android and Samsung's battery manager take that exemption back — after an
// update, after a spell of not using the app, or when "put unused apps to
// sleep" sweeps it up. When that happened the app said nothing, ever again.
//
// This does NOT fix playback dying because the WebView itself is killed, which
// is architectural. It fixes the app going silent about the setting that
// prevents most of it.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../www/app.js', import.meta.url), 'utf8');

function block(name) {
  const i = app.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('no such function: ' + name);
  let d = 0, started = false;
  for (let j = i; j < app.length; j++) {
    if (app[j] === '{') { d++; started = true; }
    else if (app[j] === '}') { d--; if (started && d === 0) return app.slice(i, j + 1); }
  }
  throw new Error('unbalanced braces in ' + name);
}

const banner = block('maybeShowBatteryBanner');

describe('the app keeps checking whether it may play in the background', () => {
  it('no longer gives up for good after one answer', () => {
    // The tombstone. Nothing may read it, or an existing install that lost
    // the exemption stays silent forever.
    expect(app).not.toMatch(/muzio_battery_banner_done/);
  });

  it('asks Android every time rather than trusting a stored answer', () => {
    // The old guard returned before this call. It must be reachable.
    const upTo = banner.slice(0, banner.indexOf('isBatteryOptimizationExempt'));
    expect(upTo, 'something returns before Android is asked')
      .not.toMatch(/localStorage\.getItem[\s\S]*return;/);
  });

  it('treats a dismissal as "not now", not "never"', () => {
    expect(banner).toMatch(/muzio_battery_snooze/);
    expect(app).toMatch(/BATT_SNOOZE_MS/);
  });

  it('does not silence itself merely for opening the settings screen', () => {
    // The old code wrote the flag BEFORE the system screen opened, so backing
    // out without granting silenced it permanently.
    const fix = banner.slice(banner.indexOf('battery-banner-fix'));
    const upToRequest = fix.slice(0, fix.indexOf('requestBatteryOptimizationExemption'));
    expect(upToRequest).not.toMatch(/setItem/);
  });

  it('clears the snooze once the exemption is really on', () => {
    // Otherwise losing it the next day would go unmentioned for a fortnight.
    expect(banner).toMatch(/removeItem\('muzio_battery_snooze'\)/);
  });

  it('takes the banner down by itself when the exemption appears', () => {
    expect(banner).toMatch(/existing\.remove\(\)/);
  });

  it('runs on every launch, not only after a scan that found songs', () => {
    const calls = [...app.matchAll(/maybeShowBatteryBanner(?:,|\(\))/g)];
    expect(calls.length, 'only reachable from one place').toBeGreaterThan(2);
    expect(app).toMatch(/setTimeout\(maybeShowBatteryBanner, 4000\)/);
  });

  it('re-checks when the app is reopened, which is when a grant happens', () => {
    const vis = app.slice(app.indexOf("addEventListener('visibilitychange'"));
    expect(vis.slice(0, 1400)).toMatch(/maybeShowBatteryBanner\(\)/);
  });
});
