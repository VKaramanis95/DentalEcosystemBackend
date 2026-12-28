import { buildPageMeta, toSkipTake, type PageMeta } from "@/platform/validation/pagination";
import { NotFoundError } from "@/platform/errors/app.errors";
import type { DbClient } from "@/platform/database/transaction";
import type { ServiceCode } from "@/modules/practices";
import { idFromSlug, parseArea, type DirectoryDentist, type DirectoryProfile } from "../models/directory.model";
import type { DirectoryRepository, MapPin } from "../repositories/directory.repository";

export interface DirectorySearch {
  q?: string;
  area?: string;
  specialty?: string;
  service?: ServiceCode;
  language?: string;
  page: number;
  limit: number;
}

/** "Find a dentist": public search and profiles. Whether the visitor is signed in only changes which prices they see. */
export class DirectoryService {
  constructor(private readonly deps: { directory: DirectoryRepository }) {}

  async search(query: DirectorySearch): Promise<{ items: DirectoryDentist[]; pins: MapPin[]; meta: PageMeta }> {
    const { items, total, pins } = await this.deps.directory.search(
      { q: query.q, area: parseArea(query.area), specialty: query.specialty, service: query.service, language: query.language },
      toSkipTake(query),
    );
    return { items, pins, meta: buildPageMeta(query, total) };
  }

  /** A listed dentist by link ("name-<id>") or id; 404 for anyone not listed (no hint whether the account exists). */
  async findBySlug(slug: string): Promise<DirectoryProfile> {
    const id = idFromSlug(slug);
    const dentist = id ? await this.deps.directory.findDentist(id) : null;
    if (!dentist) throw new NotFoundError("Dentist");
    return dentist;
  }

  /** A listed dentist by id with their addresses, hours, rental blocks and services, or null (for booking). */
  listed(id: string, now?: Date, db?: DbClient): Promise<DirectoryProfile | null> {
    return this.deps.directory.findDentist(id, now, db);
  }

  areas() {
    return this.deps.directory.areas();
  }
}
