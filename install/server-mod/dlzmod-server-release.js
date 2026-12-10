// #114: a mod update from a computer (the Mod page's Upload Update..., in a browser): POST
// /dlzmod-update-upload, the body the update's 64-byte signature and then its package, the package's
// name in X-Dlzmod-Name. It only puts the two files into DLZDATA/dlzmod-update/ (the boot card's
// medium, server.js's "sd"), where the drop-in update finds them at the next start: its own checks
// (signature, version) still decide, and Install stays on the mixer's own screen (#65), which asks
// right after the upload (#207, DLZMOD_uploadAsk). Other devices
// only paired (DLZMOD_remoteHttp runs first) and from the mixer's own page (DLZMOD_originOk). Streamed
// to the card (about 120 MB free RAM) under hidden temp names the update does not look at; only once
// complete and synced are the update files there replaced: the old ones removed, the signature
// renamed, then the package. A cut-off upload or a power cut never leaves a package to be taken for
// an update (a temp file a power cut leaves is removed by the next upload). Not while the mixer
// records (a recording that starts stops the writing), not while an update's try is unfinished, one
// at a time; the medium goes back to read-only after it (DLZMOD_roLater). The answer: a text for the
// browser to show; a refusal of a well-formed request comes after the rest of the body (thrown away
// as it comes): a browser that is still sending when the connection closes shows a network error
// instead. root: () => the SD card's mount point ("-" when empty), server.js's ce("sd"); state: the
// drop-in update's state folder; mounts: the kernel's mount table
const DLZMOD_UPLOAD_MAX = 64 * 1024 * 1024;   // dlzmod-update's MAX_PKG

function DLZMOD_updateUpload(root, state = "/var/lib/dlzmod-update", mounts = "/proc/mounts") {
  return (req, res, next) => {
    if (String(req.path || "") !== "/dlzmod-update-upload") return next();
    const s = DLZMOD_updateUpload;
    // not an upload of the page's (method, origin, name, size): answered at once, the connection closes
    // (a browser still sending may show a network error instead of the text: the page checks name and
    // size itself first, so these are for other clients)
    const bad = (status, text) => {
      req.resume();
      DLZMOD_uploadAnswer(res, status, text, true);
    };
    const refuse = (status, text) => DLZMOD_uploadDrain(req, () => DLZMOD_uploadAnswer(res, status, text));
    if (req.method !== "POST") return bad(405, "");
    const h = req.headers || {};
    if (!DLZMOD_isLocal(req.socket && req.socket.remoteAddress) && !DLZMOD_originOk(h)) {
      return bad(403, "Only from the mixer's own page: open the mixer by its IP address or its .local name.");
    }
    const name = String(h["x-dlzmod-name"] || "");
    if (!DLZMOD_uploadName(name)) {
      return bad(400, "This is not a mod update: choose its dlzmod-....tar and .tar.sig.");
    }
    const len = /^[0-9]{1,9}$/.test(String(h["content-length"] || "")) ? Number(h["content-length"]) : -1;
    if (len < 0) return bad(411, "");
    if (len <= 64 || len > 64 + DLZMOD_UPLOAD_MAX) return bad(413, "This file is too big for a mod update.");
    if (s.running) return refuse(409, "Another update is being sent to the mixer. Try again when it has finished.");
    if (DLZMOD_recNoRead()) return refuse(503, "The mixer is busy with a recording.\nSend the update when it has finished.");
    let unfinished = "";
    try {
      unfinished = require("fs").readFileSync(state + "/inprogress", "utf8").trim();
    } catch (e) {}
    if (unfinished) return refuse(409, "The last update did not finish.\nSwitch the mixer off and on first.");
    const r = root();
    if (!r || r === "-") return refuse(503, "The mixer does not see its SD card's DLZDATA partition.");
    s.running = true;
    DLZMOD_uploadRun(req, r + "/dlzmod-update", name, len, mounts).then(
      (sum) => {
        console.log("dlzmod: update upload: " + name + " in place");
        const asked = DLZMOD_uploadAsk(state, sum, name);
        DLZMOD_uploadAnswer(res, 200, name + " is on the mixer's card.\n" + (asked === "asked"
          ? "Tap Install on the mixer's screen, then switch the mixer off and on."
          : DLZMOD_ASK_TEXT[asked]));
      },
      (e) => {
        console.error("dlzmod: update upload:", e.message);
        refuse(e.code === "ENOSPC" ? 507 : 500, e.code === "ENOSPC"
          ? "The SD card is full. Nothing was kept." : e.cut ? e.message : "The mixer could not store the update. Nothing was kept.");
      }).catch((e) => console.error("dlzmod: update upload:", e.message)).finally(() => {
      // node 18 ends the whole server on an unhandled rejection: nothing above may throw past here
      s.running = false;
      DLZMOD_roLater();
    });
  };
}

