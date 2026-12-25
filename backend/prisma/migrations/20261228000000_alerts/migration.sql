-- Alerts to email and Slack (ticket 588). Only adds.

ALTER TABLE "Plan" ADD COLUMN "slackAlerts" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Plan" SET "slackAlerts" = true WHERE "slug" IN ('pro', 'enterprise');
ALTER TABLE "Organization" ADD COLUMN "slackAlerts" BOOLEAN;

ALTER TABLE "AlertTarget"
  ADD COLUMN "hint" TEXT,
  ADD COLUMN "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "retryAt" TIMESTAMP(3),
  ADD COLUMN "busyUntil" TIMESTAMP(3);

ALTER TABLE "AlertSent" ADD COLUMN "targetId" TEXT;
CREATE INDEX "AlertSent_targetId_sentAt_idx" ON "AlertSent"("targetId", "sentAt");

CREATE TABLE "AlertTold" (
    "targetId" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "before" TIMESTAMP(3),

    CONSTRAINT "AlertTold_pkey" PRIMARY KEY ("targetId", "findingId")
);
CREATE INDEX "AlertTold_findingId_idx" ON "AlertTold"("findingId");
ALTER TABLE "AlertTold" ADD CONSTRAINT "AlertTold_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "AlertTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlertTold" ADD CONSTRAINT "AlertTold_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Email is on for whoever made a service, from now on: "since" is this moment, so nobody gets old findings.
INSERT INTO "AlertTarget" ("id", "serviceId", "kind", "userId")
SELECT gen_random_uuid()::text, "id", 'email', "createdById" FROM "Service" WHERE "createdById" IS NOT NULL
ON CONFLICT DO NOTHING;
