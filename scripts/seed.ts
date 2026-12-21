import { getAppDb } from "../src/lib/db";
import { DEMO_STALL_NAME, ensureSeeded } from "../src/lib/db/seed";

async function main() {
  const appDb = await getAppDb();
  await ensureSeeded(appDb);
  const stalls = await appDb.db.selectFrom("stalls").select(["id", "name", "webhook_secret_prefix"]).execute();
  const txCount = await appDb.db.selectFrom("transactions").select((eb) => eb.fn.countAll<number>().as("count")).executeTakeFirst();
  console.log(`✅ Seeded ${stalls.length} stall(s), ${txCount?.count ?? 0} demo transactions`);
  for (const stall of stalls) console.log(`   • ${stall.name} (${stall.id}) · webhook key ${stall.webhook_secret_prefix}…`);
  if (!stalls.some((s) => s.name === DEMO_STALL_NAME)) console.warn("Demo stall was not created");
  await appDb.close();
}

main().catch((error) => {
  console.error("Seed failed", error);
  process.exit(1);
});
