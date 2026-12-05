import "dotenv/config"
import { hostname } from "node:os"
import { io, type Socket } from "socket.io-client"
import { z } from "zod"
import type {
  AgentToHubEvents,
  HubToAgentEvents,
  PrintJobDispatchPayload,
} from "@intercom/shared"
import { executePrintJob, listSystemPrinters } from "./printer.js"

if (process.argv.includes("--list-printers")) {
  listSystemPrinters()
    .then((printers) => {
      console.log("Imprimantes détectées sur cette machine :")
      if (printers.length === 0) {
        console.log("  (aucune imprimante détectée)")
      } else {
        for (const p of printers) console.log(`  - ${p}`)
      }
      process.exit(0)
    })
    .catch((err) => {
      console.error("Erreur détection imprimantes:", err)
      process.exit(1)
    })
} else {
  startAgent()
}

function startAgent() {
  const defaultPrinterName =
    process.platform === "win32" ? "DYMO LabelWriter 4XL" : "DYMO_LabelWriter_4XL"

  const envSchema = z.object({
    PRINT_AGENT_HUB_URL: z.string().url().default("http://localhost:4000"),
    PRINT_AGENT_TOKEN: z.string().min(8),
    PRINT_AGENT_CUPS_PRINTER: z.string().default(defaultPrinterName),
    PRINT_AGENT_DRY_RUN: z
      .string()
      .default("false")
      .transform((v) => v.toLowerCase() === "true"),
    PRINT_AGENT_OUTPUT_DIR: z.string().default("./printed-labels"),
    PRINT_AGENT_MEDIA: z.string().default("w288h432"),
  })

  const env = envSchema.parse(process.env)
  const hubUrl = `${env.PRINT_AGENT_HUB_URL.replace(/\/+$/, "")}/print-agent`

  const platformLabel =
    process.platform === "win32"
      ? "LIVE WINDOWS (Spooler / SumatraPDF → Dymo 4XL)"
      : "LIVE CUPS (USB Dymo 4XL)"

  console.log(`[PrintAgent] Starting Intercom Print Agent on ${hostname()} (${process.platform})`)
  console.log(`[PrintAgent] Target Hub     : ${hubUrl}`)
  console.log(`[PrintAgent] Printer Name   : ${env.PRINT_AGENT_CUPS_PRINTER}`)
  console.log(
    `[PrintAgent] Mode           : ${env.PRINT_AGENT_DRY_RUN ? `DRY_RUN (${env.PRINT_AGENT_OUTPUT_DIR})` : platformLabel}`
  )

  if (!env.PRINT_AGENT_DRY_RUN) {
    void listSystemPrinters().then((printers) => {
      if (printers.length > 0) {
        console.log(`[PrintAgent] Available system printers: ${printers.join(", ")}`)
        if (!printers.includes(env.PRINT_AGENT_CUPS_PRINTER)) {
          console.warn(
            `[PrintAgent] ATTENTION: "${env.PRINT_AGENT_CUPS_PRINTER}" ne correspond pas exactement aux imprimantes détectées ci-dessus !`
          )
        }
      }
    })
  }

  const socket: Socket<HubToAgentEvents, AgentToHubEvents> = io(hubUrl, {
    auth: { token: env.PRINT_AGENT_TOKEN },
    transports: ["websocket"],
    reconnection: true,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 15_000,
  })

  // Serial queue so concurrent labels never collide on the USB Dymo printer
  let jobChain: Promise<void> = Promise.resolve()

  function enqueue(job: PrintJobDispatchPayload): void {
    jobChain = jobChain.then(async () => {
      const targetPrinter =
        process.platform === "win32" && env.PRINT_AGENT_CUPS_PRINTER
          ? env.PRINT_AGENT_CUPS_PRINTER
          : job.cupsPrinterName || env.PRINT_AGENT_CUPS_PRINTER

      console.log(
        `[PrintAgent] Processing job ${job.jobId} (order #${job.orderDisplayId}) → ${targetPrinter}`
      )
      try {
        const result = await executePrintJob(
          { ...job, cupsPrinterName: targetPrinter },
          {
            defaultCupsPrinter: env.PRINT_AGENT_CUPS_PRINTER,
            dryRun: env.PRINT_AGENT_DRY_RUN,
            outputDir: env.PRINT_AGENT_OUTPUT_DIR,
            mediaOption: env.PRINT_AGENT_MEDIA,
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
    socket.emit("agent:heartbeat", {
      hostname: hostname(),
      cupsPrinterName: env.PRINT_AGENT_CUPS_PRINTER,
      dryRun: env.PRINT_AGENT_DRY_RUN,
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
        cupsPrinterName: env.PRINT_AGENT_CUPS_PRINTER,
        dryRun: env.PRINT_AGENT_DRY_RUN,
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
