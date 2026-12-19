import assert from "node:assert/strict";
import test from "node:test";
import worker from "./index.js";

const env = {
  ALLOWED_HOSTS: "media.example.test",
  ALLOWED_ORIGINS: "https://hotmp4.example.test",
};
const sourceUrl = "https://media.example.test/video.mp4?token=sample";

function request(path, { origin = "https://hotmp4.example.test", method = "GET", headers } = {}) {
  const url = new URL(path, "https://hotmp4-worker.example.test");
  return new Request(url, { method, headers: { Origin: origin, ...headers } });
}

function withFetch(mock, run) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = originalFetch;
    });
}

test("check endpoint confirms direct MP4 using a small range request", async () => {
  await withFetch(async (_url, options) => {
    assert.equal(options.headers.get("Range"), "bytes=0-31");
    const bytes = new Uint8Array(32);
    bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
    return new Response(bytes, {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": "bytes 0-31/12345",
      },
    });
  }, async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", sourceUrl);
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), env.ALLOWED_ORIGINS);
    assert.deepEqual(await response.json(), {
      ok: true,
      filename: "video.mp4",
      size: 12345,
    });
  });
});

test("file endpoint streams verified MP4 as an attachment", async () => {
  await withFetch(async (_url, options) => {
    assert.equal(options.headers.get("Range"), "bytes=0-4");
    return new Response(new Uint8Array([1, 2, 3, 4, 5]), {
      status: 206,
      headers: {
        "Content-Type": "video/mp4",
        "Content-Range": "bytes 0-4/5",
        "Accept-Ranges": "bytes",
      },
    });
  }, async () => {
    const url = new URL("/api/file", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", sourceUrl);
    url.searchParams.set("download", "1");
    const response = await worker.fetch(request(url.href, { headers: { Range: "bytes=0-4" } }), env);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Type"), "video/mp4");
    assert.match(response.headers.get("Content-Disposition"), /^attachment;/);
    assert.equal(response.headers.get("Content-Range"), "bytes 0-4/5");
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [1, 2, 3, 4, 5]);
  });
});

test("rejects platform pages before making an upstream request", async () => {
  await withFetch(async () => {
    assert.fail("Blocked host must not be fetched");
  }, async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", "https://www.pornhub.com/view_video.php?viewkey=example");
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /platform/i);
  });
});

test("rejects non-allowlisted hosts before fetching", async () => {
  await withFetch(async () => {
    assert.fail("Unlisted host must not be fetched");
  }, async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", "https://other.example.test/video.mp4");
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /belum diizinkan/i);
  });
});

test("rejects an upstream redirect to a host outside the allowlist", async () => {
  await withFetch(async () => new Response(null, {
    status: 302,
    headers: { Location: "https://other.example.test/video.mp4" },
  }), async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", sourceUrl);
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /belum diizinkan/i);
  });
});

test("rejects sources that return HTML instead of video/mp4", async () => {
  await withFetch(async () => new Response("<html></html>", {
    status: 200,
    headers: { "Content-Type": "text/html" },
  }), async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", sourceUrl);
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 415);
    assert.match((await response.json()).error, /MP4/i);
  });
});

test("rejects a video/mp4 content type when the MP4 signature is missing", async () => {
  await withFetch(async () => new Response(new Uint8Array(32), {
    status: 206,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Range": "bytes 0-31/32",
    },
  }), async () => {
    const url = new URL("/api/check", "https://hotmp4-worker.example.test");
    url.searchParams.set("url", sourceUrl);
    const response = await worker.fetch(new Request(url, { headers: { Origin: env.ALLOWED_ORIGINS } }), env);
    assert.equal(response.status, 415);
    assert.match((await response.json()).error, /MP4/i);
  });
});

test("rejects origins not configured for CORS", async () => {
  const response = await worker.fetch(request("/api/check", { origin: "https://other.example.test" }), env);
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Origin/i);
});
