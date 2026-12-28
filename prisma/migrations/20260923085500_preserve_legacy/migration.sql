-- Earlier Salesapp databases may have populated columns that the historical
-- physical-only migrations drop. Existing Onduline installations skip both.
DO $$
BEGIN
  IF to_regclass('public.product_software_attrs') IS NOT NULL THEN
    CREATE TABLE "_legacy_software" AS
      SELECT p.id, a.license_tier, a.billing_cycle::text AS cycle, a.modules,
             a.seat_limit, a.deployment_type::text AS deployment
      FROM products p LEFT JOIN product_software_attrs a ON a.product_id = p.id
      WHERE p.product_type::text = 'software' OR a.product_id IS NOT NULL;
  END IF;
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public'
             AND table_name='clients' AND column_name='id_satusehat') THEN
    CREATE TABLE IF NOT EXISTS legacy_client_health AS
      SELECT id, id_satusehat, id_faskes_bpjs, status_akreditasi, volume_pasien, jumlah_tempat_tidur
      FROM clients WHERE num_nonnulls(id_satusehat, id_faskes_bpjs, status_akreditasi, volume_pasien, jumlah_tempat_tidur) > 0;
  END IF;
END $$;
