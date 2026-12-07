import type { PrintJobSummaryDTO } from "@intercom/shared"
import { config } from "../../config.js"
import { decryptSecret } from "../../lib/crypto.js"
import { prisma } from "../../lib/prisma.js"
import { realtimeHub } from "../../ws/realtime.js"
import { sendPrintNodeJob } from "./printnode.provider.js"

export interface EnqueuePrintInput {
  printerId: string
  pdfBuffer: Buffer
  orderId?: string | null
  orderDisplayId: string
  copies?: number
  requestedByUserId?: string | null
}

export async function dispatchPrintJob(input: EnqueuePrintInput): Promise<PrintJobSummaryDTO> {
  const printer = await prisma.printer.findUnique({ where: { id: input.printerId } })
  if (!printer) {
    throw new Error("Imprimante introuvable")
  }

  const pdfBase64 = input.pdfBuffer.toString("base64")

  let job = await prisma.printJob.create({
    data: {
      orderId: input.orderId ?? null,
      printerId: printer.id,
      requestedByUserId: input.requestedByUserId ?? null,
      status: "QUEUED",
      pdfBase64,
      attempts: 0,
    },
  })

  if (printer.driver === "PRINTNODE") {
    try {
      if (!printer.printNodePrinterId || !printer.printNodeApiKeyEncrypted) {
        throw new Error("Configuration PrintNode incomplète (ID imprimante ou clé API manquant)")
      }
      const apiKey = decryptSecret(printer.printNodeApiKeyEncrypted, config.ENCRYPTION_KEY)
      await sendPrintNodeJob({
        apiKey,
        printerId: printer.printNodePrinterId,
        title: `Intercom #${input.orderDisplayId}`,
        pdfBase64,
      })

      job = await prisma.printJob.update({
        where: { id: job.id },
        data: {
          status: "PRINTED",
          attempts: 1,
          completedAt: new Date(),
        },
      })
    } catch (err) {
      job = await prisma.printJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          attempts: 1,
          errorMessage: (err as Error).message,
          completedAt: new Date(),
        },
      })
    }

    realtimeHub.emitPrintJobStatus({
      jobId: job.id,
      orderId: job.orderId,
      printerId: printer.id,
      status: job.status,
      errorMessage: job.errorMessage,
    })
  } else {
    // AGENT_CUPS or AGENT_HOTFOLDER driver: send over persistent outbound WebSocket
    const sent = realtimeHub.dispatchToAgent(printer.id, {
      jobId: job.id,
      orderId: job.orderId,
      orderDisplayId: input.orderDisplayId,
      cupsPrinterName: printer.cupsPrinterName ?? "DYMO_LabelWriter_4XL",
      pdfBase64,
      copies: Math.max(1, input.copies ?? 1),
      scaleMode: printer.scaleMode,
      hotFolderPath: printer.driver === "AGENT_HOTFOLDER" ? printer.hotFolderPath : null,
    })

    if (sent) {
      job = await prisma.printJob.update({
        where: { id: job.id },
        data: {
          status: "SENT",
          attempts: { increment: 1 },
        },
      })
    }

    realtimeHub.emitPrintJobStatus({
      jobId: job.id,
      orderId: job.orderId,
      printerId: printer.id,
      status: job.status,
      errorMessage: job.errorMessage,
    })
  }

  return {
    id: job.id,
    orderId: job.orderId,
    orderDisplayId: input.orderDisplayId,
    printerId: printer.id,
    printerName: printer.name,
    status: job.status,
    errorMessage: job.errorMessage,
    attempts: job.attempts,
    createdAt: job.createdAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
  }
}

export async function retryPrintJob(jobId: string): Promise<PrintJobSummaryDTO> {
  const existing = await prisma.printJob.findUnique({
    where: { id: jobId },
    include: {
      printer: true,
      order: { select: { displayId: true } },
    },
  })
  if (!existing) {
    throw new Error("PrintJob introuvable")
  }

  return dispatchPrintJob({
    printerId: existing.printerId,
    pdfBuffer: Buffer.from(existing.pdfBase64, "base64"),
    orderId: existing.orderId,
    orderDisplayId: existing.order?.displayId ?? "TEST",
    requestedByUserId: existing.requestedByUserId,
  })
}
