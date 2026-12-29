import type { UserRead as User } from "@/modules/identity";
import type { DirectoryProfile } from "@/modules/directory";
import type { DbClient } from "@/platform/database/transaction";
import { BookingOptionNotFoundError, FavoritesLimitError, PatientsOnlyError } from "../errors/appointments.errors";
import type { FavoritesRepository } from "../repositories/favorites.repository";

/** A patient keeps at most this many saved dentists. */
export const MAX_FAVORITES = 50;

export interface FavoritesServiceDeps {
  favorites: FavoritesRepository;
  /** A dentist as listed in "Find a dentist", or null when not listed (any more). */
  listedDentist: (id: string, now?: Date, db?: DbClient) => Promise<DirectoryProfile | null>;
  now?: () => Date;
}

/**
 * Favourite dentists (29 Dec 2026): a patient saves a listed dentist (the heart on the card and profile) to find them
 * and book again quickly. Only the patient sees them; dentists no longer listed are left out of the list (kept saved).
 */
export class FavoritesService {
  constructor(private readonly deps: FavoritesServiceDeps) {}

  /** The saved dentists still listed, newest first, as search cards. */
  async list(user: User): Promise<DirectoryProfile[]> {
    assertPatient(user);
    const now = this.deps.now?.() ?? new Date();
    const found = await Promise.all((await this.deps.favorites.list(user.id)).map((id) => this.deps.listedDentist(id, now)));
    return found.filter((dentist): dentist is DirectoryProfile => dentist !== null);
  }

  /** The saved ids (for the hearts). */
  async ids(user: User): Promise<string[]> {
    assertPatient(user);
    return this.deps.favorites.list(user.id);
  }

  async add(user: User, dentistId: string): Promise<void> {
    assertPatient(user);
    if (!(await this.deps.listedDentist(dentistId, this.deps.now?.() ?? new Date()))) throw new BookingOptionNotFoundError("DENTIST");
    const saved = await this.deps.favorites.list(user.id);
    if (saved.includes(dentistId)) return;
    if (saved.length >= MAX_FAVORITES) throw new FavoritesLimitError(MAX_FAVORITES);
    await this.deps.favorites.add(user.id, dentistId);
  }

  async remove(user: User, dentistId: string): Promise<void> {
    assertPatient(user);
    await this.deps.favorites.remove(user.id, dentistId);
  }
}

function assertPatient(user: User): void {
  if (user.accountType !== "PATIENT") throw new PatientsOnlyError();
}
