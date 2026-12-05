# Intercom — WMS Multi-Medusa v2 & Impression Silencieuse Dymo 4XL

**Intercom** est un Hub central de préparation de commandes (**WMS léger**) conçu pour :
- Connecter **plusieurs backends Medusa v2** en mode **Projet** avec des rôles par boutique (`Admin Boutique`, `Responsable Logistique`, `Préparateur`).
- Recevoir les commandes **en temps réel** (webhooks HMAC-SHA256 + synchronisation de secours périodique) et les diffuser sur les tablettes en **Socket.IO**.
- **Masquer strictement tous les tarifs** côté serveur (DTOs Zod stricts : aucun prix ne quitte jamais le Hub).
- Éviter les doublons grâce au **verrouillage automatique** à l'ouverture d'une commande (avec libération forcée pour les Responsables).
- Exiger une **checklist de picking validée à 100 %** (tactile + alertes quantités `> 1` + support **douchette code-barres Bluetooth HID**).
- Générer les étiquettes **Colissimo 10×15 cm** (API directe La Poste par boutique ou mode Test PDF 10×15) et les **imprimer silencieusement sur Dymo LabelWriter 4XL** depuis n'importe quel appareil via un **Print Agent** (Raspberry Pi / PC + CUPS, 0 €/mois) ou **PrintNode**.
- Remonter automatiquement le **Fulfillment / Shipment + numéro de suivi** dans Medusa v2.

## Structure du Monorepo

```text
intercom/
├── packages/
│   ├── shared/                     # Schémas Zod sans tarifs, RBAC, contrats WebSocket
│   └── medusa-webhook-subscriber/  # Subscriber prêt à copier dans vos backends Medusa v2
├── apps/
│   ├── api/                        # Hub Central (Fastify, Prisma/PostgreSQL, Socket.IO, Colissimo)
│   ├── web/                        # PWA Tactile Préparateurs & Admin (React 19, Vite, Tailwind)
│   └── print-agent/                # Pont d'impression USB Dymo 4XL (Node.js + CUPS + script RPi)
└── docker-compose.yml              # Stack complète PostgreSQL + Hub + PWA
```

## Démarrage Rapide (Développement)

```bash
cp .env.example .env
pnpm install
pnpm db:generate
pnpm db:push
pnpm db:seed

# Terminal 1 — Hub Central (http://localhost:4000)
pnpm dev:api

# Terminal 2 — Interface PWA Tablette (http://localhost:5173)
pnpm dev:web

# Terminal 3 — Print Agent simulé (enregistre les PDF 10x15 dans ./printed-labels)
PRINT_AGENT_TOKEN=pa_dev_dymo_4xl_token_intercom_01 PRINT_AGENT_DRY_RUN=true pnpm dev:agent
```

### Comptes créés par le seed
- **Super Admin** : `admin@intercom.local` / `admin1234` (PIN tablette : `1234`)
- **Lucas (Préparateur Boutique Paris)** : `lucas@intercom.local` / `prep1234` (PIN : `1111`)
- **Sarah (Responsable Paris, Préparatrice Lyon)** : `sarah@intercom.local` / `prep1234` (PIN : `2222`)

## Tests & Build

```bash
pnpm test
pnpm build
```
