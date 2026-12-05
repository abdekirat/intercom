import type { SenderAddress, ShippingAddress } from "@intercom/shared"

export interface GenerateLabelRequest {
  storeName: string
  orderDisplayId: string
  medusaOrderId: string
  weightGrams: number
  productCode: string
  sender: SenderAddress
  recipient: ShippingAddress
  recipientEmail: string | null
  contractNumber?: string
  password?: string
}

export interface GeneratedLabelResult {
  trackingNumber: string
  trackingUrl: string
  pdfBuffer: Buffer
  carrier: "colissimo"
}

export interface ShippingLabelProvider {
  generateLabel(request: GenerateLabelRequest): Promise<GeneratedLabelResult>
}
