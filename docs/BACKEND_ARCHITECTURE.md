# Arsitektur backend PRPDN

## Jalur produksi

```text
Next.js UI dan route handlers → Prisma ORM → TiDB Cloud (MySQL protocol)
```

Next.js menjalankan UI sekaligus backend/API di Vercel. Route handlers menjadi batas otorisasi, validasi, audit, dan transaksi. Kredensial database hanya tersedia di lingkungan server.

## Data analitik

- `Region` mempertahankan identitas spasial dan referensi peta aplikasi. `RegionCode` memetakan sistem kode BPS atau Kemendagri ke kode kanonis.
- `dim_provinsi`, `dim_kabkota`, `dim_waktu`, dan `dim_pilar_idsd` menjadi dimensi untuk model fakta terpisah.
- KFD, EPPD, dan kemiskinan memiliki tabel fakta provinsi dan kabupaten/kota; IDSD juga memisahkan skor total dan skor pilar per level; RPJMD mengikuti cakupan provinsi pada kamus data.
- `Observation` tetap menjadi ledger provenance/kompatibilitas. Data lama disalin secara aditif ke tabel fakta, import baru menulis ledger dan satu partisi fakta dalam transaksi, sedangkan halaman analitik, perbandingan, dan ekspor membaca fakta.
- Baris tanpa pemetaan kode yang terverifikasi tidak dipadankan berdasarkan nama dan tidak dipindahkan ke tabel fakta saat migrasi. Baris tetap tersedia di ledger untuk koreksi atau tinjauan.

## Import administratif

Format import reguler ialah XLSX/XLS/CSV. Server mem-parsing file, memetakan kolom, memeriksa master kode wilayah/tahun/indikator, menyimpan staging, lalu meminta keputusan tinjau sebelum commit. Mode terima semua hanya mengisi keputusan baris dan tetap membutuhkan aksi commit. Penulisan baris diterima berlangsung transaksional dan menyimpan sumber, nilai mentah, temuan, pembuat, dan catatan tinjauan.

Kode BPS dan Kemendagri dipilih per batch. Sistem kode tidak ditebak dari format atau nama. Sumber BPS harus mempunyai padanan pada `RegionCode`.

## Jalur SQL

Import SQL hanya tersedia untuk Super Admin. Konten SQL diurai sebagai data terstruktur, bukan dieksekusi sebagai perintah DDL/DML bebas. Perubahan skema tetap melalui file migrasi Prisma yang ditinjau dan diterapkan oleh pipeline deployment.

## Migrasi dan deployment

Migrasi Prisma bersifat berurutan di `prisma/migrations`. Build Vercel Production menjalankan `prisma migrate deploy` sebelum build aplikasi. Migrasi skema menambah tabel dan memindahkan data tanpa menghapus ledger lama.

## Modul yang masih memakai state demo

Sebagian antarmuka administrasi sistem memakai fixture/state lokal untuk demo dan belum memiliki efek lintas halaman. Catatan status tiap modul serta batasannya harus diperbarui ketika API persisten untuk modul itu selesai dibuat.
