-- 010: fuller tasks, as in the old system: a name, start date and time,
-- instructions, freelance or in-house, several service lines (vendor work,
-- in-house work weighted by productivity, and paid over-quota work),
-- TM analysis on a task, comments, and an On hold status.

ALTER TABLE project_tasks
  ADD COLUMN title        VARCHAR(200) NULL AFTER task_type,
  ADD COLUMN work_mode    ENUM('freelance','in_house') NOT NULL DEFAULT 'freelance' AFTER title,
  ADD COLUMN start_date   DATE NULL AFTER assignee_name,
  ADD COLUMN start_time   TIME NULL AFTER start_date,
  ADD COLUMN instructions TEXT NULL,
  MODIFY status ENUM('todo','in_progress','on_hold','done','cancelled') NOT NULL DEFAULT 'todo';

-- Tasks done by a team member are in-house.
UPDATE project_tasks SET work_mode = 'in_house' WHERE assignee_user_id IS NOT NULL;

-- How many words per hour each service takes, compared with translation (250).
-- Used to turn in-house work into translation-equivalent ("weighted") words.
CREATE TABLE IF NOT EXISTS productivity (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  service        VARCHAR(80) NOT NULL,
  words_per_hour DECIMAL(10,2) NOT NULL,
  UNIQUE KEY uq_productivity (service)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO productivity (service, words_per_hour) VALUES
  ('Translation', 250), ('Back translation', 250), ('MTPE', 500), ('Editing', 750),
  ('Review', 1000), ('Proofreading', 1000), ('Translation + Editing', 200), ('Transcription', 150);

CREATE TABLE IF NOT EXISTS task_services (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id         INT UNSIGNED NOT NULL,
  kind            ENUM('vendor','in_house','over_quota') NOT NULL DEFAULT 'vendor',
  position        SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  source_lang     VARCHAR(60) NULL,
  target_lang     VARCHAR(60) NULL,
  service         VARCHAR(80) NOT NULL,
  unit            VARCHAR(30) NOT NULL,
  rate            DECIMAL(12,4) NOT NULL DEFAULT 0,
  volume          DECIMAL(14,2) NOT NULL DEFAULT 0,
  cost            DECIMAL(14,2) NOT NULL DEFAULT 0,
  weighted_volume DECIMAL(14,2) NULL,          -- in-house lines: translation-equivalent words
  INDEX (task_id),
  CONSTRAINT fk_tservices_task FOREIGN KEY (task_id) REFERENCES project_tasks(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The single vendor rate × volume on existing tasks becomes their first service line.
INSERT INTO task_services (task_id, kind, position, source_lang, target_lang, service, unit, rate, volume, cost)
SELECT id, 'vendor', 0, source_lang, target_lang, task_type, COALESCE(vendor_unit, 'Word'), vendor_rate, vendor_volume, COALESCE(vendor_cost, 0)
  FROM project_tasks WHERE vendor_rate IS NOT NULL AND vendor_volume IS NOT NULL;

UPDATE project_tasks SET vendor_unit = NULL, vendor_rate = NULL, vendor_volume = NULL;

ALTER TABLE project_tm_analyses
  ADD COLUMN task_id INT UNSIGNED NULL AFTER project_id,
  ADD CONSTRAINT fk_tm_task FOREIGN KEY (task_id) REFERENCES project_tasks(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS task_comments (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id    INT UNSIGNED NOT NULL,
  body       TEXT NOT NULL,
  author_id  INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (task_id, created_at),
  CONSTRAINT fk_tcomments_task   FOREIGN KEY (task_id)   REFERENCES project_tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_tcomments_author FOREIGN KEY (author_id) REFERENCES users(id)         ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sample data: give the in-house sample tasks weighted work, and a comment.
INSERT INTO task_services (task_id, kind, position, source_lang, target_lang, service, unit, rate, volume, cost, weighted_volume)
SELECT t.id, 'in_house', 0, t.source_lang, t.target_lang, 'Proofreading', 'Word', 0, s.volume, 0, ROUND(s.volume / 1000 * 250, 2)
  FROM project_tasks t
  JOIN projects p ON p.id = t.project_id
  JOIN clients c ON c.id = p.client_id AND c.is_sample = 1
  JOIN project_services s ON s.project_id = p.id AND s.service = 'Translation' AND s.target_lang = t.target_lang
 WHERE t.task_type = 'Proofreading' AND t.work_mode = 'in_house';

INSERT INTO task_comments (task_id, body, author_id)
SELECT t.id, 'Started. The glossary has two conflicting entries for "ejection fraction", I asked the client which one to use.', p.manager_id
  FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id AND c.is_sample = 1
 WHERE p.title = 'Discharge summary templates' AND t.task_type = 'Translation';
