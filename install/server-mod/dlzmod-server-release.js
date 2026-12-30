// A mod update onto the card: Upload Update from a browser, Check for Updates and its download from
// GitHub, From USB Drive. All three write the update's two files the same way (DLZMOD_uploadRun).

const DLZMOD_UPLOAD_MAX = 64 * 1024 * 1024;   // dlzmod-update's MAX_PKG

// an upload, a download or a copy from a USB stick writing the update files: one at a time, and the
// boot log copy and Delete Backup wait for it
var DLZMOD_updateWrite = { running: false };
// Check for Updates: rel, what the Modded tab shows (DLZMOD_rel); told, whether the mixer was online
// when a screen was last told; run, this server's mark; routeFile, the routing table read (tests set
// it); root and usb, the media for Download and From USB Drive; the check by itself: its timers, and
// when the clock first came from the internet this start (onlineAt)
var DLZMOD_relState = {
  rel: null, told: undefined, run: 0, routeFile: "", root: null, usb: null, timer: null, netTimer: null, onlineAt: 0,
};

// POST /dlzmod-update-upload: the body is the 64-byte signature and then the package, its name in
// X-Dlzmod-Name. Only puts the two files into DLZDATA/dlzmod-update/, where the drop-in update finds
// them: its own checks (signature, version) still decide, and Install stays on the mixer's screen.
// Other devices only paired and from the mixer's own page. Streamed to the card (~120 MB free RAM);
// one at a time, not while recording or while an update's try is unfinished. A refusal of a
// well-formed request comes after the rest of the body: a browser still sending when the connection
// closes shows a network error instead of the text. root: () => the SD card's mount point ("-" when
// empty); state: the drop-in update's state folder; mounts: the kernel's mount table
function DLZMOD_updateUpload(root, state = "/var/lib/dlzmod-update", mounts = "/proc/mounts") {
  return (req, res, next) => {
    if (String(req.path || "") !== "/dlzmod-update-upload") return next();
    const s = DLZMOD_updateWrite;
    const h = req.headers || {};
    const malformed = DLZMOD_uploadMalformed(req, h);
    if (malformed) {
      req.resume();
      return DLZMOD_uploadAnswer(res, malformed[0], malformed[1], true);
    }
    const refuse = (status, text) => DLZMOD_uploadDrain(req, () => DLZMOD_uploadAnswer(res, status, text));
    const refusal = DLZMOD_uploadRefusal(state);
    if (refusal) return refuse(refusal[0], refusal[1]);
    const r = root();
    if (!r || r === "-") return refuse(503, "The mixer cannot find DLZDATA on its SD card.");
    const name = String(h["x-dlzmod-name"] || "");
    const len = DLZMOD_uploadLength(h);
    s.running = true;
    DLZMOD_uploadRun(req, r + "/dlzmod-update", name, len, mounts).then(
      (sum) => {
        console.log("dlzmod: update upload: " + name + " in place");
        const asked = DLZMOD_uploadAsk(state, sum, name);
        DLZMOD_uploadAnswer(res, 200, name + " is on the mixer's card.\n" + (asked === "asked"
          ? "Tap Install on the mixer's screen, then Restart Now."
          : DLZMOD_ASK_TEXT[asked]));
      },
      (e) => {
        console.error("dlzmod: update upload:", e.message);
        refuse(e.code === "ENOSPC" ? 507 : 500, e.code === "ENOSPC"
          ? "The SD card is full.\nNothing was kept." : e.cut ? e.message : "The mixer could not store the update.\nNothing was kept.");
      }).catch((e) => console.error("dlzmod: update upload:", e.message)).finally(() => {
      // node 18 ends the whole server on an unhandled rejection: nothing above may throw past here
      s.running = false;
      DLZMOD_roLater();
    });
  };
}

// not an upload of the page's (method, origin, name, size): [status, text], answered at once and the
// connection closed; null when it is one. A browser still sending may show a network error instead of
// the text: the page checks name and size itself first, so these are for other clients
function DLZMOD_uploadMalformed(req, h) {
  if (req.method !== "POST") return [405, ""];
  if (!DLZMOD_isLocal(req.socket && req.socket.remoteAddress) && !DLZMOD_originOk(h)) {
    return [403, "Only from the mixer's own page: open the mixer by its IP address or its .local name."];
  }
  if (!DLZMOD_uploadName(String(h["x-dlzmod-name"] || ""))) {
    return [400, "This is not a mod update: choose its dlzmod-....tar and .tar.sig."];
  }
  const len = DLZMOD_uploadLength(h);
  if (len < 0) return [411, ""];
  if (len <= 64 || len > 64 + DLZMOD_UPLOAD_MAX) return [413, "This file is too big for a mod update."];
  return null;
}

// the request's Content-Length as a number, -1 when it has none or not a plain one
function DLZMOD_uploadLength(h) {
  return /^[0-9]{1,9}$/.test(String(h["content-length"] || "")) ? Number(h["content-length"]) : -1;
}

