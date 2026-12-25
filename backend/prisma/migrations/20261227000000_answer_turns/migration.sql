-- Only adds columns with a default.
ALTER TABLE "EndpointAnswerDay"
  ADD COLUMN "unread" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "partly" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "turns" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "endsRefused" BOOLEAN NOT NULL DEFAULT false;
