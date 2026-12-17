// Development/test seed data only. Never run against staging or production.
// Seed data is added together with the module that needs it.

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed a production database.");
  }
  console.log("Nothing to seed yet.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
