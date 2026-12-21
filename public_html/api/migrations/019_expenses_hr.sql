-- 019: expenses (with receipts and approval) and HR: departments, employees,
-- supervisors, attendance, salary history and monthly payslips.

CREATE TABLE IF NOT EXISTS departments (
  id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name  VARCHAR(100) NOT NULL,
  UNIQUE KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employees (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          INT UNSIGNED NULL,
  name             VARCHAR(160) NOT NULL,
  job_title        VARCHAR(120) NULL,
  department_id    INT UNSIGNED NULL,
  status           ENUM('active','on_leave','left') NOT NULL DEFAULT 'active',
  employment_type  ENUM('full_time','part_time','contractor','intern') NOT NULL DEFAULT 'full_time',
  work_email       VARCHAR(190) NULL,
  personal_email   VARCHAR(190) NULL,
  phone            VARCHAR(60) NULL,
  country          VARCHAR(80) NULL,
  joining_date     DATE NULL,
  leaving_date     DATE NULL,
  services         VARCHAR(500) NULL,          -- what they work on, e.g. "Translation, Review"
  languages        VARCHAR(500) NULL,
  bank_name        VARCHAR(160) NULL,
  bank_branch      VARCHAR(160) NULL,
  beneficiary_name VARCHAR(160) NULL,
  account_number   VARCHAR(80) NULL,
  iban_swift       VARCHAR(120) NULL,
  salary_currency  CHAR(3) NULL,
  notes            TEXT NULL,
  is_sample        TINYINT(1) NOT NULL DEFAULT 0,
  created_by       INT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (user_id),
  INDEX (status),
  CONSTRAINT fk_emp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_dept FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL,
  CONSTRAINT fk_emp_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employee_supervisors (
  employee_id   INT UNSIGNED NOT NULL,
  supervisor_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (employee_id, supervisor_id),
  CONSTRAINT fk_es_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_es_sup FOREIGN KEY (supervisor_id) REFERENCES employees(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Salary history: the row with the latest effective date on or before a day is the salary that day.
CREATE TABLE IF NOT EXISTS salaries (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id    INT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  amount         DECIMAL(14,2) NOT NULL,
  currency       CHAR(3) NOT NULL,
  period         ENUM('month','hour') NOT NULL DEFAULT 'month',
  note           VARCHAR(300) NULL,
  created_by     INT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (employee_id, effective_from),
  CONSTRAINT fk_sal_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_sal_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id  INT UNSIGNED NOT NULL,
  day          DATE NOT NULL,
  status       ENUM('present','remote','half_day','absent','leave','sick','holiday') NOT NULL DEFAULT 'present',
  hours        DECIMAL(4,2) NULL,
  note         VARCHAR(300) NULL,
  recorded_by  INT UNSIGNED NULL,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (employee_id, day),
  INDEX (day),
  CONSTRAINT fk_att_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_user FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One payslip per employee and month: base salary plus earnings, minus deductions.
CREATE TABLE IF NOT EXISTS payslips (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  employee_id    INT UNSIGNED NOT NULL,
  month          DATE NOT NULL,              -- first day of the month
  currency       CHAR(3) NOT NULL,
  base_salary    DECIMAL(14,2) NOT NULL DEFAULT 0,
  earnings       DECIMAL(14,2) NOT NULL DEFAULT 0,
  deductions     DECIMAL(14,2) NOT NULL DEFAULT 0,
  net            DECIMAL(14,2) NOT NULL DEFAULT 0,
  status         ENUM('draft','paid') NOT NULL DEFAULT 'draft',
  paid_date      DATE NULL,
  payment_method VARCHAR(60) NULL,
  notes          TEXT NULL,
  created_by     INT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (employee_id, month),
  INDEX (month),
  CONSTRAINT fk_ps_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payslip_lines (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payslip_id  INT UNSIGNED NOT NULL,
  kind        ENUM('earning','deduction') NOT NULL,
  label       VARCHAR(160) NOT NULL,
  amount      DECIMAL(14,2) NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_psl_ps FOREIGN KEY (payslip_id) REFERENCES payslips(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item            VARCHAR(200) NOT NULL,
  store           VARCHAR(160) NULL,
  category        VARCHAR(100) NULL,
  purchase_date   DATE NOT NULL,
  amount          DECIMAL(14,2) NOT NULL,
  currency        CHAR(3) NOT NULL,
  exchange_rate   DECIMAL(14,6) NOT NULL DEFAULT 1,   -- to the main currency
  employee_id     INT UNSIGNED NULL,                  -- who spent it
  project_id      INT UNSIGNED NULL,                  -- optional: a cost of one project
  reimburse       TINYINT(1) NOT NULL DEFAULT 1,      -- paid personally, to be paid back
  status          ENUM('submitted','approved','rejected','paid') NOT NULL DEFAULT 'submitted',
  decided_by      INT UNSIGNED NULL,
  decided_at      DATETIME NULL,
  decision_note   VARCHAR(500) NULL,
  paid_date       DATE NULL,
  payment_method  VARCHAR(60) NULL,
  notes           TEXT NULL,
  is_sample       TINYINT(1) NOT NULL DEFAULT 0,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (purchase_date), INDEX (status), INDEX (employee_id),
  CONSTRAINT fk_exp_emp FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL,
  CONSTRAINT fk_exp_proj FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  CONSTRAINT fk_exp_dec FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_exp_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE documents ADD CONSTRAINT fk_docs_expense FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE SET NULL;
ALTER TABLE documents ADD CONSTRAINT fk_docs_employee FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE SET NULL;

INSERT IGNORE INTO lookups (kind, name) VALUES
  ('expense_category', 'Software & subscriptions'), ('expense_category', 'CAT tools'), ('expense_category', 'Office supplies'),
  ('expense_category', 'Travel'), ('expense_category', 'Meals & entertainment'), ('expense_category', 'Training & courses'),
  ('expense_category', 'Certification & memberships'), ('expense_category', 'Marketing'), ('expense_category', 'Bank fees'),
  ('expense_category', 'Rent & utilities'), ('expense_category', 'Other');

INSERT IGNORE INTO departments (name) VALUES ('Management'), ('Sales'), ('Project management'), ('Linguists'), ('Finance & admin');

-- Every existing team account gets an employee record (HR can fill in the rest).
INSERT INTO employees (user_id, name, work_email, department_id, joining_date)
  SELECT u.id, u.name, u.email,
         (SELECT id FROM departments WHERE name = IF(u.role = 'admin', 'Management', 'Sales')), DATE(u.created_at)
    FROM users u WHERE u.active = 1 AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id = u.id);

-- Sample: two in-house linguists with salaries, a week of attendance and two expenses.
INSERT INTO employees (name, job_title, department_id, status, employment_type, work_email, country, joining_date, services, languages, salary_currency, is_sample)
SELECT 'Nadia Haddad (sample)', 'In-house medical translator', d.id, 'active', 'full_time', 'nadia@example.com', 'Egypt', CURDATE() - INTERVAL 400 DAY,
       'Translation, Review', 'English, Arabic, French', 'USD', 1
  FROM departments d WHERE d.name = 'Linguists'
   AND EXISTS (SELECT 1 FROM clients WHERE is_sample = 1);
INSERT INTO employees (name, job_title, department_id, status, employment_type, work_email, country, joining_date, services, languages, salary_currency, is_sample)
SELECT 'Tom Becker (sample)', 'Reviewer and DTP', d.id, 'active', 'part_time', 'tom@example.com', 'Germany', CURDATE() - INTERVAL 150 DAY,
       'Review, DTP', 'English, German', 'EUR', 1
  FROM departments d WHERE d.name = 'Linguists'
   AND EXISTS (SELECT 1 FROM clients WHERE is_sample = 1);
INSERT INTO salaries (employee_id, effective_from, amount, currency, period, note)
  SELECT id, joining_date, IF(salary_currency = 'USD', 1800, 1600), salary_currency, 'month', 'Starting salary' FROM employees WHERE is_sample = 1;
INSERT INTO salaries (employee_id, effective_from, amount, currency, period, note)
  SELECT id, CURDATE() - INTERVAL 30 DAY, 2000, salary_currency, 'month', 'Yearly review' FROM employees WHERE is_sample = 1 AND salary_currency = 'USD';
INSERT INTO attendance (employee_id, day, status, hours)
  SELECT e.id, CURDATE() - INTERVAL n.n DAY, CASE WHEN n.n = 3 AND e.salary_currency = 'USD' THEN 'sick' WHEN n.n = 1 THEN 'remote' ELSE 'present' END,
         CASE WHEN n.n = 3 AND e.salary_currency = 'USD' THEN NULL WHEN e.employment_type = 'part_time' THEN 4 ELSE 8 END
    FROM employees e JOIN (SELECT 1 n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) n
   WHERE e.is_sample = 1 AND DAYOFWEEK(CURDATE() - INTERVAL n.n DAY) NOT IN (1, 7);
INSERT INTO expenses (item, store, category, purchase_date, amount, currency, employee_id, reimburse, status, is_sample, created_by)
  SELECT 'CAT tool annual licence', 'Tool vendor online store', 'CAT tools', CURDATE() - INTERVAL 12 DAY, 595, 'EUR', e.id, 0, 'approved', 1, (SELECT MIN(id) FROM users)
    FROM employees e WHERE e.is_sample = 1 AND e.salary_currency = 'EUR';
INSERT INTO expenses (item, store, category, purchase_date, amount, currency, employee_id, reimburse, status, is_sample, created_by)
  SELECT 'Medical terminology course', 'Online academy', 'Training & courses', CURDATE() - INTERVAL 3 DAY, 120, 'USD', e.id, 1, 'submitted', 1, (SELECT MIN(id) FROM users)
    FROM employees e WHERE e.is_sample = 1 AND e.salary_currency = 'USD';
