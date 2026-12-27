-- Someone said that this endpoint is meant to answer without sign-in: when, and who.
ALTER TABLE "Endpoint" ADD COLUMN "publicAt" TIMESTAMP(3), ADD COLUMN "publicBy" TEXT;
