// The channel icons' names for the picker's More... search (DLZMOD_ICONS, #375).
// The UI already loads Font Awesome 5 Pro, Solid and Regular with the same glyphs at the same code points;
// the Solid file (/srv/fonts/fa/fa-solid-900.woff) is read here. Its glyphs carry
// their names (the font's post table) and its cmap says where each one sits. Read here once per start
// and cached, so the mod ships no list of Font Awesome's icons and a font that changes in a later
// Mackie package is followed. A font that cannot be read leaves the search without names (the screen
// says so) and the picker's rows as they are.

// the names read from the font: null until a read has worked
var DLZMOD_iconCache = null;

// The 258 glyph names of the TrueType / OpenType standard order, which a post table (format 2) refers to
// by index below 258 (the standard's own, not the font's: a few icons are named like one, "plus", "infinity")
const DLZMOD_ICON_STANDARD = (
  ".notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle " +
  "parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven " +
  "eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U " +
  "V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m " +
  "n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde " +
  "Odieresis Udieresis aacute agrave acircumflex adieresis atilde aring ccedilla eacute egrave " +
  "ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis " +
  "otilde uacute ugrave ucircumflex udieresis dagger degree cent sterling section bullet paragraph " +
  "germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus " +
  "lessequal greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine " +
  "Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta guillemotleft " +
  "guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft " +
  "quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis fraction currency " +
  "guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand " +
  "Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute Icircumflex Idieresis Igrave Oacute " +
  "Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent " +
  "ring cedilla hungarumlaut ogonek caron Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth " +
  "Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter " +
  "threequarters franc Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat"
).trim().split(" ");

// the font file to read: a plain WOFF 1 of at most this many bytes
const DLZMOD_ICON_WOFF_MAX = 2 << 20;

function DLZMOD_iconPaths(o = {}) {
  return { woff: o.woff || "/srv/fonts/fa/fa-solid-900.woff" };
}

// the tables of a WOFF 1 file, each inflated: { tag: Buffer }. Throws on anything that is not one
function DLZMOD_woffTables(buf) {
  const zlib = require("zlib");
  if (buf.length < 44 || buf.toString("latin1", 0, 4) !== "wOFF") throw new Error("not a WOFF 1 font");
  const count = buf.readUInt16BE(12);
  if (count > 64 || 44 + 20 * count > buf.length) throw new Error("bad table directory");
  const tables = {};
  for (let i = 0; i < count; i++) {
    const e = 44 + 20 * i;
    const off = buf.readUInt32BE(e + 4), comp = buf.readUInt32BE(e + 8), orig = buf.readUInt32BE(e + 12);
    if (off + comp > buf.length || orig > DLZMOD_ICON_WOFF_MAX) throw new Error("bad table");
    const raw = buf.subarray(off, off + comp);
    tables[buf.toString("latin1", e, e + 4)] = comp < orig ? zlib.inflateSync(raw, { maxOutputLength: orig }) : raw;
  }
  return tables;
}

// the cmap's Unicode (3,1) format 4 subtable: Map code point -> glyph index (the BMP only: that is
// where the icons sit)
function DLZMOD_iconCmap(cmap) {
  const subs = cmap.readUInt16BE(2);
  for (let i = 0; i < subs; i++) {
    const plat = cmap.readUInt16BE(4 + 8 * i), enc = cmap.readUInt16BE(6 + 8 * i), off = cmap.readUInt32BE(8 + 8 * i);
    if (plat === 3 && enc === 1 && cmap.readUInt16BE(off) === 4) return DLZMOD_iconCmap4(cmap, off);
  }
  throw new Error("no Unicode cmap");
}

function DLZMOD_iconCmap4(cmap, off) {
  const seg = cmap.readUInt16BE(off + 6) / 2;
  const end = off + 14, start = end + 2 * seg + 2, delta = start + 2 * seg, range = delta + 2 * seg;
  const map = new Map();
  for (let s = 0; s < seg; s++) {
    const last = cmap.readUInt16BE(end + 2 * s), first = cmap.readUInt16BE(start + 2 * s);
    const d = cmap.readInt16BE(delta + 2 * s), r = cmap.readUInt16BE(range + 2 * s);
    for (let c = first; c <= last && c < 0xffff; c++) {
      let g = 0;
      if (r === 0) g = (c + d) & 0xffff;
      else {
        g = cmap.readUInt16BE(range + 2 * s + r + 2 * (c - first));
        if (g) g = (g + d) & 0xffff;
      }
      if (g) map.set(c, g);
    }
  }
  return map;
}

// the post table's (format 2) glyph names: an array by glyph index
function DLZMOD_iconPost(post) {
  if (post.readUInt32BE(0) !== 0x20000) throw new Error("no glyph names");
  const n = post.readUInt16BE(32);
  const own = [];
  for (let at = 34 + 2 * n; at < post.length; at += 1 + post[at]) own.push(post.toString("latin1", at + 1, at + 1 + post[at]));
  const names = [];
  for (let g = 0; g < n; g++) {
    const idx = post.readUInt16BE(34 + 2 * g);
    names.push((idx >= 258 ? own[idx - 258] : DLZMOD_ICON_STANDARD[idx]) || "");
  }
  return names;
}

// every icon of a font file as [name, code point], by name: the private-use code points that have a
// name of the font's own (U+E000 and up)
function DLZMOD_iconList(buf) {
  const t = DLZMOD_woffTables(buf);
  if (!t.cmap || !t.post) throw new Error("no cmap or post table");
  const names = DLZMOD_iconPost(t.post), out = [];
  for (const [cp, g] of DLZMOD_iconCmap(t.cmap)) if (cp >= 0xe000 && names[g]) out.push([names[g], cp]);
  return out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
}

// { names: [[name, code point], ...] } or { names: [], why }; a read that worked is kept for the rest
// of the start
function DLZMOD_iconNames(p = DLZMOD_iconPaths()) {
  if (DLZMOD_iconCache) return { names: DLZMOD_iconCache };
  const fs = require("fs");
  try {
    if (fs.statSync(p.woff).size > DLZMOD_ICON_WOFF_MAX) throw new Error("font too large");
    const names = DLZMOD_iconList(fs.readFileSync(p.woff));
    if (!names.length) throw new Error("no icon names in the font");
    DLZMOD_iconCache = names;
    return { names: names };
  } catch (e) {
    console.error("dlzmod: icon names:", e.message);
    return { names: [], why: "The icon names could not be read." };
  }
}

// the picker's More... asks (DLZMOD_ICONS), from any client: the answer goes to the sender only
function DLZMOD_icons(args, send, p = DLZMOD_iconPaths()) {
  try {
    send({ cmd: "DLZMOD_ICONS_LIST", id: 0, data: DLZMOD_iconNames(p) });
  } catch (e) {
    console.error("dlzmod: icon names answer:", e.message);
  }
}
