/**
 * Guard for integration tests: refuse to run unless DATABASE_URL clearly points at a test database.
 * Call at the top of every integration test file.
 */
export function assertTestDatabase(): void {
  const url = process.env.DATABASE_URL ?? "";
  if (!/test/i.test(url)) {
    throw new Error("Integration tests need DATABASE_URL in .env.test pointing at a database whose name contains 'test'.");
  }
}
