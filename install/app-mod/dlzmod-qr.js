// A QR code of a short text (to pair a device), made on the mixer: byte mode, error correction M, the smallest
// size that fits. Only versions 1 to 6 (21 to 41 modules a side, at most 106 characters): from 7 on a code
// carries a version field, and unequal blocks start at 8. After ISO/IEC 18004.

// per version, from 1: data bytes in a block, check bytes in a block, blocks
const DLZMOD_QR_BLOCKS = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4]];

// whether a mask turns the module at row r, column c
const DLZMOD_QR_MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + (c / 3 | 0)) % 2 === 0,
  (r, c) => r * c % 2 + r * c % 3 === 0,
  (r, c) => (r * c % 2 + r * c % 3) % 2 === 0,
  (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0,
];

// The code's rows as texts of 0 (light) and 1 (dark), without the light border it needs around it (4 modules);
// null when the text is too long or not plain ASCII. mask: a fixed one (the tests), else the best of the 8
function DLZMOD_qrRows(text, mask) {
  const version = 1 + DLZMOD_QR_BLOCKS.findIndex(([data, , blocks]) => text.length <= data * blocks - 2);
  if (!version || !/^[\x20-\x7e]+$/.test(text)) return null;
  const frame = DLZMOD_qrFrame(version);
  DLZMOD_qrPlace(frame, DLZMOD_qrStream(text, version));
  const masks = mask === undefined ? DLZMOD_QR_MASKS.map((m, i) => i) : [mask];
  let best = null;
  for (const m of masks) {
    const rows = DLZMOD_qrMasked(frame, m);
    const cost = DLZMOD_qrCost(rows);
    if (!best || cost < best.cost) best = { rows: rows, cost: cost };
  }
  return best.rows;
}

// a product in the code's number field (GF(256) by x^8 + x^4 + x^3 + x^2 + 1)
function DLZMOD_qrTimes(a, b) {
  let product = 0;
  for (; b; b >>= 1) {
    if (b & 1) product ^= a;
    a = a << 1 ^ (a & 128 ? 285 : 0);
  }
  return product;
}

// the n Reed-Solomon check bytes of a block: the rest of its division by (x - 1)(x - 2)(x - 4)...
function DLZMOD_qrCheck(data, n) {
  let divisor = [1];
  for (let i = 0, root = 1; i < n; i++, root = DLZMOD_qrTimes(root, 2)) {
    divisor = divisor.concat(0).map((v, k) => v ^ (k ? DLZMOD_qrTimes(divisor[k - 1], root) : 0));
  }
  const rest = data.concat(new Array(n).fill(0));
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    divisor.forEach((d, k) => (rest[i + k] ^= DLZMOD_qrTimes(d, lead)));
  }
  return rest.slice(data.length);
}

// all bits in the order they are placed: mode, length and text, filled up, in blocks with their check bytes,
// the blocks' bytes taken in turn
function DLZMOD_qrStream(text, version) {
  const [size, checks, blocks] = DLZMOD_QR_BLOCKS[version - 1];
  const bin = (v, n) => v.toString(2).padStart(n, "0");
  let bits = "0100" + bin(text.length, 8) + [...text].map((c) => bin(c.charCodeAt(0), 8)).join("") + "0000";
  for (let fill = 236; bits.length < size * blocks * 8; fill ^= 236 ^ 17) bits += bin(fill, 8);
  const bytes = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  const data = [], check = [];
  for (let i = 0; i < blocks; i++) {
    data.push(bytes.slice(i * size, (i + 1) * size));
    check.push(DLZMOD_qrCheck(data[i], checks));
  }
  const inTurn = (list, n) => new Array(n).fill(0).map((_, k) => list.map((b) => bin(b[k], 8)).join("")).join("");
  return inTurn(data, size) + inTurn(check, checks);
}

