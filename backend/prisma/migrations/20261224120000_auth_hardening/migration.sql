-- Sign-in tokens are now stored hashed; old plaintext ones (15-minute lifetime) are dropped.
DELETE FROM "MagicToken";
ALTER TABLE "MagicToken" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'link';
ALTER TABLE "MagicToken" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- Email ownership proof (sign-in code/link or invite link). Password sign-up does not set it.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