// #207: the mixer's own screen asks Install right after an upload, as it does for a drop-in at the
// start after it, so Install and one switch off and on install it (before: a start to find the
// files, then Install, then a second start). Once both files are in place and synced, "pending" gets
// the updater's record of exactly those two files (sha256 of the tar and then its .sig) and their
// version from the file's name (the updater's own checks, signature and version, come at the start
// after Install: a refused file gets its red popup then, as a copied one); the question goes to the
// mixer's screen if one is up (DLZMOD_updateNoteSend.screen), else it comes when the screen loads.
// The pending it replaces was about the files the upload replaced. Install stays the screen's
// (DLZMOD_updateApprove). Flushed (DLZMOD_writeDurable): the switch may come right after. "asked";
// "failed": these very files failed before, which the updater never tries again (its "failed"
// record), so no question that would install nothing; "noscreen": saved, but the mixer's screen is
// not connected (or went away): it asks when it loads (#343); "": not saved, the start after the switch asks
// as before
function DLZMOD_uploadAsk(state, sum, name) {
  try {
    if (!/^[0-9a-f]{64}$/.test(String(sum))) throw new Error("no record of the upload");
    if (DLZMOD_updateFile(state)("failed") === sum) return "failed";
    require("fs").mkdirSync(state, { recursive: true });
    DLZMOD_writeDurable(state + "/pending", sum + " " + DLZMOD_uploadLabel(name) + "\n", 0o644);
  } catch (e) {
    console.error("dlzmod: update upload: the question not saved:", e.message);
    return "";
  }
  const screen = DLZMOD_updateNoteSend.screen;
  if (!screen) return "noscreen";
  try {
    const status = DLZMOD_updateStatusFrom(DLZMOD_updateFile(state), true);
    screen({ cmd: "DLZMOD_UPDATE_STATUS", id: 0, data: status });
    if (status.pending && !status.pending.approved) screen({ cmd: "DLZMOD_UPDATE_ASK", id: 0, data: status.pending });
  } catch (e) {
    // (a screen that went away: the next one asks when it loads)
    console.error("dlzmod: update upload: the question not sent:", e.message);
    if (DLZMOD_updateNoteSend.screen === screen) DLZMOD_updateNoteSend.screen = null;
    return "noscreen";
  }
  return "asked";
}

// the answer for a phone or computer when DLZMOD_uploadAsk could not ask ("asked" has the caller's
// own text): "failed", "noscreen", and "" (the question was not saved)
const DLZMOD_ASK_TEXT = {
  failed: "This same update failed on this mixer before\nand is not tried again: see dlzmod-logs on the card.",
  noscreen: "The mixer's screen is not connected right now.\nSwitch the mixer off and on: its screen then asks whether to install it.",
  "": "Switch the mixer off and on:\nits screen then asks whether to install it.",
};

// the version as the updater names it ("v0.5.0 (dev-fa646fa)", a release "v0.5.0"), from the
// package's name (dlzmod-v0.5.0-dev-fa646fa.tar); other names as they are, without dlzmod- and .tar
function DLZMOD_uploadLabel(name) {
  const stem = String(name).replace(/^dlzmod-/, "").replace(/\.tar$/, "");
  const m = /^(v[0-9]+\.[0-9]+\.[0-9]+)-(dev-[0-9a-f]+)$/.exec(stem);
  return (m ? m[1] + " (" + m[2] + ")" : stem).replace(/[^A-Za-z0-9._+() -]/g, "").slice(0, 60) || "a new version";
}

