import { PrismaDirectoryRepository } from "./repositories/directory.repository";
import { DirectoryService } from "./services/directory.service";

export const directoryService = new DirectoryService({ directory: new PrismaDirectoryRepository() });

/** appointments: a listed dentist (addresses, patient hours, rental blocks, services) or null. */
export const getListedDentist = directoryService.listed.bind(directoryService);
