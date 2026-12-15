-- Run after migration in TiDB to compare actual row counts with the Word data dictionary.
SELECT 'dim_provinsi' AS tabel, COUNT(*) AS baris, 38 AS acuan_word FROM `dim_provinsi`
UNION ALL SELECT 'dim_kabkota', COUNT(*), 514 FROM `dim_kabkota`
UNION ALL SELECT 'dim_pilar_idsd', COUNT(*), 12 FROM `dim_pilar_idsd`
UNION ALL SELECT 'dim_waktu', COUNT(*), 5 FROM `dim_waktu`
UNION ALL SELECT 'fact_total_idsd_prov', COUNT(*), 144 FROM `fact_total_idsd_prov`
UNION ALL SELECT 'fact_skor_pilar_prov', COUNT(*), 1728 FROM `fact_skor_pilar_prov`
UNION ALL SELECT 'fact_kfd_prov', COUNT(*), 140 FROM `fact_kfd_prov`
UNION ALL SELECT 'fact_eppd_prov', COUNT(*), 136 FROM `fact_eppd_prov`
UNION ALL SELECT 'fact_kemiskinan_prov', COUNT(*), 304 FROM `fact_kemiskinan_prov`
UNION ALL SELECT 'fact_rpjmd_prov', COUNT(*), 1909 FROM `fact_rpjmd_prov`
UNION ALL SELECT 'fact_total_idsd_kabkota', COUNT(*), 2056 FROM `fact_total_idsd_kabkota`
UNION ALL SELECT 'fact_kfd_kabkota', COUNT(*), 1273 FROM `fact_kfd_kabkota`
UNION ALL SELECT 'fact_eppd_kabkota', COUNT(*), 1766 FROM `fact_eppd_kabkota`
UNION ALL SELECT 'fact_kemiskinan_kabkota', COUNT(*), 2056 FROM `fact_kemiskinan_kabkota`;

-- Any source rows lacking verified code mappings or required fact values remain in Observation.
SELECT o.`dataset`, COUNT(*) AS observation_rows_without_curated_region
FROM `Observation` o
LEFT JOIN `RegionCode` rc
  ON rc.`code`=o.`sourceCode`
 AND rc.`system`=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(o.`metadata`,'$.codeSystem')),
   CASE o.`dataset` WHEN 'poverty' THEN 'BPS' ELSE 'KEMENDAGRI' END)
 AND rc.`verified`=1
WHERE o.`dataset` IN ('idsd','idsd-pillar','kfd','eppd','poverty','rpjmd')
  AND (rc.`regionCode` IS NULL OR (o.`dataset`='rpjmd' AND (o.`year` IS NULL OR o.`value` IS NULL OR o.`endValue` IS NULL)))
GROUP BY o.`dataset`;