// why a well-formed upload cannot be stored now: [status, text], or null
function DLZMOD_uploadRefusal(state) {
  const fs = require("fs");
  if (DLZMOD_updateWrite.running) {
    return [409, DLZMOD_writeBusy("Another update is being sent to the mixer. Try again when it has finished.")];
  }
  if (DLZMOD_recNoRead()) return [503, "The mixer is busy with a recording.\nSend the update when it has finished."];
  let unfinished = "";
  try {
    unfinished = fs.readFileSync(state + "/inprogress", "utf8").trim();
  } catch (e) {
    // no "inprogress" file: no update's try is under way
  }
  if (unfinished) return [409, "The last update did not finish.\nSwitch the mixer off and on first."];
  return null;
}

// the mixer's screen asks Install right after the files are in place, so Install and one restart
// install it. "pending" gets the updater's record of exactly these two files (sha256 of
// the tar, then its .sig), written durably: the switch may come right after. Returns "asked";
// "noscreen" (saved, the screen asks when it loads); "" (not saved: the next start asks); "again" for
// either of these two with files that did not install before: the screen asks nothing by itself then
// (DLZMOD_updateAsks), the Modded tab has the Install
function DLZMOD_uploadAsk(state, sum, name) {
  const fs = require("fs");
  const again = DLZMOD_updateFile(state)("failed") === sum;
  try {
    if (!/^[0-9a-f]{64}$/.test(String(sum))) throw new Error("no record of the upload");
    fs.mkdirSync(state, { recursive: true });
    DLZMOD_writeDurable(state + "/pending", sum + " " + DLZMOD_uploadLabel(name) + "\n", 0o644);
  } catch (e) {
    console.error("dlzmod: update upload: the question not saved:", e.message);
    return again ? "again" : "";
  }
  const screen = DLZMOD_noteState.screen;
  if (!screen) return again ? "again" : "noscreen";
  try {
    const status = DLZMOD_updateStatusFrom(DLZMOD_updateFile(state), true);
    screen({ cmd: "DLZMOD_UPDATE_STATUS", id: 0, data: status });
    if (status.pending && !status.pending.approved) screen({ cmd: "DLZMOD_UPDATE_ASK", id: 0, data: status.pending });
  } catch (e) {
    // (a screen that went away: the next one asks when it loads)
    console.error("dlzmod: update upload: the question not sent:", e.message);
    if (DLZMOD_noteState.screen === screen) DLZMOD_noteState.screen = null;
    return again ? "again" : "noscreen";
  }
  return "asked";
}

// the answer for a phone or computer when DLZMOD_uploadAsk could not ask ("asked" has the caller's
// own text): "noscreen", "again" and "" (the question was not saved)
const DLZMOD_ASK_TEXT = {
  noscreen: "The mixer's screen is not connected right now.\nSwitch the mixer off and on: its screen then asks whether to install it.",
  again: "This update did not install before.\nSwitch the mixer off and on, then tap Try Again...\nin Settings, Modded.",
  "": "Switch the mixer off and on:\nits screen then asks whether to install it.",
};

// the version as the updater names it ("v0.5.0 (dev-fa646fa)", a release "v0.5.0"), from the
// package's name (dlzmod-v0.5.0-dev-fa646fa.tar); other names as they are, without dlzmod- and .tar
function DLZMOD_uploadLabel(name) {
  const stem = String(name).replace(/^dlzmod-/, "").replace(/\.tar$/, "");
  const m = /^(v[0-9]+\.[0-9]+\.[0-9]+)-(dev-[0-9a-f]+)$/.exec(stem);
  return (m ? m[1] + " (" + m[2] + ")" : stem).replace(/[^A-Za-z0-9._+() -]/g, "").slice(0, 60) || "a new version";
}

// Check for Updates: GitHub's /releases/latest (never a draft or pre-release), offered only when
// newer than the card's version. Only that request goes out (no serial, device ID or usage data; the
// User-Agent is required by GitHub's API). HTTPS to GitHub's hosts only, also after redirects. The
// check's state is in memory only: nothing of it is written to the card
const DLZMOD_REL_API = "https://api.github.com/repos/Oulsen/DLZ-Creator-Modded/releases/latest";
const DLZMOD_REL_DOWNLOAD = "https://github.com/Oulsen/DLZ-Creator-Modded/releases/download/";

function DLZMOD_relHosts() {
  return ["api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];
}

// what the Modded tab shows: state "" (not checked), "checking", "error", "none" (no release yet),
// "current", "newer", "full" (newer, but only an installer image: a full install), "downloading",
// "copying" (from a USB stick), "done" (on the card, the screen asks Install); installed,
// version, size, summary, notes, error
function DLZMOD_rel() {
  const s = DLZMOD_relState;
  return s.rel || (s.rel = { state: "", installed: "", version: "", size: 0, summary: "", notes: "", error: "" });
}

// a check, a download or a copy from a USB stick under way
function DLZMOD_relRunning(r) {
  return r.state === "checking" || r.state === "downloading" || r.state === "copying";
}

// online: whether the mixer has a way out (a default route), so the Modded tab can grey out Check for
// Updates without one; true when it cannot tell. run: this server's own mark, the same in every state
// it sends: a page whose request is still open sees from a new mark that the server restarted and
// that request is gone
function DLZMOD_relPublic() {
  const s = DLZMOD_relState;
  const r = DLZMOD_rel();
  return { state: r.state, installed: r.installed, version: r.version, size: r.size, summary: r.summary,
    notes: r.notes, error: r.error, online: (s.told = DLZMOD_relOnline()),
    run: s.run || (s.run = Date.now()) };
}

// a default route that is up (Destination 0 and the RTF_UP flag) in /proc/net/route
function DLZMOD_relOnline(file = DLZMOD_relState.routeFile || "/proc/net/route") {
  const fs = require("fs");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return true;
  }
  return String(text).split("\n").slice(1).some((line) => {
    const f = line.trim().split(/\s+/);
    return f.length >= 4 && f[1] === "00000000" && (parseInt(f[3], 16) & 1) === 1;
  });
}

