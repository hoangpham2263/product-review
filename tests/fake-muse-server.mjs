// Fake Muse Router for tests/threads-concurrency.ps1: POST /images/generations answers a tiny PNG after DELAY ms and records the peak number of calls in flight.
// usage: node fake-muse-server.mjs <delayMs> <portFile> <statsFile>
import http from "node:http";
import fs from "node:fs";
const [delay = "1500", portFile, statsFile] = process.argv.slice(2);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGNgYGD4z8DAwMAAAAAIAAH+9Z1fAAAAAElFTkSuQmCC";
let inflight = 0, peak = 0, total = 0;
const save = () => fs.writeFileSync(statsFile, JSON.stringify({ peak, total, inflight }));
http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    inflight++; total++; peak = Math.max(peak, inflight); save();
    setTimeout(() => { inflight--; save(); res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ data: [{ b64_json: PNG }] })); }, Number(delay));
  });
}).listen(0, "127.0.0.1", function () { fs.writeFileSync(portFile, String(this.address().port)); save(); });
