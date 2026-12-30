// Makes the manual's pictures (docs/images/manual/), all of them with one command and the same every time:
//   node dev/ui-sandbox/manual-shots.js            all pictures; a picture that is no longer one goes
//   node dev/ui-sandbox/manual-shots.js wifi osc   only those with one of these in their name
//   node dev/ui-sandbox/manual-shots.js --check    makes them in build/ and says which differ
// What is on them: manual-screens.js. Run it from Git Bash's folder of the repo, with the sandbox stopped: it
// starts its own (ports 80 and 89, one at a time on a PC) and ends it. Needs dumps/sandbox/srv (made by the
// first start of dev/ui-sandbox.sh), which it only reads: its own copy goes to build/manual/, without the saved
// state and presets, so nothing of a real mixer or of an earlier session shows.
'use strict';
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { withChrome, sleep } = require('./chrome.js');
const { SCREENS, FIXED, BASE, EXT, IMAGE } = require('./manual-screens.js');

const REPO = path.resolve(__dirname, '..', '..');
const SOURCE = path.join(REPO, 'dumps', 'sandbox', 'srv');
const BUILD = path.join(REPO, 'build', 'manual');
const OUT = path.join(REPO, 'docs', 'images', 'manual');
// another port than shot.js, which may run in another session
const DEBUG_PORT = 9334;
const PAGES = { screen: 'http://127.0.0.1/index.html?novu#INT', browser: 'http://localhost/' };

function portTaken(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.on('connect', () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
  });
}

// a sandbox folder of our own with the mod of this checkout patched in; model: xs or full
function makeSandbox(model) {
  const dir = path.join(BUILD, model);
  fs.rmSync(dir, { recursive: true, force: true });
  if (!fs.existsSync(path.join(SOURCE, 'server.js.orig'))) throw new Error('no ' + SOURCE + ': start dev/ui-sandbox.sh once');
  // (.bin: links to programs, which Windows cannot copy and the server does not use)
  const own = /^(srv_data\.json.*|presets|(app|server)\.js|.*[\\/]\.bin)$/;
  fs.cpSync(SOURCE, path.join(dir, 'srv'), { recursive: true,
    filter: (from) => !own.test(path.relative(SOURCE, from)) });
  for (const f of ['app.js', 'server.js']) fs.copyFileSync(path.join(SOURCE, f + '.orig'), path.join(dir, 'srv', f));
  for (const d of ['root', 'tmp', 'dev/disk/by-id', 'srv/presets']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  if (model === 'xs') fs.writeFileSync(path.join(dir, 'root', '.dlzlite'), '');
  for (const f of ['app', 'server']) {
    execFileSync('python', [path.join(REPO, 'install', 'patch.py'), f, path.join(dir, 'srv', f + '.js')], { stdio: 'pipe' });
  }
  return dir;
}

async function withSandbox(model, use) {
  const dir = makeSandbox(model);
  const log = fs.openSync(path.join(BUILD, model + '.log'), 'w');
  const server = spawn(process.execPath, ['-r', path.join(__dirname, 'shim.js'), 'server.js'], {
    cwd: path.join(dir, 'srv'), stdio: ['ignore', log, log],
    env: { ...process.env, DLZ_SANDBOX_ROOT: dir, DLZ_SANDBOX_LOOP: '', DLZ_SANDBOX_REMOTE: '1', DLZ_FAKE_MEDIA: 'sd', DLZ_FAKE_WIFI: '' },
  });
  const ended = new Promise((r) => server.on('exit', r));
  try {
    for (let i = 0; !(await portTaken(80)); i++) {
      if (i > 60 || server.exitCode !== null) throw new Error('the sandbox did not start: ' + path.join(BUILD, model + '.log'));
      await sleep(500);
    }
    await sleep(1500);
    await use();
  } finally {
    server.kill();
    await ended;
    fs.closeSync(log);
  }
}

// the pairing cookie of the pretend phone (http://localhost/)
function pair() {
  return execFileSync(process.execPath, [path.join(__dirname, 'pair.js')], { encoding: 'utf8' }).trim();
}

async function open(page, url, ready) {
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url });
  for (let i = 0; !(await page.evaluate(ready).catch(() => false)); i++) {
    if (i > 80) throw new Error(url + ' did not load');
    await sleep(250);
  }
  await sleep(700);
}

