const DEV_AUTH_SECRET = "stallsync-local-development-secret-change-in-production";

export function env() {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  return {
    nodeEnv,
    isProd: nodeEnv === "production",
    authSecret: process.env.AUTH_SECRET || (nodeEnv === "production" ? "" : DEV_AUTH_SECRET),
    encryptionKey: process.env.APP_ENCRYPTION_KEY || process.env.AUTH_SECRET || DEV_AUTH_SECRET,
    databaseUrl: process.env.DATABASE_URL || "",
    appUrl: process.env.APP_URL || "",
    allowDemoLogin: process.env.ALLOW_DEMO_LOGIN !== "false",
    seedWebhookSecret: process.env.SEED_WEBHOOK_SECRET || "pgw_live_demo_panda_games_2026",
    seedDemoTransactions: process.env.SEED_DEMO_TRANSACTIONS !== "false",
    seedOwnerEmail: process.env.SEED_OWNER_EMAIL || "owner@pandagames.demo",
    resendApiKey: process.env.RESEND_API_KEY || "",
    magicLinkFrom: process.env.MAGIC_LINK_FROM || "StallSync <onboarding@resend.dev>",
    webhookLockTimeoutMs: Number(process.env.WEBHOOK_LOCK_TIMEOUT_MS || 2500),
    version: "1.0.0",
  };
}
