import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";
import { DentistProfile, type DentistProfileProps, type ProfileLanguage } from "../models/dentist-profile.model";

/** The only place that reads and writes dentist profiles through Prisma. */
export interface DentistProfilesRepository {
  findByUserId(userId: string, db?: DbClient): Promise<DentistProfile | null>;
  /** Creates the profile on the first save, updates it afterwards. */
  upsert(userId: string, values: Omit<DentistProfileProps, "userId" | "createdAt" | "updatedAt">, db?: DbClient): Promise<DentistProfile>;
}

const SELECT = {
  userId: true,
  displayName: true,
  city: true,
  specialty: true,
  phone: true,
  languages: true,
  biography: true,
  displayNameLatin: true,
  biographyEn: true,
  createdAt: true,
  updatedAt: true,
} as const;

type Row = Omit<DentistProfileProps, "languages"> & { languages: string[] };
const toModel = (row: Row): DentistProfile => DentistProfile.fromPersistence({ ...row, languages: row.languages as ProfileLanguage[] });

export class PrismaDentistProfilesRepository implements DentistProfilesRepository {
  async findByUserId(userId: string, db: DbClient = prisma): Promise<DentistProfile | null> {
    const row = await db.dentistProfile.findUnique({ where: { userId }, select: SELECT });
    return row ? toModel(row) : null;
  }

  async upsert(userId: string, values: Omit<DentistProfileProps, "userId" | "createdAt" | "updatedAt">, db: DbClient = prisma): Promise<DentistProfile> {
    const row = await db.dentistProfile.upsert({
      where: { userId },
      create: { userId, ...values },
      update: values,
      select: SELECT,
    });
    return toModel(row);
  }
}
