const ageGate = document.querySelector("#age-gate");
const siteContent = document.querySelector("#site-content");
const ageMessage = document.querySelector("#age-message");
const form = document.querySelector("#download-form");
const input = document.querySelector("#video-url");
const permission = document.querySelector("#permission");
const message = document.querySelector("#form-message");
const submitButton = document.querySelector("#check-button");
const result = document.querySelector("#result");
const preview = document.querySelector("#video-preview");
const downloadLink = document.querySelector("#download-link");

const blockedHosts = [
  "pornhub.com",
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
];
let previewReady = false;

document.querySelector("#age-confirm").addEventListener("click", () => {
  ageGate.hidden = true;
  siteContent.hidden = false;
  input.focus();
});

document.querySelector("#age-decline").addEventListener("click", () => {
  ageMessage.textContent = "Akses ditutup. Halaman ini hanya untuk orang berusia 18 tahun ke atas.";
  document.querySelector("#age-confirm").disabled = true;
  document.querySelector("#age-decline").textContent = "Akses ditutup";
  document.querySelector("#age-decline").disabled = true;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearMessage();
  hideResult();

  if (!permission.checked) {
    showError("Centang konfirmasi izin sebelum memeriksa tautan.");
    permission.focus();
    return;
  }

  let source;
  try {
    source = validateVideoUrl(input.value);
  } catch (error) {
    showError(error.message);
    input.focus();
    return;
  }

  const workerUrl = getWorkerUrl();
  if (!workerUrl) {
    showError("Backend belum dikonfigurasi. Isi workerUrl di config.js dengan URL Cloudflare Worker kamu.");
    return;
  }

  setLoading(true);
  try {
    const checkUrl = new URL("/api/check", workerUrl);
    checkUrl.searchParams.set("url", source.href);
    const response = await fetch(checkUrl, { method: "GET", headers: { Accept: "application/json" } });
    const payload = await readJson(response);
    if (!response.ok) {
      throw new Error(payload.error || `Pemeriksaan gagal (HTTP ${response.status}).`);
    }

    const fileUrl = new URL("/api/file", workerUrl);
    fileUrl.searchParams.set("url", source.href);
    const previewUrl = new URL(fileUrl);
    previewUrl.searchParams.set("inline", "1");
    const downloadUrl = new URL(fileUrl);
    downloadUrl.searchParams.set("download", "1");

    previewReady = false;
    preview.src = previewUrl.href;
    downloadLink.href = downloadUrl.href;
    result.hidden = false;
    submitButton.querySelector("span").textContent = "MEMERIKSA PREVIEW...";

    await waitForPreview();
    previewReady = true;
    showSuccess("File MP4 terverifikasi dari sumber. Preview siap.");
  } catch (error) {
    hideResult();
    showError(getErrorMessage(error));
  } finally {
    setLoading(false);
  }
});

downloadLink.addEventListener("click", (event) => {
  if (!previewReady) {
    event.preventDefault();
    showError("Preview belum siap. Periksa tautan kembali sebelum mengunduh.");
  }
});

function validateVideoUrl(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Masukkan URL lengkap yang valid, termasuk https://.");
  }

  if (url.protocol !== "https:") {
    throw new Error("Gunakan tautan HTTPS langsung ke file MP4.");
  }
  if (url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Tautan dengan kredensial atau port khusus tidak didukung.");
  }
  if (blockedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new Error("URL halaman platform tidak didukung. Gunakan tautan file langsung dari sumber yang mengizinkan unduhan.");
  }
  if (!url.pathname.toLowerCase().endsWith(".mp4")) {
    throw new Error("URL harus menunjuk langsung ke file .mp4, bukan halaman video platform.");
  }
  return url;
}

function getWorkerUrl() {
  const configured = window.HOTMP4_CONFIG?.workerUrl?.trim();
  if (!configured || configured.includes("YOUR_SUBDOMAIN")) return null;
  try {
    const url = new URL(configured);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw new Error("Respons backend tidak valid. Pastikan URL Cloudflare Worker sudah benar.");
  }
}

function waitForPreview() {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error("Preview video terlalu lama dimuat. Periksa izin akses dan dukungan streaming di sumber."));
    }, 20000);

    function cleanup() {
      window.clearTimeout(timeout);
      preview.removeEventListener("loadeddata", onLoaded);
      preview.removeEventListener("error", onError);
    }

    function onLoaded() {
      cleanup();
      resolve();
    }

    function onError() {
      cleanup();
      reject(new Error("File valid, tetapi preview gagal dimuat. Sumber harus mengizinkan permintaan video dan byte-range."));
    }

    preview.addEventListener("loadeddata", onLoaded, { once: true });
    preview.addEventListener("error", onError, { once: true });
    if (preview.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) onLoaded();
  });
}

function setLoading(loading) {
  submitButton.disabled = loading;
  input.disabled = loading;
  permission.disabled = loading;
  submitButton.querySelector("span").textContent = loading ? "MEMERIKSA..." : "DOWNLOAD";
}

function hideResult() {
  result.hidden = true;
  previewReady = false;
  preview.pause();
  preview.removeAttribute("src");
  preview.load();
  downloadLink.removeAttribute("href");
}

function clearMessage() {
  message.textContent = "Hanya URL file MP4 langsung dari host yang diizinkan.";
  message.className = "form-message";
}

function showError(text) {
  message.textContent = text;
  message.className = "form-message error";
}

function showSuccess(text) {
  message.textContent = text;
  message.className = "form-message success";
}

function getErrorMessage(error) {
  if (error instanceof TypeError) {
    return "Backend tidak dapat dihubungi. Periksa URL Worker, CORS, dan koneksi internet.";
  }
  return error.message || "Terjadi kesalahan saat memeriksa tautan.";
}
