import type { FastifyInstance } from "fastify"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import {
  CreateLabelTemplateSchema,
  LabelFieldSchema,
  PrintLabelInputSchema,
  RenderLabelInputSchema,
  UpdateLabelTemplateSchema,
  canManagePrinters,
  type LabelTemplateDTO,
} from "@intercom/shared"
import { prisma } from "../../lib/prisma.js"
import { requireAuth } from "../../middleware/auth.js"
import { DomainError } from "../orders/order.service.js"
import { dispatchPrintJob } from "../printing/print.service.js"
import { renderProductLabelPdf } from "./label-pdf.renderer.js"

function serializeLabelTemplate(tpl: {
  id: string
  code: string
  name: string
  storeId: string | null
  store?: { name: string } | null
  medusaSku: string | null
  widthMm: number
  heightMm: number
  cutMode: "PRE_DIECUT" | "CONTINUOUS_CUT"
  cutShape: "RECTANGLE" | "ROUNDED" | "CIRCLE"
  cutCornerRadiusMm: number
  backgroundDataUrl: string | null
  backgroundUrl: string | null
  fieldsJson: unknown
  defaultCopies: number
  createdAt: Date
  updatedAt: Date
}): LabelTemplateDTO {
  const parsedFields = z.array(LabelFieldSchema).safeParse(tpl.fieldsJson)
  return {
    id: tpl.id,
    code: tpl.code,
    name: tpl.name,
    storeId: tpl.storeId,
    storeName: tpl.store?.name ?? null,
    medusaSku: tpl.medusaSku,
    widthMm: tpl.widthMm,
    heightMm: tpl.heightMm,
    cutMode: tpl.cutMode,
    cutShape: tpl.cutShape,
    cutCornerRadiusMm: tpl.cutCornerRadiusMm,
    backgroundDataUrl: tpl.backgroundDataUrl,
    backgroundUrl: tpl.backgroundUrl,
    fields: parsedFields.success ? parsedFields.data : [],
    defaultCopies: tpl.defaultCopies,
    createdAt: tpl.createdAt.toISOString(),
    updatedAt: tpl.updatedAt.toISOString(),
  }
}

