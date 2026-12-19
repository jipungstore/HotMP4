# HOTMP4

Website statis berbahasa Indonesia dengan konfirmasi usia 18+, frontend HTML/CSS/JavaScript, dan Cloudflare Worker sebagai backend. HOTMP4 hanya menerima URL HTTPS langsung berakhiran `.mp4`, lalu backend memeriksa `Content-Type` dari sumber sebelum menampilkan preview dan tombol unduh.

HOTMP4 tidak mengekstrak video dari halaman platform, melewati login/DRM/paywall, atau mengubah format video. Pengguna harus memiliki hak untuk mengakses dan mengunduh sumbernya. Hanya host sumber yang secara eksplisit diizinkan pengelola yang dapat digunakan.

## Konfigurasi frontend

Edit `config.js` dan ganti alamat contoh dengan URL Worker yang sudah dideploy:

```js
window.HOTMP4_CONFIG = {
  workerUrl: "https://hotmp4-worker.<subdomain>.workers.dev",
};
```

Jangan menyertakan slash di akhir URL. File frontend dapat diterbitkan melalui GitHub Pages dari branch `main`, folder `/ (root)`. Di repository, aktifkan Pages melalui **Settings → Pages → Build and deployment → Deploy from a branch**.

## Deploy Cloudflare Worker

Di Cloudflare Dashboard, buat Worker baru dan deploy isi `worker/index.js` sebagai modul Worker. Atur dua variabel berikut di **Settings → Variables and Secrets**:

- `ALLOWED_HOSTS`: hostname persis sumber file video yang kamu kelola/percaya, dipisahkan koma. Contoh: `media.example.com,cdn.example.net`.
- `ALLOWED_ORIGINS`: origin website frontend, tanpa slash di akhir. Contoh: `https://jipungstore.github.io,https://jipungstore.xyz`.

Atau gunakan Wrangler CLI dari root proyek setelah masuk ke akun Cloudflare:

```sh
npx wrangler login
npx wrangler deploy
```

Sebelum deploy, isi `ALLOWED_HOSTS` dan `ALLOWED_ORIGINS` di `wrangler.toml`. Nilai kosong memang membuat backend menolak permintaan sampai allowlist dikonfigurasi. Tidak ada API key aplikasi yang diperlukan; konfigurasi allowlist membatasi Worker ke host dan origin yang ditentukan.

Untuk preview lokal, jalankan `npx wrangler dev` dan isi `workerUrl` di `config.js` dengan alamat lokal yang dicetak Wrangler. Pastikan origin lokal tersebut ditambahkan ke `ALLOWED_ORIGINS`.

## Pengujian

Dengan Node.js 18 atau lebih baru:

```sh
npm test
```

Pengujian menggunakan mock upstream, tidak mengunduh file dari platform atau host eksternal.

## Batasan dan error

- Halaman platform (termasuk Pornhub, YouTube, Vimeo, TikTok, Instagram, dan Facebook) ditolak; URL halaman bukan URL MP4 langsung.
- Host yang belum ada di `ALLOWED_HOSTS`, file selain MP4, respons non-video, atau sumber yang menolak akses akan menghasilkan pesan error.
- Preview membutuhkan sumber yang mendukung streaming byte-range. Browser juga dapat membatasi unduhan lintas origin; Worker melakukan streaming dan mengatur `Content-Disposition` untuk tautan yang berhasil diverifikasi.
