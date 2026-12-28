-- AlterTable
ALTER TABLE "territories" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "opportunities_client_id_idx" ON "opportunities"("client_id");

-- CreateIndex
CREATE INDEX "opportunities_client_id_status_idx" ON "opportunities"("client_id", "status");