// #55: Check for Updates on the Mod page, and by itself (DLZMOD_releaseTick): the latest release on
// GitHub (the API's /releases/latest: never a draft, a pre-release or main), offered only when newer
// than the card's version. Only that request goes out (no serial, device ID or usage data; the
// User-Agent is the project's name, which GitHub's API requires). Download Update... fetches that
// release's dlzmod-vX.Y.Z.tar and .tar.sig and writes them the way an upload does (DLZMOD_uploadRun:
// temp files, sync, renames, read-only again; not while recording, while an upload runs or while an
// update's try is unfinished), then the screen asks Install (DLZMOD_uploadAsk, #207): the updater's
// own checks (signature, version) decide at the start after it, as for every update. HTTPS only, to
// GitHub's hosts only (DLZMOD_relHosts), also after redirects; sizes as the release lists them. From
// the mixer's own screen and paired devices; answers to the sender and the mixer's screen. The state
// is in memory only: nothing of a check is written to the card
const DLZMOD_REL_API = "https://api.github.com/repos/Oulsen/DLZ-Creator-Modded/releases/latest";
const DLZMOD_REL_DOWNLOAD = "https://github.com/Oulsen/DLZ-Creator-Modded/releases/download/";

function DLZMOD_relHosts() {
  return ["api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"];
}

// what the Mod page shows: state "" (not checked), "checking", "error", "none" (no release yet),
// "current", "newer", "full" (newer, but only an installer image: a full install), "downloading",
// "copying" (from a USB stick, #220), "done" (on the card, the screen asks Install); installed,
// version, size, summary, notes, error
function DLZMOD_rel() {
  return DLZMOD_rel.s || (DLZMOD_rel.s = { state: "", installed: "", version: "", size: 0, summary: "", notes: "", error: "" });
}

// a check, a download or a copy from a USB stick under way
function DLZMOD_relRunning(r) {
  return r.state === "checking" || r.state === "downloading" || r.state === "copying";
}

// online: whether the mixer has a way out (a default route, from the kernel's routing table: no
// shell), so the Mod page can grey out Check for Updates without one; true when it cannot tell.
// run: this server's own mark, the same in every state it sends: a page whose check or download is
// still open knows from a new mark that the server started again and that request is gone (#345)
function DLZMOD_relPublic() {
  const r = DLZMOD_rel();
  return { state: r.state, installed: r.installed, version: r.version, size: r.size, summary: r.summary,
    notes: r.notes, error: r.error, online: (DLZMOD_relPublic.online = DLZMOD_relOnline()),
    run: DLZMOD_relPublic.run || (DLZMOD_relPublic.run = Date.now()) };
}

