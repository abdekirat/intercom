import type { Server as HttpServer } from "node:http"
import { Server, type Namespace, type Socket } from "socket.io"
import type {
  AgentToHubEvents,
  ClientToHubEvents,
  HubToAgentEvents,
  HubToClientEvents,
  PickerOrderDTO,
  PrintJobAckPayload,
  PrintJobDispatchPayload,
  PrintJobStatus,
  PrinterStatus,
} from "@intercom/shared"
import { config } from "../config.js"
import { hashToken } from "../lib/crypto.js"
import { verifyAccessToken } from "../lib/jwt.js"
import { prisma } from "../lib/prisma.js"

type ClientSocket = Socket<ClientToHubEvents, HubToClientEvents>
type AgentSocket = Socket<AgentToHubEvents, HubToAgentEvents>

export class RealtimeHub {
  private io: Server<ClientToHubEvents, HubToClientEvents> | null = null
  private agentNs: Namespace<AgentToHubEvents, HubToAgentEvents> | null = null
  private readonly activeAgents = new Map<string, AgentSocket>()

  attach(httpServer: HttpServer): void {
    const origins = config.CORS_ORIGIN.split(",").map((s) => s.trim())
    this.io = new Server<ClientToHubEvents, HubToClientEvents>(httpServer, {
      cors: {
        origin: origins.includes("*") ? true : origins,
        credentials: true,
      },
      transports: ["websocket", "polling"],
    })

    // 1. Warehouse Tablets & Admin Clients Namespace (/)
    this.io.use(async (socket, next) => {
      try {
        const token =
          (socket.handshake.auth?.token as string | undefined) ??
          extractBearer(socket.handshake.headers.authorization) ??
          extractCookie(socket.handshake.headers.cookie, "intercom_token")

        if (!token) {
          return next(new Error("Unauthorized: missing token"))
        }

        const payload = await verifyAccessToken(token)
        const user = await prisma.user.findUnique({
          where: { id: payload.sub },
          include: { memberships: { select: { storeId: true, role: true } } },
        })

        if (!user || !user.isActive) {
          return next(new Error("Unauthorized: inactive user"))
        }

        let allowedStoreIds: string[]
        if (user.globalRole === "SUPER_ADMIN") {
          const allStores = await prisma.store.findMany({ select: { id: true } })
          allowedStoreIds = allStores.map((s) => s.id)
        } else {
          allowedStoreIds = user.memberships.map((m) => m.storeId)
        }

        socket.data.userId = user.id
        socket.data.globalRole = user.globalRole
        socket.data.allowedStoreIds = allowedStoreIds
        next()
      } catch (err) {
        next(new Error(`Unauthorized: ${(err as Error).message}`))
      }
    })

    this.io.on("connection", (socket: ClientSocket) => {
      const allowedStoreIds: string[] = socket.data.allowedStoreIds ?? []
      for (const storeId of allowedStoreIds) {
        void socket.join(`store:${storeId}`)
      }
      if (socket.data.globalRole === "SUPER_ADMIN") {
        void socket.join("super-admin")
      }
      void socket.join("printers")

      socket.on("stores:subscribe", async (requestedIds) => {
        if (socket.data.globalRole === "SUPER_ADMIN") {
          for (const id of requestedIds) {
            void socket.join(`store:${id}`)
          }
          return
        }
        const memberships = await prisma.storeMembership.findMany({
          where: { userId: socket.data.userId as string },
          select: { storeId: true },
        })
        const allowed = new Set(memberships.map((m) => m.storeId))
        socket.data.allowedStoreIds = Array.from(allowed)
        for (const id of requestedIds) {
          if (allowed.has(id)) {
            void socket.join(`store:${id}`)
          }
        }
      })
    })

    // 2. Local Warehouse Print Agents Namespace (/print-agent)
    this.agentNs = this.io.of("/print-agent") as unknown as Namespace<
      AgentToHubEvents,
      HubToAgentEvents
    >

    this.agentNs.use(async (socket, next) => {
      try {
        const rawToken =
          (socket.handshake.auth?.token as string | undefined) ??
          extractBearer(socket.handshake.headers.authorization)

        if (!rawToken) {
          return next(new Error("Missing print agent token"))
        }

        const tokenHash = hashToken(rawToken)
        const printer = await prisma.printer.findUnique({
          where: { agentTokenHash: tokenHash },
        })

        if (!printer || (printer.driver !== "AGENT_CUPS" && printer.driver !== "AGENT_HOTFOLDER")) {
          return next(new Error("Invalid print agent token"))
        }

        socket.data.printerId = printer.id
        socket.data.printerName = printer.name
        socket.data.cupsPrinterName = printer.cupsPrinterName ?? "DYMO_LabelWriter_4XL"
        next()
      } catch (err) {
        next(new Error(`Print agent auth failed: ${(err as Error).message}`))
      }
    })

    this.agentNs.on("connection", async (socket: AgentSocket) => {
      const printerId = socket.data.printerId as string
      const previous = this.activeAgents.get(printerId)
      if (previous && previous.id !== socket.id) {
        previous.disconnect(true)
      }
      this.activeAgents.set(printerId, socket)

      const now = new Date()
      await prisma.printer.update({
        where: { id: printerId },
        data: { status: "ONLINE", lastSeenAt: now },
      })
      this.emitPrinterStatus(printerId, "ONLINE", now)

      // Flush any queued jobs that accumulated while the Raspberry Pi / PC was offline
      void this.flushQueuedJobs(printerId)

      socket.on("agent:heartbeat", async () => {
        const seenAt = new Date()
        await prisma.printer.update({
          where: { id: printerId },
          data: { status: "ONLINE", lastSeenAt: seenAt },
        })
        this.emitPrinterStatus(printerId, "ONLINE", seenAt)
      })

      socket.on("print:ack", async (ack: PrintJobAckPayload) => {
        const completedAt = new Date()
        const job = await prisma.printJob.update({
          where: { id: ack.jobId },
          data: {
            status: ack.status,
            errorMessage: ack.errorMessage ?? null,
            completedAt,
          },
        })

        this.emitPrintJobStatus({
          jobId: job.id,
          orderId: job.orderId,
          printerId: job.printerId,
          status: job.status,
          errorMessage: job.errorMessage,
        })
      })

      socket.on("disconnect", async () => {
        if (this.activeAgents.get(printerId)?.id === socket.id) {
          this.activeAgents.delete(printerId)
          const seenAt = new Date()
          await prisma.printer
            .update({
              where: { id: printerId },
              data: { status: "OFFLINE", lastSeenAt: seenAt },
            })
            .catch(() => {})
          this.emitPrinterStatus(printerId, "OFFLINE", seenAt)
        }
      })
    })
  }

