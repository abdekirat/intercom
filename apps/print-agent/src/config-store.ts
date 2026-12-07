import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { z } from "zod"
import { listSystemPrinters } from "./printer.js"

export const AgentConfigSchema = z.object({
  hubUrl: z.string().url(),
  token: z.string().min(8),
  printerName: z.string().min(1),
  dryRun: z.boolean().default(false),
  outputDir: z.string().default("./printed-labels"),
  mediaOption: z.string().default("w288h432"),
})

export type AgentConfig = z.infer<typeof AgentConfigSchema>

export function isPackagedBinary(): boolean {
  return Boolean((process as unknown as { pkg?: unknown }).pkg)
}

export function getConfigFilePath(): string {
  const baseDir = isPackagedBinary() ? dirname(process.execPath) : process.cwd()
  return join(baseDir, "intercom-agent.json")
}

export function loadSavedConfig(): AgentConfig | null {
  const path = getConfigFilePath()
  if (!existsSync(path)) return null
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"))
    return AgentConfigSchema.parse(raw)
  } catch {
    return null
  }
}

export function saveConfig(cfg: AgentConfig): string {
  const path = getConfigFilePath()
  writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n", "utf8")
  return path
}

export async function resolveAgentConfig(forceWizard = false): Promise<AgentConfig> {
  const defaultPrinterName =
    process.platform === "win32" ? "DYMO LabelWriter 4XL" : "DYMO_LabelWriter_4XL"

  // 1. Environment variables take priority (used by Docker / systemd / PowerShell scripts)
  if (!forceWizard && process.env.PRINT_AGENT_TOKEN) {
    return AgentConfigSchema.parse({
      hubUrl: process.env.PRINT_AGENT_HUB_URL || "http://localhost:4000",
      token: process.env.PRINT_AGENT_TOKEN,
      printerName: process.env.PRINT_AGENT_CUPS_PRINTER || defaultPrinterName,
      dryRun: (process.env.PRINT_AGENT_DRY_RUN || "false").toLowerCase() === "true",
      outputDir: process.env.PRINT_AGENT_OUTPUT_DIR || "./printed-labels",
      mediaOption: process.env.PRINT_AGENT_MEDIA || "w288h432",
    })
  }

  // 2. Saved config file next to the .exe (intercom-agent.json)
  if (!forceWizard) {
    const saved = loadSavedConfig()
    if (saved) {
      return saved
    }
  }

  // 3. First-run interactive setup wizard (no Node/Git/env knowledge needed!)
  console.log("")
  console.log("==============================================================")
  console.log("   INTERCOM PRINT AGENT — Configuration initiale (1ère fois)")
  console.log("==============================================================")
  console.log("")

  const rl = createInterface({ input, output })
  try {
    const saved = loadSavedConfig()
    const defaultHub = saved?.hubUrl || "http://141.94.246.150:8088"
    const hubAnswer = (await rl.question(`1. URL du serveur Intercom [${defaultHub}] : `)).trim()
    const hubUrl = (hubAnswer || defaultHub).replace(/\/+$/, "")

    const tokenPrompt = saved?.token
      ? `2. Token Print Agent (pa_...) [Entrée pour garder l'actuel] : `
      : `2. Token Print Agent (copié depuis Intercom → Imprimantes, pa_...) : `
    const tokenAnswer = (await rl.question(tokenPrompt)).trim()
    const token = tokenAnswer || saved?.token || ""

    if (token.length < 8) {
      throw new Error("Token Print Agent invalide (doit commencer par pa_...).")
    }

    console.log("\nDétection des imprimantes installées sur ce PC...")
    const detected = await listSystemPrinters()
    const printerMatch = detected.find((p) => /dymo|4xl|primera|lx610/i.test(p))
    const suggestedPrinter = printerMatch || saved?.printerName || defaultPrinterName

    if (detected.length > 0) {
      console.log("Imprimantes trouvées :")
      detected.forEach((name, idx) => {
        const mark = name === suggestedPrinter ? "  <-- (recommandée)" : ""
        console.log(`  [${idx + 1}] ${name}${mark}`)
      })
    } else {
      console.log("  (Aucune imprimante détectée automatiquement — saisissez son nom exact)")
    }

    const printerAnswer = (
      await rl.question(
        `\n3. Numéro ou nom exact de l'imprimante [${suggestedPrinter}] : `
      )
    ).trim()

    let printerName = suggestedPrinter
    if (printerAnswer) {
      const asNum = Number(printerAnswer)
      if (Number.isInteger(asNum) && asNum >= 1 && asNum <= detected.length) {
        printerName = detected[asNum - 1]!
      } else {
        printerName = printerAnswer
      }
    }

    const cfg = AgentConfigSchema.parse({
      hubUrl,
      token,
      printerName,
      dryRun: false,
      outputDir: "./printed-labels",
      mediaOption: "w288h432",
    })

    const savedPath = saveConfig(cfg)
    console.log(`\nConfiguration enregistrée dans : ${savedPath}`)
    console.log("(Pour reconfigurer plus tard, supprimez ce fichier ou lancez avec --configure)\n")
    return cfg
  } finally {
    rl.close()
  }
}
