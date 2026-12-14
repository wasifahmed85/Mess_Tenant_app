import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  /** Comma separated list of allowed browser origins. */
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  APP_NAME: z.string().default("MessMate"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    "Invalid environment:\n" + parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n"),
  );
}

export const env = { ...parsed.data, origins: parsed.data.WEB_ORIGIN.split(",").map((s) => s.trim()) };
