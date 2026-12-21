-- 006: TM analysis (match bands with weights), project notes, project contact,
-- and a flag that marks sample data so it can be removed in one go.

CREATE TABLE IF NOT EXISTS tm_schemes (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  bands      TEXT NOT NULL,          -- JSON: [{"label":"100%","percent":30}, ...]
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_tm_scheme (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO tm_schemes (name, bands) VALUES
  ('Standard', '[{"label":"Context match / 101%","percent":0},{"label":"Repetitions","percent":25},{"label":"100%","percent":25},{"label":"95-99%","percent":50},{"label":"85-94%","percent":70},{"label":"75-84%","percent":100},{"label":"50-74%","percent":100},{"label":"No match","percent":100}]'),
  ('No discounts', '[{"label":"Context match / 101%","percent":100},{"label":"Repetitions","percent":100},{"label":"100%","percent":100},{"label":"95-99%","percent":100},{"label":"85-94%","percent":100},{"label":"75-84%","percent":100},{"label":"50-74%","percent":100},{"label":"No match","percent":100}]');

CREATE TABLE IF NOT EXISTS project_tm_analyses (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id     INT UNSIGNED NOT NULL,
  scheme_name    VARCHAR(100) NOT NULL,
  source_lang    VARCHAR(60) NULL,
  target_lang    VARCHAR(60) NULL,
  base_rate      DECIMAL(12,4) NOT NULL DEFAULT 0,
  bands          TEXT NOT NULL,      -- JSON: [{"label","percent","words"}]
  total_words    INT UNSIGNED NOT NULL DEFAULT 0,
  weighted_words DECIMAL(14,2) NOT NULL DEFAULT 0,
  total          DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_by     INT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (project_id),
  CONSTRAINT fk_tm_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_tm_creator FOREIGN KEY (created_by) REFERENCES users(id)    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_notes (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id INT UNSIGNED NOT NULL,
  title      VARCHAR(200) NOT NULL,
  body       TEXT NULL,
  author_id  INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (project_id, created_at),
  CONSTRAINT fk_pnotes_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_pnotes_author  FOREIGN KEY (author_id)  REFERENCES users(id)    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE projects
  ADD COLUMN contact_id INT UNSIGNED NULL AFTER client_contact,
  ADD CONSTRAINT fk_projects_contact FOREIGN KEY (contact_id) REFERENCES client_contacts(id) ON DELETE SET NULL;

ALTER TABLE clients ADD COLUMN is_sample TINYINT(1) NOT NULL DEFAULT 0;
