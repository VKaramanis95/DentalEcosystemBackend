import { describe, expect, it } from "vitest";
import { FavoritesService, MAX_FAVORITES } from "@/modules/appointments/services/favorites.service";
import type { FavoritesRepository } from "@/modules/appointments/repositories/favorites.repository";
import type { DirectoryProfile } from "@/modules/directory";
import { buildUser } from "../../helpers/users";

class InMemoryFavorites implements FavoritesRepository {
  rows: { patientId: string; dentistId: string }[] = [];
  async list(patientId: string) {
    return this.rows.filter((row) => row.patientId === patientId).map((row) => row.dentistId).reverse();
  }
  async count(patientId: string) {
    return (await this.list(patientId)).length;
  }
  async add(patientId: string, dentistId: string) {
    this.rows.push({ patientId, dentistId });
  }
  async remove(patientId: string, dentistId: string) {
    this.rows = this.rows.filter((row) => !(row.patientId === patientId && row.dentistId === dentistId));
  }
}

const dentist = (id: string) => ({ id, displayName: `Dr ${id}` }) as DirectoryProfile;

describe("FavoritesService", () => {
  it("saves listed dentists once, lists those still listed newest first, removes, and is for patients only", async () => {
    const listed = new Set(["d1", "d2", "d3"]);
    const repo = new InMemoryFavorites();
    const service = new FavoritesService({ favorites: repo, listedDentist: async (id) => (listed.has(id) ? dentist(id) : null) });
    const patient = buildUser({ accountType: "PATIENT" });

    await service.add(patient, "d1");
    await service.add(patient, "d2");
    await service.add(patient, "d2");
    await expect(service.add(patient, "nobody")).rejects.toMatchObject({ code: "BOOKING_NOT_FOUND" });
    expect(await service.ids(patient)).toEqual(["d2", "d1"]);
    listed.delete("d1"); // no longer listed: kept saved, left out of the list
    expect((await service.list(patient)).map((item) => item.id)).toEqual(["d2"]);
    expect(await service.ids(patient)).toEqual(["d2", "d1"]);
    await service.remove(patient, "d2");
    expect(await service.ids(patient)).toEqual(["d1"]);
    await expect(service.ids(buildUser({ accountType: "DENTIST" }))).rejects.toMatchObject({ code: "APPOINTMENT_PATIENTS_ONLY" });
  });

  it("keeps at most 50", async () => {
    const repo = new InMemoryFavorites();
    const patient = buildUser({ accountType: "PATIENT" });
    for (let i = 0; i < MAX_FAVORITES; i += 1) repo.rows.push({ patientId: patient.id, dentistId: `x${i}` });
    const service = new FavoritesService({ favorites: repo, listedDentist: async (id) => dentist(id) });
    await expect(service.add(patient, "one-more")).rejects.toMatchObject({ code: "FAVORITES_LIMIT", details: { limit: 50 } });
  });
});
