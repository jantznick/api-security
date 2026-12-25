-- Answers and sensitive fields, counted per endpoint, day and kind of sign-in (ticket 584).
-- Adds only: an older version keeps working.
CREATE TABLE "EndpointAnswerDay" (
    "endpointId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "signIn" TEXT NOT NULL,
    "ok" INTEGER NOT NULL DEFAULT 0,
    "refused" INTEGER NOT NULL DEFAULT 0,
    "other" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "firstOkAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastRefusedAt" TIMESTAMP(3),

    CONSTRAINT "EndpointAnswerDay_pkey" PRIMARY KEY ("endpointId","day","signIn")
);

CREATE TABLE "EndpointFieldDay" (
    "endpointId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "fieldPath" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "byValue" BOOLEAN NOT NULL DEFAULT false,
    "notSignedIn" INTEGER NOT NULL DEFAULT 0,
    "signedIn" INTEGER NOT NULL DEFAULT 0,
    "unsure" INTEGER NOT NULL DEFAULT 0,
    "inErrors" INTEGER NOT NULL DEFAULT 0,
    "lastAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EndpointFieldDay_pkey" PRIMARY KEY ("endpointId","day","fieldPath","category")
);

CREATE INDEX "EndpointAnswerDay_day_idx" ON "EndpointAnswerDay"("day");
CREATE INDEX "EndpointFieldDay_day_idx" ON "EndpointFieldDay"("day");

ALTER TABLE "EndpointAnswerDay" ADD CONSTRAINT "EndpointAnswerDay_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "Endpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EndpointFieldDay" ADD CONSTRAINT "EndpointFieldDay_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "Endpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;
