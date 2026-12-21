-- 007: sample clients, leads and projects so the screens have something to show.
-- They are marked is_sample = 1. An admin can remove them all from the dashboard.

SET @admin = (SELECT MIN(id) FROM users WHERE role = 'admin' AND active = 1);
SET @rep = COALESCE((SELECT MIN(id) FROM users WHERE role <> 'admin' AND active = 1), @admin);
SET @n = (SELECT COALESCE(MAX(project_no), 0) FROM projects);

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Meridian Health Network', 'Meridian Kliniken GmbH', 'direct', 'converted', NOW() - INTERVAL 200 DAY, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Referral'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Hospital / clinic'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Medical'), (SELECT id FROM lookups WHERE kind = 'company_class' AND name = 'A'),
  '1000+', 'Germany', 'europe', 'EUR', @admin, @admin, 'https://meridian-health.example', 'translations@meridian-health.example', '+49 30 5550 1200', 'Hospital group with 14 sites. Patient information leaflets and discharge summaries, mostly EN<>DE.', 1, NOW() - INTERVAL 240 DAY);
SET @c1 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Lumen Clinical Research', 'Lumen CRO Inc.', 'direct', 'converted', NOW() - INTERVAL 200 DAY, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Conference / event'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'CRO'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Clinical trials'), (SELECT id FROM lookups WHERE kind = 'company_class' AND name = 'A'),
  '501-1000', 'United States', 'north_america', 'USD', @rep, @rep, 'https://lumen-cro.example', 'vendors@lumen-cro.example', '+1 617 555 0144', 'Informed consent forms and patient diaries for multinational trials. Needs linguistic validation on some studies.', 1, NOW() - INTERVAL 240 DAY);
SET @c2 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Vitara Pharmaceuticals', 'Vitara Pharma AG', 'direct', 'converted', NOW() - INTERVAL 200 DAY, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'LinkedIn'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Pharmaceutical company'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Pharmaceutical'), (SELECT id FROM lookups WHERE kind = 'company_class' AND name = 'A'),
  '1000+', 'Switzerland', 'europe', 'EUR', @admin, @admin, 'https://vitara-pharma.example', 'regulatory@vitara-pharma.example', '+41 61 555 0190', 'SmPCs, labelling and EMA submissions. Strict QA checklist, see the instructions on each project.', 1, NOW() - INTERVAL 240 DAY);
SET @c3 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('GlobeLingua Partners', 'GlobeLingua Ltd', 'lsp', 'converted', NOW() - INTERVAL 200 DAY, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Translation marketplace'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Translation agency'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Life sciences'), (SELECT id FROM lookups WHERE kind = 'company_class' AND name = 'B'),
  '51-200', 'United Kingdom', 'europe', 'GBP', @rep, @rep, 'https://globelingua.example', 'pm@globelingua.example', '+44 20 5550 7781', 'Agency partner. Sends Arabic and Turkish medical work, pays net 45.', 1, NOW() - INTERVAL 240 DAY);
SET @c4 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Orbis MedTech', 'Orbis Medical Devices B.V.', 'direct', 'in_contact', NULL, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Website'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Medical device maker'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Medical devices'), NULL,
  '201-500', 'Netherlands', 'europe', 'EUR', @rep, @rep, 'https://orbis-medtech.example', 'info@orbis-medtech.example', '+31 20 555 0133', 'Asked for a quote for IFUs in 12 EU languages under MDR.', 1, NOW() - INTERVAL 20 DAY);
SET @c5 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Sana Care Clinics', 'Sana Care Healthcare LLC', 'direct', 'pipeline', NULL, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Email campaign'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Hospital / clinic'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Medical'), NULL,
  '51-200', 'United Arab Emirates', 'middle_east', 'USD', @admin, @admin, 'https://sanacare.example', NULL, '+971 4 555 0102', 'Opened our email campaign twice. Arabic patient materials likely.', 1, NOW() - INTERVAL 20 DAY);
SET @c6 = LAST_INSERT_ID();

INSERT INTO clients (name, company, client_type, lead_status, converted_at, lead_source_id, company_type_id, industry_id, company_class_id,
  company_size, country, region, currency, owner_id, created_by, websites, email, phone, notes, is_sample, created_at)
VALUES ('Northwind Diagnostics', 'Northwind Diagnostics Oy', 'direct', 'lost', NULL, (SELECT id FROM lookups WHERE kind = 'lead_source' AND name = 'Referral'), (SELECT id FROM lookups WHERE kind = 'company_type' AND name = 'Medical device maker'), (SELECT id FROM lookups WHERE kind = 'industry' AND name = 'Medical devices'), (SELECT id FROM lookups WHERE kind = 'company_class' AND name = 'C'),
  '11-50', 'Finland', 'europe', 'EUR', @rep, @rep, 'https://northwind-dx.example', 'hello@northwind-dx.example', NULL, 'Went with a cheaper provider. Re-contact next year.', 1, NOW() - INTERVAL 20 DAY);
