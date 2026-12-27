-- Missing tables only. No existing records are changed.
CREATE TABLE IF NOT EXISTS `employee_documents` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `title` LONGTEXT NOT NULL,
  `doc_type` LONGTEXT NOT NULL DEFAULT ('other'),
  `storage_path` LONGTEXT NOT NULL,
  `file_name` LONGTEXT NOT NULL,
  `content_type` LONGTEXT NULL,
  `size_bytes` DECIMAL(30,10) NULL,
  `uploaded_by` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
-- Hostinger-only additive schema for private employee document files. Contains no records.
CREATE TABLE IF NOT EXISTS `hostinger_employee_document_files` (
  `document_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `mime` VARCHAR(120) NOT NULL,
  `bytes` MEDIUMBLOB NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`document_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS ihe_hr_expiry (
 document_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 expires DATE NOT NULL, next_notice DATE NULL, updated_by CHAR(36) NOT NULL,
 KEY ihe_due(next_notice,document_id)
) ENGINE=InnoDB;
