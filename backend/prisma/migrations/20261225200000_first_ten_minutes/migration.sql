-- How far a service is: connected, first request. Adds only: an older version keeps working.
ALTER TABLE "Service" ADD COLUMN "framework" TEXT,
ADD COLUMN "helloAt" TIMESTAMP(3),
ADD COLUMN "firstRequestAt" TIMESTAMP(3),
ADD COLUMN "lastRequestAt" TIMESTAMP(3);

UPDATE "Service" s SET "firstRequestAt" = e."first", "lastRequestAt" = e."last", "helloAt" = e."first"
FROM (SELECT "serviceId", MIN("firstSeenAt") AS "first", MAX("lastSeenAt") AS "last" FROM "Endpoint" GROUP BY 1) e
WHERE e."serviceId" = s."id";

-- Totals per day: sign-ups, first hello, first request, first finding.
CREATE TABLE "DailyTotal" (
    "day" DATE NOT NULL,
    "event" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyTotal_pkey" PRIMARY KEY ("day","event")
);
