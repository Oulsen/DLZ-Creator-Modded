// tests/upload.sh's server: the server mod's update upload (DLZMOD_updateUpload, #114) on a real
// medium, loaded as server.js has it (appended, its functions global), with the mixer not recording.
// Usage (the dump's node): node upload-rig.js <install/server-mod> <medium mount point> <state folder> <port>
const http = require("http");
const vm = require("vm");
const { modText, rigRequire } = require("./mod-parts.js");
const [src, root, state, port] = process.argv.slice(2);
const ctx = vm.createContext({ require: rigRequire(), process, Buffer, setTimeout, clearTimeout, setInterval, clearInterval, console });
vm.runInContext(modText(src), ctx);
ctx.getDataKey = () => undefined;
const upload = ctx.DLZMOD_updateUpload(() => root, state);
http.createServer((req, res) => {
  req.path = req.url.split("?")[0];
  upload(req, res, () => {
    res.writeHead(404);
    res.end();
  });
}).listen(Number(port), "127.0.0.1", () => console.log("listening"));
