-- The patient's mobile phone for appointments (29 Dec 2026): asked at the first booking, seen only by the dentist of
-- an upcoming or recent visit (and staff).
CREATE TABLE "patient_contacts" (
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patient_contacts_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "patient_contacts_phone_check" CHECK ("phone" ~ '^\+[1-9][0-9]{7,14}$')
);

ALTER TABLE "patient_contacts" ADD CONSTRAINT "patient_contacts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