  isAgentOnline(printerId: string): boolean {
    return this.activeAgents.has(printerId)
  }

  dispatchToAgent(printerId: string, payload: PrintJobDispatchPayload): boolean {
    const socket = this.activeAgents.get(printerId)
    if (!socket || !socket.connected) {
      return false
    }
    socket.emit("print:job", payload)
    return true
  }

  async flushQueuedJobs(printerId: string): Promise<void> {
    const printer = await prisma.printer.findUnique({ where: { id: printerId } })
    if (!printer) return

    const queuedJobs = await prisma.printJob.findMany({
      where: { printerId, status: "QUEUED" },
      include: { order: { select: { displayId: true } } },
      orderBy: { createdAt: "asc" },
      take: 25,
    })

    for (const job of queuedJobs) {
      const dispatched = this.dispatchToAgent(printerId, {
        jobId: job.id,
        orderId: job.orderId,
        orderDisplayId: job.order?.displayId ?? "TEST",
        cupsPrinterName: printer.cupsPrinterName ?? "DYMO_LabelWriter_4XL",
        pdfBase64: job.pdfBase64,
        copies: 1,
        scaleMode: printer.scaleMode,
        hotFolderPath: printer.driver === "AGENT_HOTFOLDER" ? printer.hotFolderPath : null,
      })

      if (dispatched) {
        await prisma.printJob.update({
          where: { id: job.id },
          data: { status: "SENT", attempts: { increment: 1 } },
        })
        this.emitPrintJobStatus({
          jobId: job.id,
          orderId: job.orderId,
          printerId,
          status: "SENT",
        })
      }
    }
  }

  emitOrderCreated(order: PickerOrderDTO): void {
    this.io?.to([`store:${order.storeId}`, "super-admin"]).emit("order:created", { order })
  }

  emitOrderUpdated(order: PickerOrderDTO): void {
    this.io?.to([`store:${order.storeId}`, "super-admin"]).emit("order:updated", { order })
  }

  emitOrderShipped(order: PickerOrderDTO): void {
    this.io?.to([`store:${order.storeId}`, "super-admin"]).emit("order:shipped", { order })
  }

  emitOrderUrgent(order: PickerOrderDTO, elapsedHours: number): void {
    this.io
      ?.to([`store:${order.storeId}`, "super-admin"])
      .emit("order:urgent", { order, elapsedHours })
  }

  emitOrderLocked(
    storeId: string,
    orderId: string,
    lockedBy: { userId: string; userName: string; lockedAt: string }
  ): void {
    this.io
      ?.to([`store:${storeId}`, "super-admin"])
      .emit("order:locked", { orderId, storeId, lockedBy })
  }

  emitOrderUnlocked(storeId: string, orderId: string): void {
    this.io?.to([`store:${storeId}`, "super-admin"]).emit("order:unlocked", { orderId, storeId })
  }

  emitPrinterStatus(printerId: string, status: PrinterStatus, lastSeenAt: Date): void {
    this.io?.to("printers").emit("printer:status", {
      printerId,
      status,
      lastSeenAt: lastSeenAt.toISOString(),
    })
  }

  emitPrintJobStatus(payload: {
    jobId: string
    orderId: string | null
    printerId: string
    status: PrintJobStatus
    errorMessage?: string | null
  }): void {
    this.io?.to("printers").emit("print:status", payload)
  }

  async close(): Promise<void> {
    if (this.io) {
      await this.io.close()
      this.io = null
    }
  }
}

function extractBearer(header: string | undefined): string | undefined {
  if (!header) return undefined
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]
}

function extractCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=")
    if (k === name) {
      return decodeURIComponent(rest.join("="))
    }
  }
  return undefined
}

export const realtimeHub = new RealtimeHub()
