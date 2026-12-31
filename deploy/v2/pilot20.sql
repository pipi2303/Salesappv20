BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL TIME ZONE 'Asia/Jakarta';
SELECT 'Admin aktif pernah login',count(*) FROM users
 WHERE is_active AND role='SUPER_ADMIN' AND last_login_at IS NOT NULL;
SELECT 'Admin aktif dengan bukti pemulihan di log',count(*) FROM users u
 WHERE u.is_active AND u.role='SUPER_ADMIN' AND EXISTS
 (SELECT FROM audit_log_entries a WHERE a.entity_id=u.id AND a.action='recovery.complete');
WITH pilot AS (
 SELECT u.id,u.last_login_at,m.last_login_at AS manager_login,
 m.id IS NOT NULL AS managed,
 (SELECT count(*) FROM employees e WHERE e.email_kantor=u.email)=1 AS staff,
 r.id IS NOT NULL AS profile,
 EXISTS (SELECT FROM territories t WHERE t.assigned_user_id=u.id AND lower(trim(t.assigned_to))=u.email) AS area,
 EXISTS (SELECT FROM performance_targets p WHERE p.sales_rep_id=r.id AND p.target>0
   AND p.period=date_trunc('month',current_date)::date) AS quota
 FROM users u LEFT JOIN users m ON m.id=u.manager_id AND m.role='SALES_MANAGER' AND m.is_active
 LEFT JOIN sales_reps r ON r.email=u.email
 WHERE u.is_active AND u.role IN ('SALES_EXECUTIVE','SALES_REPRESENTATIVE')
)
SELECT 'Sales aktif',count(*),'profil lengkap untuk pilot',count(*) FILTER (WHERE managed AND staff AND profile AND area AND quota),
 'lengkap dan keduanya pernah login',count(*) FILTER (WHERE managed AND staff AND profile AND area AND quota
 AND last_login_at IS NOT NULL AND manager_login IS NOT NULL) FROM pilot;
COMMIT;
