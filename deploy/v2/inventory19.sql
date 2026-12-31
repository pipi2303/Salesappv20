-- Aggregate only. Rows without a marker are unclassified, never approved automatically.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='2s';
SELECT 'Akun aktif',role,count(*) FROM users WHERE is_active GROUP BY role ORDER BY role;
SELECT 'Akun nonaktif',count(*) FROM users WHERE NOT is_active;
SELECT 'Sales aktif tanpa profil',count(*) FROM users u WHERE u.is_active
 AND u.role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE')
 AND NOT EXISTS (SELECT FROM sales_reps r WHERE r.email=u.email);
SELECT 'Sales aktif tanpa karyawan unik',count(*) FROM users u WHERE u.is_active
 AND u.role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE')
 AND (SELECT count(*) FROM employees e WHERE e.email_kantor=u.email)<>1;
SELECT 'Peluang tanpa pemilik aktif',count(*) FROM opportunities o
 WHERE NOT EXISTS (SELECT FROM users u WHERE u.id=o.owner_id AND u.is_active);
SELECT 'Tugas tanpa pemilik aktif',count(*) FROM tasks t
 WHERE NOT EXISTS (SELECT FROM users u WHERE u.id=t.owner_id AND u.is_active);
SELECT 'Profil sales tanpa akun aktif',count(*) FROM sales_reps r
 WHERE NOT EXISTS (SELECT FROM users u WHERE u.email=r.email AND u.is_active);
SELECT 'Kolom relasi tersedia',count(*),'dari 5' FROM information_schema.columns
 WHERE table_schema='public' AND (table_name,column_name) IN
 (('users','manager_id'),('territories','assigned_user_id'),('leads','created_by_id'),
  ('contracts','created_by_id'),('demos','created_by_id'));
SELECT 'Tabel','Total','ID DEMO-U1','ID lain (perlu tinjauan)';
SELECT format('SELECT %L,count(*),count(*) FILTER(WHERE id::text LIKE %L),count(*) FILTER(WHERE id::text NOT LIKE %L) FROM public.%I',
  table_name,'DEMO-U1-%','DEMO-U1-%',table_name)
 FROM information_schema.columns WHERE table_schema='public' AND column_name='id'
 AND table_name IN ('users','employees','sales_reps','territories','products','product_categories',
 'product_families','distributors','stores','clients','client_contacts','client_intelligence',
 'client_communications','leads','opportunities','opportunity_products','opportunity_activities',
 'tasks','demos','quotations','quotation_items','contracts','discount_approval_requests',
 'discount_approval_steps','performance_targets','commission_records','workspace_items','report_runs')
 ORDER BY table_name
\gexec
COMMIT;
