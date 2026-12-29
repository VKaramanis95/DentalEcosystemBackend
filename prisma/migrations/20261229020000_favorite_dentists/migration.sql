-- Patients save dentists they like (29 Dec 2026), to book again quickly.
CREATE TABLE "favorite_dentists" (
    "patientId" TEXT NOT NULL,
    "dentistId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "favorite_dentists_pkey" PRIMARY KEY ("patientId", "dentistId"),
    CONSTRAINT "favorite_dentists_not_self_check" CHECK ("patientId" <> "dentistId")
);

CREATE INDEX "favorite_dentists_patientId_createdAt_idx" ON "favorite_dentists"("patientId", "createdAt");

ALTER TABLE "favorite_dentists" ADD CONSTRAINT "favorite_dentists_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "favorite_dentists" ADD CONSTRAINT "favorite_dentists_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
