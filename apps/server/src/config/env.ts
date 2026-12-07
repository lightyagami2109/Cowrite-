import { z } from "zod";

const DEV_JWT_SECRET = "dev-only-secret-change-me-dev-only-secret-change-me";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    HOST: z.string().default("0.0.0.0"),
    /** Comma-separated list of allowed browser origins. */
    CORS_ORIGIN: z.string().default("http://localhost:5173"),
    /**
     * Behind a proxy (Render, Vercel) so client IPs are read correctly:
     * "true", "false", or the number of proxy hops (e.g. 2 for Vercel -> Render).
     */
    TRUST_PROXY: z
      .string()
      .default("false")
      .transform((v, ctx): boolean | number => {
        if (v === "true") return true;
        if (v === "false") return false;
        if (/^\d+$/.test(v)) return Number(v);
        ctx.addIssue({ code: "custom", message: 'Use "true", "false" or a number of proxy hops' });
        return z.NEVER;
      }),

    /** Postgres connection string (Neon). Empty = local PGlite database in PGLITE_DIR. */
    DATABASE_URL: z.string().optional(),
    PGLITE_DIR: z.string().default(".data/pglite"),

    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters").default(DEV_JWT_SECRET),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** bcrypt cost. 10 is the minimum we accept; each +1 doubles the time. */
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
    /** Login / sign-up attempts allowed per IP per minute. */
    AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(10),

    MAX_MESSAGE_BYTES: z.coerce.number().int().positive().default(1_000_000),
    /** Largest image a user can upload (bytes). */
    MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(3 * 1024 * 1024),
    /** Images allowed per document (keeps the free database small). */
    MAX_IMAGES_PER_DOC: z.coerce.number().int().positive().default(100),
    /** Unload a document from RAM this long after its last user leaves (ms). */
    DOC_IDLE_MS: z.coerce.number().int().nonnegative().default(30_000),
    /** Automatic version snapshot at most this often while editing (ms). */
    AUTO_VERSION_MS: z.coerce.number().int().nonnegative().default(10 * 60_000),
    /** Automatic snapshots kept per document (named ones are always kept). */
    MAX_AUTO_VERSIONS: z.coerce.number().int().positive().default(30),

    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    if (!env.DATABASE_URL) {
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "Required in production" });
    }
    if (env.JWT_SECRET === DEV_JWT_SECRET) {
      ctx.addIssue({ code: "custom", path: ["JWT_SECRET"], message: "Set a real secret in production" });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  // Treat empty strings as "not set" so `.env` lines like DATABASE_URL= work.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  return envSchema.parse(cleaned);
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  try {
    return parseEnv(source);
  } catch (err) {
    if (err instanceof z.ZodError) {
      console.error("Invalid environment variables:\n" + z.prettifyError(err));
      process.exit(1);
    }
    throw err;
  }
}

/** "https://app.vercel.app/" and "https://app.vercel.app" are the same origin: browsers never send the slash. */
export function allowedOrigins(env: Pick<Env, "CORS_ORIGIN">): string[] {
  return env.CORS_ORIGIN.split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export const isProduction = (env: Env) => env.NODE_ENV === "production";
