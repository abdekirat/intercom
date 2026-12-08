import type {
  CreateLabelTemplateInput,
  CreatePrinterInput,
  CreateStoreInput,
  LabelTemplateDTO,
  MedusaProductVariantSummaryDTO,
  PickerOrderDTO,
  PrintJobSummaryDTO,
  PrintLabelInput,
  PrinterSummaryDTO,
  StoreRole,
  StoreSummaryDTO,
  UpdateLabelTemplateInput,
  UpdateStoreInput,
  UserSummaryDTO,
} from "@intercom/shared"

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") || ""
const TOKEN_KEY = "intercom_access_token"

type UnauthorizedHandler = (reason: string) => void
let unauthorizedHandler: UnauthorizedHandler | null = null

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_KEY)
  }
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message)
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers,
  })

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string
      details?: Record<string, unknown>
    }
    const message = body.error || `Erreur HTTP ${res.status}`
    // Automatically expire local session & redirect to Login on any 401 outside login endpoints
    const isAuthAttempt =
      path.startsWith("/api/auth/login") ||
      path.startsWith("/api/auth/pin-login") ||
      path.startsWith("/api/auth/pin-users")
    if (res.status === 401 && !isAuthAttempt) {
      setStoredToken(null)
      unauthorizedHandler?.("Votre session a expiré. Veuillez vous reconnecter.")
    }
    throw new ApiError(res.status, message, body.details)
  }

  return (await res.json()) as T
}

