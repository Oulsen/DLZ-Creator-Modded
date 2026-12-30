// A headless Chrome with one page of the sandbox in it, driven over its debugging port: for shot.js and
// manual-shots.js. Taps are in UI pixels (1024x600), mapped through the canvas' box on the page, so they
// work with the sandbox's panel stretch.
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the page's debugging address, once Chrome has started
async function pageOf(port) {
  for (let i = 0; i < 50; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* still starting */ }
  }
  throw new Error('chrome did not start');
}

// send(method, params) on that page: the answer, or an error
async function connect(address) {
  const ws = new WebSocket(address);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const done = pending.get(msg.id);
    pending.delete(msg.id);
    if (done) done(msg);
  };
  // Chrome ended or crashed: no answer comes any more, and whoever waits for one has to clean up
  ws.onclose = () => {
    for (const done of pending.values()) done({ error: { message: 'Chrome is gone' } });
    pending.clear();
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error(`${method}: Chrome is gone`));
    pending.set(++id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { send, close: () => ws.close() };
}

// Starts Chrome (its own profile in a temp folder, on this debugging port), runs use(page), ends it.
// width, height: the window's inside
async function withChrome({ port, width = 1200, height = 700 }, use) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dlz-shot-'));
  const chrome = spawn(CHROME, [
    // no component updates: they would land in a downloads folder (DLZ_SHOT_DOWNLOADS)
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-component-update',
    `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const { send, close } = await connect(await pageOf(port));
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await use(page(send));
    close();
  } finally {
    chrome.kill();
    await sleep(500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

function page(send) {
  // the expression's value when it is a text, a number or a boolean
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true });
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      throw new Error((e.exception && e.exception.description) || e.text);
    }
    return r.result.value;
  }
  const box = async () => JSON.parse(await evaluate('JSON.stringify(document.getElementById("app").getBoundingClientRect())'));
  async function tap(ux, uy) {
    const b = await box();
    const x = b.left + ux * b.width / 1024;
    const y = b.top + uy * b.height / 600;
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      await sleep(60);
    }
  }
  // the mixer's screen alone, or {x, y, w, h} of it in UI pixels; a Buffer
  async function capture(area, image = { format: 'png' }) {
    const b = await box();
    const a = area || { x: 0, y: 0, w: 1024, h: 600 };
    const sx = b.width / 1024;
    const sy = b.height / 600;
    const clip = { x: b.left + a.x * sx, y: b.top + a.y * sy, width: a.w * sx, height: a.h * sy, scale: 1 };
    return Buffer.from((await send('Page.captureScreenshot', { ...image, clip })).data, 'base64');
  }
  return { send, evaluate, tap, capture };
}

module.exports = { withChrome, sleep };
