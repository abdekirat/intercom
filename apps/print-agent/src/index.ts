import "dotenv/config"
import { hostname } from "node:os"
import { io, type Socket } from "socket.io-client"
import { z } from "zod"
import type {
  AgentToHubEvents,
  HubToAgentEvents,
  PrintJobDispatchPayload,
} from "@intercom/shared"
import { executePrintJob } from "./printer.js"

const envSchema = z.object({
  PRINT_AGENT_HUB_URL: z.string().url().default("http://localhost:4000"),
  PRINT_AGENT_TOKEN: z.string().min(8),
  PRINT_AGENT_CUPS_PRINTER: z.string().default("DYMO_LabelWriter_4XL"),
  PRINT_AGENT_DRY_RUN: z
    .string()
    .default("false")
    .transform((v) => v.toLowerCase() === "true"),
  PRINT_AGENT_OUTPUT_DIR: z.string().default("./printed-labels"),
  PRINT_AGENT_MEDIA: z.string().default("w288h432"),
})

const env = envSchema.parse(process.env)

const hubUrl = `${env.PRINT_AGENT_HUB_URL.replace(/\/+$/, "")}/print-agent`

console.log(`[PrintAgent] Starting Intercom Print Agent on ${hostname()}`)
console.log(`[PrintAgent] Target Hub     : ${hubUrl}`)
console.log(`[PrintAgent] CUPS Printer   : ${env.PRINT_AGENT_CUPS_PRINTER}`)
console.log(
  `[PrintAgent] Mode           : ${env.PRINT_AGENT_DRY_RUN ? `DRY_RUN (${env.PRINT_AGENT_OUTPUT_DIR})` : "LIVE CUPS (USB Dymo 4XL)"}`
)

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
    console.log(
      `[PrintAgent] Processing job ${job.jobId} (order #${job.orderDisplayId}) → ${job.cupsPrinterName}`
    )
    try {
      const result = await executePrintJob(job, {
        defaultCupsPrinter: env.PRINT_AGENT_CUPS_PRINTER,
        dryRun: env.PRINT_AGENT_DRY_RUN,
        outputDir: env.PRINT_AGENT_OUTPUT_DIR,
        mediaOption: env.PRINT_AGENT_MEDIA,
      })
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
