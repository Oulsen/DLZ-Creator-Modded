// Tests for dlzmod-server-tabicon.js: the browser tab's icon
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { test, ctx } = require("./harness");

const get = (p, method = "GET") => {
  const out = { next: false };
  const res = { writeHead: (status, headers) => Object.assign(out, { status, headers }), end: (body) => (out.body = body) };
  ctx.DLZMOD_tabIcon({ path: p, method }, res, () => (out.next = true));
  return out;
};

test("tab icon: /favicon.ico is the mod's drawing (dev/brand.py), nothing else is answered", () => {
  const drawn = fs.readFileSync(path.join(__dirname, "../../../docs/images/brand/tab-icon.png"));
  const r = get("/favicon.ico");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers["Content-Type"], "image/png");
  assert.strictEqual(r.headers["Content-Length"], drawn.length);
  assert.strictEqual(Buffer.from(r.body).toString("hex"), drawn.toString("hex"));
  assert.strictEqual(get("/favicon.ico", "HEAD").body, undefined);
  for (const [p, m] of [["/", "GET"], ["/app.js", "GET"], ["/x/favicon.ico", "GET"], ["/favicon.ico", "POST"], [undefined, "GET"]]) {
    const o = get(p, m);
    assert.ok(o.next && o.status === undefined, m + " " + p);
  }
});
