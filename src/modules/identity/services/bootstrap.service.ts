import { auth } from "../config/auth";
import { runInTransaction } from "@/platform/database/transaction";
import { provisionAdmin } from "../repositories/bootstrap.repository";

export async function bootstrapSuperAdmin(email: string, password: string, name: string) {
  const [firstName = "", ...rest] = name.split(/\s+/);
  const lastName = rest.join(" ") || "Admin";
  const context = await auth.$context;
  const passwordHash = await context.password.hash(password);
  await runInTransaction(tx => provisionAdmin(tx, email, name, firstName, lastName, passwordHash));
}
