-- The findings page, and what alerts (ticket 588) will need. Adds only: an older version keeps working.
-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('open', 'checking', 'fixed', 'accepted');

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "firstFindingAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Finding" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "check" TEXT NOT NULL,
    "status" "FindingStatus" NOT NULL DEFAULT 'open',
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "why" TEXT NOT NULL,
    "proof" TEXT NOT NULL,
    "fix" TEXT NOT NULL,
    "kinds" JSONB NOT NULL DEFAULT '[]',
    "times" INTEGER NOT NULL DEFAULT 0,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "timesOpened" INTEGER NOT NULL DEFAULT 1,
    "fixedAt" TIMESTAMP(3),
    "cleanRefused" INTEGER NOT NULL DEFAULT 0,
    "cleanAnswers" INTEGER NOT NULL DEFAULT 0,
    "cleanFrom" TIMESTAMP(3),
    "alsoRefuses" BOOLEAN NOT NULL DEFAULT false,
    "markedAt" TIMESTAMP(3),
    "badSinceMark" INTEGER NOT NULL DEFAULT 0,
    "acceptReason" TEXT,
    "acceptNote" TEXT,
    "acceptUntil" TIMESTAMP(3),
    "acceptedKinds" JSONB NOT NULL DEFAULT '[]',
    "alertedAt" TIMESTAMP(3),

    CONSTRAINT "Finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FindingChange" (
    "id" TEXT NOT NULL,
    "findingId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "from" "FindingStatus",
    "to" "FindingStatus" NOT NULL,
    "userId" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "until" TIMESTAMP(3),

    CONSTRAINT "FindingChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertTarget" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "userId" TEXT,
    "address" TEXT,
    "on" BOOLEAN NOT NULL DEFAULT true,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "stoppedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertSent" (
    "id" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "findingIds" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "AlertSent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Finding_serviceId_status_idx" ON "Finding"("serviceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Finding_endpointId_check_key" ON "Finding"("endpointId", "check");

-- CreateIndex
CREATE INDEX "FindingChange_findingId_at_idx" ON "FindingChange"("findingId", "at");

-- CreateIndex
CREATE INDEX "AlertTarget_userId_idx" ON "AlertTarget"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AlertTarget_serviceId_kind_userId_key" ON "AlertTarget"("serviceId", "kind", "userId");

-- CreateIndex
CREATE INDEX "AlertSent_serviceId_sentAt_idx" ON "AlertSent"("serviceId", "sentAt");

-- CreateIndex
CREATE INDEX "AlertSent_sentAt_idx" ON "AlertSent"("sentAt");

-- CreateIndex
CREATE INDEX "Service_createdById_idx" ON "Service"("createdById");

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Finding" ADD CONSTRAINT "Finding_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "Endpoint"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FindingChange" ADD CONSTRAINT "FindingChange_findingId_fkey" FOREIGN KEY ("findingId") REFERENCES "Finding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertTarget" ADD CONSTRAINT "AlertTarget_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertTarget" ADD CONSTRAINT "AlertTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertSent" ADD CONSTRAINT "AlertSent_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

