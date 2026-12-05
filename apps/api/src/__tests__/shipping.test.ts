import { describe, expect, it } from "vitest"
import { MockLabelProvider } from "../modules/shipping/mock-label.provider.js"
import { parseColissimoMultipartResponse } from "../modules/shipping/colissimo-direct.provider.js"

describe("Colissimo Multipart Parser & Mock 10x15 PDF Generator", () => {
  it("extracts parcelNumber and binary PDF from Colissimo multipart/mixed response", () => {
    const boundary = "uuid:1234-5678-colissimo"
    const jsonPart = JSON.stringify({
      messages: [{ id: "0", type: "INFOS", messageContent: "La requête a été traitée avec succès" }],
      labelV2Response: { parcelNumber: "6A99887766554" },
    })
    const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii")

    const multipart = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json;charset=UTF-8\r\n\r\n${jsonPart}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
      fakePdf,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ])

    const parsed = parseColissimoMultipartResponse(
      multipart,
      `multipart/mixed; boundary="${boundary}"`
    )

    expect(parsed.parcelNumber).toBe("6A99887766554")
    expect(parsed.pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-")
    expect(parsed.pdfBuffer.equals(fakePdf)).toBe(true)
  })

  it("throws a clear error when Colissimo returns an ERROR message", () => {
    const boundary = "uuid:err-boundary"
    const jsonPart = JSON.stringify({
      messages: [{ id: "30001", type: "ERROR", messageContent: "Code postal destinataire invalide" }],
    })
    const multipart = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonPart}\r\n--${boundary}--\r\n`
    )

    expect(() =>
      parseColissimoMultipartResponse(multipart, `multipart/mixed; boundary=${boundary}`)
    ).toThrow(/Code postal destinataire invalide/)
  })

  it("generates a valid 10x15 thermal PDF via MockLabelProvider", async () => {
    const provider = new MockLabelProvider()
    const result = await provider.generateLabel({
      storeName: "Boutique Paris",
      orderDisplayId: "1042",
      medusaOrderId: "order_demo_1042",
      weightGrams: 850,
      productCode: "DOM",
      sender: {
        companyName: "Boutique Paris SAS",
        firstName: "",
        lastName: "",
        line2: "24 Rue du Faubourg Saint-Antoine",
        line3: "",
        postalCode: "75012",
        city: "Paris",
        countryCode: "FR",
        phoneNumber: "",
        email: "",
      },
      recipient: {
        firstName: "Camille",
        lastName: "Moreau",
        company: null,
        address1: "15 Rue Oberkampf",
        address2: null,
        postalCode: "75011",
        city: "Paris",
        countryCode: "FR",
        phone: "0612345678",
      },
      recipientEmail: "camille@example.fr",
    })

    expect(result.trackingNumber).toMatch(/^6A\d{11}$/)
    expect(result.trackingUrl).toContain(result.trackingNumber)
    expect(result.pdfBuffer.subarray(0, 5).toString("ascii")).toBe("%PDF-")
    expect(result.pdfBuffer.length).toBeGreaterThan(500)
  })
})