// https GET to GitHub's hosts only, redirects followed (at most 5, each checked the same); resolves
// with the response (a stream: statusCode, headers). A socket quiet for `timeout` ms ends it with an
// error, also while a body comes in
function DLZMOD_relGet(url, o = {}) {
  const https = require("https");
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return reject(new Error("not an address: " + url));
    }
    if (u.protocol !== "https:" || !DLZMOD_relHosts().includes(u.hostname)) {
      return reject(new Error("not one of GitHub's addresses: " + u.hostname));
    }
    const req = https.get(u, { headers: { "User-Agent": "DLZ-Creator-Modded", Accept: o.accept || "*/*" },
      timeout: o.timeout || 20000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if ((o.hops || 0) >= 5) return reject(new Error("too many redirects"));
        let next;
        try {
          next = new URL(res.headers.location, u).href;
        } catch (e) {
          return reject(new Error("a redirect to no address"));
        }
        return resolve(DLZMOD_relGet(next, Object.assign({}, o, { hops: (o.hops || 0) + 1 })));
      }
      resolve(res);
    });
    req.on("timeout", () => req.destroy(new Error("GitHub did not answer")));
    req.on("error", reject);
  });
}

// a response's whole body, at most max bytes (more: an error, the rest not read)
async function DLZMOD_relBody(res, max) {
  const parts = [];
  let n = 0;
  for await (const c of res) {
    n += c.length;
    if (n > max) {
      res.destroy();
      throw new Error("more than " + max + " bytes");
    }
    parts.push(c);
  }
  return Buffer.concat(parts);
}

// "v0.5.1" > "v0.5.0 (dev-...)": 1, equal 0, older -1; NaN when either is no version
function DLZMOD_relCmp(a, b) {
  const p = (v) => /^v([0-9]+)\.([0-9]+)\.([0-9]+)/.exec(String(v || ""));
  const x = p(a);
  const y = p(b);
  if (!x || !y) return NaN;
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i] ? 1 : -1;
  return 0;
}

