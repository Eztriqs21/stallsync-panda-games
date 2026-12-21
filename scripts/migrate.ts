import { createAppDb } from "../src/lib/db";

async function main() {
  const appDb = await createAppDb(process.env.DATABASE_URL || undefined, { migrate: true });
  console.log(`✅ Migrations applied (${appDb.dialect})`);
  await appDb.close();
}

main().catch((error) => {
  console.error("Migration failed", error);
  process.exit(1);
});
