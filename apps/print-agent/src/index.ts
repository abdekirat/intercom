import "dotenv/config"
import { hostname } from "node:os"
import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import {
  isPackagedBinary,
  loadHeadlessEnvProfile,
  loadMultiAgentConfig,
} from "./config-store.js"
import { PrintAgentManager } from "./manager.js"
import { listSystemPrinters } from "./printer.js"
import {
  isExistingAgentRunning,
  openInBrowser,
  startAgentUiServer,
} from "./ui-server.js"

async function pauseIfPackaged(): Promise<void> {
  if (!isPackagedBinary()) return
  const rl = createInterface({ input, output })
  try {
    await rl.question("\nAppuyez sur Entrée pour fermer cette fenêtre...")
  } finally {
    rl.close()
  }
}

async function main() {
  if (process.argv.includes("--list-printers")) {
    const printers = await listSystemPrinters()
    console.log("Imprimantes détectées sur cette machine :")
    if (printers.length === 0) {
      console.log("  (aucune imprimante détectée)")
    } else {
      for (const p of printers) console.log(`  - ${p}`)
    }
    await pauseIfPackaged()
    process.exit(0)
  }

  // 1. Headless env mode (Docker / Raspberry Pi systemd / pnpm dev:local)
  const envProfile = loadHeadlessEnvProfile()
  if (envProfile) {
    const manager = new PrintAgentManager({
      version: 2,
      uiPort: Number(process.env.PRINT_AGENT_UI_PORT) || 4123,
      printers: [envProfile],
    })
    console.log(`[PrintAgent] Headless mode on ${hostname()} (${process.platform})`)
    console.log(`[PrintAgent] Target Hub   : ${envProfile.hubUrl}`)
    console.log(`[PrintAgent] Printer Name : ${envProfile.printerName}`)
    manager.startAllEnabled()

    const shutdown = () => {
      manager.shutdownAll()
      process.exit(0)
    }
    process.on("SIGINT", shutdown)
    process.on("SIGTERM", shutdown)
    return
  }

  // 2. Desktop GUI mode (Windows .exe or local desktop)
  const cfg = loadMultiAgentConfig()
  const uiPort = Number(process.env.PRINT_AGENT_UI_PORT) || cfg.uiPort || 4123
  const uiUrl = `http://127.0.0.1:${uiPort}`
  const noBrowser = process.argv.includes("--no-browser")

  // Single-instance check: if already running, just open the existing dashboard and exit
  if (await isExistingAgentRunning(uiPort)) {
    console.log(`[PrintAgent] Un Agent Intercom tourne déjà sur ${uiUrl} — ouverture du tableau de bord…`)
    if (!noBrowser) openInBrowser(uiUrl)
    setTimeout(() => process.exit(0), 500)
    return
  }

  const manager = new PrintAgentManager(cfg)

  const shutdown = () => {
    manager.shutdownAll()
    process.exit(0)
  }

  const { server, url } = await startAgentUiServer(manager, uiPort, shutdown)

  console.log("")
  console.log("=================================================================")
  console.log("   INTERCOM PRINT AGENT — Interface de gestion locale active")
  console.log("=================================================================")
  console.log(`   Tableau de bord : ${url}`)
  console.log(`   Configuration   : ${manager.getConfigPath()}`)
  console.log(`   Imprimantes     : ${cfg.printers.length} configurée(s)`)
  console.log("   (Fermez proprement depuis le bouton rouge 'Arrêter l'Agent')")
  console.log("=================================================================")
  console.log("")

  manager.addLog("info", `Agent démarré sur ${hostname()} (${process.platform}) — IHM sur ${url}`)
  manager.startAllEnabled()

  if (!noBrowser) {
    openInBrowser(url)
  }

  process.on("SIGINT", () => {
    server.close()
    shutdown()
  })
  process.on("SIGTERM", () => {
    server.close()
    shutdown()
  })
}

main().catch(async (err) => {
  console.error("[PrintAgent] Erreur fatale:", (err as Error).message)
  await pauseIfPackaged()
  process.exit(1)
})
