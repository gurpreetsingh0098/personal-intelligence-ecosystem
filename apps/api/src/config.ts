import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WEB_ORIGIN: z.string().url().default("http://127.0.0.1:5173"),
  PROCESSOR_URL: z.string().url().default("http://127.0.0.1:8100"),
  MEDIA_PROCESSOR_URL: z.string().url().default("http://127.0.0.1:8101"),
  MARIADB_HOST: z.string().min(1).default("127.0.0.1"),
  MARIADB_PORT: z.coerce.number().int().min(1).max(65535).default(3307),
  MARIADB_DATABASE: z.string().min(1).default("personal_intelligence"),
  MARIADB_USER: z.string().min(1).default("app"),
  MARIADB_PASSWORD: z.string().min(1),
  MARIADB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).default(10),
  ASSET_STORAGE_ROOT: z.string().trim().min(1).default("../../.data/assets"),
  ASSET_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(5 * 1024 * 1024 * 1024)
    .default(512 * 1024 * 1024),
});

const result = environmentSchema.safeParse(process.env);
if (!result.success) {
  const formatted = result.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid application configuration: ${formatted}`);
}

export type AppConfig = z.infer<typeof environmentSchema>;
export const appConfig: AppConfig = result.data;
