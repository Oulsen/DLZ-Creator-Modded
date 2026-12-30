// Tests for the QR codes (dlzmod-qr.js). The pinned codes are those of another encoder (qrcode-terminal's, by
// Kazuhiko Arase), with the same mask: not made with the code under test.
const assert = require("assert");
const crypto = require("crypto");
const { test, ctx, plain, canvasLog } = require("./harness");

const rowsOf = (text, mask) => plain(ctx.DLZMOD_qrRows(text, mask));
const SMALL = ["111111100000001111111", "100000101001101000001", "101110100001001011101", "101110100011101011101",
  "101110101010101011101", "100000100110101000001", "111111101010101111111", "000000000001100000000",
  "101010100101000010010", "110111011000001000110", "011000100010100010111", "011111000110001000010",
  "101001101100101011111", "000000001001010101110", "111111100011011100011", "100000100001110111001",
  "101110101011011100101", "101110100000001000110", "101110101000100010001", "100000100100001000110",
  "111111101010101010111"];

test("QR code: the same modules as another encoder's, in every size and with every mask", () => {
  assert.deepStrictEqual(rowsOf("DLZ", 0), SMALL);
  for (const [text, mask, size, sum] of [
    ["http://192.168.1.42/dlzmod-pair#AbCdEfGhIjKlMnOpQrStUv", 2, 33, "bcb3c18d554f1609"],
    ["http://192.168.1.42/dlzmod-pair#AbCdEfGhIjKlMnOpQrStUv", 5, 33, "d2ecc6a4d6a9ad60"],
    ["http://192.168.100.200/dlzmod-pair#0123456789-_ABCDEFGHIJ", 7, 33, "d2f2c95b192bf441"],
    ["a".repeat(26), 1, 25, "35cf38f851022753"],
    ["b".repeat(42), 3, 29, "78df575be1d77fcb"],
    ["c".repeat(84), 4, 37, "45e411a3abb1abf5"],
    ["d".repeat(106), 6, 41, "3aac72f83a8f494b"],
  ]) {
    const rows = rowsOf(text, mask);
    assert.strictEqual(rows.length, size, text);
    assert.strictEqual(crypto.createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 16), sum, text + " " + mask);
  }
});
test("QR code: without a fixed mask the one that is easiest to read; the smallest size that fits; too long or not ASCII: none", () => {
  const cost = (rows) => ctx.DLZMOD_qrCost(rows);
  const all = [0, 1, 2, 3, 4, 5, 6, 7].map((m) => rowsOf("DLZ", m));
  const best = rowsOf("DLZ");
  assert.strictEqual(cost(best), Math.min(...all.map(cost)));
  assert.ok(all.some((r) => r.join() === best.join()));
  assert.ok(cost(new Array(21).fill("1".repeat(21))) > 1000, "all dark is hard to read");
  for (const [n, size] of [[14, 21], [15, 25], [26, 25], [27, 29], [42, 29], [43, 33], [62, 33], [63, 37], [84, 37], [85, 41], [106, 41]]) {
    assert.strictEqual(rowsOf("x".repeat(n)).length, size, n + " characters");
  }
  for (const bad of ["", "x".repeat(107), "café"]) assert.strictEqual(rowsOf(bad), null, bad.slice(0, 5));
});
test("QR code: drawn in whole pixels, black on white with a light border of 4 modules or more", () => {
  const t = canvasLog();
  ctx.DLZMOD_qrPaint(t, SMALL, 10, 20, 287);
  assert.deepStrictEqual(t.rects[0], ["#ffffff", 10, 20, 287, 287]);
  const px = 9, gap = 49;   // 287 / (21 + 8), and what is left of 287 - 21 * 9 on each side
  assert.ok(gap >= 4 * px);
  // back from the boxes to the modules
  const seen = SMALL.map((row) => row.replace(/1/g, "0").split(""));
  for (const [color, x, y, w, h] of t.rects.slice(1)) {
    assert.deepStrictEqual([color, h], ["#000000", px]);
    for (let i = 0; i < w / px; i++) seen[(y - 20 - gap) / px][(x - 10 - gap) / px + i] = "1";
  }
  assert.deepStrictEqual(seen.map((r) => r.join("")), SMALL);
});