// the release notes (Markdown) as plain text for the mixer's screen: headings and list items kept as
// lines, links as their text, emphasis, code marks, images and HTML left out; at most 20000 characters.
// summary: the first sentence of the first plain paragraph, at most 180 characters
function DLZMOD_relText(md) {
  const lines = String(md || "").slice(0, 20000).replace(/\r\n?/g, "\n").split("\n").map((l) => l
    .replace(/<[^>]*>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\s*#+\s*/, "")
    .replace(/^(\s*)[-*+]\s+/, "$1• ")
    .replace(/\s+$/, ""));
  const notes = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const raw = String(md || "").replace(/\r\n?/g, "\n").split(/\n\s*\n/);
  let summary = "";
  for (let i = 0; i < raw.length && !summary; i++) {
    const para = raw[i].trim();
    if (!para || /^(#|[-*+]\s|\||<|!\[)/.test(para)) continue;
    summary = DLZMOD_relText1(para);
  }
  const dot = summary.search(/[.!?](\s|$)/);
  if (dot >= 0) summary = summary.slice(0, dot + 1);
  if (summary.length > 180) summary = summary.slice(0, 179).replace(/\s+\S*$/, "") + "…";
  return { notes: notes, summary: summary };
}

function DLZMOD_relText1(para) {
  return para.replace(/\s*\n\s*/g, " ").replace(/<[^>]*>/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "").trim();
}

// the latest release and how it stands to the card's version (state dir: the card's "version" file)
async function DLZMOD_relFetch(state) {
  const res = await DLZMOD_relGet(DLZMOD_REL_API, { accept: "application/vnd.github+json" });
  const j = await DLZMOD_relLatest(res);
  if (j === undefined) return { state: "none" };
  const tag = String((j && j.tag_name) || "");
  if (!/^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$/.test(tag)) throw new Error("the latest release has no version: " + tag.slice(0, 40));
  // "v0.5.0", or the build ("v0.5.0 (dev-fa646fa)"): a card on a dev build of a version is offered
  // that version's release (notes/updates.md)
  const f = DLZMOD_updateFile(state);
  const installed = f("installed") || f("version");
  // (no version on the card: nothing is offered as newer or "up to date")
  if (isNaN(DLZMOD_relCmp(installed, installed))) {
    throw Object.assign(new Error("This card does not say which mod version it has.\nCopy the update to the card by hand."), { show: true });
  }
  return DLZMOD_relOffer(j, tag, installed);
}

// the latest release's JSON from GitHub's answer; undefined when there is no release yet (404)
async function DLZMOD_relLatest(res) {
  if (res.statusCode === 404) {
    res.resume();
    return undefined;
  }
  if (res.statusCode === 403 || res.statusCode === 429) {
    res.resume();
    throw Object.assign(new Error("GitHub asks to wait (too many checks from this network)"), { show: true });
  }
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error("GitHub answered " + res.statusCode);
  }
  return JSON.parse((await DLZMOD_relBody(res, 2 * 1024 * 1024)).toString("utf8"));
}

// what the release j (version tag) offers a card on installed: "current", "full" (no package this
// mixer can take) or "newer" with the files' addresses, and what the Modded tab shows of it
function DLZMOD_relOffer(j, tag, installed) {
  const asset = (name) => (Array.isArray(j.assets) ? j.assets : []).find((x) => x && x.name === name &&
    x.browser_download_url === DLZMOD_REL_DOWNLOAD + tag + "/" + name);
  const tar = asset("dlzmod-" + tag + ".tar");
  const sig = asset("dlzmod-" + tag + ".tar.sig");
  const text = DLZMOD_relText(j.body);
  const r = { version: tag, installed: installed, summary: text.summary, notes: text.notes,
    size: tar ? Number(tar.size) || 0 : 0 };
  const cmp = DLZMOD_relCmp(tag, installed);
  if (!(cmp > 0 || (cmp === 0 && /\(dev-/.test(installed)))) return Object.assign(r, { state: "current" });
  if (!tar || !sig || sig.size !== 64 || !(r.size > 0 && r.size <= DLZMOD_UPLOAD_MAX)) return Object.assign(r, { state: "full" });
  return Object.assign(r, { state: "newer", tarUrl: tar.browser_download_url, sigUrl: sig.browser_download_url });
}

// a check (op "check", or the automatic one), its result in DLZMOD_rel; tell: who to answer
async function DLZMOD_relCheck(state, tell, now = DLZMOD_monoNow) {
  const r = DLZMOD_rel();
  // (an upload or download running: its state stays)
  if (DLZMOD_relRunning(r) || DLZMOD_updateWrite.running) return tell();
  r.state = "checking";
  r.error = "";
  tell();
  try {
    const got = await DLZMOD_relFetch(state);
    Object.assign(r, { installed: "", version: "", size: 0, summary: "", notes: "", tarUrl: "", sigUrl: "" }, got);
    if (got.state === "newer" || got.state === "full") console.log("dlzmod: update check: " + got.version + " is out");
  } catch (e) {
    console.error("dlzmod: update check:", e.message);
    r.state = "error";
    r.error = e.show ? e.message : "No answer from GitHub. Is the mixer online?";
  }
  r.at = now();
  tell();
}

// Download Update: the release checked again (its addresses never come from a client), its two
// files to the card, then the question on the screen
async function DLZMOD_relDownload(root, state, mounts, tell) {
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  const refusal = DLZMOD_relRefusal(state, "Download");
  if (refusal) return fail(refusal);
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer cannot find DLZDATA on its SD card.");
  r.state = "downloading";
  r.error = "";
  tell();
  DLZMOD_updateWrite.running = true;
  const open = { body: null, sigRes: null, tarRes: null };
  try {
    const got = await DLZMOD_relFetch(state);
    // (still downloading: a second Download or a Check meanwhile only gets this state)
    Object.assign(r, got, { state: got.state === "newer" ? "downloading" : got.state });
    if (got.state !== "newer") return tell();
    await DLZMOD_relStreams(got, open);
    await DLZMOD_relPlace(r, open.body, "dlzmod-" + got.version + ".tar", got.size, { sd, state, mounts },
      "update download");
    tell();
  } catch (e) {
    console.error("dlzmod: update download:", e.message);
    fail(e.code === "ENOSPC" ? "The SD card is full.\nNothing was kept."
      : /recording/.test(e.message) && e.cut ? e.message.replace("upload", "download")
        : "The download did not finish.\nNothing was kept.");
  } finally {
    for (const k of ["body", "sigRes", "tarRes"]) if (open[k]) open[k].destroy();
    DLZMOD_updateWrite.running = false;
    DLZMOD_roLater();
  }
}

// why an update cannot go to the card now: a text for the Modded tab, or "" (verb: what the owner does
// once the recording has finished)
function DLZMOD_relRefusal(state, verb) {
  if (DLZMOD_updateWrite.running) {
    return DLZMOD_writeBusy("An update is being sent to the mixer.\nTry again when it has finished.");
  }
  if (DLZMOD_recNoRead()) return "The mixer is busy with a recording.\n" + verb + " the update when it has finished.";
  if (DLZMOD_updateFile(state)("inprogress")) {
    return "The last update did not finish.\nSwitch the mixer off and on first.";
  }
  return "";
}

// the release's signature and package from GitHub as one stream (open.body), checked against what
// the release lists; open also gets both responses, for the caller to destroy at the end
async function DLZMOD_relStreams(got, open) {
  open.sigRes = await DLZMOD_relGet(got.sigUrl);
  if (open.sigRes.statusCode !== 200) throw new Error("the signature: GitHub answered " + open.sigRes.statusCode);
  const sig = await DLZMOD_relBody(open.sigRes, 64);
  if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
  open.tarRes = await DLZMOD_relGet(got.tarUrl, { timeout: 30000 });
  if (open.tarRes.statusCode !== 200) throw new Error("the package: GitHub answered " + open.tarRes.statusCode);
  const len = Number(open.tarRes.headers["content-length"]);
  if (len !== got.size) throw new Error("the package is not the size the release lists");
  open.body = DLZMOD_sigThen(sig, open.tarRes);
}

// the update's two files (body: the signature, then size bytes of package) to the card under name,
// then the screen asks Install; r gets "done" and the text for the Modded tab. to: {sd, state, mounts};
// what: the log's name for it
async function DLZMOD_relPlace(r, body, name, size, to, what) {
  const sum = await DLZMOD_uploadRun(body, to.sd + "/dlzmod-update", name, 64 + size, to.mounts);
  console.log("dlzmod: " + what + ": " + name + " in place");
  const asked = DLZMOD_uploadAsk(to.state, sum, name);
  r.state = "done";
  r.error = asked === "asked" ? "" : DLZMOD_ASK_TEXT[asked];
}

// the signature and then the package as one stream, the way an upload sends them (DLZMOD_uploadRun).
// Its error is caught here: DLZMOD_uploadRun stops reading early (a recording that starts) and the
// caller then destroys the package's stream, which ends this one with an error; with no one
// listening that error would end the whole server (node 18)
function DLZMOD_sigThen(sig, src) {
  const { Readable } = require("stream");
  const body = Readable.from((async function* () {
    yield sig;
    for await (const c of src) yield c;
  })());
  body.on("error", () => {});
  return body;
}

// From USB Drive, on the mixer's own screen only: the update's two files from a FAT stick (its
// dlzmod-update folder or its top folder) to the card, then the screen asks Install. The stick is only
// read: stock mounts it read-only and this never remounts it. Exactly one package with its 64-byte
// .sig, plain files; never a .upd (stock's firmware search, which patch.py turns off). usb: () => the
// stick's mount point, "-" when none
async function DLZMOD_relUsb(root, usb, state, mounts, tell) {
  const fs = require("fs");
  const fsp = fs.promises;
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  const refusal = DLZMOD_relRefusal(state, "Copy");
  if (refusal) return fail(refusal);
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer cannot find DLZDATA on its SD card.");
  const stick = usb ? usb() : "-";
  if (!stick || stick === "-" || stick === sd) return fail("The mixer does not see a USB drive.");
  DLZMOD_updateWrite.running = true;
  Object.assign(r, { state: "copying", error: "", version: "", size: 0, summary: "", notes: "", tarUrl: "", sigUrl: "" });
  let tarIn = null;
  let body = null;
  try {
    const f = await DLZMOD_relUsbPick(stick, mounts);
    if (typeof f === "string") return fail(f);
    r.version = DLZMOD_uploadLabel(f.name);
    r.size = f.size;
    tell();
    const sig = await fsp.readFile(f.dir + "/" + f.name + ".sig");
    if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
    tarIn = fs.createReadStream(f.dir + "/" + f.name);
    body = DLZMOD_sigThen(sig, tarIn);
    await DLZMOD_relPlace(r, body, f.name, f.size, { sd, state, mounts }, "update from the USB drive");
    tell();
  } catch (e) {
    console.error("dlzmod: update from the USB drive:", e.message);
    fail(DLZMOD_relUsbError(e));
  } finally {
    if (body) body.destroy();
    if (tarIn) tarIn.destroy();
    DLZMOD_updateWrite.running = false;
    DLZMOD_roLater();
  }
}

// the one update on the stick to copy ({dir, name, size}), or why there is none: a text for the Modded tab
async function DLZMOD_relUsbPick(stick, mounts) {
  if (!DLZMOD_mountedNow(mounts, stick, true)) {
    return "The mixer cannot read this USB drive.\nUse FAT32 or exFAT.";
  }
  const found = await DLZMOD_relUsbFind(stick);
  if (!found.length) {
    return "No mod update on the USB drive.\nPut the update's .tar and .tar.sig\nin a folder dlzmod-update on it.";
  }
  if (found.length > 1) return "More than one mod update on the USB drive.\nKeep only the one to install.";
  if (found[0].size > DLZMOD_UPLOAD_MAX) return "This file is too big for a mod update.";
  return found[0];
}

// the Modded tab's text for a copy from the stick that failed
function DLZMOD_relUsbError(e) {
  if (e.code === "ENOSPC") return "The SD card is full.\nNothing was kept.";
  return e.cut ? e.message.replace("upload", "copy") : "The copy from the USB drive did not finish.\nNothing was kept.";
}

// the stick's mod updates: [{dir, name, size}], each package a plain file with its 64-byte .sig
// beside it, in its dlzmod-update folder or its top folder, each name once
async function DLZMOD_relUsbFind(stick) {
  const fsp = require("fs").promises;
  const found = [];
  for (const dir of [stick + "/dlzmod-update", stick]) {
    let names = [];
    try {
      if (await DLZMOD_recReal(dir)) names = await fsp.readdir(dir);
    } catch (e) {
      // a folder that cannot be read holds nothing to copy; "no update" is what the owner sees
    }
    for (const name of names) {
      if (!DLZMOD_uploadName(name)) continue;
      try {
        const st = await fsp.lstat(dir + "/" + name);
        const sg = await fsp.lstat(dir + "/" + name + ".sig");
        if (st.isFile() && st.size > 0 && sg.isFile() && sg.size === 64 && !found.some((x) => x.name === name)) {
          found.push({ dir: dir, name: name, size: st.size });
        }
      } catch (e) {
        // no .sig beside it (or gone meanwhile): not an update
      }
    }
  }
  return found;
}

// the command from the Modded tab: status, check, download; from the mixer's own screen and paired
// devices; the state to the sender and to the mixer's screen (its dot on the cogwheel)
async function DLZMOD_release(args, send, opts = {}) {
  const state = opts.state || "/var/lib/dlzmod-update";
  const a = args && typeof args === "object" ? args : {};
  const who = DLZMOD_relWho(send);
  const msg = DLZMOD_relMsg(a.ref);
  const tell = () => DLZMOD_relTell(who ? send : null, msg);
  const where = DLZMOD_relWhere(opts);
  try {
    if (!who) return DLZMOD_relRefuse(send, msg, "Only from the mixer's own screen or a paired device.");
    if (a.op === "check") return await DLZMOD_relCheck(state, tell);
    if (a.op === "download") return await DLZMOD_relDownload(where.root, state, where.mounts, tell);
    if (a.op === "usb") return await DLZMOD_relUsbOp(who === "local", send, msg, tell, state, where);
    send(msg(DLZMOD_relPublic()));
  } catch (e) {
    console.error("dlzmod: release " + a.op + ":", e.message);
    const r = DLZMOD_rel();
    if (DLZMOD_relRunning(r)) r.state = "error";
    DLZMOD_relRefuse(send, msg, "That did not work (" + String(a.op).slice(0, 20) + ")");
  }
}

// who sent a command: "local" (the mixer's own screen), "paired" or "" (neither)
function DLZMOD_relWho(send) {
  if (!send) return "";
  if (send.dlzmodLocal === true) return "local";
  return send.dlzmodPaired === true ? "paired" : "";
}

// the message for a state. The page's request number (ref) comes back in every state the request
// causes, so the page knows which state answers its check and not one already on its way
function DLZMOD_relMsg(ref) {
  const n = typeof ref === "number" && isFinite(ref) ? ref : undefined;
  return (data) => ({ cmd: "DLZMOD_RELEASE_STATE", id: 0,
    data: n === undefined ? data : Object.assign({}, data, { ref: n }) });
}

// the media and mount table a request works on: the request's own (tests), else the server's
function DLZMOD_relWhere(opts) {
  const s = DLZMOD_relState;
  return { root: opts.root || s.root, usb: opts.usb || s.usb, mounts: opts.mounts || "/proc/mounts" };
}

// the state to the sender (null: one that may not hear it) and to the mixer's screen, each once
function DLZMOD_relTell(send, msg) {
  const data = DLZMOD_relPublic();
  for (const to of new Set([send, DLZMOD_noteState.screen])) {
    if (!to) continue;
    try {
      to(msg(data));
    } catch (e) {
      // a client that went away: the others still hear it
    }
  }
}

// an error to the sender alone; what the Modded tab shows stays as it is for everyone else
function DLZMOD_relRefuse(send, msg, error) {
  try {
    send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: error })));
  } catch (e) {
    // the sender went away: no one to tell
  }
}

