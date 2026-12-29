CREATE TABLE "knowledge_articles" (
  "id" TEXT PRIMARY KEY,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "type" TEXT NOT NULL CHECK ("type" IN ('document','video','faq')),
  "content" TEXT NOT NULL,
  "url" TEXT,
  "file" BYTEA,
  "views" INTEGER NOT NULL DEFAULT 0,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