// a default route that is up (Destination 0 and the RTF_UP flag) in /proc/net/route
function DLZMOD_relOnline(file = DLZMOD_relOnline.file || "/proc/net/route") {
  let text;
  try {
    text = require("fs").readFileSync(file, "utf8");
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
    const req = require("https").get(u, { headers: { "User-Agent": "DLZ-Creator-Modded", Accept: o.accept || "*/*" },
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
  if (res.statusCode === 404) {
    res.resume();
    return { state: "none" };
  }
  if (res.statusCode === 403 || res.statusCode === 429) {
    res.resume();
    throw Object.assign(new Error("GitHub asks to wait (too many checks from this network)"), { show: true });
  }
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error("GitHub answered " + res.statusCode);
  }
  const j = JSON.parse((await DLZMOD_relBody(res, 2 * 1024 * 1024)).toString("utf8"));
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
  if (DLZMOD_relRunning(r) || DLZMOD_updateUpload.running) return tell();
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

// Download Update...: the release checked again (its addresses never come from a client), its two
// files to the card, then the question on the screen
async function DLZMOD_relDownload(root, state, mounts, tell) {
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  if (DLZMOD_updateUpload.running) return fail("An update is being sent to the mixer.\nTry again when it has finished.");
  if (DLZMOD_recNoRead()) return fail("The mixer is busy with a recording.\nDownload the update when it has finished.");
  if (DLZMOD_updateFile(state)("inprogress")) return fail("The last update did not finish.\nSwitch the mixer off and on first.");
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer does not see its SD card's DLZDATA partition.");
  r.state = "downloading";
  r.error = "";
  tell();
  DLZMOD_updateUpload.running = true;
  let sigRes = null;
  let tarRes = null;
  let body = null;
  try {
    const got = await DLZMOD_relFetch(state);
    // (still downloading: a second Download or a Check meanwhile only gets this state)
    Object.assign(r, got, { state: got.state === "newer" ? "downloading" : got.state });
    if (got.state !== "newer") return tell();
    sigRes = await DLZMOD_relGet(got.sigUrl);
    if (sigRes.statusCode !== 200) throw new Error("the signature: GitHub answered " + sigRes.statusCode);
    const sig = await DLZMOD_relBody(sigRes, 64);
    if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
    tarRes = await DLZMOD_relGet(got.tarUrl, { timeout: 30000 });
    if (tarRes.statusCode !== 200) throw new Error("the package: GitHub answered " + tarRes.statusCode);
    const len = Number(tarRes.headers["content-length"]);
    if (len !== got.size) throw new Error("the package is not the size the release lists");
    body = DLZMOD_sigThen(sig, tarRes);
    const name = "dlzmod-" + got.version + ".tar";
    const sum = await DLZMOD_uploadRun(body, sd + "/dlzmod-update", name, 64 + len, mounts);
    console.log("dlzmod: update download: " + name + " in place");
    const asked = DLZMOD_uploadAsk(state, sum, name);
    r.state = "done";
    r.error = asked === "asked" ? "" : DLZMOD_ASK_TEXT[asked];
    tell();
  } catch (e) {
    console.error("dlzmod: update download:", e.message);
    fail(e.code === "ENOSPC" ? "The SD card is full. Nothing was kept."
      : /recording/.test(e.message) && e.cut ? e.message.replace("upload", "download")
        : "The download did not finish. Nothing was kept.");
  } finally {
    if (body) body.destroy();
    if (sigRes) sigRes.destroy();
    if (tarRes) tarRes.destroy();
    DLZMOD_updateUpload.running = false;
    DLZMOD_roLater();
  }
}

// the signature and then the package as one stream, the way an upload sends them (DLZMOD_uploadRun).
// Its error is caught here: DLZMOD_uploadRun stops reading early (a recording that starts) and the
// caller then destroys the package's stream, which ends this one with an error; with no one
// listening that error would end the whole server (node 18)
function DLZMOD_sigThen(sig, src) {
  const body = require("stream").Readable.from((async function* () {
    yield sig;
    for await (const c of src) yield c;
  })());
  body.on("error", () => {});
  return body;
}

// #220: From USB Stick... on the Mod page (the mixer's own screen): the update's two files from a FAT
// USB stick (its dlzmod-update folder, or its top folder) to the card, the way a download goes
// (DLZMOD_uploadRun), then the screen asks Install (DLZMOD_uploadAsk). The stick is only read: stock
// mounts it read-only and the copy never remounts it. Exactly one package with its 64-byte .sig, plain
// files (no links), as the drop-in update names them; never a .upd (stock's firmware search, which
// the mod turns off: patch.py "firmware: never offer an update file"). The updater's own checks
// decide at the start after Install, as for every update. usb: () => the stick's mount point, "-"
// when none (server.js's ce("usb"))
async function DLZMOD_relUsb(root, usb, state, mounts, tell) {
  const fsp = require("fs").promises;
  const r = DLZMOD_rel();
  const fail = (text) => {
    r.state = "error";
    r.error = text;
    tell();
  };
  if (DLZMOD_relRunning(r)) return tell();
  if (DLZMOD_updateUpload.running) return fail("An update is being sent to the mixer.\nTry again when it has finished.");
  if (DLZMOD_recNoRead()) return fail("The mixer is busy with a recording.\nCopy the update when it has finished.");
  if (DLZMOD_updateFile(state)("inprogress")) return fail("The last update did not finish.\nSwitch the mixer off and on first.");
  const sd = root ? root() : "-";
  if (!sd || sd === "-") return fail("The mixer does not see its SD card's DLZDATA partition.");
  const stick = usb ? usb() : "-";
  if (!stick || stick === "-" || stick === sd) return fail("The mixer does not see a USB stick.");
  DLZMOD_updateUpload.running = true;
  Object.assign(r, { state: "copying", error: "", version: "", size: 0, summary: "", notes: "", tarUrl: "", sigUrl: "" });
  let tarIn = null;
  let body = null;
  try {
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), stick, true)) {
      return fail("The USB stick is not FAT32: the mixer cannot read it.");
    }
    const found = [];
    for (const dir of [stick + "/dlzmod-update", stick]) {
      let names = [];
      try {
        if (await DLZMOD_recReal(dir)) names = await fsp.readdir(dir);
      } catch (e) {}
      for (const name of names) {
        if (!DLZMOD_uploadName(name)) continue;
        try {
          const st = await fsp.lstat(dir + "/" + name);
          const sg = await fsp.lstat(dir + "/" + name + ".sig");
          if (st.isFile() && st.size > 0 && sg.isFile() && sg.size === 64 && !found.some((x) => x.name === name)) {
            found.push({ dir: dir, name: name, size: st.size });
          }
        } catch (e) {}
      }
    }
    if (!found.length) {
      return fail("No mod update on the USB stick.\nPut the update's .tar and .tar.sig\nin a folder dlzmod-update on it.");
    }
    if (found.length > 1) return fail("More than one mod update on the USB stick.\nKeep only the one to install.");
    const f = found[0];
    if (f.size > DLZMOD_UPLOAD_MAX) return fail("This file is too big for a mod update.");
    r.version = DLZMOD_uploadLabel(f.name);
    r.size = f.size;
    tell();
    const sig = await fsp.readFile(f.dir + "/" + f.name + ".sig");
    if (sig.length !== 64) throw new Error("the signature is not 64 bytes");
    tarIn = require("fs").createReadStream(f.dir + "/" + f.name);
    body = DLZMOD_sigThen(sig, tarIn);
    const sum = await DLZMOD_uploadRun(body, sd + "/dlzmod-update", f.name, 64 + f.size, mounts);
    console.log("dlzmod: update from the USB stick: " + f.name + " in place");
    const asked = DLZMOD_uploadAsk(state, sum, f.name);
    r.state = "done";
    r.error = asked === "asked" ? "" : DLZMOD_ASK_TEXT[asked];
    tell();
  } catch (e) {
    console.error("dlzmod: update from the USB stick:", e.message);
    fail(e.code === "ENOSPC" ? "The SD card is full. Nothing was kept."
      : e.cut ? e.message.replace("upload", "copy")
        : "The copy from the USB stick did not finish. Nothing was kept.");
  } finally {
    if (body) body.destroy();
    if (tarIn) tarIn.destroy();
    DLZMOD_updateUpload.running = false;
    DLZMOD_roLater();
  }
}

