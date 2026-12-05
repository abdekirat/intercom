import type { ShippingProviderType } from "@intercom/shared"
import { ColissimoDirectProvider } from "./colissimo-direct.provider.js"
import { MockLabelProvider } from "./mock-label.provider.js"
import type { ShippingLabelProvider } from "./shipping.interface.js"

const directProvider = new ColissimoDirectProvider()
const mockProvider = new MockLabelProvider()

export function getShippingProvider(type: ShippingProviderType): ShippingLabelProvider {
  if (type === "COLISSIMO_DIRECT") {
    return directProvider
  }
  return mockProvider
}

export * from "./shipping.interface.js"
export { parseColissimoMultipartResponse } from "./colissimo-direct.provider.js"
export { buildThermalLabelPdf } from "./mock-label.provider.js"
