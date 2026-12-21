-- 004: tasks inside a project (who does what, by when)

CREATE TABLE IF NOT EXISTS project_tasks (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id       INT UNSIGNED NOT NULL,
  task_type        VARCHAR(80)  NOT NULL,
  source_lang      VARCHAR(60)  NULL,
  target_lang      VARCHAR(60)  NULL,
  assignee_user_id INT UNSIGNED NULL,       -- a CRM user
  assignee_name    VARCHAR(160) NULL,       -- or an external linguist/vendor
  due_date         DATE NULL,
  due_time         TIME NULL,
  status           ENUM('todo','in_progress','done','cancelled') NOT NULL DEFAULT 'todo',
  notes            TEXT NULL,
  completed_at     DATETIME NULL,
  created_by       INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (project_id), INDEX (assignee_user_id), INDEX (status),
  CONSTRAINT fk_tasks_project  FOREIGN KEY (project_id)       REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_assignee FOREIGN KEY (assignee_user_id) REFERENCES users(id)    ON DELETE SET NULL,
  CONSTRAINT fk_tasks_creator  FOREIGN KEY (created_by)       REFERENCES users(id)    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
