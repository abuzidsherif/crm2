-- 023: time-based reminders (tasks and projects due or overdue, follow-ups due, quotes
-- expiring, client invoices overdue) and email copies of notifications.

-- One row per reminder sent, so each reminder goes out only once.
CREATE TABLE IF NOT EXISTS reminders_sent (
  id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind     VARCHAR(20) NOT NULL,
  ref_id   INT UNSIGNED NOT NULL,
  stage    VARCHAR(40) NOT NULL,
  user_id  INT UNSIGNED NOT NULL,
  sent_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY one_reminder (kind, ref_id, stage, user_id),
  INDEX (sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE notifications ADD COLUMN emailed_at DATETIME NULL, ADD COLUMN kind VARCHAR(20) NOT NULL DEFAULT 'event';
-- Old notifications are never emailed.
UPDATE notifications SET emailed_at = created_at;
ALTER TABLE notifications ADD INDEX email_queue (emailed_at, created_at);
ALTER TABLE users ADD COLUMN notify_email TINYINT(1) NOT NULL DEFAULT 1;

INSERT IGNORE INTO settings (k, v) VALUES
  ('reminders_enabled', '1'), ('reminder_task_hours', '24'), ('reminder_project_hours', '24'),
  ('reminder_quote_days', '3'), ('reminder_invoices', '1'), ('reminder_followups', '1'),
  ('email_notifications', '1'), ('reminder_last_run', '2000-01-01 00:00:00');
