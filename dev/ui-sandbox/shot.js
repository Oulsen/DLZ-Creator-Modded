// Screenshot the sandbox UI in headless Chrome, optionally after tapping through it.
// Usage: node shot.js <out.png> [x,y ...]   e.g. node shot.js settings.png 905,62
// Uses http://127.0.0.1/index.html#INT (Mackie's page alone, on-device layout: knob panel on the right)
// unless DLZ_SHOT_URL is set.
// Taps are in UI pixels (1024x600), mapped through the canvas' on-page box, so they work with the
// sandbox's panel stretch; each tap waits 700 ms. The shot is cropped to the canvas.
// DLZ_SHOT_EVAL: optional JS expression run in the page before the taps, e.g. to fake a state the
// PC cannot produce: DLZ_SHOT_EVAL='Data.set("sd",1)' (SD card inserted). DLZ_SHOT_WAIT=<ms> waits
// after it, so the page can draw; DLZ_SHOT_AFTER=<ms> waits after the last tap. The moving fake meter levels (fake-vu-live.js) load on their own.
// DLZ_SHOT_COOKIE=<token>: a pairing cookie (dlzmod_pair, #45) for the page's host first, so a shot
// of http://localhost/ (DLZ_SANDBOX_REMOTE=1: another device on the network) shows the paired UI;
// the token comes from pairing with the PIN: dev/ui-sandbox/pair.js.
// DLZ_SHOT_DOWNLOADS=<folder>: downloads the page starts land there (headless Chrome refuses them
// otherwise), e.g. to check the recordings download (#26).
'use strict';
const fs = require('fs');
const path = require('path');
const { withChrome, sleep } = require('./chrome.js');

// Mackie's page itself: http://127.0.0.1/ is the dev page around it (the model switch, #277)
const URL = process.env.DLZ_SHOT_URL || 'http://127.0.0.1/index.html#INT';
const PORT = 9333;

async function shoot(page, out, taps) {
  if (process.env.DLZ_SHOT_COOKIE) {
    await page.send('Network.setCookie', { name: 'dlzmod_pair', value: process.env.DLZ_SHOT_COOKIE, url: URL,
      httpOnly: true, sameSite: 'Strict' });
  }
  if (process.env.DLZ_SHOT_DOWNLOADS) {
    await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.resolve(process.env.DLZ_SHOT_DOWNLOADS) });
  }
  await page.send('Page.navigate', { url: URL });
  await sleep(5000);
  if (process.env.DLZ_SHOT_EVAL) await page.evaluate(process.env.DLZ_SHOT_EVAL);
  // DLZ_SHOT_WAIT: ms to let the page draw after the eval (without taps the shot follows at once)
  if (process.env.DLZ_SHOT_WAIT) await sleep(Number(process.env.DLZ_SHOT_WAIT));
  for (const tap of taps) {
    await page.tap(...tap.split(',').map(Number));
    await sleep(700);
  }
  // DLZ_SHOT_AFTER: ms to wait after the last tap (a slow answer from the server, e.g. a connect)
  if (process.env.DLZ_SHOT_AFTER) await sleep(Number(process.env.DLZ_SHOT_AFTER));
  fs.writeFileSync(out, await page.capture());
  console.log(`wrote ${out}`);
}

async function main() {
  const [out, ...taps] = process.argv.slice(2);
  if (!out) throw new Error('usage: node shot.js <out.png> [x,y ...]');
  await withChrome({ port: PORT }, (page) => shoot(page, out, taps));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
