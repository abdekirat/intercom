import { randomUUID } from "node:crypto"
import { hostname } from "node:os"
import { io, type Socket } from "socket.io-client"
import type {
  AgentToHubEvents,
  HubToAgentEvents,
  PrintJobDispatchPayload,
} from "@intercom/shared"
import {
  getConfigFilePath,
  loadMultiAgentConfig,
  PrinterProfileSchema,
  saveMultiAgentConfig,
  type MultiAgentConfig,
  type PrinterProfile,
} from "./config-store.js"
import { buildAlignmentTestPdf, executePrintJob } from "./printer.js"

export type ConnectionStatus = "CONNECTED" | "CONNECTING" | "STOPPED" | "ERROR"

export interface AgentLogEntry {
  id: number
  timestamp: string
  level: "info" | "ok" | "warn" | "error"
  printerLabel?: string
  message: string
}

export interface ManagedPrinterSnapshot {
  profile: PrinterProfile
  maskedToken: string
  status: ConnectionStatus
  socketId: string | null
  lastError: string | null
  lastJobAt: string | null
  jobsPrinted: number
  jobsFailed: number
}

interface PrinterRuntime {
  socket: Socket<HubToAgentEvents, AgentToHubEvents> | null
  heartbeatTimer: NodeJS.Timeout | null
  jobChain: Promise<void>
  status: ConnectionStatus
  socketId: string | null
  lastError: string | null
  lastJobAt: string | null
  jobsPrinted: number
  jobsFailed: number
}

function maskToken(token: string): string {
  if (token.length <= 10) return "••••••••"
  return `${token.slice(0, 6)}••••${token.slice(-4)}`
}

export class PrintAgentManager {
  private config: MultiAgentConfig
  private readonly configPath: string
  private readonly runtimes = new Map<string, PrinterRuntime>()
  private readonly logs: AgentLogEntry[] = []
  private nextLogId = 1

  constructor(initialConfig?: MultiAgentConfig, configPath = getConfigFilePath()) {
    this.configPath = configPath
    this.config = initialConfig ?? loadMultiAgentConfig(configPath)
  }

  getConfigPath(): string {
    return this.configPath
  }

  getUiPort(): number {
    return this.config.uiPort
  }

  addLog(level: AgentLogEntry["level"], message: string, printerLabel?: string): void {
    const entry: AgentLogEntry = {
      id: this.nextLogId++,
      timestamp: new Date().toISOString(),
      level,
      printerLabel,
      message,
    }
    this.logs.unshift(entry)
    if (this.logs.length > 150) {
      this.logs.length = 150
    }
    const prefix = printerLabel ? `[PrintAgent:${printerLabel}]` : "[PrintAgent]"
    if (level === "error") {
      console.error(`${prefix} ${message}`)
    } else if (level === "warn") {
      console.warn(`${prefix} ${message}`)
    } else {
      console.log(`${prefix} ${message}`)
    }
  }

  clearLogs(): void {
    this.logs.length = 0
  }

  startAllEnabled(): void {
    for (const profile of this.config.printers) {
      if (profile.enabled) {
        this.startProfile(profile.id)
      }
    }
  }

  private ensureRuntime(id: string): PrinterRuntime {
    let rt = this.runtimes.get(id)
    if (!rt) {
      rt = {
        socket: null,
        heartbeatTimer: null,
        jobChain: Promise.resolve(),
        status: "STOPPED",
        socketId: null,
        lastError: null,
        lastJobAt: null,
        jobsPrinted: 0,
        jobsFailed: 0,
      }
      this.runtimes.set(id, rt)
    }
    return rt
  }

