import { NextRequest } from "next/server";

/**
 * Streams third-party artwork (book covers, film posters) through our origin.
 *
 * Rendering these URLs directly in the browser is unreliable: Wikimedia serves
 * 403 to browser hotlinks from some regions, and remote hosts vary in caching.
 * Fetching server-side with an identifying User-Agent keeps cards working, and
 * an allowlist keeps this from becoming an open proxy.
 */
const ALLOWED_HOSTS = new Set([
  "covers.openlibrary.org",
  "books.google.com",
  "books.googleusercontent.com",
  "upload.wikimedia.org",
  "commons.wikimedia.org",
]);

const MAX_BYTES = 8 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;
const USER_AGENT = "MediaMind/1.0 (+https://mediamind-red.vercel.app)";

function upgradeOpenLibrary(url: URL): URL {
  // OpenLibrary defaults to the medium variant; the large one reads better in
  // the full-screen viewer.
  if (url.hostname === "covers.openlibrary.org" && url.pathname.endsWith("-M.jpg")) {
    const upgraded = new URL(url.toString());
    upgraded.pathname = url.pathname.replace(/-M\.jpg$/, "-L.jpg");
    return upgraded;
  }
  return url;
}

async function fetchImage(url: URL): Promise<Response | null> {
  try {
    return await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: "force-cache",
    });
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("u");
  if (!raw) return new Response("Missing image URL", { status: 400 });

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return new Response("Invalid image URL", { status: 400 });
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") {
    return new Response("Invalid image URL", { status: 400 });
  }
  if (!ALLOWED_HOSTS.has(target.hostname)) {
    return new Response("Unsupported image host", { status: 404 });
  }

  const upgraded = upgradeOpenLibrary(target);
  let upstream = await fetchImage(upgraded);
  if ((!upstream || !upstream.ok) && upgraded.toString() !== target.toString()) {
    upstream = await fetchImage(target);
  }
  if (!upstream || !upstream.ok) {
    return new Response("Image unavailable", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) {
    return new Response("Image unavailable", { status: 502 });
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return new Response("Image unavailable", { status: 502 });
  }

  return new Response(bytes, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    },
  });
}
