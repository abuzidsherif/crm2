-- 002: client type (LSP / direct client), websites, and language pairs

ALTER TABLE clients
  ADD COLUMN client_type ENUM('lsp','direct') NULL AFTER company,
  ADD COLUMN websites VARCHAR(1000) NULL AFTER country;

CREATE TABLE IF NOT EXISTS client_language_pairs (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id   INT UNSIGNED NOT NULL,
  source_lang VARCHAR(60) NOT NULL,
  target_lang VARCHAR(60) NOT NULL,
  UNIQUE KEY uq_client_pair (client_id, source_lang, target_lang),
  INDEX (source_lang), INDEX (target_lang),
  CONSTRAINT fk_pairs_client FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
