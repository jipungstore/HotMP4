const form = document.querySelector("#download-form");
const input = document.querySelector("#video-url");
const message = document.querySelector("#form-message");
const supportedVideo = /\.(mp4|webm|mov|m4v)$/i;

form.addEventListener("submit", (event) => {
  event.preventDefault();
  message.classList.remove("error");

  let url;
  try {
    url = new URL(input.value.trim());
  } catch {
    showError("Masukkan URL lengkap yang valid, termasuk https://.");
    input.focus();
    return;
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    showError("Tautan harus menggunakan protokol http atau https.");
    input.focus();
    return;
  }

  if (url.hostname === "pornhub.com" || url.hostname.endsWith(".pornhub.com")) {
    showError("Situs ini hanya mendukung tautan file video langsung, bukan unduhan dari platform video.");
    input.focus();
    return;
  }

  if (!supportedVideo.test(url.pathname)) {
    showError("Tautan harus mengarah langsung ke file .mp4, .webm, .mov, atau .m4v.");
    input.focus();
    return;
  }

  const downloadLink = document.createElement("a");
  downloadLink.href = url.href;
  downloadLink.download = url.pathname.split("/").pop() || "video";
  downloadLink.rel = "noopener";
  document.body.append(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  message.textContent = "Tautan file dibuka. Penyimpanan langsung bergantung pada izin browser dan server sumber.";
});

function showError(text) {
  message.textContent = text;
  message.classList.add("error");
}
