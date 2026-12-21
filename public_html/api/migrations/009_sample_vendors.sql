-- 009: sample vendors, linked to the sample tasks. Removed together with the
-- other sample data from the dashboard.

SET @admin = (SELECT MIN(id) FROM users WHERE role = 'admin' AND active = 1);

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Marta Schulz', NULL, 'freelancer', 'approved', 'marta.schulz@mail.example', '+49 160 5550 3321', 'Germany', 'German', 'EUR', 'Bank transfer', 'Medical translator since 2009, cardiology and oncology. Fast and reliable.', 1, @admin);
SET @v0 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v0, 'English', 'German', 'Translation', 'Word', 0.06, 'EUR'),
  (@v0, 'English', 'German', 'Proofreading', 'Hour', 30, 'EUR');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Lucia Romero', NULL, 'freelancer', 'approved', 'lucia.romero@mail.example', '+34 600 555 182', 'Spain', 'Spanish', 'EUR', 'PayPal', 'Clinical trial documents, ICF specialist. Also does linguistic validation.', 1, @admin);
SET @v1 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v1, 'English', 'Spanish', 'Translation', 'Word', 0.065, 'EUR'),
  (@v1, 'English', 'Spanish', 'Review', 'Hour', 28, 'EUR');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('David Ortiz', NULL, 'freelancer', 'approved', 'd.ortiz@mail.example', NULL, 'Mexico', 'Spanish', 'USD', 'Wise', 'Back translation and reconciliation.', 1, @admin);
SET @v2 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v2, 'Spanish', 'English', 'Back translation', 'Word', 0.05, 'USD');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Claire Dubois', NULL, 'freelancer', 'approved', 'claire.dubois@mail.example', '+33 6 5550 4488', 'France', 'French', 'EUR', 'Bank transfer', 'Pharma regulatory (SmPC, PIL). QRD templates.', 1, @admin);
SET @v3 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v3, 'English', 'French', 'Translation', 'Word', 0.07, 'EUR');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Wei Zhang', NULL, 'freelancer', 'testing', 'wei.zhang@mail.example', NULL, 'China', 'Chinese (Simplified)', 'USD', 'Payoneer', 'Passed the test translation with minor terminology notes. Second test pending.', 1, @admin);
SET @v4 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v4, 'English', 'Chinese (Simplified)', 'Translation', 'Word', 0.06, 'USD');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Elif Yilmaz', NULL, 'freelancer', 'approved', 'elif.yilmaz@mail.example', '+90 532 555 0101', 'Turkey', 'Turkish', 'USD', 'Wise', 'Oncology and patient materials.', 1, @admin);
SET @v5 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v5, 'English', 'Turkish', 'Translation', 'Word', 0.035, 'USD');

INSERT INTO vendors (name, company, vendor_type, status, email, mobile_phone, country, native_language, currency, payment_method, notes, is_sample, created_by)
VALUES ('Al Bayan Translations', 'Al Bayan Translations', 'company', 'approved', 'projects@albayan.example', '+971 4 555 0190', 'United Arab Emirates', 'Arabic', 'USD', 'Bank transfer', 'Arabic agency with medical team of 6. Handles DTP for right-to-left layouts.', 1, @admin);
SET @v6 = LAST_INSERT_ID();

INSERT INTO vendor_rates (vendor_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@v6, 'English', 'Arabic', 'Translation', 'Word', 0.045, 'USD'),
  (@v6, 'English', 'Arabic', 'DTP', 'Page', 3, 'USD');

UPDATE project_tasks t
  JOIN projects p ON p.id = t.project_id
  JOIN clients c ON c.id = p.client_id AND c.is_sample = 1
  JOIN vendors v ON v.is_sample = 1 AND t.assignee_name = CONCAT(v.name, ' (freelance)')
  LEFT JOIN project_services s ON s.project_id = p.id AND s.source_lang = t.source_lang AND s.target_lang = t.target_lang
       AND s.service = t.task_type
  LEFT JOIN vendor_rates r ON r.vendor_id = v.id AND r.source_lang = t.source_lang AND r.target_lang = t.target_lang
       AND r.service = t.task_type
SET t.vendor_id = v.id, t.assignee_name = NULL,
    t.vendor_unit = s.price_unit, t.vendor_rate = r.rate, t.vendor_volume = s.volume,
    t.vendor_cost = ROUND(r.rate * s.volume, 2),
    t.rating = IF(t.status = 'done', 5, NULL);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, vendor_id, vendor_unit, vendor_rate, vendor_volume, vendor_cost, due_date, due_time, status, completed_at, rating, created_by)
SELECT p.id, 'Translation', 'English', 'Arabic', @v6, 'Word', 0.045, 9800, 441.00, p.due_date - INTERVAL 1 DAY, '17:00:00', 'done', p.due_date - INTERVAL 1 DAY, 4, @admin
  FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Arabic radiology reports (batch 7)';
