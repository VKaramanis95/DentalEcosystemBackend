-- CreateEnum
CREATE TYPE "DentalSpecialty" AS ENUM ('GENERAL', 'ORTHODONTICS', 'PERIODONTICS', 'SURGERY', 'PEDIATRIC');

-- CreateTable
CREATE TABLE "dentist_profiles" (
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "specialty" "DentalSpecialty" NOT NULL,
    "phone" TEXT,
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "biography" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dentist_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "dentist_profiles_city_specialty_idx" ON "dentist_profiles"("city", "specialty");

-- AddForeignKey
ALTER TABLE "dentist_profiles" ADD CONSTRAINT "dentist_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
