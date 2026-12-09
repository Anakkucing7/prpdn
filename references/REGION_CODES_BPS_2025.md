# Referensi kode wilayah BPS–Kemendagri 2025

`region-codes-bps-2025.csv` is a 552-row extract of the province and regency/city bridge table: 38 provinces and 514 regencies/cities. The source repository states that its bridge combines BPS Semester I 2025 and Kemendagri 2025 data and references the BPS SIG bridging portal.

Source: [SalzBytes/wilayah_indonesia](https://github.com/SalzBytes/wilayah_indonesia), table `m_provinsi` and `m_kabupaten` in `db_wilayah_bps.sql.zip`. The source archive is not included; only the rows needed by this project are retained. See [the included MIT license](LICENSE.region-codes-bps-2025.txt).

The CSV is the auditable input for the initial crosswalk and dimension seed in migration `202612090003_star_schema`. Update this file, its source date, and the migration when authoritative code mappings change. Codes remain strings.
