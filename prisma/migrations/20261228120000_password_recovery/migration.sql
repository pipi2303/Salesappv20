CREATE TABLE "password_resets" (
  "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL UNIQUE,
  "issued_at" TIMESTAMP(3) NOT NULL,
  "user_version" TIMESTAMP(3) NOT NULL
);
