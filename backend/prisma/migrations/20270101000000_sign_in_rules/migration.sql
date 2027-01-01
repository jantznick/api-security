-- What a customer says counts as a sign-in, per service (ticket 37). Only adds.
ALTER TABLE "Service" ADD COLUMN "signInRules" JSONB, ADD COLUMN "signInRulesAt" TIMESTAMP(3);
