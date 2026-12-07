import type { PickerOrderDTO } from "./dtos/order.js"
import type { PrinterStatus, PrintJobStatus } from "./dtos/store.js"

export interface HubToClientEvents {
  "order:created": (payload: { order: PickerOrderDTO }) => void
  "order:updated": (payload: { order: PickerOrderDTO }) => void
  "order:locked": (payload: {
    orderId: string
    storeId: string
    lockedBy: { userId: string; userName: string; lockedAt: string }
  }) => void
  "order:unlocked": (payload: { orderId: string; storeId: string }) => void
  "order:shipped": (payload: { order: PickerOrderDTO }) => void
  "order:urgent": (payload: { order: PickerOrderDTO; elapsedHours: number }) => void
  "printer:status": (payload: {
    printerId: string
    status: PrinterStatus
    lastSeenAt: string
  }) => void
  "print:status": (payload: {
    jobId: string
    orderId: string | null
    printerId: string
    status: PrintJobStatus
    errorMessage?: string | null
  }) => void
}

export interface ClientToHubEvents {
  "stores:subscribe": (storeIds: string[]) => void
}

export interface PrintJobDispatchPayload {
  jobId: string
  orderId: string | null
  orderDisplayId: string
  cupsPrinterName: string
  pdfBase64: string
  copies: number
  scaleMode?: "FIT" | "NOSCALE"
  hotFolderPath?: string | null
}

export interface PrintJobAckPayload {
  jobId: string
  status: "PRINTED" | "FAILED"
  errorMessage?: string
}

export interface HubToAgentEvents {
  "print:job": (payload: PrintJobDispatchPayload) => void
}

export interface AgentToHubEvents {
  "agent:heartbeat": (payload: {
    hostname: string
    cupsPrinterName: string
    dryRun: boolean
    timestamp: string
  }) => void
  "print:ack": (payload: PrintJobAckPayload) => void
}