// the command from the Mod page: status, check, download; from the mixer's own screen and paired
// devices; the state to the sender and to the mixer's screen (its dot on the cogwheel)
async function DLZMOD_release(args, send, opts = {}) {
  const state = opts.state || "/var/lib/dlzmod-update";
  const a = args && typeof args === "object" ? args : {};
  const local = !!(send && send.dlzmodLocal === true);
  const paired = !local && !!(send && send.dlzmodPaired === true);
  // the page's request number comes back in every state this request causes, so the page knows which
  // state answers its check and not one already on its way (#345)
  const ref = typeof a.ref === "number" && isFinite(a.ref) ? a.ref : undefined;
  const msg = (data) => ({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: ref === undefined ? data : Object.assign({}, data, { ref: ref }) });
  const tell = () => {
    const data = DLZMOD_relPublic();
    for (const to of new Set([local || paired ? send : null, DLZMOD_updateNoteSend.screen])) {
      if (!to) continue;
      try {
        to(msg(data));
      } catch (e) {}
    }
  };
  try {
    if (!local && !paired) {
      try {
        send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: "Only from the mixer's own screen or a paired device." })));
      } catch (e) {}
      return;
    }
    if (a.op === "check") return await DLZMOD_relCheck(state, tell);
    if (a.op === "download") {
      return await DLZMOD_relDownload(opts.root || DLZMOD_releaseWatch.root, state, opts.mounts || "/proc/mounts", tell);
    }
    if (a.op === "usb") {
      // (the stick is in the mixer: its own screen only; while a check or download runs, its state
      // stays and only this screen hears why not)
      if (!local || DLZMOD_relRunning(DLZMOD_rel())) {
        try {
          send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: local
            ? "The mixer is looking for or fetching an update.\nTry again when it has finished."
            : "Only on the mixer's own screen." })));
        } catch (e) {}
        return;
      }
      return await DLZMOD_relUsb(opts.root || DLZMOD_releaseWatch.root, opts.usb || DLZMOD_releaseWatch.usb, state,
        opts.mounts || "/proc/mounts", tell);
    }
    send(msg(DLZMOD_relPublic()));
  } catch (e) {
    console.error("dlzmod: release " + a.op + ":", e.message);
    const r = DLZMOD_rel();
    if (DLZMOD_relRunning(r)) r.state = "error";
    try {
      send(msg(Object.assign(DLZMOD_relPublic(), { state: "error", error: "That did not work (" + String(a.op).slice(0, 20) + ")" })));
    } catch (e2) {}
  }
}

