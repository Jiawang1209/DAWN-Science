import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".bib": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".zip": "application/zip",
  ".py": "text/plain; charset=utf-8",
  ".R": "text/plain; charset=utf-8",
};

// Mirror project Pages under a subpath and serve only the static output on loopback.
export async function preview(port = 0) {
  const prefix = "/DAWN-Science/";
  const server = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, "http://localhost");
      if (pathname === "/" || pathname === prefix.slice(0, -1)) {
        res.writeHead(302, { Location: prefix });
        return res.end();
      }
      if (pathname.startsWith(prefix)) {
        const subpath = decodeURIComponent(pathname.slice(prefix.length));
        const file = resolve(root, subpath + (pathname.endsWith("/") ? "index.html" : ""));
        if (file.startsWith(root + sep) && Object.hasOwn(types, extname(file))) {
          const data = await readFile(file);
          res.writeHead(200, {
            "Content-Type": types[extname(file)],
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          return res.end(data);
        }
      }
    } catch {
      /* Fall through for missing or invalid paths. */
    }
    res.writeHead(404);
    res.end("Not found");
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", ok));
  return { server, url: `http://127.0.0.1:${server.address().port}${prefix}` };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await preview(Number(process.env.PORT || 4173));
  console.log("DAWN Science  " + url);
}