// what every code of this size has: the corner squares, the small square, the dotted lines, and the place of
// the mask's number. fixed: modules that hold no text and no mask turns
function DLZMOD_qrFrame(version) {
  const size = 17 + 4 * version;
  const grid = () => new Array(size).fill(0).map(() => new Array(size).fill(0));
  const frame = { size: size, dark: grid(), fixed: grid(), set: (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    frame.dark[r][c] = dark ? 1 : 0;
    frame.fixed[r][c] = 1;
  } };
  const square = (row, col, reach, light) => {
    for (let r = -reach; r <= reach; r++) {
      for (let c = -reach; c <= reach; c++) {
        frame.set(row + r, col + c, !light.includes(Math.max(Math.abs(r), Math.abs(c))));
      }
    }
  };
  for (let i = 0; i < size; i++) {
    frame.set(6, i, i % 2 === 0);
    frame.set(i, 6, i % 2 === 0);
  }
  for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]]) square(r, c, 4, [2, 4]);
  if (version > 1) square(size - 7, size - 7, 2, [1]);
  DLZMOD_qrFormat(frame.set, size, 0);
  return frame;
}

// the mask's number with its check bits, in both of its places, and the module that is always dark
function DLZMOD_qrFormat(set, size, mask) {
  let rest = mask << 10;   // error correction M is 00 in front of the mask's three bits
  for (let i = 12; i >= 10; i--) if (rest >> i & 1) rest ^= 1335 << i - 10;
  const bits = (mask << 10 | rest) ^ 21522;
  for (let i = 0; i < 15; i++) {
    const dark = bits >> i & 1;
    if (i < 8) {
      set(i < 6 ? i : i + 1, 8, dark);
      set(8, size - 1 - i, dark);
    } else {
      set(8, i === 8 ? 7 : 14 - i, dark);
      set(size - 15 + i, 8, dark);
    }
  }
  set(size - 8, 8, 1);
}

// the bits into the free modules: two columns at a time from the right, up and down in turn, past the dotted
// column; modules left over stay light
function DLZMOD_qrPlace(frame, bits) {
  const { size, dark, fixed } = frame;
  let next = 0, up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!fixed[r][c]) dark[r][c] = bits[next++] === "1" ? 1 : 0;
    }
  }
}

function DLZMOD_qrMasked(frame, mask) {
  const turn = DLZMOD_QR_MASKS[mask];
  const rows = frame.dark.map((row, r) => row.map((v, c) => (!frame.fixed[r][c] && turn(r, c) ? 1 - v : v)));
  DLZMOD_qrFormat((r, c, dark) => (rows[r][c] = dark), frame.size, mask);
  return rows.map((row) => row.join(""));
}

// how hard a masked code is to read, by the standard's four rules: long runs, 2 x 2 squares, what looks like
// a corner square, far from half dark
function DLZMOD_qrCost(rows) {
  const size = rows.length;
  const columns = rows.map((_, c) => rows.map((row) => row[c]).join(""));
  let cost = 0;
  for (const line of rows.concat(columns)) {
    for (const run of line.match(/0{5,}|1{5,}/g) || []) cost += run.length - 2;
    cost += 40 * (line.match(/(?=00001011101|10111010000)/g) || []).length;
  }
  for (let r = 1; r < size; r++) {
    for (let c = 1; c < size; c++) {
      const v = rows[r][c];
      if (v === rows[r][c - 1] && v === rows[r - 1][c] && v === rows[r - 1][c - 1]) cost += 3;
    }
  }
  const dark = rows.join("").replace(/0/g, "").length / (size * size);
  return cost + 10 * Math.floor(Math.abs(dark - 0.5) * 20);
}

// the code on a white square of side px at x, y, its light border included; the modules in whole pixels
function DLZMOD_qrPaint(t, rows, x, y, side) {
  const n = rows.length, px = side / (n + 8) | 0, gap = (side - n * px) / 2 | 0;
  t.fRect("#ffffff", x, y, side, side);
  rows.forEach((row, r) => {
    for (const run of row.matchAll(/1+/g)) {
      t.fRect("#000000", x + gap + run.index * px, y + gap + r * px, run[0].length * px, px);
    }
  });
}
