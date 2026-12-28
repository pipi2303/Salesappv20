CREATE TYPE "ProductType" AS ENUM ('software', 'physical');
CREATE TYPE "BillingCycle" AS ENUM ('monthly', 'yearly', 'one-time');
CREATE TYPE "DeploymentType" AS ENUM ('cloud', 'on-premise', 'hybrid');
ALTER TABLE "products" ADD COLUMN "product_type" "ProductType" NOT NULL DEFAULT 'physical';
CREATE TABLE "product_software_attrs" (
    "product_id" TEXT NOT NULL,
    "license_tier" TEXT,
    "billing_cycle" "BillingCycle",
    "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seat_limit" INTEGER,
    "deployment_type" "DeploymentType",

    CONSTRAINT "product_software_attrs_pkey" PRIMARY KEY ("product_id")
);
CREATE INDEX "products_product_type_idx" ON "products"("product_type");
ALTER TABLE "product_software_attrs" ADD CONSTRAINT "product_software_attrs_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF to_regclass('public._legacy_software') IS NOT NULL THEN
    UPDATE products SET product_type = 'software' WHERE id IN (SELECT id FROM _legacy_software);
    INSERT INTO product_software_attrs(product_id, license_tier, billing_cycle, modules, seat_limit, deployment_type)
    SELECT id, license_tier, cycle::"BillingCycle", COALESCE(modules, ARRAY[]::text[]),
           seat_limit, deployment::"DeploymentType" FROM _legacy_software;
    DROP TABLE _legacy_software;
  END IF;
END $$;
