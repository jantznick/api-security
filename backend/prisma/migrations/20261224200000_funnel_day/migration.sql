-- CreateTable
CREATE TABLE "FunnelDay" (
    "day" DATE NOT NULL,
    "event" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "campaign" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FunnelDay_pkey" PRIMARY KEY ("day","event","page","source","campaign")
);
