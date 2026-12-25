-- Following up on contact messages in /admin. Adds only: an older version keeps working, and
-- messages it saves get their person when the newer one starts (lib/crm.js, linkMessages).
-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('new', 'contacted', 'call_booked', 'trial', 'won', 'lost');

-- CreateTable
CREATE TABLE "LeadPerson" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT,
    "status" "LeadStatus" NOT NULL DEFAULT 'new',
    "lostReason" TEXT,
    "nextStep" TEXT,
    "nextStepOn" DATE,
    "lastMessageAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadNote" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "prepared" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadNote_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ContactLead" ADD COLUMN     "personId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "LeadPerson_email_key" ON "LeadPerson"("email");

-- CreateIndex
CREATE INDEX "LeadNote_personId_idx" ON "LeadNote"("personId");

-- CreateIndex
CREATE INDEX "ContactLead_personId_idx" ON "ContactLead"("personId");

-- AddForeignKey
ALTER TABLE "ContactLead" ADD CONSTRAINT "ContactLead_personId_fkey" FOREIGN KEY ("personId") REFERENCES "LeadPerson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadNote" ADD CONSTRAINT "LeadNote_personId_fkey" FOREIGN KEY ("personId") REFERENCES "LeadPerson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
