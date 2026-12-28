-- Patient appointments (27 Dec 2026): instant booking with a listed dentist at an own address or a rented chair.

CREATE TYPE "AppointmentStatus" AS ENUM ('CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED');
CREATE TYPE "AppointmentCanceller" AS ENUM ('PATIENT', 'DENTIST', 'SYSTEM');

CREATE TABLE "appointments" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "dentistId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "rentalId" TEXT,
    "serviceCode" TEXT,
    "serviceName" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "priceFromMinor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'CONFIRMED',
    "patientNote" TEXT NOT NULL DEFAULT '',
    "cancelledBy" "AppointmentCanceller",
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "lateCancellation" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "appointments_time_check" CHECK ("startsAt" < "endsAt"),
    CONSTRAINT "appointments_duration_check" CHECK ("durationMinutes" BETWEEN 5 AND 480),
    CONSTRAINT "appointments_price_check" CHECK ("priceFromMinor" IS NULL OR "priceFromMinor" >= 0),
    CONSTRAINT "appointments_service_check" CHECK (("serviceCode" IS NULL) <> ("serviceName" IS NULL)),
    CONSTRAINT "appointments_not_self_check" CHECK ("patientId" <> "dentistId"),
    CONSTRAINT "appointments_cancel_check" CHECK (("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL)),
    CONSTRAINT "appointments_note_check" CHECK (char_length("patientNote") <= 500)
);

CREATE INDEX "appointments_dentistId_startsAt_idx" ON "appointments"("dentistId", "startsAt");
CREATE INDEX "appointments_patientId_startsAt_idx" ON "appointments"("patientId", "startsAt");
CREATE INDEX "appointments_locationId_startsAt_idx" ON "appointments"("locationId", "startsAt");
CREATE INDEX "appointments_rentalId_idx" ON "appointments"("rentalId");

ALTER TABLE "appointments" ADD CONSTRAINT "appointments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_dentistId_fkey" FOREIGN KEY ("dentistId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_rentalId_fkey" FOREIGN KEY ("rentalId") REFERENCES "chair_rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
