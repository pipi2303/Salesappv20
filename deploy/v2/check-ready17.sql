-- Aggregate only. No staff names, amounts or email addresses are printed.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL TIME ZONE 'Asia/Jakarta';
SELECT 'Periode WIB',to_char(current_date,'YYYY-MM');
SELECT 'Akun aktif',role,count(*) FROM users WHERE is_active GROUP BY role ORDER BY role;
WITH sales AS (
  SELECT u.id,u.email,u.manager_id,r.id AS profile_id
  FROM users u LEFT JOIN sales_reps r ON r.email=u.email
  WHERE u.is_active AND u.role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE')
), active_managers AS (
  SELECT id FROM users WHERE is_active AND role='SALES_MANAGER'
), month_start AS (
  SELECT date_trunc('month',current_date)::date AS day
)
SELECT 'Sales aktif',count(*) FROM sales
UNION ALL SELECT 'Sales tanpa atasan aktif',count(*) FROM sales s WHERE NOT EXISTS
  (SELECT FROM active_managers m WHERE m.id=s.manager_id)
UNION ALL SELECT 'Sales tanpa tepat satu karyawan sesuai email',count(*) FROM sales s
  WHERE (SELECT count(*) FROM employees e WHERE e.email_kantor=s.email)<>1
UNION ALL SELECT 'Email karyawan ganda',count(*) FROM
  (SELECT lower(trim(email_kantor)) FROM employees WHERE trim(email_kantor)<>'' GROUP BY 1 HAVING count(*)>1) duplicates
UNION ALL SELECT 'Sales tanpa profil komisi',count(*) FROM sales WHERE profile_id IS NULL
UNION ALL SELECT 'Profil tanpa akun sales atau manajer aktif',count(*) FROM sales_reps r WHERE NOT EXISTS
  (SELECT FROM users u WHERE u.email=r.email AND u.is_active AND u.role IN ('SALES_MANAGER','SALES_EXECUTIVE','SALES_REPRESENTATIVE'))
UNION ALL SELECT 'Sales tanpa wilayah',count(*) FROM sales s WHERE NOT EXISTS
  (SELECT FROM territories t WHERE t.assigned_user_id=s.id)
UNION ALL SELECT 'Wilayah tanpa PIC aktif yang cocok',count(*) FROM territories t WHERE NOT EXISTS
  (SELECT FROM users u WHERE u.is_active AND u.id=t.assigned_user_id AND u.email=lower(trim(t.assigned_to)))
UNION ALL SELECT 'Sales tanpa target positif bulan ini',count(*) FROM sales s WHERE NOT EXISTS
  (SELECT FROM performance_targets t,month_start m WHERE t.sales_rep_id=s.profile_id AND t.period=m.day AND t.target>0)
UNION ALL SELECT 'Wilayah tanpa target positif bulan ini',count(*) FROM territories w WHERE NOT EXISTS
  (SELECT FROM performance_targets t,month_start m WHERE t.territory_id=w.id AND t.period=m.day AND t.target>0)
UNION ALL SELECT 'Periode target di luar tanggal 1',count(*) FROM performance_targets WHERE extract(day FROM period)<>1
UNION ALL SELECT 'Periode komisi di luar tanggal 1',count(*) FROM commission_records WHERE extract(day FROM period)<>1
UNION ALL SELECT 'Komisi dengan total atau tanggal bayar tidak konsisten',count(*) FROM commission_records
  WHERE total_commission<>base_commission+bonuses OR (status='paid')<>(payment_date IS NOT NULL);
SELECT CASE WHEN NOT EXISTS (SELECT FROM users WHERE is_active AND role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE'))
  THEN 'Belum ada sales aktif. Validasi operasional tim dengan data riil belum dapat dilakukan.'
  ELSE 'Tinjau angka di atas sesuai penugasan tim.' END;
COMMIT;
