// Tests for the Updates card's next step (dlzmod-updates.js, dlzmod-panels.js): one large button in every
// situation, the others grey under it, Go Back away from it.
const assert = require("assert");
const vm = require("vm");
const { test, ctx, plain, relPage, relDone, regs, canvasLog, textsOf, enabled } = require("./harness");

const GO = ["confirm", "main"], ELSEWHERE = vm.runInContext("DLZMOD_UPDATE_ELSEWHERE", ctx);
const NEW = { state: "newer", installed: "v0.5.0", version: "v0.5.1", size: 1200000 };
const WAITS = { sum: "a".repeat(64), version: "v0.5.1" };
const FAILED = "The last update was not installed";
const failed = { failed: FAILED, pending: Object.assign({ failedBefore: true }, WAITS) };
const BACK = { sum: "b".repeat(64), version: "v0.4.0" };
const page = (o, fn) => {
  const pg = relPage({ external: o.external, data: { usb: o.usb || 0 } });
  try {
    ctx.DLZMOD_setRelease(o.rel || {});
    ctx.DLZMOD_setUpdateStatus(Object.assign({ local: !o.external }, o.status));
    return fn(pg.about);
  } finally {
    relDone();
  }
};
// what the card says and offers: [the status, the line below it, the large button, "green" or "grey", or what is
// said in its place, the grey buttons]
const card = (a) => {
  const t = canvasLog(), s = ctx.DLZMOD_updateStatus(a.step);
  ctx.PopupWindow.prototype.paint.call(a.left, t);
  a.left.paint(t);
  const said = textsOf(t);
  assert.ok(said.includes(s.text) && (!s.sub || said.includes(s.sub)), "both lines are drawn");
  const others = ["check", "again", "usb", "upload"].filter((k) => a[k].visible).map((k) => a[k].text);
  if (!a.next.visible) {
    const place = ELSEWHERE[a.step];
    assert.ok(said.includes(place), "said in the button's place: " + place);
    return [s.text, s.sub || "", place, "text", others];
  }
  const on = enabled(a.next);
  assert.deepStrictEqual(plain(a.next.colors), on ? GO : undefined, a.next.text + ": green only while it can be tapped");
  return [s.text, s.sub || "", a.next.text, on ? "green" : "grey", others];
};