SET @c7 = LAST_INSERT_ID();

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c1, 'English', 'German', 'Translation', 'Word', 0.12, 'EUR'),
  (@c1, 'German', 'English', 'Translation', 'Word', 0.12, 'EUR'),
  (@c1, 'English', 'German', 'MTPE', 'Word', 0.07, 'EUR');

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c2, 'English', 'Spanish', 'Translation', 'Word', 0.13, NULL),
  (@c2, 'English', 'French', 'Translation', 'Word', 0.14, NULL),
  (@c2, 'English', 'Chinese (Simplified)', 'Translation', 'Word', 0.15, NULL),
  (@c2, 'English', 'Spanish', 'Review', 'Hour', 45, NULL);

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c3, 'English', 'French', 'Translation', 'Word', 0.14, 'EUR'),
  (@c3, 'English', 'Italian', 'Translation', 'Word', 0.13, 'EUR'),
  (@c3, 'English', 'German', 'Translation', 'Word', 0.14, 'EUR');

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c4, 'English', 'Arabic', 'Translation', 'Word', 0.08, 'GBP'),
  (@c4, 'English', 'Turkish', 'Translation', 'Word', 0.07, 'GBP');

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c5, 'English', 'Dutch', '', NULL, NULL, NULL),
  (@c5, 'English', 'French', '', NULL, NULL, NULL);

INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency) VALUES
  (@c6, 'English', 'Arabic', '', NULL, NULL, NULL);

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c1, 'Dr. Katrin Vogel', 'Head of Patient Communication', 'k.vogel@meridian-health.example', '+49 151 5550 4411', 1, @admin);
SET @ct1 = LAST_INSERT_ID();

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c1, 'Jonas Becker', 'Procurement', 'j.becker@meridian-health.example', NULL, 0, @admin);

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c2, 'Rachel Kim', 'Vendor manager', 'rachel.kim@lumen-cro.example', '+1 617 555 0199', 1, @admin);
SET @ct2 = LAST_INSERT_ID();

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c3, 'Luca Moretti', 'Regulatory affairs lead', 'l.moretti@vitara-pharma.example', '+41 79 555 0122', 1, @admin);
SET @ct3 = LAST_INSERT_ID();

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c4, 'Amira Haddad', 'Senior project manager', 'amira@globelingua.example', '+44 7700 555 012', 1, @admin);
SET @ct4 = LAST_INSERT_ID();

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c5, 'Pieter de Vries', 'Quality & regulatory', 'p.devries@orbis-medtech.example', '+31 6 5550 1234', 1, @admin);

INSERT INTO client_contacts (client_id, name, job_title, email, mobile_phone, is_primary, created_by) VALUES (@c6, 'Omar Al Farsi', 'Operations director', NULL, '+971 50 555 0177', 1, @admin);

INSERT INTO deals (client_id, title, value, stage, expected_close, closed_at) VALUES (@c5, 'IFUs for infusion pump, 12 EU languages', 18500, 'quote_sent', CURDATE() + INTERVAL 14 DAY, NULL);

INSERT INTO deals (client_id, title, value, stage, expected_close, closed_at) VALUES (@c6, 'Arabic patient education leaflets', 6200, 'contacted', CURDATE() + INTERVAL 30 DAY, NULL);

INSERT INTO deals (client_id, title, value, stage, expected_close, closed_at) VALUES (@c2, 'Phase III ICF updates, wave 2', 24000, 'negotiation', CURDATE() + INTERVAL 10 DAY, NULL);

INSERT INTO deals (client_id, title, value, stage, expected_close, closed_at) VALUES (@c3, 'Annual labelling framework agreement', 42000, 'lead', CURDATE() + INTERVAL 45 DAY, NULL);

INSERT INTO deals (client_id, title, value, stage, expected_close, closed_at) VALUES (@c7, 'Software UI localization (Finnish)', 5400, 'lost', CURDATE() + INTERVAL -60 DAY, NOW() - INTERVAL 60 DAY);

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c1, @n, 'Discharge summary templates', @rep, @ct1, 'in_progress', 'PO-MH-2291', 'Medical', CURDATE() + INTERVAL -6 DAY, '09:00:00', CURDATE() + INTERVAL 3 DAY, '17:00:00',
  'Europe/Berlin', NULL, 'Use the Meridian glossary (v4). Keep drug names in English with the German INN in brackets. Deliver as Word with tracked changes off.', @admin, NOW() + INTERVAL -6 DAY);