export const api = {
  // Auth
  listPinUsers: () => request<{ users: Array<{ id: string; name: string }> }>("/api/auth/pin-users"),
  login: (email: string, password: string) =>
    request<{ token: string; user: UserSummaryDTO }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  pinLogin: (userId: string, pin: string) =>
    request<{ token: string; user: UserSummaryDTO }>("/api/auth/pin-login", {
      method: "POST",
      body: JSON.stringify({ userId, pin }),
    }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  me: () => request<{ token?: string; user: UserSummaryDTO }>("/api/auth/me"),
  setMyPrinter: (printerId: string | null) =>
    request<{ user: UserSummaryDTO }>("/api/auth/me/printer", {
      method: "PATCH",
      body: JSON.stringify({ printerId }),
    }),

  // Users (Admin)
  listUsers: () => request<{ users: UserSummaryDTO[] }>("/api/users"),
  createUser: (input: {
    email: string
    name: string
    password: string
    pin?: string
    globalRole: "SUPER_ADMIN" | "USER"
  }) =>
    request<{ user: UserSummaryDTO }>("/api/users", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  // Stores / Projects
  listStores: () => request<{ stores: StoreSummaryDTO[] }>("/api/stores"),
  testDraftStoreConnection: (input: {
    medusaUrl: string
    medusaAuthType: "API_KEY" | "EMAIL_PASSWORD"
    medusaApiKey?: string
    medusaAdminEmail?: string
    medusaAdminPassword?: string
    allowInsecureTls?: boolean
  }) =>
    request<{ ok: boolean; orderCountSample: number }>("/api/stores/test-draft", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  createStore: (input: CreateStoreInput & { autoSync?: boolean }) =>
    request<{
      store: StoreSummaryDTO
      webhookUrl: string
      webhookSecret: string
      initialSync?: { synced: number; created: number }
      initialSyncError?: string
    }>("/api/stores", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateStore: (storeId: string, input: UpdateStoreInput) =>
    request<{ store: StoreSummaryDTO }>(`/api/stores/${storeId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteStore: (storeId: string) =>
    request<{ ok: boolean }>(`/api/stores/${storeId}`, { method: "DELETE" }),
  getStoreWebhookInfo: (storeId: string) =>
    request<{ webhookUrl: string; webhookSecret: string }>(`/api/stores/${storeId}/webhook-info`),
  rotateStoreWebhookSecret: (storeId: string) =>
    request<{ webhookUrl: string; webhookSecret: string }>(
      `/api/stores/${storeId}/rotate-webhook-secret`,
      { method: "POST" }
    ),
  testStoreConnection: (storeId: string) =>
    request<{ ok: boolean; orderCountSample: number }>(`/api/stores/${storeId}/test-connection`, {
      method: "POST",
    }),
  syncStore: (storeId: string) =>
    request<{ synced: number; created: number }>(`/api/stores/${storeId}/sync`, {
      method: "POST",
    }),
  listStoreMembers: (storeId: string) =>
    request<{
      members: Array<{ id: string; userId: string; name: string; email: string; role: StoreRole }>
    }>(`/api/stores/${storeId}/members`),
  upsertStoreMember: (storeId: string, userId: string, role: StoreRole) =>
    request<{
      member: { id: string; userId: string; name: string; email: string; role: StoreRole }
    }>(`/api/stores/${storeId}/members`, {
      method: "POST",
      body: JSON.stringify({ userId, role }),
    }),
  removeStoreMember: (storeId: string, userId: string) =>
    request<{ ok: boolean }>(`/api/stores/${storeId}/members/${userId}`, { method: "DELETE" }),

  // Orders
  listOrders: (params?: { storeId?: string; status?: string; search?: string }) => {
    const qs = new URLSearchParams()
    if (params?.storeId) qs.set("storeId", params.storeId)
    if (params?.status) qs.set("status", params.status)
    if (params?.search) qs.set("search", params.search)
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    return request<{ orders: PickerOrderDTO[] }>(`/api/orders${suffix}`)
  },
  getOrder: (orderId: string) => request<{ order: PickerOrderDTO }>(`/api/orders/${orderId}`),
  lockOrder: (orderId: string) =>
    request<{ order: PickerOrderDTO }>(`/api/orders/${orderId}/lock`, { method: "POST" }),
  unlockOrder: (orderId: string) =>
    request<{ order: PickerOrderDTO }>(`/api/orders/${orderId}/unlock`, { method: "POST" }),
  checkOrderItem: (orderId: string, itemId: string, checkedQuantity: number) =>
    request<{ order: PickerOrderDTO }>(`/api/orders/${orderId}/items/${itemId}/check`, {
      method: "PATCH",
      body: JSON.stringify({ checkedQuantity }),
    }),
  scanBarcode: (orderId: string, code: string) =>
    request<{ matchedItemId: string; matchedTitle: string; order: PickerOrderDTO }>(
      `/api/orders/${orderId}/scan`,
      {
        method: "POST",
        body: JSON.stringify({ code }),
      }
    ),
  shipOrder: (orderId: string, printerId: string, weightGrams?: number) =>
    request<{
      order: PickerOrderDTO
      printJob: PrintJobSummaryDTO
      medusaSyncWarning?: string
    }>(`/api/orders/${orderId}/ship`, {
      method: "POST",
      body: JSON.stringify({ printerId, weightGrams }),
    }),
  reprintOrder: (orderId: string, printerId: string) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/orders/${orderId}/reprint`, {
      method: "POST",
      body: JSON.stringify({ printerId }),
    }),
  printOrderReceipt: (
    orderId: string,
    input?: { printerId?: string; widthMm?: 80 | 58; copies?: number }
  ) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/orders/${orderId}/print-receipt`, {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    }),
  printOrderA4: (
    orderId: string,
    input: { printerId?: string; type: "DELIVERY_NOTE" | "INVOICE"; copies?: number }
  ) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/orders/${orderId}/print-a4`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  printUploadedDocument: (
    printerId: string,
    input: { fileName: string; mimeType: string; fileBase64: string; copies?: number }
  ) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/printers/${printerId}/print-document`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  // Printers
  listPrinters: () => request<{ printers: PrinterSummaryDTO[] }>("/api/printers"),
  createPrinter: (input: CreatePrinterInput) =>
    request<{ printer: PrinterSummaryDTO; agentToken?: string }>("/api/printers", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updatePrinter: (printerId: string, input: Partial<CreatePrinterInput>) =>
    request<{ printer: PrinterSummaryDTO }>(`/api/printers/${printerId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deletePrinter: (printerId: string) =>
    request<{ ok: boolean }>(`/api/printers/${printerId}`, { method: "DELETE" }),
  rotatePrinterToken: (printerId: string) =>
    request<{ printer: PrinterSummaryDTO; agentToken: string }>(
      `/api/printers/${printerId}/rotate-token`,
      { method: "POST" }
    ),
  testPrint: (printerId: string) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/printers/${printerId}/test-print`, {
      method: "POST",
    }),
  listPrintJobs: () => request<{ jobs: PrintJobSummaryDTO[] }>("/api/print-jobs"),
  retryPrintJob: (jobId: string) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/print-jobs/${jobId}/retry`, {
      method: "POST",
    }),

  // Medusa v2 Products (zero-price catalog lookup for product labels)
  listMedusaProducts: (storeId: string, q?: string) => {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""
    return request<{ products: MedusaProductVariantSummaryDTO[] }>(
      `/api/stores/${storeId}/medusa-products${qs}`
    )
  },

  // Product Labels Drive (Primera LX610e)
  listLabels: (params?: { search?: string; storeId?: string }) => {
    const qs = new URLSearchParams()
    if (params?.search) qs.set("search", params.search)
    if (params?.storeId) qs.set("storeId", params.storeId)
    const suffix = qs.toString() ? `?${qs.toString()}` : ""
    return request<{ labels: LabelTemplateDTO[] }>(`/api/labels${suffix}`)
  },
  getLabelByCode: (code: string) =>
    request<{ label: LabelTemplateDTO }>(`/api/labels/by-code/${encodeURIComponent(code.trim())}`),
  createLabel: (input: CreateLabelTemplateInput) =>
    request<{ label: LabelTemplateDTO }>("/api/labels", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateLabel: (labelId: string, input: UpdateLabelTemplateInput) =>
    request<{ label: LabelTemplateDTO }>(`/api/labels/${labelId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteLabel: (labelId: string) =>
    request<{ ok: boolean }>(`/api/labels/${labelId}`, { method: "DELETE" }),
  printLabel: (labelId: string, input: PrintLabelInput) =>
    request<{ printJob: PrintJobSummaryDTO }>(`/api/labels/${labelId}/print`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  previewLabelPdfBlob: async (
    labelId: string,
    variables: Record<string, string>
  ): Promise<Blob> => {
    const token = getStoredToken()
    const res = await fetch(`${API_BASE}/api/labels/${labelId}/preview.pdf`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ variables, copies: 1 }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      if (res.status === 401) {
        setStoredToken(null)
        unauthorizedHandler?.("Votre session a expiré. Veuillez vous reconnecter.")
      }
      throw new ApiError(res.status, body.error || `Erreur HTTP ${res.status}`)
    }
    return res.blob()
  },
}

export function getLabelPdfUrl(orderId: string): string {
  return `${API_BASE}/api/orders/${orderId}/label.pdf`
}

export function getOrderReceiptPdfUrl(orderId: string, widthMm: 80 | 58 = 80): string {
  return `${API_BASE}/api/orders/${orderId}/receipt.pdf?widthMm=${widthMm}`
}

export function getOrderA4PdfUrl(orderId: string, type: "DELIVERY_NOTE" | "INVOICE"): string {
  return `${API_BASE}/api/orders/${orderId}/a4.pdf?type=${type}`
}
