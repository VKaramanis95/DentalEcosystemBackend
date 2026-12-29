import { prisma } from "@/platform/database/db";
import type { DbClient } from "@/platform/database/transaction";

/** Dentists a patient saved (29 Dec 2026). */
export interface FavoritesRepository {
  /** Saved dentist ids, newest first. */
  list(patientId: string, db?: DbClient): Promise<string[]>;
  count(patientId: string, db?: DbClient): Promise<number>;
  add(patientId: string, dentistId: string, db?: DbClient): Promise<void>;
  remove(patientId: string, dentistId: string, db?: DbClient): Promise<void>;
}

export class PrismaFavoritesRepository implements FavoritesRepository {
  async list(patientId: string, db: DbClient = prisma): Promise<string[]> {
    const rows = await db.favoriteDentist.findMany({ where: { patientId }, orderBy: { createdAt: "desc" }, select: { dentistId: true } });
    return rows.map((row) => row.dentistId);
  }

  count(patientId: string, db: DbClient = prisma): Promise<number> {
    return db.favoriteDentist.count({ where: { patientId } });
  }

  async add(patientId: string, dentistId: string, db: DbClient = prisma): Promise<void> {
    await db.favoriteDentist.upsert({ where: { patientId_dentistId: { patientId, dentistId } }, create: { patientId, dentistId }, update: {} });
  }

  async remove(patientId: string, dentistId: string, db: DbClient = prisma): Promise<void> {
    await db.favoriteDentist.deleteMany({ where: { patientId, dentistId } });
  }
}
