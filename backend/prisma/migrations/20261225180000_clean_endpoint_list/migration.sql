-- Requests the app has no route for: one total per service, day and status.
CREATE TABLE "UnmatchedDay" (
    "serviceId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "UnmatchedDay_pkey" PRIMARY KEY ("serviceId","day","status")
);
CREATE INDEX "UnmatchedDay_day_idx" ON "UnmatchedDay"("day");
ALTER TABLE "UnmatchedDay" ADD CONSTRAINT "UnmatchedDay_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Endpoints that were called but are over the plan's limit.
CREATE TABLE "UncheckedEndpoint" (
    "serviceId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "pathTemplate" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UncheckedEndpoint_pkey" PRIMARY KEY ("serviceId","method","pathTemplate")
);
CREATE INDEX "UncheckedEndpoint_lastSeenAt_idx" ON "UncheckedEndpoint"("lastSeenAt");
ALTER TABLE "UncheckedEndpoint" ADD CONSTRAINT "UncheckedEndpoint_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pages that never existed were stored as endpoints (/wp-login.php, /.env). Keep their counts, drop the rows.
CREATE TEMP TABLE "never_there" AS
SELECT e.* FROM "Endpoint" e
WHERE e."statusCodes" <> '{}'::jsonb
  AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(e."statusCodes") AS code WHERE code NOT IN ('404', '405'));

INSERT INTO "UnmatchedDay" ("serviceId", "day", "status", "count")
SELECT e."serviceId", e."lastSeenAt"::date, s.key, SUM(s.value::int)
FROM "never_there" e, jsonb_each_text(e."statusCodes") AS s
GROUP BY 1, 2, 3;

DELETE FROM "TrafficEdge" t USING "never_there" e
WHERE t."serviceId" = e."serviceId" AND t."method" = e."method" AND t."pathTemplate" = e."pathTemplate";
DELETE FROM "InventoryEvent" v USING "never_there" e WHERE v."endpointId" = e."id";
DELETE FROM "Endpoint" p USING "never_there" e WHERE p."id" = e."id";
DROP TABLE "never_there";

-- users[0].email and users[1].email are one field: keep the row seen last.
DELETE FROM "Signal" a USING "Signal" b
WHERE a."endpointId" = b."endpointId" AND a."type" = b."type" AND a."category" = b."category" AND a."id" <> b."id"
  AND regexp_replace(a."fieldPath", '\[\d+\]', '[]', 'g') = regexp_replace(b."fieldPath", '\[\d+\]', '[]', 'g')
  AND (a."lastSeenAt", a."id") < (b."lastSeenAt", b."id");
UPDATE "Signal" SET "fieldPath" = regexp_replace("fieldPath", '\[\d+\]', '[]', 'g') WHERE "fieldPath" ~ '\[\d+\]';
