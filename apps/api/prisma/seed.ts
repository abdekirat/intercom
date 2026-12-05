import "dotenv/config"
import { config } from "../src/config.js"
import { encryptSecret, hashPassword, hashToken } from "../src/lib/crypto.js"
import { prisma } from "../src/lib/prisma.js"

async function seed() {
  console.log("Seeding Intercom database...")

  // 1. Default Dymo LabelWriter 4XL Printer (with deterministic dev Print Agent token)
  const devAgentToken = process.env.PRINT_AGENT_TOKEN || "pa_dev_dymo_4xl_token_intercom_01"
  const printer = await prisma.printer.upsert({
    where: { agentTokenHash: hashToken(devAgentToken) },
    update: {},
    create: {
      name: "Dymo 4XL — Poste 1",
      location: "Table d'emballage Principale",
      driver: "AGENT_CUPS",
      cupsPrinterName: process.env.PRINT_AGENT_CUPS_PRINTER || "DYMO_LabelWriter_4XL",
      agentTokenHash: hashToken(devAgentToken),
      status: "OFFLINE",
    },
  })

  const seedDemo = (process.env.SEED_DEMO ?? "true").toLowerCase() !== "false"
  const adminEmail = (process.env.ADMIN_DEFAULT_EMAIL || "admin@intercom.local").toLowerCase().trim()
  const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || "admin1234"

  // 2. Super Admin (always ensured on first boot)
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      name: "Admin Intercom",
      passwordHash: hashPassword(adminPassword),
      pinHash: hashPassword("1234"),
      globalRole: "SUPER_ADMIN",
      defaultPrinterId: printer.id,
    },
  })

  if (!seedDemo) {
    console.log(`Seed (production mode): Super Admin ensured (${adminEmail}). Demo data skipped.`)
    return
  }

  const lucas = await prisma.user.upsert({
    where: { email: "lucas@intercom.local" },
    update: {},
    create: {
      email: "lucas@intercom.local",
      name: "Lucas Préparateur",
      passwordHash: hashPassword("prep1234"),
      pinHash: hashPassword("1111"),
      globalRole: "USER",
      defaultPrinterId: printer.id,
    },
  })

  const sarah = await prisma.user.upsert({
    where: { email: "sarah@intercom.local" },
    update: {},
    create: {
      email: "sarah@intercom.local",
      name: "Sarah Logistique",
      passwordHash: hashPassword("prep1234"),
      pinHash: hashPassword("2222"),
      globalRole: "USER",
      defaultPrinterId: printer.id,
    },
  })

  // 3. Seed demo Medusa v2 stores & sample orders ONLY on a brand-new empty database
  const existingStoreCount = await prisma.store.count()
  if (existingStoreCount > 0) {
    console.log(
      `Seed: ${existingStoreCount} store(s) already configured — skipping demo stores/orders.`
    )
    return
  }

  // Two Medusa v2 Demo Stores (can be edited or deleted directly from Admin → Projets)
  const storeA = await prisma.store.upsert({
    where: { slug: "boutique-paris" },
    update: {},
    create: {
      name: "Boutique Paris",
      slug: "boutique-paris",
      color: "#2563eb",
      medusaUrl: "https://demo.medusa.local/paris",
      medusaApiKeyEncrypted: encryptSecret("sk_demo_paris_key", config.ENCRYPTION_KEY),
      webhookSecretEncrypted: encryptSecret("whsec_demo_paris_secret", config.ENCRYPTION_KEY),
      shippingProvider: "MOCK",
      colissimoProductCode: "DOM",
      senderAddressJson: {
        companyName: "Boutique Paris SAS",
        firstName: "Service",
        lastName: "Expéditions",
        line2: "24 Rue du Faubourg Saint-Antoine",
        line3: "Entrepôt B",
        postalCode: "75012",
        city: "Paris",
        countryCode: "FR",
        phoneNumber: "0142000000",
        email: "logistique@boutique-paris.fr",
      },
    },
  })

  const storeB = await prisma.store.upsert({
    where: { slug: "atelier-lyon" },
    update: {},
    create: {
      name: "Atelier Lyon",
      slug: "atelier-lyon",
      color: "#059669",
      medusaUrl: "https://demo.medusa.local/lyon",
      medusaApiKeyEncrypted: encryptSecret("sk_demo_lyon_key", config.ENCRYPTION_KEY),
      webhookSecretEncrypted: encryptSecret("whsec_demo_lyon_secret", config.ENCRYPTION_KEY),
      shippingProvider: "MOCK",
      colissimoProductCode: "DOS",
      senderAddressJson: {
        companyName: "Atelier Lyon SARL",
        firstName: "Logistique",
        lastName: "Lyon",
        line2: "8 Quai Saint-Antoine",
        line3: "",
        postalCode: "69002",
        city: "Lyon",
        countryCode: "FR",
        phoneNumber: "0472000000",
        email: "expeditions@atelier-lyon.fr",
      },
    },
  })

  // 4. Per-Store RBAC Memberships
  // Lucas = PREPARER on Boutique Paris only
  // Sarah = MANAGER on Boutique Paris + PREPARER on Atelier Lyon
  await prisma.storeMembership.upsert({
    where: { userId_storeId: { userId: lucas.id, storeId: storeA.id } },
    update: { role: "PREPARER" },
    create: { userId: lucas.id, storeId: storeA.id, role: "PREPARER" },
  })
  await prisma.storeMembership.upsert({
    where: { userId_storeId: { userId: sarah.id, storeId: storeA.id } },
    update: { role: "MANAGER" },
    create: { userId: sarah.id, storeId: storeA.id, role: "MANAGER" },
  })
  await prisma.storeMembership.upsert({
    where: { userId_storeId: { userId: sarah.id, storeId: storeB.id } },
    update: { role: "PREPARER" },
    create: { userId: sarah.id, storeId: storeB.id, role: "PREPARER" },
  })

  // 5. Demo Orders (strictly price-free!)
  const demoOrders = [
    {
      storeId: storeA.id,
      medusaOrderId: "order_demo_1042",
      displayId: "1042",
      customerName: "Camille Moreau",
      customerEmail: "camille.moreau@example.fr",
      shippingMethod: "Colissimo Domicile — Sans signature",
      deliveryNotes: "Déposer chez le gardien si absent. Fragile.",
      estimatedWeightGrams: 850,
      shippingAddressJson: {
        firstName: "Camille",
        lastName: "Moreau",
        company: null,
        address1: "15 Rue Oberkampf",
        address2: "Bâtiment B, 3e étage",
        postalCode: "75011",
        city: "Paris",
        countryCode: "FR",
        phone: "0612345678",
      },
      items: [
        {
          medusaLineItemId: "oli_1042_1",
          title: "Sweat Capuche Heavyweight",
          variantTitle: "Forêt / L",
          sku: "SWT-FOR-L",
          barcode: "370000104201",
          thumbnail: null,
          quantity: 1,
          weightGrams: 550,
        },
        {
          medusaLineItemId: "oli_1042_2",
          title: "Chaussettes Côtelées Bio",
          variantTitle: "Écru / 41-45",
          sku: "CHK-ECR-41",
          barcode: "370000104202",
          thumbnail: null,
          quantity: 3,
          weightGrams: 100,
        },
      ],
    },
    {
      storeId: storeA.id,
      medusaOrderId: "order_demo_1043",
      displayId: "1043",
      customerName: "Julien Lefèvre",
      customerEmail: "julien.lefevre@example.fr",
      shippingMethod: "Colissimo Domicile — Avec signature",
      deliveryNotes: null,
      estimatedWeightGrams: 420,
      shippingAddressJson: {
        firstName: "Julien",
        lastName: "Lefèvre",
        company: "Studio Horizon",
        address1: "42 Cours Lafayette",
        address2: null,
        postalCode: "69003",
        city: "Lyon",
        countryCode: "FR",
        phone: "0698765432",
      },
      items: [
        {
          medusaLineItemId: "oli_1043_1",
          title: "T-Shirt Col Rond Essential",
          variantTitle: "Noir / M",
          sku: "TSH-BLK-M",
          barcode: "370000104301",
          thumbnail: null,
          quantity: 2,
          weightGrams: 210,
        },
      ],
    },
    {
      storeId: storeB.id,
      medusaOrderId: "order_demo_2018",
      displayId: "2018",
      customerName: "Élodie Bernard",
      customerEmail: "elodie.bernard@example.fr",
      shippingMethod: "Colissimo Domicile",
      deliveryNotes: "Emballage cadeau souhaité (sans facture papier).",
      estimatedWeightGrams: 1200,
      shippingAddressJson: {
        firstName: "Élodie",
        lastName: "Bernard",
        company: null,
        address1: "7 Place de la Comédie",
        address2: null,
        postalCode: "33000",
        city: "Bordeaux",
        countryCode: "FR",
        phone: "0611223344",
      },
      items: [
        {
          medusaLineItemId: "oli_2018_1",
          title: "Carafe Grès Artisanal 1L",
          variantTitle: "Sable Mat",
          sku: "CAR-SAB-1L",
          barcode: "370000201801",
          thumbnail: null,
          quantity: 1,
          weightGrams: 900,
        },
        {
          medusaLineItemId: "oli_2018_2",
          title: "Tasse Espresso Grès",
          variantTitle: "Sable Mat",
          sku: "TAS-SAB-01",
          barcode: "370000201802",
          thumbnail: null,
          quantity: 2,
          weightGrams: 150,
        },
      ],
    },
  ]

  for (const order of demoOrders) {
    await prisma.order.upsert({
      where: {
        storeId_medusaOrderId: {
          storeId: order.storeId,
          medusaOrderId: order.medusaOrderId,
        },
      },
      update: {},
      create: {
        storeId: order.storeId,
        medusaOrderId: order.medusaOrderId,
        displayId: order.displayId,
        status: "PENDING",
        customerName: order.customerName,
        customerEmail: order.customerEmail,
        shippingMethod: order.shippingMethod,
        deliveryNotes: order.deliveryNotes,
        estimatedWeightGrams: order.estimatedWeightGrams,
        shippingAddressJson: order.shippingAddressJson,
        medusaCreatedAt: new Date(),
        items: {
          create: order.items,
        },
      },
    })
  }

  console.log("Seed completed successfully!")
  console.log("  Admin  : admin@intercom.local / admin1234 (PIN: 1234)")
  console.log("  Lucas  : lucas@intercom.local / prep1234  (PIN: 1111 — Préparateur Boutique Paris)")
  console.log("  Sarah  : sarah@intercom.local / prep1234  (PIN: 2222 — Manager Paris, Préparatrice Lyon)")
  console.log(`  Printer: ${printer.name} | PRINT_AGENT_TOKEN=${devAgentToken}`)
  console.log(`  Stores : ${storeA.name} (${storeA.id}), ${storeB.name} (${storeB.id})`)
  console.log(`  AdminId: ${admin.id}`)
}

seed()
  .catch((err) => {
    console.error("Seed error:", err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