// the check by itself (dlzmod.updateAuto, on unless turned off on the Mod page): 5 minutes after the
// clock first came from the internet this start, then every 6 hours (1 hour after a failed one); not
// while recording or while an update is sent or checked. Looked at once a minute (by DLZMOD_monoNow,
// which a clock change does not move). root: () => the SD card's mount point, kept for Download
function DLZMOD_releaseWatch(root, every = 60000, usb) {
  const s = DLZMOD_releaseWatch;
  s.root = root;
  if (usb) s.usb = usb;
  if (s.timer) return;
  s.timer = setInterval(() => DLZMOD_releaseTick().catch((e) => console.error("dlzmod: update check:", e.message)), every);
  if (s.timer.unref) s.timer.unref();
  s.netTimer = setInterval(DLZMOD_relNetTick, 5000);
  if (s.netTimer.unref) s.netTimer.unref();
}

// the network came or went (a Wi-Fi stick, a cable): the mixer's screen hears it within 5 s, when
// it differs from what a screen was last told (DLZMOD_relPublic.online), so also a change before the
// first look. Only reads the kernel's routing table. "sent", "same" or "" (nothing told yet / no screen)
function DLZMOD_relNetTick() {
  const told = DLZMOD_relPublic.online;
  const screen = DLZMOD_updateNoteSend.screen;
  if (told === undefined || !screen || DLZMOD_relOnline() === told) return told === undefined || !screen ? "" : "same";
  try {
    screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
  } catch (e) {}
  return "sent";
}

