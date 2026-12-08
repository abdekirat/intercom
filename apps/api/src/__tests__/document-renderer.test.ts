import { describe, expect, it } from "vitest"
import type { PickerOrderDTO, SenderAddress } from "@intercom/shared"
import {
  normalizeUploadedDocumentToA4Pdf,
  renderOrderA4DocumentPdf,
  renderPickingReceiptPdf,
} from "../modules/printing/document-pdf.renderer.js"

const SAMPLE_ORDER: PickerOrderDTO = {
  id: "ord_test_1",
  storeId: "store_1",
  storeName: "Greenbeu Labo",
  storeColor: "#2563eb",
  medusaOrderId: "order_01ABC",
  displayId: "1042",
  status: "PENDING",
  customerName: "Jean Dupont",
  customerEmail: "jean@example.com",
  shippingAddress: {
    firstName: "Jean",
    lastName: "Dupont",
    company: null,
    address1: "12 Rue de la Paix",
    address2: null,
    postalCode: "59000",
    city: "Lille",
    countryCode: "FR",
    phone: "0601020304",
  },
  shippingMethod: "Colissimo Domicile",
  deliveryNotes: "Sonner au portail",
  estimatedWeightGrams: 350,
  finalWeightGrams: null,
  lockedBy: null,
  trackingNumber: null,
  trackingUrl: null,
  hasLabelPdf: false,
  shippedAt: null,
  isUrgent: true,
  urgentAlertSentAt: null,
  medusaCreatedAt: "2026-12-08T08:00:00.000Z",
  items: [
    {
      id: "item_1",
      medusaLineItemId: "li_1",
      title: "Amnesia Haze 5g",
      variantTitle: "Pot verre 5g",
      sku: "AMN-5G",
      barcode: "3700000001012",
      thumbnail: null,
      quantity: 2,
      checkedQuantity: 0,
      weightGrams: 120,
    },
  ],
}

const SAMPLE_SENDER: SenderAddress = {
  companyName: "Greenbeu SAS",
  firstName: "",
  lastName: "",
  line2: "10 Rue Logistique",
  line3: "",
  postalCode: "59000",
  city: "Lille",
  countryCode: "FR",
  phoneNumber: "0320000000",
  email: "contact@greenbeu.fr",
}

describe("Thermal 80mm receipt & A4 Epson document renderers", () => {
  it("renders an 80mm thermal picking receipt PDF without any price", async () => {
    const pdf = await renderPickingReceiptPdf(SAMPLE_ORDER, { widthMm: 80, isUrgent: true })
    const raw = pdf.toString("latin1")
    expect(raw.startsWith("%PDF-")).toBe(true)
    expect(raw).not.toMatch(/€|\bEUR\b|\bTTC\b/i)
  })

  it("renders a 58mm thermal picking receipt PDF", async () => {
    const pdf = await renderPickingReceiptPdf(SAMPLE_ORDER, { widthMm: 58, isUrgent: false })
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-")
  })

  it("renders an A4 Delivery Note PDF", async () => {
    const pdf = await renderOrderA4DocumentPdf({
      mode: "DELIVERY_NOTE",
      order: SAMPLE_ORDER,
      sender: SAMPLE_SENDER,
    })
    const raw = pdf.toString("latin1")
    expect(raw.startsWith("%PDF-")).toBe(true)
    expect(raw).toContain("595.28")
    expect(raw).toContain("841.89")
  })

  it("renders an A4 Invoice PDF with financials", async () => {
    const pdf = await renderOrderA4DocumentPdf({
      mode: "INVOICE",
      order: SAMPLE_ORDER,
      sender: SAMPLE_SENDER,
      invoice: {
        currencyCode: "EUR",
        subtotal: 50,
        shippingTotal: 4.9,
        taxTotal: 9.15,
        discountTotal: 0,
        total: 54.9,
        items: [
          {
            id: "li_1",
            title: "Amnesia Haze 5g",
            variantTitle: "Pot verre 5g",
            sku: "AMN-5G",
            quantity: 2,
            unitPrice: 25,
            lineTotal: 50,
          },
        ],
        billingAddress: null,
      },
    })
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-")
    expect(pdf.length).toBeGreaterThan(1500)
  })

  it("passes through valid uploaded PDFs and rejects unsupported file types", async () => {
    const samplePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii")
    const out = await normalizeUploadedDocumentToA4Pdf({
      fileBase64: `data:application/pdf;base64,${samplePdf.toString("base64")}`,
      mimeType: "application/pdf",
      fileName: "facture.pdf",
    })
    expect(out.equals(samplePdf)).toBe(true)

    await expect(
      normalizeUploadedDocumentToA4Pdf({
        fileBase64: Buffer.from("hello world test payload 123456").toString("base64"),
        mimeType: "application/zip",
        fileName: "archive.zip",
      })
    ).rejects.toThrow(/Format non pris en charge/)
  })
})
