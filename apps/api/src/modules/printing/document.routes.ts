import type { FastifyInstance } from "fastify"
import { z } from "zod"
import { SenderAddressSchema, canForceUnlock } from "@intercom/shared"
import { config } from "../../config.js"
import { decryptSecret } from "../../lib/crypto.js"
import { prisma } from "../../lib/prisma.js"
import {
  getUserStoreRole,
  requireAuth,
  type AuthenticatedUser,
} from "../../middleware/auth.js"
import { MedusaV2Client } from "../medusa/medusa-v2.client.js"
import {
  DomainError,
  getAuthorizedOrder,
  serializePickerOrder,
} from "../orders/order.service.js"
import {
  normalizeUploadedDocumentToA4Pdf,
  renderOrderA4DocumentPdf,
  renderPickingReceiptPdf,
} from "./document-pdf.renderer.js"
import { dispatchPrintJob } from "./print.service.js"

function canPrintOrderInvoice(user: AuthenticatedUser, storeId: string): boolean {
  const storeRole = getUserStoreRole(user, storeId)
  return canForceUnlock(user.globalRole, storeRole)
}

async function resolveDefaultPrinterId(
  requestedPrinterId: string | undefined,
  preferredRoles: Array<"RECEIPT" | "DOCUMENT_A4" | "BOTH">
): Promise<string> {
  if (requestedPrinterId?.trim()) return requestedPrinterId.trim()

  const candidates = await prisma.printer.findMany({
    where: { role: { in: preferredRoles } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
  })
  const online = candidates.find((p) => p.status === "ONLINE")
  const chosen = online ?? candidates[0]
  if (!chosen) {
    throw new DomainError(
      400,
      preferredRoles.includes("RECEIPT")
        ? "Aucune imprimante de caisse (Ticket 80mm) configurée. Ajoutez-la dans Imprimantes."
        : "Aucune imprimante A4 (Epson ET-2710) configurée. Ajoutez-la dans Imprimantes."
    )
  }
  return chosen.id
}

async function buildOrderA4Buffer(params: {
  orderId: string
  mode: "DELIVERY_NOTE" | "INVOICE"
  user: AuthenticatedUser
}) {
  const orderRow = await getAuthorizedOrder(params.orderId, params.user)
  const pickerOrder = serializePickerOrder(orderRow)

  if (params.mode === "INVOICE" && !canPrintOrderInvoice(params.user, orderRow.storeId)) {
    throw new DomainError(
      403,
      "L'impression de facture avec prix est réservée aux Responsables et Administrateurs."
    )
  }

  const store = await prisma.store.findUniqueOrThrow({ where: { id: orderRow.storeId } })
  const sender = SenderAddressSchema.parse(store.senderAddressJson ?? {
    companyName: store.name,
    line2: "Entrepôt",
    postalCode: "75000",
    city: "Paris",
    countryCode: "FR",
  })

  let invoice
  if (params.mode === "INVOICE") {
    const rawCred = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
    const client = new MedusaV2Client({
      baseUrl: store.medusaUrl,
      apiKey: rawCred,
      allowInsecureTls: store.allowInsecureTls,
    })
    invoice = await client.getOrderForAdminInvoice(orderRow.medusaOrderId)
  }

  const pdfBuffer = await renderOrderA4DocumentPdf({
    mode: params.mode,
    order: pickerOrder,
    sender,
    invoice,
  })

  return { orderRow, pickerOrder, pdfBuffer }
}

export async function registerDocumentRoutes(app: FastifyInstance): Promise<void> {
  // 1. Preview 80mm / 58mm thermal picking slip (ZERO PRICES)
  app.get<{ Params: { id: string } }>(
    "/api/orders/:id/receipt.pdf",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const query = z
        .object({ widthMm: z.coerce.number().optional() })
        .parse(request.query)
      const orderRow = await getAuthorizedOrder(request.params.id, request.authUser!)
      const pickerOrder = serializePickerOrder(orderRow)
      const pdf = await renderPickingReceiptPdf(pickerOrder, {
        widthMm: query.widthMm === 58 ? 58 : 80,
        isUrgent: pickerOrder.isUrgent,
      })

      reply.header("Content-Type", "application/pdf")
      reply.header(
        "Content-Disposition",
        `inline; filename="ticket-commande-${pickerOrder.displayId}.pdf"`
      )
      return reply.send(pdf)
    }
  )

  // 2. Print 80mm / 58mm thermal picking slip silently on Receipt printer (ZERO PRICES)
  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/print-receipt",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = z
        .object({
          printerId: z.string().optional(),
          widthMm: z.union([z.literal(80), z.literal(58)]).default(80),
          copies: z.number().int().min(1).max(20).default(1),
        })
        .parse(request.body ?? {})

      const orderRow = await getAuthorizedOrder(request.params.id, request.authUser!)
      const pickerOrder = serializePickerOrder(orderRow)
      const printerId = await resolveDefaultPrinterId(body.printerId, ["RECEIPT", "BOTH"])

      const pdfBuffer = await renderPickingReceiptPdf(pickerOrder, {
        widthMm: body.widthMm,
        isUrgent: pickerOrder.isUrgent,
      })

      const printJob = await dispatchPrintJob({
        printerId,
        pdfBuffer,
        orderId: orderRow.id,
        orderDisplayId: `TICKET-${pickerOrder.displayId}`,
        copies: body.copies,
        requestedByUserId: request.authUser!.id,
      })

      return { printJob }
    }
  )

  // 3. Preview A4 Delivery Note (everyone) or A4 Invoice (Admin/Manager only)
  app.get<{ Params: { id: string } }>(
    "/api/orders/:id/a4.pdf",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const query = z
        .object({ type: z.enum(["DELIVERY_NOTE", "INVOICE"]).default("DELIVERY_NOTE") })
        .parse(request.query)

      const { pickerOrder, pdfBuffer } = await buildOrderA4Buffer({
        orderId: request.params.id,
        mode: query.type,
        user: request.authUser!,
      })

      const prefix = query.type === "INVOICE" ? "facture" : "bon-livraison"
      reply.header("Content-Type", "application/pdf")
      reply.header(
        "Content-Disposition",
        `inline; filename="${prefix}-${pickerOrder.displayId}.pdf"`
      )
      return reply.send(pdfBuffer)
    }
  )

  // 4. Print A4 Delivery Note or Invoice silently on Epson ET-2710
  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/print-a4",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = z
        .object({
          printerId: z.string().optional(),
          type: z.enum(["DELIVERY_NOTE", "INVOICE"]).default("DELIVERY_NOTE"),
          copies: z.number().int().min(1).max(50).default(1),
        })
        .parse(request.body ?? {})

      const printerId = await resolveDefaultPrinterId(body.printerId, ["DOCUMENT_A4", "BOTH"])
      const { orderRow, pickerOrder, pdfBuffer } = await buildOrderA4Buffer({
        orderId: request.params.id,
        mode: body.type,
        user: request.authUser!,
      })

      const labelTag = body.type === "INVOICE" ? "FACTURE" : "BL"
      const printJob = await dispatchPrintJob({
        printerId,
        pdfBuffer,
        orderId: orderRow.id,
        orderDisplayId: `${labelTag}-${pickerOrder.displayId}`,
        copies: body.copies,
        requestedByUserId: request.authUser!.id,
      })

      return { printJob }
    }
  )

  // 5. Remote silent print of ANY uploaded PDF / PNG / JPG document on A4 printer (Epson ET-2710)
  app.post<{ Params: { id: string } }>(
    "/api/printers/:id/print-document",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = z
        .object({
          fileName: z.string().trim().min(1).max(160).default("document.pdf"),
          mimeType: z.string().trim().min(1).max(120),
          fileBase64: z.string().min(16),
          copies: z.number().int().min(1).max(50).default(1),
        })
        .parse(request.body)

      const pdfBuffer = await normalizeUploadedDocumentToA4Pdf({
        fileBase64: body.fileBase64,
        mimeType: body.mimeType,
        fileName: body.fileName,
      })

      const cleanTitle = body.fileName.replace(/\.[^.]+$/, "").slice(0, 32) || "DOC-A4"

      const printJob = await dispatchPrintJob({
        printerId: request.params.id,
        pdfBuffer,
        orderId: null,
        orderDisplayId: cleanTitle,
        copies: body.copies,
        requestedByUserId: request.authUser!.id,
      })

      return { printJob }
    }
  )
}
