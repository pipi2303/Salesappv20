\set VERBOSITY terse
BEGIN;
\if :{?apply}
 SELECT current_database()='crm' AND :'apply'='bb1368b-171' AS allowed \gset
\else
 SELECT current_database()='crm_f11_sandbox' AS allowed \gset
\endif
\if :allowed
\else
 DO $$ BEGIN RAISE EXCEPTION 'Wrong database or release'; END $$;
\endif
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='30s';
DO $$ DECLARE r record;
BEGIN
 FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename LOOP
  EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',r.tablename);
 END LOOP;
END $$;
DO $$ BEGIN
 IF inet_server_addr() IS NOT NULL THEN
   RAISE EXCEPTION 'Local socket only';
 END IF;
 IF (SELECT count(*) FROM users WHERE is_active AND role='SUPER_ADMIN')<1 OR
    (SELECT count(*) FROM users WHERE NOT is_active AND role='SALES_REPRESENTATIVE'
      AND id IN ('DEMO-U1-user-0','DEMO-U1-user-1','DEMO-U1-user-2')
      AND email='demo-u1-sales'||right(id,1)||'@example.invalid')<>3 THEN
   RAISE EXCEPTION 'Account review required';
 END IF;
END $$;

CREATE TEMP TABLE plan (seq serial, rel text, key text DEFAULT 'id', val text, PRIMARY KEY(rel,key,val));
INSERT INTO plan(rel,val)
SELECT rel,'DEMO-U1-'||stem||n FROM (VALUES
 ('workspace_items','workspace-', '01234'),('knowledge_articles','kb-','012345'),
 ('tasks','task-','012345678'),('demos','demo-','34568'),
 ('commission_records','commissionRecord-','012'),('performance_targets','performanceTarget-area','012'),
 ('performance_targets','performanceTarget-rep','012'),('contracts','contract-','012'),
 ('quotation_items','quotationItem-','01234578'),('quotations','quotation-','01234578'),
 ('discount_approval_steps','discountApprovalStep-','35'),
 ('discount_approval_requests','discountApprovalRequest-','35'),
 ('opportunity_activities','opportunityActivity-','012345678'),
 ('opportunity_products','opportunityProduct-','012345678'),
 ('opportunities','opportunity-','012345678'),('leads','lead-','012345678'),
 ('client_communications','clientCommunication-','012345678'),
 ('client_contacts','clientContact-tech','012345678'),('client_contacts','clientContact-','012345678'),
 ('clients','client-','012345678'),('stores','store-','012'),('distributors','distributor-','012'),
 ('products','product-','012345'),('territories','territory-','012'),
 ('employees','employee-','012'),('sales_reps','salesRep-','012'),('users','user-','012')
) WITH_ORDER(rel,stem,digits), lateral regexp_split_to_table(digits,'') n;
INSERT INTO plan(rel,val) VALUES ('tasks','DEMO-U1-task-field');
INSERT INTO plan(rel,key,val)
SELECT 'client_intelligence','client_id',val FROM plan WHERE rel='clients';
INSERT INTO plan(rel,val)
SELECT 'discount_approval_steps',id FROM discount_approval_steps WHERE level=2 AND action='pending'
 AND request_id IN (SELECT val FROM plan WHERE rel='discount_approval_requests');
INSERT INTO plan(rel,key,val)
SELECT 'product_physical_attrs','product_id',product_id FROM product_physical_attrs WHERE product_id IN (SELECT val FROM plan WHERE rel='products')
UNION ALL SELECT 'product_software_attrs','product_id',product_id FROM product_software_attrs WHERE product_id IN (SELECT val FROM plan WHERE rel='products');

CREATE TEMP TABLE protected_rows(rel text, data jsonb);
CREATE TEMP TABLE remaining(LIKE protected_rows);
DO $$
DECLARE r record; phase text; hits int;
BEGIN
 IF (SELECT count(*) FROM plan WHERE rel='discount_approval_steps')<>4 THEN RAISE EXCEPTION 'Review approval steps'; END IF;
 FOREACH phase IN ARRAY ARRAY['protected_rows','remaining'] LOOP
  FOR r IN SELECT tablename AS rel FROM pg_tables WHERE schemaname='public' LOOP
   EXECUTE format('INSERT INTO %I SELECT %L,to_jsonb(t) FROM public.%I t',phase,r.rel,r.rel);
  END LOOP;
  EXIT WHEN phase='remaining';
  IF (SELECT count(*) FROM plan)<>171 OR (SELECT count(DISTINCT rel) FROM plan)<>28 OR
     NOT EXISTS (SELECT FROM users WHERE lower(email)='pipi.kelana@intramedika.co.id' AND is_active AND role='SUPER_ADMIN')
  THEN RAISE EXCEPTION 'Review candidates and administrator'; END IF;
  IF (SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_array(t.rel,t.data) ORDER BY t.rel COLLATE "C",p.val COLLATE "C")::text,'UTF8')),'hex')
      FROM protected_rows t JOIN plan p ON p.rel=t.rel AND t.data->>p.key=p.val) IS DISTINCT FROM '43ee8be125fcb34531d231c9d0c61bf0a0a7c1b3ed8d362d1ba85156b82bb335'
  THEN RAISE EXCEPTION 'Candidate contents have changed. Stop for review.'; END IF;
  DELETE FROM protected_rows t USING plan p WHERE p.rel=t.rel AND t.data->>p.key=p.val;
  GET DIAGNOSTICS hits=ROW_COUNT;
  IF hits<>(SELECT count(*) FROM plan) THEN RAISE EXCEPTION 'Candidate list mismatch'; END IF;
  FOR r IN SELECT rel,key FROM plan GROUP BY rel,key ORDER BY
    CASE WHEN rel IN ('client_intelligence','product_physical_attrs','product_software_attrs') THEN 0 ELSE min(seq) END LOOP
    EXECUTE format('DELETE FROM public.%I t USING plan p WHERE p.rel=%L AND t.%I=p.val',r.rel,r.rel,r.key);
  END LOOP;
 END LOOP;
 IF EXISTS ((TABLE remaining EXCEPT ALL TABLE protected_rows) UNION ALL (TABLE protected_rows EXCEPT ALL TABLE remaining))
 THEN RAISE EXCEPTION 'Protected rows changed'; END IF;
END $$;
SELECT rel,count(*) FROM plan GROUP BY rel ORDER BY rel;
SELECT 'candidates',count(*) FROM plan;
SELECT 'protected',count(*) FROM remaining;
\if :{?apply}
COMMIT;
\echo COMMITTED-171
\else
ROLLBACK;
\echo REHEARSED-171
\endif
SELECT 'users, audit', (SELECT count(*) FROM users), (SELECT count(*) FROM audit_log_entries);
