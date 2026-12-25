import { PrismaDirectoryRepository } from "./repositories/directory.repository";
import { DirectoryService } from "./services/directory.service";

export const directoryService = new DirectoryService({ directory: new PrismaDirectoryRepository() });
