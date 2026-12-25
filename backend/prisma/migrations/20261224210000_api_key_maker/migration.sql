-- Who made an API key. Adds only: an older version keeps working.
ALTER TABLE "ApiKey" ADD COLUMN "createdById" TEXT;
CREATE INDEX "ApiKey_createdById_idx" ON "ApiKey"("createdById");
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