  startProfile(id: string): void {
    const profile = this.config.printers.find((p) => p.id === id)
    if (!profile) return

    this.stopProfile(id, false)

    if (!profile.enabled) {
      profile.enabled = true
      this.persist()
    }

    const rt = this.ensureRuntime(id)
    rt.status = "CONNECTING"
    rt.lastError = null

    const hubUrl = `${profile.hubUrl.replace(/\/+$/, "")}/print-agent`
    this.addLog(
      "info",
      `Connexion vers ${hubUrl} (imprimante Windows/CUPS: "${profile.printerName}", échelle: ${profile.scaleOverride}, orientation: ${profile.orientation})`,
      profile.label
    )

    const socket: Socket<HubToAgentEvents, AgentToHubEvents> = io(hubUrl, {
      auth: { token: profile.token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15_000,
    })

    rt.socket = socket

    socket.on("connect", () => {
      rt.status = "CONNECTED"
      rt.socketId = socket.id ?? null
      rt.lastError = null
      this.addLog("ok", `Connecté au Hub Intercom (socket ${socket.id})`, profile.label)
      socket.emit("agent:heartbeat", {
        hostname: hostname(),
        cupsPrinterName: profile.printerName,
        dryRun: profile.dryRun,
        timestamp: new Date().toISOString(),
      })
    })

    socket.on("disconnect", (reason) => {
      rt.socketId = null
      if (rt.socket === socket && rt.status !== "STOPPED") {
        rt.status = "CONNECTING"
        this.addLog("warn", `Déconnecté du Hub (${reason}) — reconnexion…`, profile.label)
      }
    })

    socket.on("connect_error", (err) => {
      rt.status = "ERROR"
      rt.lastError = err.message
      this.addLog("error", `Erreur de connexion : ${err.message}`, profile.label)
    })

    socket.on("print:job", (job) => {
      this.enqueueJob(profile.id, job)
    })

    rt.heartbeatTimer = setInterval(() => {
      const current = this.config.printers.find((p) => p.id === id)
      if (socket.connected && current) {
        socket.emit("agent:heartbeat", {
          hostname: hostname(),
          cupsPrinterName: current.printerName,
          dryRun: current.dryRun,
          timestamp: new Date().toISOString(),
        })
      }
    }, 25_000)
  }

  stopProfile(id: string, persistDisabled = true): void {
    const profile = this.config.printers.find((p) => p.id === id)
    const rt = this.runtimes.get(id)

    if (rt) {
      if (rt.heartbeatTimer) {
        clearInterval(rt.heartbeatTimer)
        rt.heartbeatTimer = null
      }
      if (rt.socket) {
        rt.socket.removeAllListeners()
        rt.socket.disconnect()
        rt.socket = null
      }
      rt.status = "STOPPED"
      rt.socketId = null
    }

    if (profile && persistDisabled) {
      profile.enabled = false
      this.persist()
      this.addLog("warn", "Connexion arrêtée manuellement.", profile.label)
    }
  }

  private enqueueJob(profileId: string, job: PrintJobDispatchPayload): void {
    const rt = this.ensureRuntime(profileId)
    rt.jobChain = rt.jobChain.then(async () => {
      const profile = this.config.printers.find((p) => p.id === profileId)
      if (!profile) return

      const targetPrinter =
        process.platform === "win32" && profile.printerName
          ? profile.printerName
          : job.cupsPrinterName || profile.printerName

      const dest = job.hotFolderPath
        ? `HotFolder(${job.hotFolderPath})`
        : `"${targetPrinter}" [hub:${job.scaleMode ?? "FIT"} / local:${profile.scaleOverride} / orient:${profile.orientation}]`

      this.addLog(
        "info",
        `Job ${job.jobId} (#${job.orderDisplayId}, ×${job.copies ?? 1}) → ${dest}`,
        profile.label
      )

      try {
        const result = await executePrintJob(
          { ...job, cupsPrinterName: targetPrinter },
          {
            defaultCupsPrinter: profile.printerName,
            dryRun: profile.dryRun,
            outputDir: profile.outputDir,
            mediaOption: profile.mediaOption,
            scaleOverride: profile.scaleOverride,
            orientation: profile.orientation,
            paperName: profile.paperName,
          }
        )
        rt.jobsPrinted += 1
        rt.lastJobAt = new Date().toISOString()
        rt.lastError = null
        this.addLog(
          "ok",
          `Imprimé OK (${job.jobId}) — ${result.commandSummary ?? result.stdout ?? result.outputPath ?? ""}`,
          profile.label
        )
        rt.socket?.emit("print:ack", {
          jobId: job.jobId,
          status: "PRINTED",
        })
      } catch (err) {
        const message = (err as Error).message
        rt.jobsFailed += 1
        rt.lastError = message
        this.addLog("error", `Échec job ${job.jobId} : ${message}`, profile.label)
        rt.socket?.emit("print:ack", {
          jobId: job.jobId,
          status: "FAILED",
          errorMessage: message,
        })
      }
    })
  }

  addProfile(input: {
    label: string
    hubUrl: string
    token: string
    printerName: string
    enabled?: boolean
    dryRun?: boolean
    scaleOverride?: PrinterProfile["scaleOverride"]
    orientation?: PrinterProfile["orientation"]
    paperName?: string
  }): PrinterProfile {
    const profile = PrinterProfileSchema.parse({
      id: randomUUID(),
      label: input.label.trim() || input.printerName.trim(),
      hubUrl: input.hubUrl.trim().replace(/\/+$/, ""),
      token: input.token.trim(),
      printerName: input.printerName.trim(),
      enabled: input.enabled ?? true,
      dryRun: input.dryRun ?? false,
      outputDir: "./printed-labels",
      mediaOption: "w288h432",
      scaleOverride: input.scaleOverride ?? "auto",
      orientation: input.orientation ?? "auto",
      paperName: input.paperName?.trim() ?? "",
    })

    this.config.printers.push(profile)
    this.persist()
    this.addLog("info", `Configuration ajoutée : ${profile.label}`, profile.label)

    if (profile.enabled) {
      this.startProfile(profile.id)
    }
    return profile
  }

  updateProfile(
    id: string,
    patch: Partial<Omit<PrinterProfile, "id">>
  ): PrinterProfile {
    const idx = this.config.printers.findIndex((p) => p.id === id)
    if (idx === -1) {
      throw new Error("Configuration d'imprimante introuvable")
    }
    const existing = this.config.printers[idx]!
    const next = PrinterProfileSchema.parse({
      ...existing,
      ...patch,
      hubUrl: (patch.hubUrl ?? existing.hubUrl).trim().replace(/\/+$/, ""),
      token: patch.token?.trim() ? patch.token.trim() : existing.token,
      label: (patch.label ?? existing.label).trim(),
      printerName: (patch.printerName ?? existing.printerName).trim(),
      paperName: (patch.paperName ?? existing.paperName).trim(),
    })

    this.config.printers[idx] = next
    this.persist()
    this.addLog("info", `Configuration mise à jour (${next.printerName})`, next.label)

    const needsReconnect =
      next.hubUrl !== existing.hubUrl ||
      next.token !== existing.token ||
      next.printerName !== existing.printerName ||
      next.enabled !== existing.enabled

    if (!next.enabled) {
      this.stopProfile(id, false)
    } else if (needsReconnect || this.runtimes.get(id)?.status !== "CONNECTED") {
      this.startProfile(id)
    }

    return next
  }

  deleteProfile(id: string): void {
    const existing = this.config.printers.find((p) => p.id === id)
    this.stopProfile(id, false)
    this.runtimes.delete(id)
    this.config.printers = this.config.printers.filter((p) => p.id !== id)
    this.persist()
    if (existing) {
      this.addLog("warn", `Configuration supprimée : ${existing.label}`, existing.label)
    }
  }

  async testPrintLocal(id: string, widthMm = 70, heightMm = 45): Promise<string> {
    const profile = this.config.printers.find((p) => p.id === id)
    if (!profile) {
      throw new Error("Imprimante introuvable")
    }
    const pdf = buildAlignmentTestPdf(widthMm, heightMm, profile.label)
    const jobId = `local-test-${Date.now()}`

    const res = await executePrintJob(
      {
        jobId,
        orderId: null,
        orderDisplayId: `TEST-${widthMm}x${heightMm}`,
        cupsPrinterName: profile.printerName,
        scaleMode: profile.scaleOverride === "noscale" ? "NOSCALE" : "FIT",
        pdfBase64: pdf.toString("base64"),
        copies: 1,
      },
      {
        defaultCupsPrinter: profile.printerName,
        dryRun: profile.dryRun,
        outputDir: profile.outputDir,
        mediaOption: profile.mediaOption,
        scaleOverride: profile.scaleOverride,
        orientation: profile.orientation,
        paperName: profile.paperName,
      }
    )

    const summary = res.commandSummary ?? res.stdout ?? res.outputPath ?? "OK"
    this.addLog("ok", `Test cadrage ${widthMm}×${heightMm}mm envoyé : ${summary}`, profile.label)
    return summary
  }

  getState(): {
    hostname: string
    platform: string
    configPath: string
    uiPort: number
    printers: ManagedPrinterSnapshot[]
    logs: AgentLogEntry[]
  } {
    const printers: ManagedPrinterSnapshot[] = this.config.printers.map((profile) => {
      const rt = this.runtimes.get(profile.id)
      return {
        profile,
        maskedToken: maskToken(profile.token),
        status: rt?.status ?? "STOPPED",
        socketId: rt?.socketId ?? null,
        lastError: rt?.lastError ?? null,
        lastJobAt: rt?.lastJobAt ?? null,
        jobsPrinted: rt?.jobsPrinted ?? 0,
        jobsFailed: rt?.jobsFailed ?? 0,
      }
    })

    return {
      hostname: hostname(),
      platform: process.platform,
      configPath: this.configPath,
      uiPort: this.config.uiPort,
      printers,
      logs: this.logs,
    }
  }

  shutdownAll(): void {
    for (const id of [...this.runtimes.keys()]) {
      this.stopProfile(id, false)
    }
    this.addLog("warn", "Arrêt complet de l'Agent d'impression.")
  }

  private persist(): void {
    // Only persist when not running in ephemeral headless env mode
    if (this.config.printers.some((p) => p.id === "env-default")) return
    saveMultiAgentConfig(this.config, this.configPath)
  }
}
