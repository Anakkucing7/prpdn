-- Curated DKPDT schema aligned to the Word data dictionary.
-- Existing analytical tables are renamed for rollback/audit; Observation remains authoritative.
RENAME TABLE
 `dim_provinsi` TO `dim_provinsi_legacy_20261215`,
 `dim_kabkota` TO `dim_kabkota_legacy_20261215`,
 `dim_waktu` TO `dim_waktu_legacy_20261215`,
 `dim_pilar_idsd` TO `dim_pilar_idsd_legacy_20261215`,
 `fact_total_idsd_prov` TO `fact_total_idsd_prov_legacy_20261215`,
 `fact_skor_pilar_prov` TO `fact_skor_pilar_prov_legacy_20261215`,
 `fact_kfd_prov` TO `fact_kfd_prov_legacy_20261215`,
 `fact_eppd_prov` TO `fact_eppd_prov_legacy_20261215`,
 `fact_kemiskinan_prov` TO `fact_kemiskinan_prov_legacy_20261215`,
 `fact_rpjmd_prov` TO `fact_rpjmd_prov_legacy_20261215`,
 `fact_total_idsd_kabkota` TO `fact_total_idsd_kabkota_legacy_20261215`,
 `fact_skor_pilar_kabkota` TO `fact_skor_pilar_kabkota_legacy_20261215`,
 `fact_kfd_kabkota` TO `fact_kfd_kabkota_legacy_20261215`,
 `fact_eppd_kabkota` TO `fact_eppd_kabkota_legacy_20261215`,
 `fact_kemiskinan_kabkota` TO `fact_kemiskinan_kabkota_legacy_20261215`;

