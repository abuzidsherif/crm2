-- 014: give the sample quotes (made from the sample deals) real lines: the
-- client's first agreed language pair and service, plus project management (sample clients with agreed rates only),
-- their main contact, dates and the standard terms. Only sample clients.

CREATE TEMPORARY TABLE sq AS
  SELECT q.id, q.total,
         (SELECT lp.id FROM client_language_pairs lp WHERE lp.client_id = q.client_id ORDER BY lp.id LIMIT 1) AS pair_id
    FROM quotes q JOIN clients c ON c.id = q.client_id
   WHERE c.is_sample = 1
     AND EXISTS (SELECT 1 FROM client_language_pairs lp WHERE lp.client_id = q.client_id);

DELETE FROM quote_lines WHERE quote_id IN (SELECT id FROM sq);

INSERT INTO quote_lines (quote_id, position, source_lang, target_lang, service, unit, rate, volume, amount)
  SELECT sq.id, 0, lp.source_lang, lp.target_lang, COALESCE(NULLIF(lp.service, ''), 'Translation'), COALESCE(lp.unit, 'Word'), COALESCE(lp.rate, 0.12),
         ROUND(sq.total * 0.9 / COALESCE(lp.rate, 0.12)),
         ROUND(ROUND(sq.total * 0.9 / COALESCE(lp.rate, 0.12)) * COALESCE(lp.rate, 0.12), 2)
    FROM sq JOIN client_language_pairs lp ON lp.id = sq.pair_id;

INSERT INTO quote_lines (quote_id, position, service, unit, rate, volume, amount)
  SELECT sq.id, 1, 'Project management', 'Project', ROUND(sq.total * 0.1, 2), 1, ROUND(sq.total * 0.1, 2) FROM sq;

UPDATE quotes q JOIN sq ON sq.id = q.id
   SET q.subtotal = (SELECT SUM(l.amount) FROM quote_lines l WHERE l.quote_id = q.id),
       q.total    = (SELECT SUM(l.amount) FROM quote_lines l WHERE l.quote_id = q.id),
       q.issue_date = LEAST(CURDATE(), COALESCE(q.valid_until - INTERVAL 30 DAY, q.issue_date)),
       q.terms = (SELECT v FROM settings WHERE k = 'quote_terms'),
       q.contact_id = (SELECT ct.id FROM client_contacts ct WHERE ct.client_id = q.client_id ORDER BY ct.is_primary DESC, ct.id LIMIT 1);

DROP TEMPORARY TABLE sq;
