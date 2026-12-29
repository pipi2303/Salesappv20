-- CreateTable
CREATE TABLE "report_runs" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_runs_itemId_createdAt_idx" ON "report_runs"("itemId", "createdAt");

-- AddForeignKey
ALTER TABLE "report_runs" ADD CONSTRAINT "report_runs_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "workspace_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "report_runs" ("id","itemId","name","topic","source","result","createdAt")
SELECT 'existing-' || "id","id","name","topic",'existing',"result","lastRun"
FROM "workspace_items" WHERE "kind"='report' AND "lastRun" IS NOT NULL AND jsonb_typeof("result")='array';