CREATE TABLE `dim_provinsi` (
 `kode_bps` INT NOT NULL,
 `nama_bps` VARCHAR(100) NOT NULL,
 `kode_dagri` INT NOT NULL,
 `nama_dagri` VARCHAR(100) NOT NULL,
 `nama_region` VARCHAR(50) NOT NULL,
 `level_wilayah` VARCHAR(10) NOT NULL DEFAULT 'PROV',
 `is_active` INT NOT NULL DEFAULT 1,
 UNIQUE KEY `dim_provinsi_kode_bps_key` (`kode_bps`),
 PRIMARY KEY (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `dim_kabkota` (
 `kode_bps` INT NOT NULL,
 `nama_bps` VARCHAR(100) NOT NULL,
 `kode_dagri` INT NOT NULL,
 `kode_dagri_titik` VARCHAR(10) NOT NULL,
 `nama_dagri` VARCHAR(100) NOT NULL,
 `tipe` INT NOT NULL,
 `nama_region` VARCHAR(50) NOT NULL,
 `level_wilayah` VARCHAR(10) NOT NULL,
 `is_active` INT NOT NULL DEFAULT 1,
 UNIQUE KEY `dim_kabkota_kode_bps_key` (`kode_bps`),
 PRIMARY KEY (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `dim_pilar_idsd` (
 `id_pilar` INT NOT NULL,
 `kode_pilar` VARCHAR(5) NOT NULL,
 `nama_pilar` VARCHAR(100) NOT NULL,
 `kode_komponen` VARCHAR(5) NOT NULL,
 `nama_komponen` VARCHAR(100) NOT NULL,
 PRIMARY KEY (`id_pilar`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `dim_waktu` (
 `id_waktu` INT NOT NULL,
 `tahun` INT NOT NULL,
 `tahun_ke_rpjmd` INT NOT NULL,
 PRIMARY KEY (`id_waktu`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `fact_total_idsd_prov` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_provinsi` INT NOT NULL,
 `nama_provinsi` VARCHAR(100) NOT NULL, `skor_idsd_total` FLOAT NULL,
 `level_wilayah` VARCHAR(10) NOT NULL DEFAULT 'PROV',
 PRIMARY KEY (`id_waktu`,`id_provinsi`),
 CONSTRAINT `cur_fact_total_prov_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_total_prov_region_fk` FOREIGN KEY (`id_provinsi`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_skor_pilar_prov` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_pilar` INT NOT NULL, `id_provinsi` INT NOT NULL,
 `nama_provinsi` VARCHAR(100) NOT NULL, `skor_pilar` FLOAT NOT NULL,
 PRIMARY KEY (`id_waktu`,`id_provinsi`,`id_pilar`),
 CONSTRAINT `cur_fact_pilar_prov_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_pilar_prov_pillar_fk` FOREIGN KEY (`id_pilar`) REFERENCES `dim_pilar_idsd` (`id_pilar`),
 CONSTRAINT `cur_fact_pilar_prov_region_fk` FOREIGN KEY (`id_provinsi`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_kfd_prov` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_provinsi` INT NOT NULL,
 `nama_provinsi_kfd` VARCHAR(100) NOT NULL, `rasio_kfd` FLOAT NULL, `kategori_kfd` VARCHAR(50) NULL,
 PRIMARY KEY (`id_waktu`,`id_provinsi`),
 CONSTRAINT `cur_fact_kfd_prov_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_kfd_prov_region_fk` FOREIGN KEY (`id_provinsi`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_eppd_prov` (
 `id_eppd` INT NOT NULL, `id_waktu` INT NOT NULL, `id_provinsi_eppd` INT NOT NULL,
 `nama_provinsi_eppd` VARCHAR(100) NOT NULL, `skor_eppd` FLOAT NULL, `status_eppd` VARCHAR(50) NULL,
 PRIMARY KEY (`id_waktu`,`id_provinsi_eppd`),
 CONSTRAINT `cur_fact_eppd_prov_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_eppd_prov_region_fk` FOREIGN KEY (`id_provinsi_eppd`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_kemiskinan_prov` (
 `no_urut` INT NOT NULL, `id_waktu` INT NOT NULL, `id_provinsi_kemiskinan` INT NOT NULL,
 `nama_provinsi_kemiskinan` VARCHAR(100) NOT NULL, `bulan` VARCHAR(20) NOT NULL,
 `persentase_penduduk_miskin` FLOAT NULL, `jumlah_penduduk_miskin` FLOAT NULL, `garis_kemiskinan` FLOAT NULL,
 PRIMARY KEY (`id_waktu`,`id_provinsi_kemiskinan`,`bulan`),
 CONSTRAINT `cur_fact_poverty_prov_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_poverty_prov_region_fk` FOREIGN KEY (`id_provinsi_kemiskinan`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_rpjmd_prov` (
 `no_urut` FLOAT NULL, `id_provinsi` INT NOT NULL, `nama_provinsi` VARCHAR(100) NOT NULL,
 `indikator_rpjmd` VARCHAR(50) NOT NULL, `tahun_kinerja` FLOAT NOT NULL,
 `nilai_awal` VARCHAR(50) NOT NULL, `nilai_akhir` VARCHAR(50) NOT NULL,
 `tipe` VARCHAR(20) NOT NULL, `satuan` VARCHAR(50) NULL,
 PRIMARY KEY (`id_provinsi`,`indikator_rpjmd`,`tahun_kinerja`,`tipe`),
 CONSTRAINT `cur_fact_rpjmd_prov_region_fk` FOREIGN KEY (`id_provinsi`) REFERENCES `dim_provinsi` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `fact_total_idsd_kabkota` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_kabkota` INT NOT NULL,
 `nama_kabkota` VARCHAR(100) NOT NULL, `skor_idsd_total` FLOAT NULL,
 PRIMARY KEY (`id_waktu`,`id_kabkota`),
 CONSTRAINT `cur_fact_total_kab_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_total_kab_region_fk` FOREIGN KEY (`id_kabkota`) REFERENCES `dim_kabkota` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_kfd_kabkota` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_kabkota_kfd` INT NOT NULL,
 `nama_kabkota_kfd` VARCHAR(100) NOT NULL, `rasio_kfd` FLOAT NULL, `kategori_kfd` VARCHAR(50) NULL,
 PRIMARY KEY (`id_waktu`,`id_kabkota_kfd`),
 CONSTRAINT `cur_fact_kfd_kab_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_kfd_kab_region_fk` FOREIGN KEY (`id_kabkota_kfd`) REFERENCES `dim_kabkota` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_eppd_kabkota` (
 `no` INT NOT NULL, `id_waktu` INT NOT NULL, `id_provinsi_eppd` INT NOT NULL,
 `id_kabkota_eppd` INT NOT NULL, `nama_kabkota_eppd` VARCHAR(100) NOT NULL,
 `skor_eppd` FLOAT NULL, `status_eppd` VARCHAR(50) NULL,
 PRIMARY KEY (`id_waktu`,`id_kabkota_eppd`),
 CONSTRAINT `cur_fact_eppd_kab_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_eppd_kab_prov_fk` FOREIGN KEY (`id_provinsi_eppd`) REFERENCES `dim_provinsi` (`kode_dagri`),
 CONSTRAINT `cur_fact_eppd_kab_region_fk` FOREIGN KEY (`id_kabkota_eppd`) REFERENCES `dim_kabkota` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `fact_kemiskinan_kabkota` (
 `no_urut` INT NOT NULL, `id_waktu` INT NOT NULL, `id_kabkota` INT NOT NULL,
 `nama_kabkota` VARCHAR(100) NOT NULL, `bulan` VARCHAR(20) NOT NULL,
 `persentase_penduduk_miskin` FLOAT NOT NULL, `jumlah_penduduk_miskin` FLOAT NOT NULL, `garis_kemiskinan` INT NOT NULL,
 PRIMARY KEY (`id_waktu`,`id_kabkota`,`bulan`),
 CONSTRAINT `cur_fact_poverty_kab_time_fk` FOREIGN KEY (`id_waktu`) REFERENCES `dim_waktu` (`id_waktu`),
 CONSTRAINT `cur_fact_poverty_kab_region_fk` FOREIGN KEY (`id_kabkota`) REFERENCES `dim_kabkota` (`kode_dagri`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Dimensions are rebuilt from the old official crosswalk and curated master data.
INSERT INTO `dim_provinsi` (`kode_bps`,`nama_bps`,`kode_dagri`,`nama_dagri`,`nama_region`,`level_wilayah`,`is_active`)
 SELECT CAST(`codeBps` AS UNSIGNED),LEFT(COALESCE(`nameBps`,`nameDagri`),100),CAST(`codeDagri` AS UNSIGNED),LEFT(`nameDagri`,100),COALESCE(`regionName`,'LAINNYA'),'PROV',IF(`active`,1,0) FROM `dim_provinsi_legacy_20261215` WHERE `codeBps` REGEXP '^[0-9]+$' AND `codeDagri` REGEXP '^[0-9]+$';
INSERT INTO `dim_kabkota` (`kode_bps`,`nama_bps`,`kode_dagri`,`kode_dagri_titik`,`nama_dagri`,`tipe`,`nama_region`,`level_wilayah`,`is_active`)
 SELECT CAST(`codeBps` AS UNSIGNED),LEFT(COALESCE(`nameBps`,`nameDagri`),100),CAST(`codeDagri` AS UNSIGNED),COALESCE(`codeDagriDotted`,CONCAT(LEFT(`codeDagri`,2),'.',RIGHT(`codeDagri`,2))),LEFT(`nameDagri`,100),IF(`type`='KOTA',2,1),COALESCE(`regionName`,'LAINNYA'),IF(`type`='KOTA','KOTA','KAB'),IF(`active`,1,0) FROM `dim_kabkota_legacy_20261215` WHERE `codeBps` REGEXP '^[0-9]+$' AND `codeDagri` REGEXP '^[0-9]+$';
INSERT INTO `dim_pilar_idsd` (`id_pilar`,`kode_pilar`,`nama_pilar`,`kode_komponen`,`nama_komponen`)
 SELECT `id`,LPAD(`id`,2,'0'),LEFT(`name`,100),CASE `componentCode` WHEN '' THEN 'K4' ELSE LEFT(`componentCode`,5) END,LEFT(`componentName`,100) FROM `dim_pilar_idsd_legacy_20261215`;
INSERT INTO `dim_waktu` (`id_waktu`,`tahun`,`tahun_ke_rpjmd`)
 SELECT `id`,`year`,`sequence` FROM `Year` WHERE `sequence` IS NOT NULL;

-- Empty RPJMD type represents a NULL source type because MySQL/TiDB primary-key columns cannot be NULL.
-- Build the ten curated facts from the durable source ledger. Duplicate composite identities
-- are collapsed deterministically to the latest updated observation; ledger rows are retained.
INSERT INTO `fact_total_idsd_prov` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value`,'PROV' FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='idsd' AND r.`level`='PROV' AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`nama_provinsi`=VALUES(`nama_provinsi`),`skor_idsd_total`=VALUES(`skor_idsd_total`);
INSERT INTO `fact_skor_pilar_prov` SELECT COALESCE(o.`sourceRow`,0),o.`year`,o.`pillarId`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value` FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='idsd-pillar' AND r.`level`='PROV' AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND o.`pillarId` IS NOT NULL AND o.`value` IS NOT NULL AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`nama_provinsi`=VALUES(`nama_provinsi`),`skor_pilar`=VALUES(`skor_pilar`);
INSERT INTO `fact_kfd_prov` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value`,LEFT(o.`category`,50) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='kfd' AND r.`level`='PROV' AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`nama_provinsi_kfd`=VALUES(`nama_provinsi_kfd`),`rasio_kfd`=VALUES(`rasio_kfd`),`kategori_kfd`=VALUES(`kategori_kfd`);
INSERT INTO `fact_eppd_prov` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value`,LEFT(o.`category`,50) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='eppd' AND r.`level`='PROV' AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `id_eppd`=VALUES(`id_eppd`),`nama_provinsi_eppd`=VALUES(`nama_provinsi_eppd`),`skor_eppd`=VALUES(`skor_eppd`),`status_eppd`=VALUES(`status_eppd`);
INSERT INTO `fact_kemiskinan_prov` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),LEFT(o.`period`,20),o.`value`,CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.jumlah_penduduk_miskin')) REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.jumlah_penduduk_miskin')) AS DECIMAL(20,4)) ELSE NULL END,CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.garis_kemiskinan')) REGEXP '^-?[0-9]+([.][0-9]+)?$' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.garis_kemiskinan')) AS DECIMAL(20,2)) ELSE NULL END FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'BPS') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='poverty' AND r.`level`='PROV' AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND o.`period` IS NOT NULL AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no_urut`=VALUES(`no_urut`),`nama_provinsi_kemiskinan`=VALUES(`nama_provinsi_kemiskinan`),`persentase_penduduk_miskin`=VALUES(`persentase_penduduk_miskin`),`jumlah_penduduk_miskin`=VALUES(`jumlah_penduduk_miskin`),`garis_kemiskinan`=VALUES(`garis_kemiskinan`);
INSERT INTO `fact_rpjmd_prov` SELECT COALESCE(o.`sourceRow`,0),CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),LEFT(o.`indicator`,50),o.`year`,LEFT(CAST(o.`value` AS CHAR),50),LEFT(CAST(o.`endValue` AS CHAR),50),LEFT(COALESCE(o.`category`,''),20),LEFT(o.`unit`,50) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='rpjmd' AND r.`level`='PROV' AND rc.`regionCode` REGEXP '^[0-9]+$' AND o.`indicator` IS NOT NULL AND o.`year` IS NOT NULL AND o.`value` IS NOT NULL AND o.`endValue` IS NOT NULL ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no_urut`=VALUES(`no_urut`),`nama_provinsi`=VALUES(`nama_provinsi`),`nilai_awal`=VALUES(`nilai_awal`),`nilai_akhir`=VALUES(`nilai_akhir`),`satuan`=VALUES(`satuan`);
INSERT INTO `fact_total_idsd_kabkota` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value` FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'BPS') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='idsd' AND r.`level` IN ('KAB','KOTA') AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`nama_kabkota`=VALUES(`nama_kabkota`),`skor_idsd_total`=VALUES(`skor_idsd_total`);
INSERT INTO `fact_kfd_kabkota` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value`,LEFT(o.`category`,50) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='kfd' AND r.`level` IN ('KAB','KOTA') AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`nama_kabkota_kfd`=VALUES(`nama_kabkota_kfd`),`rasio_kfd`=VALUES(`rasio_kfd`),`kategori_kfd`=VALUES(`kategori_kfd`);
INSERT INTO `fact_eppd_kabkota` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(r.`provinceCode` AS UNSIGNED),CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),o.`value`,LEFT(o.`category`,50) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'KEMENDAGRI') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='eppd' AND r.`level` IN ('KAB','KOTA') AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND r.`provinceCode` REGEXP '^[0-9]+$' AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no`=VALUES(`no`),`id_provinsi_eppd`=VALUES(`id_provinsi_eppd`),`nama_kabkota_eppd`=VALUES(`nama_kabkota_eppd`),`skor_eppd`=VALUES(`skor_eppd`),`status_eppd`=VALUES(`status_eppd`);
INSERT INTO `fact_kemiskinan_kabkota` SELECT COALESCE(o.`sourceRow`,0),o.`year`,CAST(rc.`regionCode` AS UNSIGNED),LEFT(o.`sourceName`,100),LEFT(o.`period`,20),o.`value`,CAST(JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.jumlah_penduduk_miskin')) AS DECIMAL(20,4)),CAST(JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.garis_kemiskinan')) AS UNSIGNED) FROM `Observation` o JOIN `RegionCode` rc ON rc.`code`=o.`sourceCode` AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),'BPS') AND rc.`verified`=1 JOIN `Region` r ON r.`code`=rc.`regionCode` WHERE o.`dataset`='poverty' AND r.`level` IN ('KAB','KOTA') AND o.`year` IN (SELECT `id_waktu` FROM `dim_waktu`) AND o.`period` IS NOT NULL AND o.`value` IS NOT NULL AND JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.jumlah_penduduk_miskin')) REGEXP '^[0-9]+([.][0-9]+)?$' AND JSON_UNQUOTE(JSON_EXTRACT(o.`raw`,'$.garis_kemiskinan')) REGEXP '^[0-9]+$' AND rc.`regionCode` REGEXP '^[0-9]+$' ORDER BY o.`updatedAt` ASC, o.`id` ASC ON DUPLICATE KEY UPDATE `no_urut`=VALUES(`no_urut`),`nama_kabkota`=VALUES(`nama_kabkota`),`persentase_penduduk_miskin`=VALUES(`persentase_penduduk_miskin`),`jumlah_penduduk_miskin`=VALUES(`jumlah_penduduk_miskin`),`garis_kemiskinan`=VALUES(`garis_kemiskinan`);
