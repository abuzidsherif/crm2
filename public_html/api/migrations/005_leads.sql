-- 005: leads module. Lead status and company details on clients, admin-managed
-- lists (lead sources, company types, industries, classes), contacts, notes,
-- and optional service rates on each language pair.

CREATE TABLE IF NOT EXISTS lookups (
  id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind  ENUM('lead_source','company_type','industry','company_class') NOT NULL,
  name  VARCHAR(100) NOT NULL,
  UNIQUE KEY uq_lookup (kind, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO lookups (kind, name) VALUES
  ('lead_source','Website'), ('lead_source','Referral'), ('lead_source','LinkedIn'),
  ('lead_source','Email campaign'), ('lead_source','Conference / event'), ('lead_source','Translation marketplace'),
  ('company_type','Hospital / clinic'), ('company_type','Pharmaceutical company'), ('company_type','CRO'),
  ('company_type','Medical device maker'), ('company_type','Translation agency'), ('company_type','Government / NGO'),
  ('industry','Medical'), ('industry','Pharmaceutical'), ('industry','Clinical trials'),
  ('industry','Medical devices'), ('industry','Life sciences'),
  ('company_class','A'), ('company_class','B'), ('company_class','C');

ALTER TABLE clients
  ADD COLUMN lead_status ENUM('pipeline','in_contact','not_interested','contracted','lost','converted') NOT NULL DEFAULT 'pipeline' AFTER client_type,
  ADD COLUMN converted_at    DATETIME NULL AFTER lead_status,
  ADD COLUMN lead_source_id  INT UNSIGNED NULL,
  ADD COLUMN company_type_id INT UNSIGNED NULL,
  ADD COLUMN industry_id     INT UNSIGNED NULL,
  ADD COLUMN company_class_id INT UNSIGNED NULL,
  ADD COLUMN company_size    ENUM('1-10','11-50','51-200','201-500','501-1000','1000+') NULL,
  ADD COLUMN region          ENUM('africa','asia','europe','north_america','south_america','middle_east','oceania','other') NULL,
  ADD COLUMN address         VARCHAR(500) NULL,
  ADD COLUMN billing_address VARCHAR(500) NULL,
  ADD COLUMN currency        CHAR(3) NULL,
  ADD COLUMN linkedin        VARCHAR(255) NULL,
  ADD COLUMN facebook        VARCHAR(255) NULL,
  ADD COLUMN twitter         VARCHAR(255) NULL,
  ADD COLUMN created_by      INT UNSIGNED NULL,
  ADD INDEX (lead_status),
  ADD CONSTRAINT fk_clients_source   FOREIGN KEY (lead_source_id)   REFERENCES lookups(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_clients_ctype    FOREIGN KEY (company_type_id)  REFERENCES lookups(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_clients_industry FOREIGN KEY (industry_id)      REFERENCES lookups(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_clients_class    FOREIGN KEY (company_class_id) REFERENCES lookups(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_clients_creator  FOREIGN KEY (created_by)       REFERENCES users(id)   ON DELETE SET NULL;

-- Everyone already in the CRM is an existing client.
UPDATE clients SET lead_status = 'converted', converted_at = created_at, created_by = owner_id;

CREATE TABLE IF NOT EXISTS client_contacts (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id    INT UNSIGNED NOT NULL,
  name         VARCHAR(160) NOT NULL,
  job_title    VARCHAR(120) NULL,
  email        VARCHAR(190) NULL,
  mobile_phone VARCHAR(60)  NULL,
  office_phone VARCHAR(60)  NULL,
  country      VARCHAR(80)  NULL,
  linkedin     VARCHAR(255) NULL,
  skype        VARCHAR(120) NULL,
  is_primary   TINYINT(1) NOT NULL DEFAULT 0,
  created_by   INT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (client_id),
  CONSTRAINT fk_contacts_client  FOREIGN KEY (client_id)  REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_contacts_creator FOREIGN KEY (created_by) REFERENCES users(id)   ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS client_notes (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id  INT UNSIGNED NOT NULL,
  title      VARCHAR(200) NOT NULL,
  body       TEXT NULL,
  author_id  INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (client_id, created_at),
  CONSTRAINT fk_cnotes_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_cnotes_author FOREIGN KEY (author_id) REFERENCES users(id)   ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A language pair can now carry a service and an agreed rate, and the same
-- pair can appear once per service (e.g. Translation and MTPE).
ALTER TABLE client_language_pairs
  ADD COLUMN service  VARCHAR(80) NOT NULL DEFAULT '' AFTER target_lang,
  ADD COLUMN unit     VARCHAR(30) NULL,
  ADD COLUMN rate     DECIMAL(12,4) NULL,
  ADD COLUMN currency CHAR(3) NULL,
  ADD INDEX idx_pairs_client (client_id),
  DROP INDEX uq_client_pair,
  ADD UNIQUE KEY uq_client_pair_service (client_id, source_lang, target_lang, service);
