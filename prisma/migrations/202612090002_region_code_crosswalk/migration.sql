CREATE TABLE `RegionCode` (
  `id` VARCHAR(191) NOT NULL,
  `system` VARCHAR(20) NOT NULL,
  `code` VARCHAR(20) NOT NULL,
  `regionCode` VARCHAR(10) NOT NULL,
  `source` VARCHAR(191) NOT NULL,
  `verified` BOOLEAN NOT NULL DEFAULT false,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `RegionCode_system_code_key` (`system`, `code`),
  INDEX `RegionCode_regionCode_idx` (`regionCode`),
  PRIMARY KEY (`id`),
  CONSTRAINT `RegionCode_regionCode_fkey` FOREIGN KEY (`regionCode`) REFERENCES `Region` (`code`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `RegionCode` (`id`, `system`, `code`, `regionCode`, `source`, `verified`)
SELECT CONCAT('kemendagri:', `code`), 'KEMENDAGRI', `code`, `code`, 'Master wilayah PRPDN (kode internal Kemendagri)', true
FROM `Region`;

ALTER TABLE `ImportBatch`
  ADD COLUMN `codeSystem` VARCHAR(20) NOT NULL DEFAULT 'KEMENDAGRI';
