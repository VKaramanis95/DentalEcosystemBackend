-- CreateTable
CREATE TABLE "professional_licences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "registrationNumber" TEXT NOT NULL,
    "issuingBody" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "professional_licences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "professional_licences_userId_submittedAt_idx" ON "professional_licences"("userId", "submittedAt");

-- CreateIndex
CREATE INDEX "professional_licences_status_submittedAt_idx" ON "professional_licences"("status", "submittedAt");

-- AddForeignKey
ALTER TABLE "professional_licences" ADD CONSTRAINT "professional_licences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professional_licences" ADD CONSTRAINT "professional_licences_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
