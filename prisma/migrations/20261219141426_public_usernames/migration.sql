-- CreateEnum
CREATE TYPE "UsernameState" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "public_usernames" (
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "state" "UsernameState" NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "rejectionReason" TEXT,
    "approvedUsername" TEXT,
    "approvedNormalized" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "public_usernames_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "public_usernames_normalized_key" ON "public_usernames"("normalized");

-- CreateIndex
CREATE UNIQUE INDEX "public_usernames_approvedNormalized_key" ON "public_usernames"("approvedNormalized");

-- CreateIndex
CREATE INDEX "public_usernames_state_submittedAt_idx" ON "public_usernames"("state", "submittedAt");

-- AddForeignKey
ALTER TABLE "public_usernames" ADD CONSTRAINT "public_usernames_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public_usernames" ADD CONSTRAINT "public_usernames_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
