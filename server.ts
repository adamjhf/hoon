const ROOT = Deno.cwd();
const PORT = 8000;
const LIVE_RELOAD_PATH = "/__livereload";
const WATCH_PATHS = ["index.html", "styles.css", "game.js", "vendor"];

const MIME_TYPES = new Map<string, string>([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".woff2", "font/woff2"],
]);

const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
const encoder = new TextEncoder();

function contentType(pathname: string) {
  const ext = pathname.slice(pathname.lastIndexOf("."));
  return MIME_TYPES.get(ext) ?? "application/octet-stream";
}

function injectLiveReload(html: string) {
  const snippet = `
<script>
  (() => {
    const source = new EventSource("${LIVE_RELOAD_PATH}");
    source.addEventListener("reload", () => location.reload());
  })();
</script>
</body>`;
  return html.replace("</body>", snippet);
}

function broadcastReload(changed: string[]) {
  const payload = encoder.encode(
    `event: reload\ndata: ${JSON.stringify({ changed, ts: Date.now() })}\n\n`,
  );
  for (const client of clients) {
    try {
      client.enqueue(payload);
    } catch {
      clients.delete(client);
    }
  }
}

function createLiveReloadStream() {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      clients.add(controller);
      controller.enqueue(encoder.encode("retry: 250\n\n"));
    },
    cancel() {},
  });
}

function safePath(url: URL) {
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const decoded = decodeURIComponent(pathname);
  const normalized = decoded.replace(/^\/+/, "");
  if (!normalized || normalized.includes("..")) return null;
  return normalized;
}

async function serveStatic(pathname: string) {
  const filePath = `${ROOT}/${pathname}`;
  try {
    let body = await Deno.readTextFile(filePath);
    if (pathname.endsWith(".html")) {
      body = injectLiveReload(body);
    }
    return new Response(body, {
      headers: { "content-type": contentType(pathname) },
    });
  } catch (error) {
    if (!(error instanceof Deno.errors.InvalidData)) {
      try {
        const body = await Deno.readFile(filePath);
        return new Response(body, {
          headers: { "content-type": contentType(pathname) },
        });
      } catch {
        return new Response("Not found", { status: 404 });
      }
    }
    return new Response("Not found", { status: 404 });
  }
}

let reloadTimer: number | null = null;
let changedPaths = new Set<string>();

async function watchFiles() {
  const watcher = Deno.watchFs(WATCH_PATHS);
  for await (const event of watcher) {
    if (event.kind === "access" || event.paths.length === 0) continue;
    event.paths.forEach((path) => changedPaths.add(path.replace(`${ROOT}/`, "")));
    if (reloadTimer !== null) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      broadcastReload([...changedPaths]);
      changedPaths = new Set<string>();
      reloadTimer = null;
    }, 120);
  }
}

watchFiles();

Deno.serve({ port: PORT }, async (request) => {
  const url = new URL(request.url);
  if (url.pathname === LIVE_RELOAD_PATH) {
    return new Response(createLiveReloadStream(), {
      headers: {
        "cache-control": "no-cache",
        connection: "keep-alive",
        "content-type": "text/event-stream",
      },
    });
  }

  const pathname = safePath(url);
  if (!pathname) return new Response("Not found", { status: 404 });
  return serveStatic(pathname);
});

console.log(`Hoon dev server: http://localhost:${PORT}`);
