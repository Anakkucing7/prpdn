# Review perubahan skema dan alur import

Dokumen acuan yang diberikan menyebut pemisahan provinsi/kabupaten-kota, kode wilayah BPS dan Kemendagri, pemisahan fakta menurut tingkat pemerintahan, serta pilihan persetujuan saat import. Implementasi saat ini memakai satu `Region` dan satu `Observation`; karena itu perubahan tabel fakta membutuhkan migrasi dan perubahan pembaca data secara bersamaan.

## Keputusan yang diterapkan

- `Region` tetap menjadi identitas wilayah kanonis untuk menjaga relasi dan pembacaan aplikasi yang ada.
- `RegionCode` menyimpan pasangan kode dari sistem yang berbeda (`BPS` atau `KEMENDAGRI`) menuju kode wilayah kanonis. Kode disimpan sebagai teks agar nol di depan tidak hilang. Migrasi awal mengisi kode Kemendagri dari master wilayah yang sudah menjadi acuan peta. Kode BPS tidak ditebak dari nama dan harus dimasukkan dari daftar silang yang terverifikasi.
- Setiap batch menyimpan sistem kode sumber yang dipilih. Baris yang tidak mempunyai padanan eksplisit menjadi error; aplikasi tidak mencari pasangan berdasarkan kemiripan nama.
- Import menyediakan mode tinjau atau terima seluruh perubahan. Terima seluruh perubahan hanya mengisi keputusan baris; persetujuan final masih menjadi langkah terpisah. Persetujuan memutakhirkan observasi dengan identitas kanonis yang sama dan menambahkan identitas baru dalam satu transaksi.
- Mode tinjau menyediakan checkbox per baris dan pilih semua di halaman yang sedang dibuka. Error tetap harus diperbaiki atau baris ditolak. Penolakan batch menutup batch tanpa menulis observasi.

## Koreksi pada dokumen acuan

- Kode BPS dan Kemendagri bukan satu kolom kode yang bisa saling menggantikan. Fakta menyimpan kode sumber aslinya, sedangkan `regionCode` menunjuk identitas kanonis; crosswalk menghubungkan keduanya.
- Bagian dokumen yang menyatakan fakta kemiskinan memakai kode Kemendagri bertentangan dengan kebutuhan bahwa sumber kemiskinan memakai kode BPS. Pilihan sistem kode harus ditetapkan per batch/sumber; kode kemiskinan BPS tidak boleh ditulis sebagai kode Kemendagri.
- Kode wilayah sebaiknya bertipe string, bukan integer, agar bentuk sumber seperti nol di depan dan titik pemisah tidak berubah.
- Relasi, indeks unik, nama kolom dan tabel fakta perlu memakai satu konvensi. Nilai periode/tahun harus berupa integer atau tanggal/periode eksplisit, bukan `float`.

## Migrasi fakta yang disarankan untuk tahap berikutnya

Jangan mengganti tabel fakta langsung sebelum kontrak pembacaan disepakati. Target yang konsisten dengan kebutuhan pemisahan ialah dimensi `dim_provinsi` dan `dim_kabkota` yang masing-masing memiliki identitas internal, lalu tabel fakta pasangan per dataset dan tingkat (`fact_<dataset>_prov` dan `fact_<dataset>_kabkota`). Kode BPS/Kemendagri berada di crosswalk, bukan dijadikan foreign key fakta.

Sebelum migrasi fakta dijalankan, perlu ditentukan: dataset mana yang memang punya observasi pada kedua tingkat; kunci unik per dataset (termasuk periode, pilar, indikator, kategori); penanganan observasi tanpa padanan; serta apakah pembacaan lama perlu kompatibilitas selama masa cutover. Migrasi aman dilakukan dengan membuat tabel baru, menyalin dan menghitung ulang jumlah/total per dataset dan tingkat, membandingkan hasil baca, mengalihkan penulis dan pembaca aplikasi, lalu menghentikan tabel lama setelah verifikasi. Jangan hapus atau menimpa tabel lama pada migrasi pertama.

## Status operasional

Migration SQL baru belum diterapkan ke TiDB/Vercel. Alur aplikasi mulai membaca tabel `RegionCode` setelah migrasi dijalankan dan Prisma Client dibuat ulang. Crosswalk BPS belum berisi kode; sediakan daftar kode BPS resmi dan padanannya sebelum mengimpor sumber BPS. Tabel fakta provinsi/kabupaten-kota belum dipisahkan karena pembaca/penulis aplikasi masih memakai `Observation`.