// From USB Drive: the stick is in the mixer, so its own screen only; while a check or download runs,
// its state stays and only this screen hears why not
async function DLZMOD_relUsbOp(local, send, msg, tell, state, where) {
  if (!local || DLZMOD_relRunning(DLZMOD_rel())) {
    return DLZMOD_relRefuse(send, msg, local
      ? "The mixer is looking for or fetching an update.\nTry again when it has finished."
      : "Only on the mixer's own screen.");
  }
  return DLZMOD_relUsb(where.root, where.usb, state, where.mounts, tell);
}

// the check by itself (dlzmod.updateAuto): 5 minutes after the clock first came from the internet
// this start, then every 6 hours (1 hour after a failed one); not while recording or while an update
// is sent or checked. Looked at once a minute on the monotonic clock, which a clock change does not
// move. root: () => the SD card's mount point, kept for Download
function DLZMOD_releaseWatch(root, every = 60000, usb) {
  const s = DLZMOD_relState;
  s.root = root;
  if (usb) s.usb = usb;
  if (s.timer) return;
  s.timer = setInterval(() => DLZMOD_releaseTick().catch((e) => console.error("dlzmod: update check:", e.message)), every);
  if (s.timer.unref) s.timer.unref();
  s.netTimer = setInterval(DLZMOD_relNetTick, 5000);
  if (s.netTimer.unref) s.netTimer.unref();
}

