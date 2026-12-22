// This part: the mod's own icon in the browser tab, in place of Mackie's /srv/favicon.ico, which stays as
// it is on the card.

// docs/images/brand/tab-icon.png, drawn by dev/brand.py
function DLZMOD_tabIconPng() {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABX0lEQVR42u3Xv2pUQRgF8N833CW3WAOSQixsBQ2IbyHrIwQrq1jZ" +
    "+wD22sTKKuQRXHyLIKyCrYVYBCFucZe97GeRDRgSSNS7uxH3dPOPOd/MOcOcyBQREvKzXeGp1kP0Tno7QICpyqH0Nu56A5kiMoUv" +
    "bmrsqw1MMbEYbKCHxlDtiTu+F4SxA1sGjrUaM4tCY+ZYa8vA2AEicmTXDXvGpnN+y8BUX88PzyJHDtUeaKRQTmc8f3l2xasXZ9t/" +
    "NZ5maqHxoRK2TYSYS2UZCMUEYbsIlVUhVKUzq/0J0vnq4/7Fc1/vz9d87JZDsWKsCXTugN/V0PU7gVOGl710axH+vy64qsqvqqH1" +
    "FawJ/Hsu6PqlLEv8CV4YWIrUrvBL1hZpZEPKBQaS8xvP5nuOrkEwScUn79zyyFetUH4NKJ1XnmZuq3zz3j2PC1LfjiNDmyr1Aq1Z" +
    "KzZVjgz17SBj1fH8JxqXhqnC45roAAAAAElFTkSuQmCC", "base64");
}

// express middleware (patch.py, before DLZMOD_remoteHttp: the PIN page of a device that is not paired
// shows the icon too). no-cache: Mackie's own icon is back at once when the mixer runs without the mod
function DLZMOD_tabIcon(req, res, next) {
  if (req.path !== "/favicon.ico" || (req.method !== "GET" && req.method !== "HEAD")) return next();
  const png = DLZMOD_tabIconPng();
  res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length, "Cache-Control": "no-cache" });
  res.end(req.method === "HEAD" ? undefined : png);
}
