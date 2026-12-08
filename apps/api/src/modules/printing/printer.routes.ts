import type { FastifyInstance } from "fastify"
import {
  CreatePrinterSchema,
  canManagePrinters,
  type PrinterSummaryDTO,
} from "@intercom/shared"
import { config } from "../../config.js"
import { encryptSecret, generateOpaqueToken, hashToken } from "../../lib/crypto.js"
import { prisma } from "../../lib/prisma.js"
import { requireAuth } from "../../middleware/auth.js"
import { realtimeHub } from "../../ws/realtime.js"
import { buildThermalLabelPdf } from "../shipping/index.js"
import { dispatchPrintJob, retryPrintJob } from "./print.service.js"

function serializePrinter(printer: {
  id: string
  name: string
  location: string
  role: "SHIPPING" | "PRODUCT_LABEL" | "RECEIPT" | "DOCUMENT_A4" | "BOTH"
  driver: "AGENT_CUPS" | "AGENT_HOTFOLDER" | "PRINTNODE"
  scaleMode: "FIT" | "NOSCALE"
  cupsPrinterName: string | null
  hotFolderPath: string | null
  printNodePrinterId: number | null
  status: "ONLINE" | "OFFLINE"
  lastSeenAt: Date | null
  createdAt: Date
}): PrinterSummaryDTO {
  const effectiveStatus =
    printer.driver === "PRINTNODE"
      ? "ONLINE"
      : realtimeHub.isAgentOnline(printer.id)
        ? "ONLINE"
        : printer.status

  return {
    id: printer.id,
    name: printer.name,
    location: printer.location,
    role: printer.role,
    driver: printer.driver,
    scaleMode: printer.scaleMode,
    cupsPrinterName: printer.cupsPrinterName,
    hotFolderPath: printer.hotFolderPath,
    printNodePrinterId: printer.printNodePrinterId,
    status: effectiveStatus,
    lastSeenAt: printer.lastSeenAt?.toISOString() ?? null,
    createdAt: printer.createdAt.toISOString(),
  }
}

export async function registerPrinterRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/printers", { preHandler: [requireAuth] }, async () => {
    const printers = await prisma.printer.findMany({ orderBy: { name: "asc" } })
    return { printers: printers.map(serializePrinter) }
  })

  app.post("/api/printers", { preHandler: [requireAuth] }, async (request, reply) => {
    const user = request.authUser!
    if (!canManagePrinters(user.globalRole, user.memberships)) {
      return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
    }

    const body = CreatePrinterSchema.parse(request.body)
    let agentToken: string | undefined

    if (body.driver === "AGENT_CUPS" || body.driver === "AGENT_HOTFOLDER") {
      agentToken = generateOpaqueToken("pa")
    }

    const created = await prisma.printer.create({
      data: {
        name: body.name,
        location: body.location,
        role: body.role,
        driver: body.driver,
        scaleMode: body.scaleMode,
        cupsPrinterName:
          body.driver === "AGENT_CUPS"
            ? body.cupsPrinterName || "DYMO_LabelWriter_4XL"
            : null,
        hotFolderPath:
          body.driver === "AGENT_HOTFOLDER"
            ? body.hotFolderPath || "C:\\Intercom\\PrimeraHotFolder"
            : null,
        agentTokenHash: agentToken ? hashToken(agentToken) : null,
        printNodePrinterId: body.driver === "PRINTNODE" ? body.printNodePrinterId ?? null : null,
        printNodeApiKeyEncrypted:
          body.driver === "PRINTNODE" && body.printNodeApiKey
            ? encryptSecret(body.printNodeApiKey, config.ENCRYPTION_KEY)
            : null,
        status: body.driver === "PRINTNODE" ? "ONLINE" : "OFFLINE",
      },
    })

    return reply.status(201).send({
      printer: serializePrinter(created),
      agentToken,
    })
  })

  app.patch<{ Params: { id: string } }>(
    "/api/printers/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!canManagePrinters(user.globalRole, user.memberships)) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      const body = CreatePrinterSchema.partial().parse(request.body)
      const updated = await prisma.printer.update({
        where: { id: request.params.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.location !== undefined ? { location: body.location } : {}),
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(body.driver !== undefined ? { driver: body.driver } : {}),
          ...(body.scaleMode !== undefined ? { scaleMode: body.scaleMode } : {}),
          ...(body.cupsPrinterName !== undefined
            ? { cupsPrinterName: body.cupsPrinterName || null }
            : {}),
          ...(body.hotFolderPath !== undefined
            ? { hotFolderPath: body.hotFolderPath || null }
            : {}),
        },
      })
      return { printer: serializePrinter(updated) }
    }
  )

  app.delete<{ Params: { id: string } }>(
    "/api/printers/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!canManagePrinters(user.globalRole, user.memberships)) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      await prisma.printer.delete({ where: { id: request.params.id } })
      return { ok: true }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/printers/:id/rotate-token",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!canManagePrinters(user.globalRole, user.memberships)) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      const agentToken = generateOpaqueToken("pa")
      const updated = await prisma.printer.update({
        where: { id: request.params.id },
        data: { agentTokenHash: hashToken(agentToken) },
      })
      return { printer: serializePrinter(updated), agentToken }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/printers/:id/test-print",
    { preHandler: [requireAuth] },
    async (request) => {
      const pdfBuffer = await buildThermalLabelPdf({
        storeName: "Intercom Test",
        orderDisplayId: "TEST-4XL",
        medusaOrderId: "test",
        weightGrams: 500,
        productCode: "DOM",
        trackingNumber: "6A00000000000",
        sender: {
          companyName: "Entrepôt Intercom",
          firstName: "",
          lastName: "",
          line2: "10 Rue de la Logistique",
          line3: "",
          postalCode: "75001",
          city: "Paris",
          countryCode: "FR",
          phoneNumber: "",
          email: "",
        },
        recipient: {
          firstName: "Test",
          lastName: "Dymo 4XL",
          company: "Format 10x15 Thermique",
          address1: "Alignement 104 x 159 mm",
          address2: "Impression silencieuse OK",
          postalCode: "69001",
          city: "Lyon",
          countryCode: "FR",
          phone: null,
        },
        recipientEmail: null,
      })

      const printJob = await dispatchPrintJob({
        printerId: request.params.id,
        pdfBuffer,
        orderDisplayId: "TEST-4XL",
        requestedByUserId: request.authUser!.id,
      })

      return { printJob }
    }
  )

  app.get("/api/print-jobs", { preHandler: [requireAuth] }, async () => {
    const jobs = await prisma.printJob.findMany({
      include: {
        printer: { select: { name: true } },
        order: { select: { displayId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    })

    return {
      jobs: jobs.map((j) => ({
        id: j.id,
        orderId: j.orderId,
        orderDisplayId: j.order?.displayId ?? "TEST",
        printerId: j.printerId,
        printerName: j.printer.name,
        status: j.status,
        errorMessage: j.errorMessage,
        attempts: j.attempts,
        createdAt: j.createdAt.toISOString(),
        completedAt: j.completedAt?.toISOString() ?? null,
      })),
    }
  })

  app.post<{ Params: { jobId: string } }>(
    "/api/print-jobs/:jobId/retry",
    { preHandler: [requireAuth] },
    async (request) => {
      const printJob = await retryPrintJob(request.params.jobId)
      return { printJob }
    }
  )
}
