-- Restore the pre-migration analytical schema after an interrupted first attempt.
-- Source observations and legacy tables are retained; only incomplete replacement tables are dropped.
DROP TABLE IF EXISTS `fact_kemiskinan_kabkota`;
DROP TABLE IF EXISTS `fact_eppd_kabkota`;
DROP TABLE IF EXISTS `fact_kfd_kabkota`;
DROP TABLE IF EXISTS `fact_total_idsd_kabkota`;
DROP TABLE IF EXISTS `fact_rpjmd_prov`;
DROP TABLE IF EXISTS `fact_kemiskinan_prov`;
DROP TABLE IF EXISTS `fact_eppd_prov`;
DROP TABLE IF EXISTS `fact_kfd_prov`;
DROP TABLE IF EXISTS `fact_skor_pilar_prov`;
DROP TABLE IF EXISTS `fact_total_idsd_prov`;
DROP TABLE IF EXISTS `dim_waktu`;
DROP TABLE IF EXISTS `dim_pilar_idsd`;
DROP TABLE IF EXISTS `dim_kabkota`;
DROP TABLE IF EXISTS `dim_provinsi`;

RENAME TABLE
 `dim_provinsi_legacy_20261215` TO `dim_provinsi`,
 `dim_kabkota_legacy_20261215` TO `dim_kabkota`,
 `dim_waktu_legacy_20261215` TO `dim_waktu`,
 `dim_pilar_idsd_legacy_20261215` TO `dim_pilar_idsd`,
 `fact_total_idsd_prov_legacy_20261215` TO `fact_total_idsd_prov`,
 `fact_skor_pilar_prov_legacy_20261215` TO `fact_skor_pilar_prov`,
 `fact_kfd_prov_legacy_20261215` TO `fact_kfd_prov`,
 `fact_eppd_prov_legacy_20261215` TO `fact_eppd_prov`,
 `fact_kemiskinan_prov_legacy_20261215` TO `fact_kemiskinan_prov`,
 `fact_rpjmd_prov_legacy_20261215` TO `fact_rpjmd_prov`,
 `fact_total_idsd_kabkota_legacy_20261215` TO `fact_total_idsd_kabkota`,
 `fact_skor_pilar_kabkota_legacy_20261215` TO `fact_skor_pilar_kabkota`,
 `fact_kfd_kabkota_legacy_20261215` TO `fact_kfd_kabkota`,
 `fact_eppd_kabkota_legacy_20261215` TO `fact_eppd_kabkota`,
 `fact_kemiskinan_kabkota_legacy_20261215` TO `fact_kemiskinan_kabkota`;
