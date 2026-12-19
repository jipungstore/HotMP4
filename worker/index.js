const VIDEO_PATH = "/api/file";
const CHECK_PATH = "/api/check";
const MAX_URL_LENGTH = 2048;
const MAX_REDIRECTS = 3;
const BLOCKED_HOSTS = [
  "pornhub.com",
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
];

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.headers.has("Origin") && !cors.has("Access-Control-Allow-Origin")) {
      return json({ error: "Origin tidak diizinkan." }, 403, cors);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const requestUrl = new URL(request.url);
    if (requestUrl.pathname === CHECK_PATH && request.method === "GET") {
      try {
        const source = validateSource(requestUrl.searchParams.get("url"), env);
        const upstream = await fetchAllowed(source, new Headers({ Range: "bytes=0-31" }), env);
        const contentRange = upstream.headers.get("content-range");
        const rangeMatch = contentRange?.match(/^bytes 0-(\d+)\/(\d+)$/i);
        if (
          !isMp4(upstream.headers.get("content-type")) ||
          upstream.status !== 206 ||
          !rangeMatch ||
          Number(rangeMatch[1]) > 31 ||
          !(await hasMp4Signature(upstream))
        ) {
          await upstream.body?.cancel();
          return json({ error: "URL tidak mengarah langsung ke file MP4 yang bisa diakses." }, 415, cors);
        }

        const size = totalSize(contentRange);
        return json({ ok: true, filename: getFilename(source), size }, 200, cors);
      } catch (error) {
        return errorResponse(error, cors);
      }
    }

    if (requestUrl.pathname === VIDEO_PATH && request.method === "GET") {
      try {
        const source = validateSource(requestUrl.searchParams.get("url"), env);
        const forwarded = new Headers();
        const range = request.headers.get("Range");
        if (range && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range)) forwarded.set("Range", range);

        const upstream = await fetchAllowed(source, forwarded, env);
        if (!isMp4(upstream.headers.get("content-type")) || ![200, 206, 416].includes(upstream.status)) {
          await upstream.body?.cancel();
          return json({ error: "Sumber tidak mengembalikan file MP4 yang bisa diputar atau diunduh." }, 415, cors);
        }

        const headers = new Headers(cors);
        headers.set("Content-Type", "video/mp4");
        headers.set("Cache-Control", "private, no-store");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
        copyHeader(upstream.headers, headers, "Content-Length");
        copyHeader(upstream.headers, headers, "Content-Range");
        copyHeader(upstream.headers, headers, "Last-Modified");
        copyHeader(upstream.headers, headers, "ETag");
        headers.set("Content-Disposition", disposition(requestUrl.searchParams.has("download"), getFilename(source)));
        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      } catch (error) {
        return errorResponse(error, cors);
      }
    }

    return json({ error: "Endpoint tidak ditemukan." }, 404, cors);
  },
};

function validateSource(rawUrl, env) {
  if (!rawUrl || rawUrl.length > MAX_URL_LENGTH) {
    throw new HttpError(400, "Masukkan URL langsung ke file MP4 (maksimal 2048 karakter).");
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new HttpError(400, "Format URL tidak valid.");
  }

  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new HttpError(400, "Sumber harus berupa URL HTTPS tanpa kredensial atau port khusus.");
  }
  if (isBlockedHost(url.hostname)) {
    throw new HttpError(403, "Tautan halaman platform tidak didukung. Gunakan file langsung dari sumber yang mengizinkan unduhan.");
  }
  if (!url.pathname.toLowerCase().endsWith(".mp4")) {
    throw new HttpError(400, "URL harus menunjuk langsung ke file .mp4, bukan halaman platform.");
  }

  const allowedHosts = String(env.ALLOWED_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  if (!allowedHosts.length) {
    throw new HttpError(503, "Worker belum dikonfigurasi. Tambahkan host video yang diizinkan ke ALLOWED_HOSTS.");
  }
  if (!allowedHosts.includes(url.hostname.toLowerCase())) {
    throw new HttpError(403, "Host sumber ini belum diizinkan oleh pengelola HOTMP4.");
  }
  return url;
}

async function fetchAllowed(initialUrl, headers, env) {
  let target = initialUrl;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await fetch(target.href, {
      method: "GET",
      headers,
      redirect: "manual",
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();

    const location = response.headers.get("Location");
    if (!location || redirects === MAX_REDIRECTS) {
      throw new HttpError(502, "Sumber mengalihkan tautan terlalu banyak atau tidak valid.");
    }
    target = new URL(location, target);
    validateSource(target.href, env);
  }
  throw new HttpError(502, "Sumber mengalihkan tautan terlalu banyak.");
}

function corsHeaders(request, env) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range, Content-Disposition",
    "Vary": "Origin",
  });
  const origin = request.headers.get("Origin");
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (origin && allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function isMp4(contentType) {
  return /^video\/mp4(?:\s*;|$)/i.test(contentType || "");
}

function isBlockedHost(hostname) {
  const host = hostname.toLowerCase();
  return BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

function getFilename(url) {
  let filename = url.pathname.split("/").pop() || "video.mp4";
  try {
    filename = decodeURIComponent(filename);
  } catch {
    filename = "video.mp4";
  }
  filename = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  return filename.toLowerCase().endsWith(".mp4") ? filename : "video.mp4";
}

function disposition(download, filename) {
  const safeName = filename.replace(/["\\]/g, "_");
  return `${download ? "attachment" : "inline"}; filename="${safeName}"`;
}

function totalSize(value) {
  const match = value?.match(/^bytes\s+\d+-\d+\/(\d+)$/i);
  return match ? Number(match[1]) : null;
}

function copyHeader(source, target, name) {
  const value = source.get(name);
  if (value) target.set(name, value);
}

async function hasMp4Signature(response) {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const prefix = new Uint8Array(8);
  let offset = 0;
  try {
    while (offset < prefix.length) {
      const { value, done } = await reader.read();
      if (done) break;
      const count = Math.min(value.length, prefix.length - offset);
      prefix.set(value.subarray(0, count), offset);
      offset += count;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return offset === 8 &&
    prefix[4] === 0x66 &&
    prefix[5] === 0x74 &&
    prefix[6] === 0x79 &&
    prefix[7] === 0x70;
}

function json(body, status, headers = new Headers()) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  responseHeaders.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function errorResponse(error, headers) {
  if (error instanceof HttpError) return json({ error: error.message }, error.status, headers);
  return json({ error: "Tidak dapat mengakses sumber video. Pastikan sumber tersedia dan mengizinkan akses." }, 502, headers);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}