const CHECK = "Check for Updates...", DOWNLOAD = "Download Update...", USB = "From USB Drive...", UPLOAD = "Upload Update...";
const INSTALL = "Install Update...", AGAIN = "Try Again...", OFFLINE = "The mixer has no internet connection";
const RESTART = "Restart Now...", SWITCH = "Switch the mixer off and on", rel = (state, more) => Object.assign({}, NEW, { state }, more);
const off = (o) => Object.assign({ online: false }, o);
const SCREEN = [
  ["nothing known yet", {}, ["Not checked yet", "", CHECK, "green", [USB]]],
  ["checking", { rel: rel("checking") }, ["Looking for a new version", "", "Checking...", "grey", [USB]]],
  ["a new version", { rel: NEW }, ["v0.5.1 is available", "1.2 MB to download", DOWNLOAD, "green", [USB]]],
  ["downloading", { rel: rel("downloading") }, ["Downloading v0.5.1", "", "Downloading...", "grey", [USB]]],
  ["copying", { rel: rel("copying", { version: "" }), usb: 1 },
    ["Copying the update", "Leave the USB drive in", "Copying...", "grey", [USB]]],
  ["up to date", { rel: { state: "current", version: "v0.5.0" } },
    ["Up to date", "v0.5.0 is the latest version", CHECK, "green", [USB]]],
  ["no release", { rel: { state: "none" } }, ["No release on GitHub yet", "", CHECK, "green", [USB]]],
  ["a failed check", { rel: { state: "error", error: "The SD card is full.\nNothing was kept." } },
    ["The SD card is full.", "Nothing was kept.", CHECK, "green", [USB]]],
  ["a full install", { rel: rel("full") },
    ["v0.5.1 needs a full install", "From a computer; it erases the SD card", "See its page on GitHub", "text", [CHECK, USB]]],
  ["ready to install", { rel: rel("done"), status: { pending: WAITS } },
    ["v0.5.1 is ready to install", "", INSTALL, "green", [CHECK]]],
  ["ready, while it looks for another", { rel: rel("checking"), status: { pending: WAITS } },
    ["v0.5.1 is ready to install", "", INSTALL, "green", [CHECK]]],
  ["Install tapped", { status: { pending: Object.assign({ approved: true }, WAITS), revert: BACK } },
    ["v0.5.1 installs at the next start", "", RESTART, "green", [CHECK]]],
  ["Install tapped, no internet", { rel: off(), status: { pending: Object.assign({ approved: true, failedBefore: true }, WAITS) } },
    ["v0.5.1 installs at the next start", "", RESTART, "green", []]],
  ["Go Back tapped", { status: { revert: Object.assign({ asked: true }, BACK) } },
    ["v0.4.0 comes back at the next start", "", SWITCH, "text", [CHECK, USB]]],
  ["on the card, the question not saved", { rel: rel("done") },
    ["v0.5.1 is on the SD card", "The screen then asks to install it", SWITCH, "text", [CHECK, USB]]],
  ["failed before", { status: failed }, [FAILED, "", CHECK, "green", [AGAIN, USB]]],
  ["failed before, nothing newer", { status: failed, rel: { state: "current", version: "v0.5.0" } },
    [FAILED, "v0.5.0 is the latest version", CHECK, "green", [AGAIN, USB]]],
  ["failed before, a newer one", { status: failed, rel: NEW }, ["v0.5.1 is available", FAILED, DOWNLOAD, "green", [AGAIN, USB]]],
  ["failed before, the same one fetched again", { status: failed, rel: rel("done") },
    [FAILED, "v0.5.1 is still on the SD card", AGAIN, "green", [CHECK, USB]]],
  ["failed before, a full install", { status: failed, rel: rel("full") },
    ["v0.5.1 needs a full install", FAILED, "See its page on GitHub", "text", ["Check...", AGAIN, "From USB..."]]],
  ["no internet", { rel: off() }, [OFFLINE, "Connect it in Network / Time, or use a USB drive", CHECK, "grey", [USB]]],
  ["no internet, a new version known", { rel: off(NEW) },
    [OFFLINE, "Connect it in Network / Time, or use a USB drive", DOWNLOAD, "grey", [USB]]],
  ["no internet, a USB drive", { rel: off(), usb: 1 }, [OFFLINE, "The update can come from the USB drive", USB, "green", []]],
  ["no internet, an unreadable USB drive", { rel: off(), usb: 2 },
    [OFFLINE, "Connect it in Network / Time, or use a USB drive", CHECK, "grey", [USB]]],
  ["no internet, failed before", { rel: off(), status: failed },
    [FAILED, "v0.5.1 is still on the SD card", AGAIN, "green", [USB]]],
  ["no internet, failed before, a USB drive", { rel: off(), status: failed, usb: 1 }, [OFFLINE, FAILED, USB, "green", [AGAIN]]],
  ["no internet, ready to install", { rel: off(), status: { pending: WAITS } },
    ["v0.5.1 is ready to install", "", INSTALL, "green", []]],
];
const OWN = "Install it on the mixer's own screen";
const BROWSER = [
  ["nothing known yet", {}, ["Not checked yet", "", CHECK, "green", [UPLOAD]]],
  ["a new version", { rel: NEW }, ["v0.5.1 is available", "1.2 MB to download", DOWNLOAD, "green", [UPLOAD]]],
  ["ready to install", { status: { pending: WAITS } }, ["v0.5.1 is ready to install", "", OWN, "text", [CHECK, UPLOAD]]],
  ["Install tapped on the mixer", { status: { pending: Object.assign({ approved: true }, WAITS) } },
    ["v0.5.1 installs at the next start", "", SWITCH, "text", [CHECK, UPLOAD]]],
  ["downloaded from here", { rel: rel("done") }, ["v0.5.1 is ready to install", "", OWN, "text", [CHECK, UPLOAD]]],
  ["failed before", { status: failed }, [FAILED, "", CHECK, "green", [UPLOAD]]],
  ["no internet", { rel: off() }, [OFFLINE, "Send it the update from this device", UPLOAD, "green", []]],
];
for (const [where, external, list] of [["on the mixer", false, SCREEN], ["in a browser", true, BROWSER]]) {
  test("next step, " + where + ": one large button or what to do instead, the others grey, in every situation", () => {
    for (const [what, o, expected] of list) {
      page(Object.assign({ external }, o), (a) => assert.deepStrictEqual(plain(card(a)), expected, what));
    }
  });
}
// #457: what the server refuses while the mixer records. at(key, value): a key as the hub sends it, with what
// Mackie's app does for it
const at = (key, value) => {
  ctx.Data.data[key] = value;
  for (const f of regs[key] || []) f();
};
const HELD = "Recording: updates wait until it has finished";
const waits = { status: { pending: WAITS } }, asked = { status: { pending: Object.assign({ approved: true }, WAITS) } };
// [the situation, in a browser, the step, the buttons that go grey, those that stay]
const RECORDING = [
  ["Upload Update...", true, {}, ["upload"], ["next"]],
  ["Upload Update..., the large one", true, { rel: off() }, ["next"], []],
  ["Download, in a browser", true, { rel: NEW }, ["next", "upload"], []],
  ["Install is on the mixer", true, waits, ["upload"], ["check"]],
  ["Download", false, { rel: NEW, usb: 1 }, ["next", "usb"], []],
  ["From USB Drive...", false, { usb: 1 }, ["usb"], ["next"]],
  ["From USB Drive..., the large one", false, { rel: off(), usb: 1 }, ["next"], []],
  ["Restart Now...", false, asked, ["next"], ["check"]],
  ["Install", false, waits, [], ["next", "check"]],
  ["Try Again...", false, { status: failed, usb: 1 }, ["usb"], ["again", "next"]],
  ["Go Back...", false, { status: { revert: BACK }, usb: 1 }, ["usb"], ["back", "next"]],
];
const can = (a, k) => (a[k].getState ? enabled(a[k]) : a[k].visible && a[k].enabled !== false);
test("next step, while recording: what the server refuses is grey, with the reason, until it has finished", () => {
  for (const [what, external, o, held, stay] of RECORDING) {
    page(Object.assign({ external }, o), (a) => {
      const before = plain(card(a)), all = held.concat(stay);
      assert.deepStrictEqual(all.filter((k) => !can(a, k)), [], what + ": before");
      at("recState", 1);
      assert.deepStrictEqual(all.filter((k) => !can(a, k)), held, what + ": grey");
      const during = plain(card(a));
      assert.deepStrictEqual([during[0], during[1]], [before[0], held.length ? HELD : before[1]], what);
      at("recState", 0);
      assert.deepStrictEqual(all.filter((k) => !can(a, k)), [], what + ": back by themselves");
      assert.deepStrictEqual(plain(card(a)), before, what + ": as before");
    });
  }
});
test("next step, while recording: paused, being saved and the pad recorder count as in the server's check", () => {
  const ways = [["recState", 1], ["recState", 2], ["recState", 3], ["hw_rec", 1], ["sample.rec.state", 1],
    ["sample.rec.file", "/tmp/mnt/mmcblk0p2/x/RS_0001.wav"]];
  for (const external of [false, true]) {
    page({ external, rel: NEW }, (a) => {
      for (const [k, v] of ways) {
        const n = a.updates;
        at(k, v);
        assert.ok(a.updates > n, k + ": drawn again");
        assert.deepStrictEqual([can(a, "next"), plain(card(a))[1]], [false, HELD], k + " " + v);
        at(k, k === "sample.rec.file" ? "" : 0);
        assert.strictEqual(can(a, "next"), true, k);
      }
      at("recState", 5);
      assert.strictEqual(can(a, "next"), true, "a full card is no recording");
    });
  }
});
test("next step: an error in it is logged and never stops Mackie's listeners on the same key", () => {
  const { error } = ctx.console, keys = ["usb"].concat(plain(vm.runInContext("DLZMOD_REC_KEYS", ctx)));
  page({}, (a) => {
    a.syncUpdates = () => { throw new Error("broken"); };
    for (const k of keys) {
      const said = [], before = regs[k].slice();
      let stock = 0;
      regs[k].push(() => stock++);
      ctx.console.error = (...m) => said.push(m.join(" "));
      try {
        at(k, 1);
      } finally {
        ctx.console.error = error;
        regs[k].splice(0, regs[k].length, ...before);
        ctx.Data.data[k] = 0;
      }
      assert.strictEqual(stock, 1, k);
      assert.ok(said.some((m) => m.startsWith("dlzmod: ") && m.endsWith("broken")), k + ": " + said);
    }
  });
});
test("next step, while recording: a download or copy under way keeps its own line", () => {
  page({ rel: rel("copying"), usb: 1 }, (a) => {
    at("recState", 1);
    assert.deepStrictEqual(plain(card(a)).slice(0, 2), ["Copying v0.5.1", "Leave the USB drive in"]);
  });
});
test("next step: the grey buttons share one row, in line with the large one; nothing overlaps", () => {
  for (const [what, o] of SCREEN) {
    page(o, (a) => {
      const row = [a.check, a.again, a.usb].filter((b) => b.visible).sort((p, q) => p.x - q.x);
      if (!row.length) return;
      assert.strictEqual(row[0].x, 24, what);
      row.forEach((b, i) => i && assert.strictEqual(b.x - row[i - 1].x - row[i - 1].w, 12, what));
      const right = row.at(-1).x + row.at(-1).w;
      assert.ok(right <= 24 + a.next.size[0] && right > 21 + a.next.size[0], what + ": as wide as the large one");
      assert.ok(row[0].y >= a.next.anchors[1] + a.next.size[1] + 14, what + ": below it");
    });
  }
});
test("next step: Go Back is far from the large button, and grey in a browser, which says why", () => {
  page({ status: { pending: WAITS, revert: BACK } }, (a) => {
    assert.strictEqual(a.back.visible, true);
    // 14 px are 2 mm on the XS: 1 cm between them
    assert.ok(a.next.anchors[1] - (a.back.anchors[1] + a.back.size[1]) >= 70);
    assert.ok(a.next.size[1] > a.back.size[1] && a.next.size[1] > a.check.h, "the large one is the largest");
    assert.strictEqual(a.back.colors, undefined, "grey");
  });
  const line = "Go Back: only on the mixer's own screen", said = (a) => {
    const t = canvasLog();
    a.left.paint(t);
    return textsOf(t);
  };
  page({ status: { revert: BACK } }, (a) => assert.deepStrictEqual([enabled(a.back), said(a).includes(line)], [true, false]));
  page({ external: true, status: { revert: BACK } }, (a) => {
    assert.deepStrictEqual([a.back.visible, enabled(a.back), said(a).includes(line)], [true, false, true]);
  });
  page({ external: true }, (a) => assert.deepStrictEqual([a.back.visible, said(a).includes(line)], [false, false]));
});
test("next step: a USB drive in or out changes it at once; no tap while something runs", () => {
  page({ rel: off() }, (a) => {
    const n = a.updates;
    ctx.Data.data.usb = 1;
    regs.usb.forEach((f) => f());
    assert.deepStrictEqual([a.next.text, a.updates], [USB, n + 1]);
  });
  page({ rel: rel("checking") }, (a) => {
    a.next.onPress();
    assert.strictEqual(enabled(a.next), false);
  });
});
