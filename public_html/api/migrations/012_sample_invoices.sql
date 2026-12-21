-- 012: sample invoices for the sample projects and vendors.

SET @admin = (SELECT MIN(id) FROM users WHERE role = 'admin' AND active = 1);
SET @y = YEAR(CURDATE());

INSERT INTO invoices (kind, invoice_no, client_id, status, issue_date, due_date, currency, subtotal, total, paid_date, payment_method, is_sample, created_by)
SELECT 'client', CONCAT('INV-', @y, '-S0001'), p.client_id, 'paid', CURDATE() + INTERVAL -58 DAY, CURDATE() + INTERVAL -28 DAY,
       p.currency, 0, 0, CURDATE() + INTERVAL -35 DAY, 'Bank transfer', 1, @admin
  FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Cardiology consent forms' LIMIT 1;
SET @i1 = LAST_INSERT_ID();
SET @p = (SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Cardiology consent forms' LIMIT 1);
INSERT INTO invoice_lines (invoice_id, position, project_id, description, quantity, unit, rate, amount)
SELECT @i1, s.position, @p, CONCAT('#', p.project_no, ' ', COALESCE(p.title, ''), ' – ', s.service,
       IF(s.source_lang IS NULL, '', CONCAT(', ', s.source_lang, ' → ', s.target_lang))), s.volume, s.price_unit, s.rate, s.cost
  FROM project_services s JOIN projects p ON p.id = s.project_id WHERE s.project_id = @p;
UPDATE invoices SET subtotal = (SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @i1), total = subtotal WHERE id = @i1;
UPDATE projects SET invoice_id = @i1, invoice_no = (SELECT invoice_no FROM invoices WHERE id = @i1) WHERE id = @p;

INSERT INTO invoices (kind, invoice_no, client_id, status, issue_date, due_date, currency, subtotal, total, paid_date, payment_method, is_sample, created_by)
SELECT 'client', CONCAT('INV-', @y, '-S0002'), p.client_id, 'paid', CURDATE() + INTERVAL -110 DAY, CURDATE() + INTERVAL -80 DAY,
       p.currency, 0, 0, CURDATE() + INTERVAL -84 DAY, 'Bank transfer', 1, @admin
  FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Patient diary – LCR-2950' LIMIT 1;
SET @i2 = LAST_INSERT_ID();
SET @p = (SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Patient diary – LCR-2950' LIMIT 1);
INSERT INTO invoice_lines (invoice_id, position, project_id, description, quantity, unit, rate, amount)
SELECT @i2, s.position, @p, CONCAT('#', p.project_no, ' ', COALESCE(p.title, ''), ' – ', s.service,
       IF(s.source_lang IS NULL, '', CONCAT(', ', s.source_lang, ' → ', s.target_lang))), s.volume, s.price_unit, s.rate, s.cost
  FROM project_services s JOIN projects p ON p.id = s.project_id WHERE s.project_id = @p;
UPDATE invoices SET subtotal = (SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @i2), total = subtotal WHERE id = @i2;
UPDATE projects SET invoice_id = @i2, invoice_no = (SELECT invoice_no FROM invoices WHERE id = @i2) WHERE id = @p;

INSERT INTO invoices (kind, invoice_no, client_id, status, issue_date, due_date, currency, subtotal, total, paid_date, payment_method, is_sample, created_by)
SELECT 'client', CONCAT('INV-', @y, '-S0003'), p.client_id, 'open', CURDATE() + INTERVAL -37 DAY, CURDATE() + INTERVAL -7 DAY,
       p.currency, 0, 0, NULL, NULL, 1, @admin
  FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Arabic radiology reports (batch 7)' LIMIT 1;
SET @i3 = LAST_INSERT_ID();
SET @p = (SELECT p.id FROM projects p JOIN clients c ON c.id = p.client_id AND c.is_sample = 1 WHERE p.title = 'Arabic radiology reports (batch 7)' LIMIT 1);
INSERT INTO invoice_lines (invoice_id, position, project_id, description, quantity, unit, rate, amount)
SELECT @i3, s.position, @p, CONCAT('#', p.project_no, ' ', COALESCE(p.title, ''), ' – ', s.service,
       IF(s.source_lang IS NULL, '', CONCAT(', ', s.source_lang, ' → ', s.target_lang))), s.volume, s.price_unit, s.rate, s.cost
  FROM project_services s JOIN projects p ON p.id = s.project_id WHERE s.project_id = @p;
UPDATE invoices SET subtotal = (SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @i3), total = subtotal WHERE id = @i3;
UPDATE projects SET invoice_id = @i3, invoice_no = (SELECT invoice_no FROM invoices WHERE id = @i3) WHERE id = @p;

SET @vend = (SELECT id FROM vendors WHERE name = 'Al Bayan Translations' AND is_sample = 1 LIMIT 1);
INSERT INTO invoices (kind, invoice_no, vendor_id, vendor_ref, status, issue_date, due_date, currency, paid_date, payment_method, is_sample, created_by)
SELECT 'vendor', CONCAT('BILL-', @y, '-S001'), @vend, 'AB-2291', 'paid', CURDATE() + INTERVAL -36 DAY, CURDATE() + INTERVAL -6 DAY,
       NULL, CURDATE() + INTERVAL -10 DAY, 'Bank transfer', 1, @admin
  FROM DUAL WHERE @vend IS NOT NULL;
SET @b0 = IF(ROW_COUNT() > 0, LAST_INSERT_ID(), NULL);
INSERT INTO invoice_lines (invoice_id, position, task_id, description, quantity, unit, rate, amount)
SELECT @b0, s.position, t.id, CONCAT('#', p.project_no, ' ', t.task_type, IF(t.source_lang IS NULL, '', CONCAT(', ', t.source_lang, ' → ', t.target_lang))),
       s.volume, s.unit, s.rate, s.cost
  FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN task_services s ON s.task_id = t.id AND s.kind IN ('vendor','over_quota')
 WHERE @b0 IS NOT NULL AND t.vendor_id = @vend AND t.status = 'done';
UPDATE invoices SET subtotal = COALESCE((SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @b0), 0), total = subtotal WHERE id = @b0;
UPDATE project_tasks SET vendor_invoice_id = @b0 WHERE @b0 IS NOT NULL AND id IN (SELECT task_id FROM invoice_lines WHERE invoice_id = @b0);

SET @vend = (SELECT id FROM vendors WHERE name = 'Elif Yilmaz' AND is_sample = 1 LIMIT 1);
INSERT INTO invoices (kind, invoice_no, vendor_id, vendor_ref, status, issue_date, due_date, currency, paid_date, payment_method, is_sample, created_by)
SELECT 'vendor', CONCAT('BILL-', @y, '-S002'), @vend, 'EY-07', 'open', CURDATE() + INTERVAL -3 DAY, CURDATE() + INTERVAL 27 DAY,
       NULL, NULL, NULL, 1, @admin
  FROM DUAL WHERE @vend IS NOT NULL;
SET @b1 = IF(ROW_COUNT() > 0, LAST_INSERT_ID(), NULL);
INSERT INTO invoice_lines (invoice_id, position, task_id, description, quantity, unit, rate, amount)
SELECT @b1, s.position, t.id, CONCAT('#', p.project_no, ' ', t.task_type, IF(t.source_lang IS NULL, '', CONCAT(', ', t.source_lang, ' → ', t.target_lang))),
       s.volume, s.unit, s.rate, s.cost
  FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN task_services s ON s.task_id = t.id AND s.kind IN ('vendor','over_quota')
 WHERE @b1 IS NOT NULL AND t.vendor_id = @vend AND t.status = 'done';
UPDATE invoices SET subtotal = COALESCE((SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @b1), 0), total = subtotal WHERE id = @b1;
UPDATE project_tasks SET vendor_invoice_id = @b1 WHERE @b1 IS NOT NULL AND id IN (SELECT task_id FROM invoice_lines WHERE invoice_id = @b1);

SET @vend = (SELECT id FROM vendors WHERE name = 'Lucia Romero' AND is_sample = 1 LIMIT 1);
INSERT INTO invoices (kind, invoice_no, vendor_id, vendor_ref, status, issue_date, due_date, currency, paid_date, payment_method, is_sample, created_by)
SELECT 'vendor', CONCAT('BILL-', @y, '-S003'), @vend, 'LR-118', 'open', CURDATE() + INTERVAL -2 DAY, CURDATE() + INTERVAL 28 DAY,
       NULL, NULL, NULL, 1, @admin
  FROM DUAL WHERE @vend IS NOT NULL;
SET @b2 = IF(ROW_COUNT() > 0, LAST_INSERT_ID(), NULL);
INSERT INTO invoice_lines (invoice_id, position, task_id, description, quantity, unit, rate, amount)
SELECT @b2, s.position, t.id, CONCAT('#', p.project_no, ' ', t.task_type, IF(t.source_lang IS NULL, '', CONCAT(', ', t.source_lang, ' → ', t.target_lang))),
       s.volume, s.unit, s.rate, s.cost
  FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN task_services s ON s.task_id = t.id AND s.kind IN ('vendor','over_quota')
 WHERE @b2 IS NOT NULL AND t.vendor_id = @vend AND t.status = 'done';
UPDATE invoices SET subtotal = COALESCE((SELECT SUM(amount) FROM invoice_lines WHERE invoice_id = @b2), 0), total = subtotal WHERE id = @b2;
UPDATE project_tasks SET vendor_invoice_id = @b2 WHERE @b2 IS NOT NULL AND id IN (SELECT task_id FROM invoice_lines WHERE invoice_id = @b2);

-- Remove empty sample bills (a vendor whose sample tasks are not delivered).
DELETE FROM invoices WHERE is_sample = 1 AND kind = 'vendor' AND total = 0;
