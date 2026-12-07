import "dotenv/config"
import { hostname } from "node:os"
import { createInterface } from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { io, type Socket } from "socket.io-client"
import type {
  AgentToHubEvents,
  HubToAgentEvents,
  PrintJobDispatchPayload,
} from "@intercom/shared"
import { isPackagedBinary, resolveAgentConfig } from "./config-store.js"
import { executePrintJob, listSystemPrinters } from "./printer.js"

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

  const forceWizard = process.argv.includes("--configure")
  const cfg = await resolveAgentConfig(forceWizard)
  const hubUrl = `${cfg.hubUrl.replace(/\/+$/, "")}/print-agent`

  const platformLabel =
    process.platform === "win32"
      ? "LIVE WINDOWS (Impression silencieuse — Dymo 4XL / Primera LX610e / Hot Folder)"
      : "LIVE CUPS (Impression silencieuse — Dymo 4XL / Primera / Hot Folder)"

  console.log(`[PrintAgent] Starting Intercom Print Agent on ${hostname()} (${process.platform})`)
  console.log(`[PrintAgent] Target Hub     : ${hubUrl}`)
  console.log(`[PrintAgent] Printer Name   : ${cfg.printerName}`)
  console.log(
    `[PrintAgent] Mode           : ${cfg.dryRun ? `DRY_RUN (${cfg.outputDir})` : platformLabel}`
  )

  if (!cfg.dryRun) {
    void listSystemPrinters().then((printers) => {
      if (printers.length > 0) {
        console.log(`[PrintAgent] Available system printers: ${printers.join(", ")}`)
        if (!printers.includes(cfg.printerName)) {
          console.warn(
            `[PrintAgent] ATTENTION: "${cfg.printerName}" ne correspond pas exactement aux imprimantes détectées ci-dessus !`
          )
        }
      }
    })
  }

  const socket: Socket<HubToAgentEvents, AgentToHubEvents> = io(hubUrl, {
    auth: { token: cfg.token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 15_000,
  })

  // Serial queue so concurrent labels never collide on the USB Dymo printer
  let jobChain: Promise<void> = Promise.resolve()

  function enqueue(job: PrintJobDispatchPayload): void {
    jobChain = jobChain.then(async () => {
      const targetPrinter =
        process.platform === "win32" && cfg.printerName
          ? cfg.printerName
          : job.cupsPrinterName || cfg.printerName

      const targetDest = job.hotFolderPath
        ? `HotFolder(${job.hotFolderPath})`
        : `${targetPrinter} [${job.scaleMode ?? "FIT"}]`

      console.log(
        `[PrintAgent] Processing job ${job.jobId} (#${job.orderDisplayId}, x${job.copies ?? 1}) → ${targetDest}`
      )
      try {
        const result = await executePrintJob(
          { ...job, cupsPrinterName: targetPrinter },
          {
            defaultCupsPrinter: cfg.printerName,
            dryRun: cfg.dryRun,
            outputDir: cfg.outputDir,
            mediaOption: cfg.mediaOption,
          }
        )
        console.log(
          `[PrintAgent] Printed job ${job.jobId} successfully`,
          result.outputPath ?? result.stdout ?? ""
        )
        socket.emit("print:ack", {
          jobId: job.jobId,
          status: "PRINTED",
        })
      } catch (err) {
        const message = (err as Error).message
        console.error(`[PrintAgent] Failed job ${job.jobId}:`, message)
        socket.emit("print:ack", {
          jobId: job.jobId,
          status: "FAILED",
          errorMessage: message,
        })
      }
    })
  }

  socket.on("connect", () => {
    console.log(`[PrintAgent] Connected to Intercom Hub (socket ${socket.id})`)
    console.log(`[PrintAgent] Prêt ! Laissez cette fenêtre ouverte pour imprimer depuis vos tablettes.`)
    socket.emit("agent:heartbeat", {
      hostname: hostname(),
      cupsPrinterName: cfg.printerName,
      dryRun: cfg.dryRun,
      timestamp: new Date().toISOString(),
    })
  })

  socket.on("disconnect", (reason) => {
    console.warn(`[PrintAgent] Disconnected from Hub: ${reason}`)
  })

  socket.on("connect_error", (err) => {
    console.error(`[PrintAgent] Connection error: ${err.message}`)
  })

  socket.on("print:job", (job) => {
    enqueue(job)
  })

  const heartbeatTimer = setInterval(() => {
    if (socket.connected) {
      socket.emit("agent:heartbeat", {
        hostname: hostname(),
        cupsPrinterName: cfg.printerName,
        dryRun: cfg.dryRun,
        timestamp: new Date().toISOString(),
      })
    }
  }, 25_000)

  const shutdown = () => {
    clearInterval(heartbeatTimer)
    socket.disconnect()
    process.exit(0)
  }

  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)
}

main().catch(async (err) => {
  console.error("[PrintAgent] Erreur fatale:", (err as Error).message)
  await pauseIfPackaged()
  process.exit(1)
})