// the network came or went (a Wi-Fi stick, a cable): the mixer's screen hears it within 5 s, when
// it differs from what a screen was last told (DLZMOD_relState.told), so also a change before the
// first look. Only reads the kernel's routing table. "sent", "same" or "" (nothing told yet / no screen)
function DLZMOD_relNetTick() {
  const told = DLZMOD_relState.told;
  const screen = DLZMOD_noteState.screen;
  if (told === undefined || !screen || DLZMOD_relOnline() === told) return told === undefined || !screen ? "" : "same";
  try {
    screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
  } catch (e) {
    // a screen that went away: the next one gets the state when it connects
  }
  return "sent";
}

async function DLZMOD_releaseTick(o = {}) {
  const s = DLZMOD_relState;
  const now = (o.now || DLZMOD_monoNow)();
  const why = DLZMOD_relAutoNot();
  if (why) return why;
  if (await DLZMOD_clockSource(o.run || DLZMOD_run) !== "internet") return "offline";
  if (!s.onlineAt) s.onlineAt = now;
  if (now - s.onlineAt < 5 * 60000) return "soon";
  const r = DLZMOD_rel();
  if (r.at && now - r.at < (r.state === "error" ? 3600000 : 6 * 3600000)) return "later";
  await DLZMOD_relCheck(o.state || "/var/lib/dlzmod-update", DLZMOD_relTellScreen, o.now || DLZMOD_monoNow);
  return "checked";
}

