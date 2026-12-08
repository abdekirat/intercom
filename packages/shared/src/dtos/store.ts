import { z } from "zod"
import { GlobalRoleSchema, StoreRoleSchema } from "../roles.js"

export const ShippingProviderTypeSchema = z.enum(["COLISSIMO_DIRECT", "MOCK"])
export type ShippingProviderType = z.infer<typeof ShippingProviderTypeSchema>

export const MedusaAuthTypeSchema = z.enum(["API_KEY", "EMAIL_PASSWORD"])
export type MedusaAuthType = z.infer<typeof MedusaAuthTypeSchema>

export const PrinterDriverSchema = z.enum(["AGENT_CUPS", "AGENT_HOTFOLDER", "PRINTNODE"])
export type PrinterDriver = z.infer<typeof PrinterDriverSchema>

export const PrinterRoleSchema = z.enum([
  "SHIPPING",
  "PRODUCT_LABEL",
  "RECEIPT",
  "DOCUMENT_A4",
  "BOTH",
])
export type PrinterRole = z.infer<typeof PrinterRoleSchema>

export const PrintScaleModeSchema = z.enum(["FIT", "NOSCALE"])
export type PrintScaleMode = z.infer<typeof PrintScaleModeSchema>

export const PrinterStatusSchema = z.enum(["ONLINE", "OFFLINE"])
export type PrinterStatus = z.infer<typeof PrinterStatusSchema>

export const PrintJobStatusSchema = z.enum(["QUEUED", "SENT", "PRINTED", "FAILED"])
export type PrintJobStatus = z.infer<typeof PrintJobStatusSchema>

export const SenderAddressSchema = z.object({
  companyName: z.string().min(1),
  firstName: z.string().optional().default(""),
  lastName: z.string().optional().default(""),
  line2: z.string().min(1),
  line3: z.string().optional().default(""),
  postalCode: z.string().min(2),
  city: z.string().min(1),
  countryCode: z.string().length(2).default("FR"),
  phoneNumber: z.string().optional().default(""),
  email: z.string().email().optional().or(z.literal("")),
})
export type SenderAddress = z.infer<typeof SenderAddressSchema>

export const StoreSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  color: z.string(),
  medusaUrl: z.string(),
  medusaAuthType: MedusaAuthTypeSchema.optional().default("API_KEY"),
  medusaAdminEmail: z.string().nullable().optional(),
  allowInsecureTls: z.boolean().default(false),
  isActive: z.boolean(),
  shippingProvider: ShippingProviderTypeSchema,
  colissimoProductCode: z.string(),
  senderAddress: SenderAddressSchema,
  alertEmail: z.string().nullable().optional(),
  syncIntervalSec: z.number().int().positive(),
  lastSyncedAt: z.string().nullable(),
  myRole: StoreRoleSchema.nullable(),
  pendingCount: z.number().int().nonnegative().optional(),
  hasMedusaApiKey: z.boolean().optional(),
  hasWebhookSecret: z.boolean().optional(),
  hasColissimoCredentials: z.boolean().optional(),
})
export type StoreSummaryDTO = z.infer<typeof StoreSummarySchema>

export const CreateStoreSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z
    .string()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "Le slug ne doit contenir que lettres minuscules, chiffres et tirets"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#2563eb"),
  medusaUrl: z.string().url(),
  allowInsecureTls: z.boolean().default(false),
  medusaAuthType: MedusaAuthTypeSchema.default("API_KEY"),
  medusaApiKey: z.string().optional(),
  medusaAdminEmail: z.string().email().optional(),
  medusaAdminPassword: z.string().optional(),
  webhookSecret: z.string().min(8).optional(),
  shippingProvider: ShippingProviderTypeSchema.default("MOCK"),
  colissimoContractNumber: z.string().optional(),
  colissimoPassword: z.string().optional(),
  colissimoProductCode: z.string().default("DOM"),
  senderAddress: SenderAddressSchema,
  alertEmail: z.string().email().optional().or(z.literal("")),
  syncIntervalSec: z.number().int().min(10).max(3600).default(15),
})
export type CreateStoreInput = z.infer<typeof CreateStoreSchema>

export const UpdateStoreSchema = CreateStoreSchema.partial().extend({
  isActive: z.boolean().optional(),
})
export type UpdateStoreInput = z.infer<typeof UpdateStoreSchema>

export const UserSummarySchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  globalRole: GlobalRoleSchema,
  defaultPrinterId: z.string().nullable(),
  isActive: z.boolean(),
  hasPin: z.boolean(),
  memberships: z.array(
    z.object({
      storeId: z.string(),
      storeName: z.string(),
      storeSlug: z.string(),
      storeColor: z.string(),
      role: StoreRoleSchema,
    })
  ),
})
export type UserSummaryDTO = z.infer<typeof UserSummarySchema>

export const PrinterSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string(),
  role: PrinterRoleSchema.default("SHIPPING"),
  driver: PrinterDriverSchema,
  scaleMode: PrintScaleModeSchema.default("FIT"),
  cupsPrinterName: z.string().nullable(),
  hotFolderPath: z.string().nullable().optional(),
  printNodePrinterId: z.number().int().nullable(),
  status: PrinterStatusSchema,
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
})
export type PrinterSummaryDTO = z.infer<typeof PrinterSummarySchema>

export const CreatePrinterSchema = z.object({
  name: z.string().min(2).max(100),
  location: z.string().min(1).max(120).default("Poste principal"),
  role: PrinterRoleSchema.default("SHIPPING"),
  driver: PrinterDriverSchema.default("AGENT_CUPS"),
  scaleMode: PrintScaleModeSchema.default("FIT"),
  cupsPrinterName: z.string().optional(),
  hotFolderPath: z.string().optional(),
  printNodePrinterId: z.number().int().positive().optional(),
  printNodeApiKey: z.string().optional(),
})
export type CreatePrinterInput = z.infer<typeof CreatePrinterSchema>

export const PrintJobSummarySchema = z.object({
  id: z.string(),
  orderId: z.string().nullable(),
  orderDisplayId: z.string().nullable(),
  printerId: z.string(),
  printerName: z.string(),
  status: PrintJobStatusSchema,
  errorMessage: z.string().nullable(),
  attempts: z.number().int(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
})
export type PrintJobSummaryDTO = z.infer<typeof PrintJobSummarySchema>