async function DLZMOD_releaseTick(o = {}) {
  const s = DLZMOD_releaseWatch;
  const now = (o.now || DLZMOD_monoNow)();
  const get = globalThis.getDataKey;
  const auto = typeof get === "function" ? get("dlzmod.updateAuto") : undefined;
  if (auto === 0 || auto === false) return "off";
  const r = DLZMOD_rel();
  // ("done": the update is on the card, waiting for Install and the switch; not offered again)
  if (r.state === "done") return "done";
  if (DLZMOD_relRunning(r) || DLZMOD_updateUpload.running || DLZMOD_recNoRead()) return "busy";
  if (await DLZMOD_clockSource(o.run || DLZMOD_run) !== "internet") return "offline";
  if (!s.online) s.online = now;
  if (now - s.online < 5 * 60000) return "soon";
  if (r.at && now - r.at < (r.state === "error" ? 3600000 : 6 * 3600000)) return "later";
  await DLZMOD_relCheck(o.state || "/var/lib/dlzmod-update", () => {
    const screen = DLZMOD_updateNoteSend.screen;
    if (screen) {
      try {
        screen({ cmd: "DLZMOD_RELEASE_STATE", id: 0, data: DLZMOD_relPublic() });
      } catch (e) {}
    }
  }, o.now || DLZMOD_monoNow);
  return "checked";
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

// a file's data and folder entry (its inode) to the card (opened for writing, not written: Windows,
// where the unit tests also run, syncs only such a handle)
async function DLZMOD_syncFile(file) {
  const fh = await require("fs").promises.open(file, "r+");
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
}

// root is a FAT medium mounted read-write (anyRw: also read-only) in the kernel's mount table (text):
// never a folder that only looks like one (a medium gone, its mount point left on /tmp's tmpfs, which
// is RAM)
function DLZMOD_uploadMounted(text, root, anyRw) {
  return String(text).split("\n").some((line) => {
    const f = line.split(" ");
    return f.length >= 4 && f[2] === "vfat" && (anyRw || f[3].split(",").includes("rw")) &&
      f[1].replace(/\\([0-7]{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8))) === root;
  });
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

// the medium writable, the body to the temp files, then the update files replaced (DLZMOD_updateUpload).
// Rejects with the reason; nothing of this upload is left then (an error after the old update files
// are removed leaves none). An error with .cut set has a text for the browser
async function DLZMOD_uploadRun(req, dir, name, len, mounts) {
  const fs = require("fs");
  const fsp = fs.promises;
  const root = require("path").dirname(dir);
  const tar = dir + "/.dlzmod-upload.tar.part";
  const sig = dir + "/.dlzmod-upload.sig.part";
  const cut = (text) => Object.assign(new Error(text), { cut: true });
  let fh = null;
  let watch = null;
  let placed = false;
  let sigPlaced = false;
  try {
    await DLZMOD_rw(() => DLZMOD_run("/usr/bin/mount", ["-o", "remount,rw", root]).then((x) =>
      x.ok ? x : Promise.reject(new Error("remount: " + x.err.trim()))));
    if (!DLZMOD_uploadMounted(await fsp.readFile(mounts, "utf8"), root)) {
      throw new Error(root + " is not a writable FAT medium");
    }
    await fsp.mkdir(dir, { recursive: true });
    if (!(await DLZMOD_recReal(dir))) throw new Error(dir + " is not a folder");
    await fsp.rm(tar, { force: true });
    await fsp.rm(sig, { force: true });
    // a recording that starts stops the writing (card time goes to the recording; the rest of the
    // body is then thrown away, so the browser gets the text); the read-only remount waits while the
    // file is written (DLZMOD_roNow)
    let recording = false;
    watch = setInterval(() => {
      DLZMOD_roLater.lastRw = DLZMOD_monoNow();
      if (DLZMOD_recNoRead()) recording = true;
    }, 1000);
    fh = await fsp.open(tar, "w");
    const head = [];
    let got = 0;
    let headLen = 0;
    let writeErr = null;
    // the updater's record of the two files (sha256 of the tar and then its .sig), for the approval
    const sum = require("crypto").createHash("sha256");
    try {
      // a break leaves the request as it is (DLZMOD_uploadDrain reads the rest)
      for await (const c of req.iterator({ destroyOnReturn: false })) {
        if (recording) break;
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
      // the card (a full one) throws on; the computer that went away: below
      if (writeErr) throw writeErr;
    }
    if (recording) throw cut("The mixer started a recording, so the upload stopped. Nothing was kept.");
    if (got !== len) throw cut("The upload was cut off. Nothing was kept.");
    await fh.sync();
    if ((await fh.stat()).size !== len - 64) throw new Error("the package on the card is not the size sent");
    await fh.close();
    fh = null;
    // the watch runs on (its "recently writable" mark) until the end: a read-only remount between
    // removing the old update files and the renames would leave none
    // the signature in its own synced temp file, then the update files replaced: never two packages
    // (the update refuses both), a package only with its complete signature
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
    sigPlaced = true;
    await DLZMOD_syncFile(dir + "/" + name + ".sig");
    await fsp.rename(tar, dir + "/" + name);
    placed = true;
    await DLZMOD_syncFile(dir + "/" + name);
    DLZMOD_syncDir(dir);
    return sum.update(Buffer.concat(head)).digest("hex");
  } catch (e) {
    if (fh) await fh.close().catch(() => {});
    if (!placed) {
      await fsp.rm(tar, { force: true }).catch(() => {});
      await fsp.rm(sig, { force: true }).catch(() => {});
      if (sigPlaced) await fsp.rm(dir + "/" + name + ".sig", { force: true }).catch(() => {});
    }
    throw e;
  } finally {
    if (watch) clearInterval(watch);
  }
}