// why the check by itself does not run now: "off", "done" (the update is on the card, waiting for
// Install and the switch: not offered again), "busy", or "" (it may)
function DLZMOD_relAutoNot() {
  const get = globalThis.getDataKey;
  const auto = typeof get === "function" ? get("dlzmod.updateAuto") : undefined;
  if (auto === 0 || auto === false) return "off";
  const r = DLZMOD_rel();
  if (r.state === "done") return "done";
  if (DLZMOD_relRunning(r) || DLZMOD_updateWrite.running || DLZMOD_recNoRead()) return "busy";
  return "";
}

// the state to the mixer's screen alone, if one is up
function DLZMOD_relTellScreen() {
  const screen = DLZMOD_noteState.screen;
  if (!screen) return;
  try {
    screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
  } catch (e) {
    // a screen that went away: the next one gets the state when it connects
  }
}

// the name the drop-in update looks for (dlzmod-*.tar), a plain one the browser would send
function DLZMOD_uploadName(name) {
  return /^dlzmod-[A-Za-z0-9][A-Za-z0-9._+-]{0,80}\.tar$/.test(name) && !name.includes("..");
}

// fn once the request's body has come in to its end, the rest thrown away as it comes; never when
// the computer went away (no one to answer)
function DLZMOD_uploadDrain(req, fn) {
  if (req.readableEnded || req.complete) return fn();
  if (req.destroyed) return;
  req.on("error", () => {});
  req.once("end", fn);
  req.resume();
}

// all of buf, however many writes the kernel takes for it (a nearly full card can write less
// without an error)
async function DLZMOD_writeAll(fh, buf) {
  for (let off = 0; off < buf.length;) {
    const { bytesWritten } = await fh.write(buf, off, buf.length - off);
    if (!(bytesWritten > 0)) throw Object.assign(new Error("ENOSPC: nothing written"), { code: "ENOSPC" });
    off += bytesWritten;
  }
}

// DLZMOD_writeAll for a large file, piece by piece, synced every 8 MB: a slow medium then never has
// minutes of data left for one sync, which would look like one that hangs
function DLZMOD_syncedWriter(fh) {
  let fresh = 0;
  return async (buf) => {
    await DLZMOD_writeAll(fh, buf);
    fresh += buf.length;
    if (fresh < 8 * 1024 * 1024) return;
    fresh = 0;
    await fh.sync();
  };
}

// a file's data and folder entry (its inode) to the card (opened for writing, not written: Windows,
// where the unit tests also run, syncs only such a handle)
async function DLZMOD_syncFile(file) {
  const fsp = require("fs").promises;
  const fh = await fsp.open(file, "r+");
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

// root is a FAT or exFAT medium mounted read-write (anyRw: also read-only) in the kernel's mount table (text):
// never a folder that only looks like one (a medium gone, its mount point left on /tmp's tmpfs, which
// is RAM)
function DLZMOD_uploadMounted(text, root, anyRw) {
  return String(text).split("\n").some((line) => {
    const f = line.split(" ");
    return f.length >= 4 && DLZMOD_mediaFs(f[2]) && (anyRw || f[3].split(",").includes("rw")) &&
      f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8))) === root;
  });
}

// DLZMOD_uploadMounted on the mount table as it is now. Read synchronously, to its end: node 18's
// fs.promises.readFile can stop after a /proc file's first chunk (~4 KiB), and a medium listed further
// down then looks gone
function DLZMOD_mountedNow(mounts, root, anyRw) {
  return DLZMOD_uploadMounted(require("fs").readFileSync(mounts, "utf8"), root, anyRw);
}

// close: the connection ends after the answer (a body not read to its end)
function DLZMOD_uploadAnswer(res, status, text, close) {
  if (res.headersSent || res.destroyed) return;
  const h = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
  if (close) h.Connection = "close";
  if (status === 405) h.Allow = "POST";
  res.writeHead(status, h);
  res.end(text);
}

