import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const types = {
  html: "text/html; charset=utf-8",
  svg: "image/svg+xml",
  css: "text/css; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json",
  py: "text/plain; charset=utf-8",
  png: "image/png",
  whl: "application/octet-stream",
};

const server = createServer(async (req, res) => {
  const file = req.url.split("?")[0].slice(1) || "index.html";
  if (req.method !== "GET") {
    res.writeHead(405, { Allow: "GET" }).end("Only GET is supported.");
    return;
  }
  const segments = file.split("/");
  if (
    !/^[\w.-]+(?:\/[\w.-]+)*\.(html|svg|css|mjs|json|py|png|whl)$/.test(file)
    || segments.some((segment) => segment === "." || segment === "..")
  ) {
    res.writeHead(404).end("Not found");
    return;
  }
  try {
    const body = await readFile(new URL(`./site/${segments.join("/")}`, import.meta.url));
    res.writeHead(200, {
      "Content-Type": types[file.split(".").at(-1)],
      "X-Content-Type-Options": "nosniff",
    }).end(body);
  } catch (error) {
    if (error.code === "ENOENT") {
      res.writeHead(404).end("Not found");
    } else {
      console.error(error);
      res.writeHead(500).end("Could not read the file.");
    }
  }
});

server.listen(8000, "127.0.0.1", () => console.log("Open http://127.0.0.1:8000"));
