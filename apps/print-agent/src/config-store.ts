import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { z } from "zod"

export const ScaleOverrideSchema = z.enum(["auto", "fit", "shrink", "noscale"]).default("auto")
export type ScaleOverride = z.infer<typeof ScaleOverrideSchema>

export const OrientationOverrideSchema = z.enum(["auto", "portrait", "landscape"]).default("auto")
export type OrientationOverride = z.infer<typeof OrientationOverrideSchema>

export const PrinterProfileSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  hubUrl: z.string().url(),
  token: z.string().min(8),
  printerName: z.string().min(1),
  enabled: z.boolean().default(true),
  dryRun: z.boolean().default(false),
  outputDir: z.string().default("./printed-labels"),
  mediaOption: z.string().default("w288h432"),
  scaleOverride: ScaleOverrideSchema,
  orientation: OrientationOverrideSchema,
  paperName: z.string().default(""),
})
export type PrinterProfile = z.infer<typeof PrinterProfileSchema>

export const MultiAgentConfigSchema = z.object({
  version: z.literal(2).default(2),
  uiPort: z.number().int().min(1024).max(65535).default(4123),
  printers: z.array(PrinterProfileSchema).default([]),
})
export type MultiAgentConfig = z.infer<typeof MultiAgentConfigSchema>

// Legacy v1 single-printer config schema (migrated automatically to v2)
const LegacyAgentConfigSchema = z.object({
  hubUrl: z.string().url(),
  token: z.string().min(8),
  printerName: z.string().min(1),
  dryRun: z.boolean().default(false),
  outputDir: z.string().default("./printed-labels"),
  mediaOption: z.string().default("w288h432"),
})

export function isPackagedBinary(): boolean {
  return Boolean((process as unknown as { pkg?: unknown }).pkg)
}

export function getConfigFilePath(): string {
  if (process.env.PRINT_AGENT_CONFIG_PATH) {
    return process.env.PRINT_AGENT_CONFIG_PATH
  }
  const baseDir = isPackagedBinary() ? dirname(process.execPath) : process.cwd()
  return join(baseDir, "intercom-agent.json")
}

export function loadMultiAgentConfig(configPath = getConfigFilePath()): MultiAgentConfig {
  if (!existsSync(configPath)) {
    return MultiAgentConfigSchema.parse({ version: 2, uiPort: 4123, printers: [] })
  }

  try {
    const raw = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>

    // v2 format (must explicitly have version === 2 or printers array)
    if (raw.version === 2 || Array.isArray(raw.printers)) {
      const parsedV2 = MultiAgentConfigSchema.safeParse(raw)
      if (parsedV2.success) {
        return parsedV2.data
      }
    }

    // Migrate legacy v1 single-printer config automatically
    const parsedV1 = LegacyAgentConfigSchema.safeParse(raw)
    if (parsedV1.success) {
      const migrated: MultiAgentConfig = {
        version: 2,
        uiPort: 4123,
        printers: [
          {
            id: randomUUID(),
            label: parsedV1.data.printerName,
            hubUrl: parsedV1.data.hubUrl.replace(/\/+$/, ""),
            token: parsedV1.data.token,
            printerName: parsedV1.data.printerName,
            enabled: true,
            dryRun: parsedV1.data.dryRun,
            outputDir: parsedV1.data.outputDir,
            mediaOption: parsedV1.data.mediaOption,
            scaleOverride: "auto",
            orientation: "auto",
            paperName: "",
          },
        ],
      }
      saveMultiAgentConfig(migrated, configPath)
      return migrated
    }
  } catch {
    // Fall back to empty config if corrupted
  }

  return MultiAgentConfigSchema.parse({ version: 2, uiPort: 4123, printers: [] })
}

export function saveMultiAgentConfig(
  cfg: MultiAgentConfig,
  configPath = getConfigFilePath()
): string {
  const clean = MultiAgentConfigSchema.parse(cfg)
  writeFileSync(configPath, JSON.stringify(clean, null, 2) + "\n", "utf8")
  return configPath
}

/**
 * Returns a single profile from environment variables when running headless
 * (Docker / Raspberry Pi systemd / CI).
 */
export function loadHeadlessEnvProfile(): PrinterProfile | null {
  if (!process.env.PRINT_AGENT_TOKEN) return null
  const defaultPrinterName =
    process.platform === "win32" ? "DYMO LabelWriter 4XL" : "DYMO_LabelWriter_4XL"
  const printerName = process.env.PRINT_AGENT_CUPS_PRINTER || defaultPrinterName

  return PrinterProfileSchema.parse({
    id: "env-default",
    label: printerName,
    hubUrl: (process.env.PRINT_AGENT_HUB_URL || "http://localhost:4000").replace(/\/+$/, ""),
    token: process.env.PRINT_AGENT_TOKEN,
    printerName,
    enabled: true,
    dryRun: (process.env.PRINT_AGENT_DRY_RUN || "false").toLowerCase() === "true",
    outputDir: process.env.PRINT_AGENT_OUTPUT_DIR || "./printed-labels",
    mediaOption: process.env.PRINT_AGENT_MEDIA || "w288h432",
    scaleOverride: (process.env.PRINT_AGENT_SCALE as ScaleOverride) || "auto",
    orientation: (process.env.PRINT_AGENT_ORIENTATION as OrientationOverride) || "auto",
    paperName: process.env.PRINT_AGENT_PAPER || "",
  })
}
