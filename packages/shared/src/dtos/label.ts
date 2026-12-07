import { z } from "zod"

export const LabelCutModeSchema = z.enum(["PRE_DIECUT", "CONTINUOUS_CUT"])
export type LabelCutMode = z.infer<typeof LabelCutModeSchema>

export const LabelCutShapeSchema = z.enum(["RECTANGLE", "ROUNDED", "CIRCLE"])
export type LabelCutShape = z.infer<typeof LabelCutShapeSchema>

export const LabelFieldSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  template: z.string().default(""),
  defaultValue: z.string().default(""),
  xMm: z.number().min(0),
  yMm: z.number().min(0),
  widthMm: z.number().positive(),
  fontSizePt: z.number().min(4).max(72).default(10),
  bold: z.boolean().default(false),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0f172a"),
  align: z.enum(["left", "center", "right"]).default("left"),
})
export type LabelField = z.infer<typeof LabelFieldSchema>

export const LabelTemplateSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  storeId: z.string().nullable(),
  storeName: z.string().nullable().optional(),
  medusaSku: z.string().nullable(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  cutMode: LabelCutModeSchema,
  cutShape: LabelCutShapeSchema,
  cutCornerRadiusMm: z.number().min(0),
  backgroundDataUrl: z.string().nullable(),
  backgroundUrl: z.string().nullable(),
  fields: z.array(LabelFieldSchema),
  defaultCopies: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type LabelTemplateDTO = z.infer<typeof LabelTemplateSchema>

export const CreateLabelTemplateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Numéro d'étiquette requis (ex: 101 ou ETQ-01)")
    .max(64),
  name: z.string().trim().min(1).max(120),
  storeId: z.string().nullable().optional(),
  medusaSku: z.string().trim().nullable().optional(),
  widthMm: z.number().min(15).max(210).default(70),
  heightMm: z.number().min(15).max(300).default(45),
  cutMode: LabelCutModeSchema.default("PRE_DIECUT"),
  cutShape: LabelCutShapeSchema.default("ROUNDED"),
  cutCornerRadiusMm: z.number().min(0).max(50).default(3),
  backgroundDataUrl: z.string().nullable().optional(),
  backgroundUrl: z.string().trim().url().nullable().optional().or(z.literal("")),
  fields: z.array(LabelFieldSchema).default([]),
  defaultCopies: z.number().int().min(1).max(500).default(1),
})
export type CreateLabelTemplateInput = z.infer<typeof CreateLabelTemplateSchema>

export const UpdateLabelTemplateSchema = CreateLabelTemplateSchema.partial()
export type UpdateLabelTemplateInput = z.infer<typeof UpdateLabelTemplateSchema>

export const RenderLabelInputSchema = z.object({
  variables: z.record(z.string()).default({}),
  copies: z.number().int().min(1).max(500).default(1),
})
export type RenderLabelInput = z.infer<typeof RenderLabelInputSchema>

export const PrintLabelInputSchema = RenderLabelInputSchema.extend({
  printerId: z.string().min(1),
})
export type PrintLabelInput = z.infer<typeof PrintLabelInputSchema>

export const MedusaProductVariantSummarySchema = z.object({
  productId: z.string(),
  productTitle: z.string(),
  thumbnail: z.string().nullable(),
  variantId: z.string(),
  variantTitle: z.string().nullable(),
  sku: z.string().nullable(),
  barcode: z.string().nullable(),
  weightGrams: z.number().int().nullable(),
  metadata: z.record(z.string()),
})
export type MedusaProductVariantSummaryDTO = z.infer<typeof MedusaProductVariantSummarySchema>
