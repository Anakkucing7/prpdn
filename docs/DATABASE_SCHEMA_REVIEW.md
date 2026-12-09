# Review implementasi skema DKPDT

Dokumen ini mencatat penerapan dan keputusan teknis terhadap `skema_database_dan_kamus_data_291026.docx` serta catatan tim kurasi. Perubahan database memakai migrasi aditif; tabel `Observation` dipertahankan sebagai ledger provenance dan kompatibilitas selama transisi.

## Struktur yang diimplementasikan

- Dimensi wilayah dipisah menjadi `dim_provinsi` (38 baris) dan `dim_kabkota` (514 baris). Keduanya menyimpan kode serta nama BPS dan Kemendagri di kolom terpisah. Kode diperlakukan sebagai teks agar nol awal dan kode Kemendagri bertitik tidak berubah.
- Crosswalk BPS ke Kemendagri disimpan di `RegionCode`; migration mengisi 552 padanan dari referensi BPS SIG bridging untuk BPS Semester I 2025 dan Kemendagri 2025. Semua 38 provinsi dan 514 kabupaten/kota tersedia. Sumber unduhan, checksum file, dan lisensi MIT tercatat di `references/`.
- Dimensi waktu memakai tahun kalender sebagai PK, bukan `id_waktu` buatan yang berisi tahun yang sama. Tahun yang ada pada data dan rentang 2020–2030 dimuat agar target RPJMD tidak gagal karena master lama hanya berisi 2021–2025.
- Dimensi pilar IDSD menyimpan kode pilar, nama, kode komponen, dan nama komponen.
- Fakta terpisah menurut level: enam tabel provinsi (`fact_total_idsd_prov`, `fact_skor_pilar_prov`, `fact_kfd_prov`, `fact_eppd_prov`, `fact_kemiskinan_prov`, `fact_rpjmd_prov`) dan lima tabel kabupaten/kota (`fact_total_idsd_kabkota`, `fact_skor_pilar_kabkota`, `fact_kfd_kabkota`, `fact_eppd_kabkota`, `fact_kemiskinan_kabkota`). Tabel skor pilar kabupaten/kota ditambahkan karena aplikasi dan kebutuhan kurasi meminta pemisahan semua nilai indikator menurut level, meskipun daftar ERD di dokumen hanya mencantumkan skor pilar provinsi.
- Migrasi membuat dimensi/fakta, mengisi dimensi dari crosswalk dan master yang tersimpan, lalu menyalin record yang punya kode wilayah kanonis ke fakta sesuai dataset dan level. Record lama yang tidak mempunyai padanan tetap utuh di ledger agar tidak hilang.
- Import kini menulis secara transaksional ke ledger dan satu tabel fakta yang sesuai. Dataset KFD, EPPD, dan kemiskinan bisa diimpor pada kedua level; RPJMD tetap provinsi sesuai kamus data. Kode sumber BPS/Kemendagri selalu dipetakan lewat crosswalk eksplisit.
- Halaman analitik, perbandingan, ekspor, serta pemeriksaan identitas import membaca tabel fakta. `Observation` tetap menjadi ledger provenance/audit dan dipakai untuk mengecek identitas baris lama yang belum memiliki padanan wilayah.

## Koreksi / keputusan terhadap dokumen acuan

- Kolom kode BPS/Kemendagri dan foreign key fakta tidak dicampur. Fakta memakai kunci kode Kemendagri kanonis sebagai FK; kode sumber asli dan sistem kodenya disimpan terpisah di ledger, sementara crosswalk menangani pemadanan.
- Kode disimpan sebagai `VARCHAR`, bukan `INT`, sebab pemisah dan nol awal adalah bagian dari representasi kode.
- Tahun disimpan sebagai integer dan `dim_waktu.year` menjadi kunci dimensi. `id_waktu` tidak dibuat sebagai ID baru yang duplikat dengan kolom `tahun`.
- ID skor provinsi di DDL sumber memiliki salah ketik ganda (`id__provinsi`); nama relasi dinormalkan menjadi `provinceCode`.
- RPJMD berisi data 2020–2030, sehingga rentang waktu harus mengikuti data target, bukan hanya contoh lima tahun pada dimensi waktu.
- Desain fakta menyimpan data sumber, temuan, dan metadata impor untuk provenance; kolom nama pada sumber tetap tidak menjadi kunci relasi.

## Batas migrasi

- Migrasi tidak menghapus tabel atau baris lama. Hanya baris dengan relasi wilayah kanonis yang dipindahkan ke fakta; data yang belum terpadan tetap tersedia pada ledger untuk ditinjau.
- Kode dan nama wilayah berasal dari referensi lintas BPS–Kemendagri periode 2025. Jika BPS/Kemendagri menerbitkan perubahan baru, daftar silang harus diperbarui sebagai perubahan data yang diaudit.
- Nilai `no`/`no_urut` dari spreadsheet tidak dijadikan kunci fakta karena nomor urut sumber tidak stabil. Identitas record impor dan provenance disimpan terpisah.
- Pada dokumen, `fact_skor_pilar_kabkota` tidak disebut, sedangkan dataset IDSD aplikasi memiliki skor pilar tingkat kabupaten/kota. Tabel tambahan mempertahankan data tersebut dan menghindari fakta multi-level.