SET @p1 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p1, 0, 'English', 'German', 'Translation', 'Word', 0.12, 8450, ROUND(0.12 * 8450, 2)),
  (@p1, 1, 'English', 'German', 'Proofreading', 'Hour', 40, 4, ROUND(40 * 4, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c2, @n, 'ICF – Study LCR-3107, 3 languages', @rep, @ct2, 'in_progress', 'LCR-PO-7714', 'Clinical trials', CURDATE() + INTERVAL -10 DAY, '09:00:00', CURDATE() + INTERVAL -1 DAY, '12:00:00',
  'America/New_York', NULL, 'Back translation required for Spanish. Follow the sponsor style guide. Flag any reading-level issues (target grade 6 to 8).', @admin, NOW() + INTERVAL -10 DAY);
SET @p2 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p2, 0, 'English', 'Spanish', 'Translation', 'Word', 0.13, 5200, ROUND(0.13 * 5200, 2)),
  (@p2, 1, 'English', 'French', 'Translation', 'Word', 0.14, 5200, ROUND(0.14 * 5200, 2)),
  (@p2, 2, 'English', 'Chinese (Simplified)', 'Translation', 'Word', 0.15, 5200, ROUND(0.15 * 5200, 2)),
  (@p2, 3, 'Spanish', 'English', 'Back translation', 'Word', 0.1, 5200, ROUND(0.1 * 5200, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c3, @n, 'SmPC update – Vitaflex 50 mg', @rep, @ct3, 'new', 'VP-55102', 'Pharmaceutical', CURDATE() + INTERVAL 1 DAY, '09:00:00', CURDATE() + INTERVAL 12 DAY, '16:00:00',
  'Europe/Zurich', NULL, 'QRD template v10.4. Track changes against the approved previous version.', @admin, NOW() + INTERVAL 1 DAY);
SET @p3 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p3, 0, 'English', 'French', 'Translation', 'Word', 0.14, 3100, ROUND(0.14 * 3100, 2)),
  (@p3, 1, 'English', 'Italian', 'Translation', 'Word', 0.13, 3100, ROUND(0.13 * 3100, 2)),
  (@p3, 2, 'English', 'German', 'Translation', 'Word', 0.14, 3100, ROUND(0.14 * 3100, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c4, @n, 'Oncology patient booklet (Turkish)', @rep, @ct4, 'delivered', 'GL-8841', 'Medical', CURDATE() + INTERVAL -20 DAY, '09:00:00', CURDATE() + INTERVAL -4 DAY, '18:00:00',
  'Europe/London', NULL, NULL, @admin, NOW() + INTERVAL -20 DAY);
SET @p4 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p4, 0, 'English', 'Turkish', 'Translation', 'Weighted word', 0.07, 13012.5, ROUND(0.07 * 13012.5, 2)),
  (@p4, 1, 'English', 'Turkish', 'DTP', 'Page', 4, 36, ROUND(4 * 36, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c1, @n, 'Cardiology consent forms', @rep, @ct1, 'completed', 'PO-MH-2188', 'Medical', CURDATE() + INTERVAL -75 DAY, '09:00:00', CURDATE() + INTERVAL -60 DAY, '17:00:00',
  'Europe/Berlin', 'INV-2041', NULL, @admin, NOW() + INTERVAL -75 DAY);
SET @p5 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p5, 0, 'English', 'German', 'Translation', 'Word', 0.12, 12300, ROUND(0.12 * 12300, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c2, @n, 'Patient diary – LCR-2950', @rep, @ct2, 'completed', 'LCR-PO-7302', 'Clinical trials', CURDATE() + INTERVAL -130 DAY, '09:00:00', CURDATE() + INTERVAL -112 DAY, '12:00:00',
  'America/New_York', 'INV-1988', NULL, @admin, NOW() + INTERVAL -130 DAY);
SET @p6 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p6, 0, 'English', 'Spanish', 'Translation', 'Word', 0.13, 2400, ROUND(0.13 * 2400, 2)),
  (@p6, 1, 'English', 'Spanish', 'Review', 'Hour', 45, 6, ROUND(45 * 6, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c3, @n, 'Labelling – Vitara cough syrup', @rep, @ct3, 'on_hold', 'VP-55017', 'Pharmaceutical', CURDATE() + INTERVAL -15 DAY, '09:00:00', CURDATE() + INTERVAL 20 DAY, '16:00:00',
  'Europe/Zurich', NULL, 'On hold until the client sends the final artwork.', @admin, NOW() + INTERVAL -15 DAY);
SET @p7 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p7, 0, 'English', 'German', 'Translation', 'Word', 0.14, 1800, ROUND(0.14 * 1800, 2));

