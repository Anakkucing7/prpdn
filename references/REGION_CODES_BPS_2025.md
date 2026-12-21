# Referensi kode wilayah BPS–Kemendagri 2025

`region-codes-bps-2025.csv` is a 552-row extract of the province and regency/city bridge table: 38 provinces and 514 regencies/cities. The source repository states that its bridge combines BPS Semester I 2025 and Kemendagri 2025 data and references the BPS SIG bridging portal.

Source: [SalzBytes/wilayah_indonesia](https://github.com/SalzBytes/wilayah_indonesia), table `m_provinsi` and `m_kabupaten` in `db_wilayah_bps.sql.zip`. The source archive is not included; only the rows needed by this project are retained. See [the included MIT license](LICENSE.region-codes-bps-2025.txt).

## Pemeriksaan acuan

Saat validasi, kode administrasi, nama, jenis wilayah dan provinsi induk juga harus cocok dengan salinan BIG edisi Juni 2026. Skrip audit memeriksa kode, nama, dan induk 514 kabupaten/kota terhadap layanan BIG. Tahun edisi BIG tidak mengubah periode tabel relasi yang diterbitkan BPS.

Untuk impor dengan kode lama, `src/data/region-kemendagri-history.json` menyimpan 26 padanan kabupaten/kota dari [Papua](https://sig.bps.go.id/api/v1/kode-relasi/regencies/94?periode_bps=2020_1&periode_pum=2020) dan [Papua Barat](https://sig.bps.go.id/api/v1/kode-relasi/regencies/91?periode_bps=2020_1&periode_pum=2020) dalam edisi 2020. Setiap nama dan jenis wilayah dicocokkan ke satu wilayah di acuan 2025. Kode lama hanya digunakan untuk saran dengan persetujuan admin. Kode tidak ditambahkan sebagai wilayah baru karena angka yang sama bisa dipakai di sistem BPS untuk wilayah berbeda.

Per 21 Desember 2026, [daftar periode relasi](https://sig.bps.go.id/api/v1/kode-relasi/period-mapping) menyediakan padanan terbaru BPS Semester I 2025 dengan Kemendagri 2025. Edisi peta kabupaten/kota [BIG](https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_KABKOTA_AR/MapServer) yang diperiksa adalah Juni 2026. Skrip berikut juga mendeteksi jika periode padanan atau edisi peta berubah.

Seluruh 552 kode BPS juga terdapat pada lampiran [Keputusan Kepala BPS No. 135 Tahun 2026](https://jdih.bps.go.id/public/dokumen-hukum/eyJpdiI6IjZSa2M4NTBMb0pjVklncytvZlFmM3c9PSIsInZhbHVlIjoiVUhMNWRxSnFKWDN3V0RwNzJMQ0lRZz09IiwibWFjIjoiNjlkOWM3ZGYxZDlkNGMxNWZiY2JhODI1Njk0ZDM3Y2EzMWUyMTNlZGIyM2NlMTljZjA4NjQ4MTBiNWNhYTI3MCIsInRhZyI6IiJ9) mengenai wilayah kerja statistik Semester II 2025. Sepuluh variasi nama (termasuk dua perbedaan tanda hubung) pada judul kelompok wilayah disimpan di `src/data/region-reference-release.json` beserta identitas dokumen. Nama dicocokkan hanya pada kode BPS yang bersangkutan. Contohnya, Jakarta Selatan berkode BPS 3171 dan Kemendagri 3174.

Jalankan `node scripts/verify-region-reference.mjs` untuk membandingkan seluruh CSV dengan [Kode Relasi Wilayah BPS](https://sig.bps.go.id/kode-relasi). Skrip hanya membaca daftar provinsi dan daftar kabupaten/kota tiap provinsi untuk BPS Semester I 2025 dan Kemendagri 2025. Skrip tidak mengirim data impor ke BPS.

Hasil pemeriksaan 21 Desember 2026 mencakup 38 provinsi dan 514 kabupaten/kota. Semua pasangan kode dan nama cocok. Untuk 23 kode bertitik yang dikirim layanan tanpa angka nol terakhir, skrip melengkapi kembali dua digit setelah titik dan mencocokkan kedua nama serta kedua kode. Aturan ini khusus untuk respons layanan BPS. Jangan mengubah kode dalam berkas pengguna berdasarkan dugaan yang sama.

Pengujian `node --import tsx --test src/lib/region-corrections.test.ts` juga membandingkan master dengan salinan peta BIG lokal. Saat validasi, aplikasi membaca CSV lokal dan memeriksa data wilayah, kedua kode terverifikasi, nama, jenis, status aktif, dan provinsi induk di database. Wilayah di luar acuan bisa dicatat di peta, tetapi memerlukan pembaruan acuan sebelum dipakai dalam impor indikator.

CSV ini digunakan untuk migrasi awal `202612090003_star_schema`. Saat acuan resmi berubah, simpan versi baru beserta periodenya, sesuaikan pemeriksaan, lalu gunakan migrasi baru untuk memperbarui padanan yang sudah diperiksa. Pertahankan kode dalam bentuk teks dan jangan menimpa migrasi yang telah diterapkan.
