// A small local server for development: npm run dev
// Add -- --host to also open the game from a phone on the same Wi-Fi.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT) || 5173;
const shared = process.argv.includes("--host");
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".webp": "image/webp", ".woff2": "font/woff2"
};

const server = createServer(async (request, response) => {
  try {
    let path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = join(root, normalize(path));
    const hidden = file.slice(root.length).split(sep).some(part => part.startsWith("."));
    if (!file.startsWith(root) || hidden) throw new Error("not allowed");
    const data = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)] || "text/plain; charset=utf-8", "Cache-Control": "no-cache" });
    response.end(data);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain" });
    response.end("Not found");
  }
});

server.on("error", error => {
  console.error(error.code === "EADDRINUSE" ? `Port ${port} is busy. Is the game already running?` : error.message);
  process.exit(1);
});

server.listen(port, shared ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`Daily Town: http://localhost:${port}`);
  if (shared) Object.values(networkInterfaces()).flat()
    .filter(a => a.family === "IPv4" && !a.internal)
    .forEach(a => console.log(`On your phone: http://${a.address}:${port}`));
});