// the medium writable, the body to hidden temp files the update does not look at, then the update
// files replaced only once complete and synced. A cut-off upload or a power cut never leaves a package
// to be taken for an update (the next upload removes a leftover temp file). Rejects with the reason
// and leaves nothing of this upload; an error with .cut set has a text for the browser
async function DLZMOD_uploadRun(req, dir, name, len, mounts) {
  const fsp = require("fs").promises;
  const root = require("path").dirname(dir);
  const tar = dir + "/.dlzmod-upload.tar.part";
  const sig = dir + "/.dlzmod-upload.sig.part";
  const cut = (text) => Object.assign(new Error(text), { cut: true });
  const placed = { sig: false, tar: false };
  let fh = null;
  let watch = null;
  try {
    await DLZMOD_uploadPrepare(root, dir, mounts, [tar, sig]);
    // a recording that starts stops the writing (card time goes to the recording; the rest of the
    // body is then thrown away, so the browser gets the text); the read-only remount waits while the
    // file is written (DLZMOD_roNow)
    const rec = { on: false };
    watch = setInterval(() => {
      DLZMOD_media().lastRw = DLZMOD_monoNow();
      if (DLZMOD_recNoRead()) rec.on = true;
    }, 1000);
    fh = await fsp.open(tar, "w");
    const body = await DLZMOD_uploadReceive(req, fh, len, rec);
    if (rec.on) throw cut("The mixer started a recording, so the upload stopped.\nNothing was kept.");
    if (body.got !== len) throw cut("The upload was cut off.\nNothing was kept.");
    await fh.sync();
    if ((await fh.stat()).size !== len - 64) throw new Error("the package on the card is not the size sent");
    await fh.close();
    fh = null;
    if (req.dlzmodGone) throw cut("The upload was cut off.\nNothing was kept.");
    // the watch runs on (its "recently writable" mark) until the end: a read-only remount between
    // removing the old update files and the renames would leave none
    await DLZMOD_uploadPlace(dir, name, tar, sig, body.head, placed);
    return body.sum.update(Buffer.concat(body.head)).digest("hex");
  } catch (e) {
    if (fh) await fh.close().catch(() => {});
    if (!placed.tar) {
      await fsp.rm(tar, { force: true }).catch(() => {});
      await fsp.rm(sig, { force: true }).catch(() => {});
      if (placed.sig) await fsp.rm(dir + "/" + name + ".sig", { force: true }).catch(() => {});
    }
    throw e;
  } finally {
    if (watch) clearInterval(watch);
  }
}

// the medium writable and a FAT medium in the mount table, the folder there and a real one, no temp
// file (temps) of an earlier upload left. Returns when the remount was done, as DLZMOD_media().lastRw has it
async function DLZMOD_uploadPrepare(root, dir, mounts, temps) {
  const fsp = require("fs").promises;
  await DLZMOD_rw(() => DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]).then((x) =>
    x.ok ? x : Promise.reject(new Error("remount: " + x.err.trim()))));
  const done = DLZMOD_media().lastRw;
  if (!DLZMOD_mountedNow(mounts, root)) {
    throw new Error(root + " is not a writable FAT medium");
  }
  await fsp.mkdir(dir, { recursive: true });
  if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
  for (const t of temps) await fsp.rm(t, { force: true });
  return done;
}

// the request's body into fh as it comes, but its first 64 bytes (the signature) kept in head; sum:
// the updater's record of the two files (sha256 of the tar and then its .sig), for the approval.
// Stops early when rec.on (a recording started) or more than len came; got: the bytes that came
async function DLZMOD_uploadReceive(req, fh, len, rec) {
  const crypto = require("crypto");
  const head = [];
  let got = 0;
  let headLen = 0;
  let writeErr = null;
  const sum = crypto.createHash("sha256");
  try {
    // a break leaves the request as it is (DLZMOD_uploadDrain reads the rest)
    for await (const c of req.iterator({ destroyOnReturn: false })) {
      if (rec.on) break;
      got += c.length;
      if (got > len) break;
      let rest = c;
      if (headLen < 64) {
        const part = c.subarray(0, 64 - headLen);
        head.push(part);
        headLen += part.length;
        rest = c.subarray(part.length);
      }
      if (rest.length) {
        await DLZMOD_writeAll(fh, rest).catch((e) => Promise.reject((writeErr = e)));
        sum.update(rest);
      }
    }
  } catch (e) {
    // the card (a full one) throws on; the computer that went away: the caller sees too few bytes
    if (writeErr) throw writeErr;
  }
  return { got, head, sum };
}

// the signature in its own synced temp file, then the update files replaced: never two packages (the
// update refuses both), a package only with its complete signature. placed: how far the renames got,
// for the caller's cleanup
async function DLZMOD_uploadPlace(dir, name, tar, sig, head, placed) {
  const fsp = require("fs").promises;
  const sh = await fsp.open(sig, "w");
  try {
    await DLZMOD_writeAll(sh, Buffer.concat(head));
    await sh.sync();
  } finally {
    await sh.close();
  }
  for (const f of await fsp.readdir(dir)) {
    if (!/^dlzmod-.*\.tar(\.sig)?$/.test(f)) continue;
    const st = await fsp.lstat(dir + "/" + f);
    if (st.isFile()) await fsp.unlink(dir + "/" + f);
  }
  // each synced again under its new name: FAT's rename writes the new folder entry with no first
  // cluster and size 0, the real ones only when the kernel writes the file's inode back (up to
  // ~30 s later; the folder's sync does not) [PC: tests/upload.sh, a power cut after the answer
  // left a 0-byte package]
  await fsp.rename(sig, dir + "/" + name + ".sig");
  placed.sig = true;
  await DLZMOD_syncFile(dir + "/" + name + ".sig");
  await fsp.rename(tar, dir + "/" + name);
  placed.tar = true;
  await DLZMOD_syncFile(dir + "/" + name);
  DLZMOD_syncDir(dir);
}