// a mixer past Mackie's first questions, with made-up channels (BASE); a fresh one has no Settings page yet
async function setUp(page) {
  await open(page, PAGES.screen, 'typeof app !== "undefined" && !!app && Data.has("settings.didSetup")');
  await page.evaluate(`Object.entries(${JSON.stringify(BASE)}).forEach(([k, v]) => Data.set(k, v))`);
  await sleep(1000);
}

async function shoot(page, screen, out) {
  await open(page, PAGES[screen.page || 'screen'], 'typeof app !== "undefined" && !!app && !!(app.pageSettings || {}).dlzmod');
  await page.evaluate('MANUAL.start()');
  for (const step of screen.steps || []) {
    if (Array.isArray(step)) await page.tap(...step);
    else if (typeof step === 'number') await sleep(step);
    else await page.evaluate(step);
    await sleep(350);
  }
  await sleep(500);
  const area = JSON.parse(await page.evaluate('MANUAL.end()'));
  await sleep(100);
  const image = await page.capture(area, IMAGE);
  fs.writeFileSync(path.join(out, screen.name + EXT), image);
  console.log(`${screen.name}${EXT}  ${Math.round(image.length / 1024)} KB`);
}

async function run(screens, out) {
  for (const port of [80, 89]) {
    if (await portTaken(port)) throw new Error(`port ${port} is taken: a sandbox runs (sandbox.sh status)`);
  }
  fs.mkdirSync(out, { recursive: true });
  for (const model of ['xs', 'full']) {
    const mine = screens.filter((s) => (s.model || 'xs') === model);
    if (!mine.length) continue;
    await withSandbox(model, () => withChrome({ port: DEBUG_PORT }, async (page) => {
      await page.send('Page.enable');
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: FIXED });
      await setUp(page);
      if (mine.some((s) => s.page === 'browser')) {
        await page.send('Network.setCookie', { name: 'dlzmod_pair', value: pair(), url: PAGES.browser, httpOnly: true,
          sameSite: 'Strict' });
      }
      for (const s of mine) await shoot(page, s, out);
    }));
  }
}

function report(out) {
  const files = fs.readdirSync(out);
  const size = files.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`${files.length} pictures, ${Math.round(size / 1024)} KB in ${out}`);
}

// the pictures in out against the manual's: what differs, is missing or should not be there
function compare(out) {
  const read = (dir, f) => { try { return fs.readFileSync(path.join(dir, f)); } catch { return null; } };
  const all = [...new Set([...fs.readdirSync(out), ...fs.readdirSync(OUT)])].sort();
  return all.filter((f) => {
    const [a, b] = [read(out, f), read(OUT, f)];
    return !a || !b || !a.equals(b);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--check') {
    const out = path.join(BUILD, 'check');
    fs.rmSync(out, { recursive: true, force: true });
    await run(SCREENS, out);
    const other = compare(out);
    if (other.length) throw new Error('not as in docs/images/manual: ' + other.join(', '));
    return console.log('all pictures current');
  }
  const screens = SCREENS.filter((s) => !args.length || args.some((a) => s.name.includes(a)));
  if (!screens.length) throw new Error('no picture with that in its name');
  await run(screens, OUT);
  if (!args.length) {
    const names = SCREENS.map((s) => s.name + EXT);
    for (const f of fs.readdirSync(OUT)) if (!names.includes(f)) fs.rmSync(path.join(OUT, f));
  }
  report(OUT);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { run };