SET @n = @n + 1;
INSERT INTO projects (client_id, project_no, title, manager_id, contact_id, status, purchase_order, industry, start_date, start_time, due_date, due_time,
  time_zone, invoice_no, instructions, created_by, created_at)
VALUES (@c4, @n, 'Arabic radiology reports (batch 7)', @rep, @ct4, 'completed', 'GL-8790', 'Medical', CURDATE() + INTERVAL -45 DAY, '09:00:00', CURDATE() + INTERVAL -38 DAY, '18:00:00',
  'Europe/London', 'INV-2003', NULL, @admin, NOW() + INTERVAL -45 DAY);
SET @p8 = LAST_INSERT_ID();

INSERT INTO project_services (project_id, position, source_lang, target_lang, service, price_unit, rate, volume, cost) VALUES
  (@p8, 0, 'English', 'Arabic', 'Translation', 'Word', 0.08, 9800, ROUND(0.08 * 9800, 2));

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p1, 'Translation', 'English', 'German', NULL, 'Marta Schulz (freelance)', CURDATE() + INTERVAL 1 DAY, '17:00:00', 'in_progress', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p1, 'Proofreading', 'English', 'German', @rep, NULL, CURDATE() + INTERVAL 3 DAY, '17:00:00', 'todo', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p2, 'Translation', 'English', 'Spanish', NULL, 'Lucia Romero (freelance)', CURDATE() + INTERVAL -3 DAY, '17:00:00', 'done', NOW(), @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p2, 'Back translation', 'Spanish', 'English', NULL, 'David Ortiz (freelance)', CURDATE() + INTERVAL -1 DAY, '17:00:00', 'in_progress', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p2, 'Translation', 'English', 'French', NULL, 'Claire Dubois (freelance)', CURDATE() + INTERVAL -2 DAY, '17:00:00', 'done', NOW(), @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p2, 'Translation', 'English', 'Chinese (Simplified)', NULL, 'Wei Zhang (freelance)', CURDATE() + INTERVAL -1 DAY, '17:00:00', 'todo', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p3, 'Translation', 'English', 'French', NULL, NULL, CURDATE() + INTERVAL 8 DAY, '17:00:00', 'todo', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p3, 'Translation', 'English', 'Italian', NULL, NULL, CURDATE() + INTERVAL 8 DAY, '17:00:00', 'todo', NULL, @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p4, 'Translation', 'English', 'Turkish', NULL, 'Elif Yilmaz (freelance)', CURDATE() + INTERVAL -8 DAY, '17:00:00', 'done', NOW(), @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p4, 'DTP', NULL, NULL, @rep, NULL, CURDATE() + INTERVAL -5 DAY, '17:00:00', 'done', NOW(), @admin);

INSERT INTO project_tasks (project_id, task_type, source_lang, target_lang, assignee_user_id, assignee_name, due_date, due_time, status, completed_at, created_by) VALUES (@p7, 'Translation', 'English', 'German', NULL, 'Marta Schulz (freelance)', CURDATE() + INTERVAL 18 DAY, '17:00:00', 'todo', NULL, @admin);

INSERT INTO project_tm_analyses (project_id, scheme_name, source_lang, target_lang, base_rate, bands, total_words, weighted_words, total, created_by) VALUES (@p4, 'Standard', 'English', 'Turkish', 0.07, '[{"label": "Context match / 101%", "percent": 0, "words": 1200}, {"label": "Repetitions", "percent": 25, "words": 1650}, {"label": "100%", "percent": 25, "words": 2100}, {"label": "95-99%", "percent": 50, "words": 980}, {"label": "85-94%", "percent": 70, "words": 1340}, {"label": "75-84%", "percent": 100, "words": 610}, {"label": "50-74%", "percent": 100, "words": 420}, {"label": "No match", "percent": 100, "words": 9617}]', 17917, 13012.5, 910.88, @admin);

INSERT INTO project_notes (project_id, title, body, author_id) VALUES
  (@p2, 'Sponsor asked for an earlier Spanish delivery', 'Rachel asked if Spanish can come one day early. Lucia confirmed she can.', @rep),
  (@p1, 'Glossary v4 received', 'Saved with the project files. 38 new terms, mostly cardiology.', @admin);

INSERT INTO client_notes (client_id, title, body, author_id) VALUES
  (@c5, 'Intro call with Pieter', 'They need MDR-compliant IFUs. Sent our ISO 17100 certificate and a sample. Follow up after their internal review.', @rep),
  (@c6, 'Email campaign follow-up', 'Clicked the Arabic patient materials case study twice. Try calling Omar next week.', @admin),
  (@c1, 'Quarterly review', 'Happy with turnaround. Asked about MTPE for internal documents at a lower rate.', @admin);
