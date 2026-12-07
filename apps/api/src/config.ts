import "dotenv/config"
import { z } from "zod"

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("postgresql://intercom:intercom@localhost:5432/intercom?schema=public"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  HUB_PUBLIC_URL: z.string().default("http://localhost:4000"),
  JWT_SECRET: z
    .string()
    .min(16)
    .default("dev-intercom-jwt-secret-change-me-in-production"),
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be a 64-char hex string (32 bytes)")
    .default("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
  ORDER_LOCK_TTL_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
  DEFAULT_SYNC_INTERVAL_SEC: z.coerce.number().int().min(10).max(3600).default(15),
  URGENT_ORDER_HOURS: z.coerce.number().positive().default(4),
  URGENT_ALERT_EMAIL: z.string().optional().default(""),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default("false")
    .transform((v) => v.toLowerCase() === "true"),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  SMTP_FROM: z.string().optional().default("Intercom WMS <noreply@intercom.local>"),
})

export const config = envSchema.parse(process.env)