export async function registerLabelRoutes(app: FastifyInstance): Promise<void> {
  // List or search templates in the Label Drive
  app.get("/api/labels", { preHandler: [requireAuth] }, async (request) => {
    const query = z
      .object({
        search: z.string().optional(),
        storeId: z.string().optional(),
      })
      .parse(request.query)

    const where: Prisma.LabelTemplateWhereInput = {}
    if (query.storeId) {
      where.OR = [{ storeId: query.storeId }, { storeId: null }]
    }
    if (query.search?.trim()) {
      const q = query.search.trim()
      where.AND = [
        {
          OR: [
            { code: { contains: q, mode: "insensitive" } },
            { name: { contains: q, mode: "insensitive" } },
            { medusaSku: { contains: q, mode: "insensitive" } },
          ],
        },
      ]
    }

    const templates = await prisma.labelTemplate.findMany({
      where,
      include: { store: { select: { name: true } } },
      orderBy: [{ code: "asc" }],
    })

    return { labels: templates.map(serializeLabelTemplate) }
  })

  // Instant lookup by label number (`code`) or linked Medusa SKU
  app.get<{ Params: { code: string } }>(
    "/api/labels/by-code/:code",
    { preHandler: [requireAuth] },
    async (request) => {
      const code = request.params.code.trim()
      const found = await prisma.labelTemplate.findFirst({
        where: {
          OR: [
            { code: { equals: code, mode: "insensitive" } },
            { medusaSku: { equals: code, mode: "insensitive" } },
          ],
        },
        include: { store: { select: { name: true } } },
      })

      if (!found) {
        throw new DomainError(404, `Aucune étiquette trouvée pour le numéro ou SKU "${code}"`)
      }

      return { label: serializeLabelTemplate(found) }
    }
  )

  // Create label template in Drive
  app.post("/api/labels", { preHandler: [requireAuth] }, async (request, reply) => {
    const user = request.authUser!
    if (!canManagePrinters(user.globalRole, user.memberships)) {
      return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
    }

    const body = CreateLabelTemplateSchema.parse(request.body)

    const existingCode = await prisma.labelTemplate.findUnique({ where: { code: body.code } })
    if (existingCode) {
      throw new DomainError(409, `Le numéro d'étiquette "${body.code}" existe déjà`)
    }

    const created = await prisma.labelTemplate.create({
      data: {
        code: body.code,
        name: body.name,
        storeId: body.storeId || null,
        medusaSku: body.medusaSku?.trim() || null,
        widthMm: body.widthMm,
        heightMm: body.heightMm,
        cutMode: body.cutMode,
        cutShape: body.cutShape,
        cutCornerRadiusMm: body.cutCornerRadiusMm,
        backgroundDataUrl: body.backgroundDataUrl || null,
        backgroundUrl: body.backgroundUrl?.trim() || null,
        fieldsJson: body.fields as unknown as Prisma.InputJsonValue,
        defaultCopies: body.defaultCopies,
      },
      include: { store: { select: { name: true } } },
    })

    return reply.status(201).send({ label: serializeLabelTemplate(created) })
  })

  // Update label template
  app.patch<{ Params: { id: string } }>(
    "/api/labels/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!canManagePrinters(user.globalRole, user.memberships)) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }

      const body = UpdateLabelTemplateSchema.parse(request.body)
      const data: Prisma.LabelTemplateUpdateInput = {}

      if (body.code !== undefined) data.code = body.code
      if (body.name !== undefined) data.name = body.name
      if (body.storeId !== undefined) {
        data.store = body.storeId ? { connect: { id: body.storeId } } : { disconnect: true }
      }
      if (body.medusaSku !== undefined) data.medusaSku = body.medusaSku?.trim() || null
      if (body.widthMm !== undefined) data.widthMm = body.widthMm
      if (body.heightMm !== undefined) data.heightMm = body.heightMm
      if (body.cutMode !== undefined) data.cutMode = body.cutMode
      if (body.cutShape !== undefined) data.cutShape = body.cutShape
      if (body.cutCornerRadiusMm !== undefined) data.cutCornerRadiusMm = body.cutCornerRadiusMm
      if (body.backgroundDataUrl !== undefined) data.backgroundDataUrl = body.backgroundDataUrl
      if (body.backgroundUrl !== undefined) data.backgroundUrl = body.backgroundUrl?.trim() || null
      if (body.fields !== undefined) {
        data.fieldsJson = body.fields as unknown as Prisma.InputJsonValue
      }
      if (body.defaultCopies !== undefined) data.defaultCopies = body.defaultCopies

      const updated = await prisma.labelTemplate.update({
        where: { id: request.params.id },
        data,
        include: { store: { select: { name: true } } },
      })

      return { label: serializeLabelTemplate(updated) }
    }
  )

  // Delete label template
  app.delete<{ Params: { id: string } }>(
    "/api/labels/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!canManagePrinters(user.globalRole, user.memberships)) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      await prisma.labelTemplate.delete({ where: { id: request.params.id } })
      return { ok: true }
    }
  )

  // Render live 1:1 millimeter PDF preview (for browser preview or download)
  app.post<{ Params: { id: string } }>(
    "/api/labels/:id/preview.pdf",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const body = RenderLabelInputSchema.parse(request.body ?? {})
      const tpl = await prisma.labelTemplate.findUnique({ where: { id: request.params.id } })
      if (!tpl) {
        throw new DomainError(404, "Modèle d'étiquette introuvable")
      }
      const serialized = serializeLabelTemplate(tpl)
      const pdf = await renderProductLabelPdf({
        ...serialized,
        variables: body.variables,
      })

      reply.header("Content-Type", "application/pdf")
      reply.header(
        "Content-Disposition",
        `inline; filename="etiquette-${serialized.code}.pdf"`
      )
      return reply.send(pdf)
    }
  )

  // Render & print silently to Primera LX610e (or any configured printer / Hot Folder)
  app.post<{ Params: { id: string } }>(
    "/api/labels/:id/print",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = PrintLabelInputSchema.parse(request.body)
      const tpl = await prisma.labelTemplate.findUnique({ where: { id: request.params.id } })
      if (!tpl) {
        throw new DomainError(404, "Modèle d'étiquette introuvable")
      }

      const serialized = serializeLabelTemplate(tpl)
      const pdfBuffer = await renderProductLabelPdf({
        ...serialized,
        variables: body.variables,
      })

      const printJob = await dispatchPrintJob({
        printerId: body.printerId,
        pdfBuffer,
        orderId: null,
        orderDisplayId: `ETQ-${serialized.code}`,
        copies: body.copies,
        requestedByUserId: request.authUser!.id,
      })

      return { printJob }
    }
  )
}
