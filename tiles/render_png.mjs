import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";

const [, , release, frontend, planFile] = process.argv;
const TILE_SIZE = 256;
const GUTTER = 48;
const type = { html: "text/html", js: "text/javascript", css: "text/css", pmtiles: "application/octet-stream" };

function fileFor(url) {
  if (url === "/world.pmtiles" || url === "/sites.pmtiles") return join(release, url);
  if (url === "/raster.html" || /^\/assets\/[\w.-]+\.(js|css)$/.test(url)) return join(frontend, url);
  return null;
}

async function serve(request, response) {
  const url = new URL(request.url, "http://localhost").pathname;
  const file = fileFor(url);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  const size = (await stat(file)).size;
  const headers = {
    "Content-Type": type[file.split(".").at(-1)],
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };
  const range = request.headers.range;
  if (!range) {
    response.writeHead(200, { ...headers, "Content-Length": size });
    createReadStream(file).on("error", (error) => response.destroy(error)).pipe(response);
    return;
  }

  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  const start = match ? Number(match[1]) : size;
  const end = match?.[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end) {
    response.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
    return;
  }
  response.writeHead(206, {
    ...headers,
    "Content-Range": `bytes ${start}-${end}/${size}`,
    "Content-Length": end - start + 1,
  });
  createReadStream(file, { start, end }).on("error", (error) => response.destroy(error)).pipe(response);
}

function frameFor({ z, tiles }) {
  const dimension = 2 ** z;
  const worldSize = dimension * TILE_SIZE;
  const xs = tiles.map(([x]) => x);
  const ys = tiles.map(([, y]) => y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const padding = z < 2 ? 0 : GUTTER;
  const top = Math.min(padding, y0 * TILE_SIZE);
  const bottom = Math.min(padding, (dimension - 1 - Math.max(...ys)) * TILE_SIZE);
  const width = (Math.max(...xs) - x0 + 1) * TILE_SIZE + 2 * padding;
  const height = (Math.max(...ys) - y0 + 1) * TILE_SIZE + top + bottom;
  const centerX = x0 * TILE_SIZE - padding + width / 2;
  const centerY = y0 * TILE_SIZE - top + height / 2;
  const lon = centerX / worldSize * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * centerY / worldSize))) * 180 / Math.PI;
  return {
    width, height, center: [lon, lat], zoom: z - 1,
    tiles: tiles.map(([x, y]) => ({ left: (x - x0) * TILE_SIZE + padding, top: (y - y0) * TILE_SIZE + top })),
  };
}

async function renderGroups(page, groups, archive, detail) {
  if (!groups.length) return 0;
  const frame = frameFor(groups[0]);
  await page.setViewportSize({ width: frame.width, height: frame.height });
  await page.evaluate(({ archive, detail, frame }) => window.configureRaster(archive, detail, frame),
    { archive, detail, frame });
  let count = 0;
  for (const [index, group] of groups.entries()) {
    const { width, height, ...view } = frameFor(group);
    const viewport = page.viewportSize();
    if (width !== viewport.width || height !== viewport.height) {
      await page.setViewportSize({ width, height });
    }
    let images;
    try {
      images = await page.evaluate((view) => window.renderRaster(view), view);
    } catch (error) {
      throw new Error(`Failed to render XYZ tile group starting at ${group.z}/${group.tiles[0].join("/")}.`,
        { cause: error });
    }
    await Promise.all(group.tiles.map(async ([x, y], index) => {
      const destination = join(release, "xyz", String(group.z), String(x), `${y}.png`);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, Buffer.from(images[index], "base64"), { flag: "wx" });
    }));
    count += images.length;
    if ((index + 1) % 50 === 0 || index + 1 === groups.length) {
      console.log(`Rendered ${count} ${detail ? "local" : "overview"} PNGs (${index + 1}/${groups.length} groups).`);
    }
  }
  return count;
}

const plan = JSON.parse(await readFile(planFile, "utf8"));
const server = createServer((request, response) => {
  serve(request, response).catch((error) => {
    console.error(error);
    if (response.headersSent) response.destroy(error);
    else response.writeHead(500).end();
  });
});
server.listen(0, "127.0.0.1");
await once(server, "listening");

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.RASTER_CHROMIUM || "/usr/lib/chromium/chromium-headless-shell",
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    headless: true,
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  page.on("pageerror", (error) => console.error("Renderer:", error));
  await page.goto(`${origin}/raster.html`);
  await page.waitForFunction(() => typeof window.renderRaster === "function");
  const worldCount = await renderGroups(page, plan.world, plan.world_archive, false);
  const detailCount = await renderGroups(page, plan.detail, plan.detail_archive, true);
  if (worldCount !== plan.world_count || detailCount !== plan.detail_count) {
    throw new Error("Rendered PNG count did not match the build plan.");
  }
} finally {
  try {
    await browser?.close();
  } finally {
    server.close();
  }
}
