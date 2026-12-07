# Intercom — WMS Multi-Medusa v2, Dymo 4XL & Primera LX610e

**Intercom** est un Hub central de préparation de commandes (**WMS léger**) et d'**étiquetage produit automatisé** conçu pour :
- Connecter **plusieurs backends Medusa v2** en mode **Projet** avec des rôles par boutique (`Admin Boutique`, `Responsable Logistique`, `Préparateur`).
- Recevoir les commandes **en temps réel** (webhooks HMAC-SHA256 + synchronisation de secours toutes les 90 s), les afficher en file verticale avec **carillon sonore** et **alertes d'urgence > 4 h** (bandeau rouge, sonnerie et email SMTP).
- **Masquer strictement tous les tarifs** côté serveur (DTOs Zod stricts : aucun prix ne quitte jamais le Hub).
- Éviter les doublons grâce au **verrouillage automatique** à l'ouverture d'une commande (avec libération forcée pour les Responsables).
- Exiger une **checklist de picking validée à 100 %** (tactile + alertes quantités `> 1` + support **douchette code-barres Bluetooth HID**).
- Générer les étiquettes **Colissimo 10×15 cm** (API directe La Poste par boutique ou mode Test PDF 10×15) et les **imprimer silencieusement sur Dymo LabelWriter 4XL** depuis n'importe quel appareil via le **Print Agent** (Windows `.exe` autonome / Raspberry Pi + CUPS, 0 €/mois) ou **PrintNode**.
- Automatiser vos **étiquettes produits couleur sur Primera LX610e** : **Drive d'étiquettes par numéro** (`#101`, `SKU`), visuels PNG/JPG ou **Google Drive**, champs variables libres (`Lot`, `DLUO`, `Poids`, `Taux`, `Origine`), import auto **Medusa v2**, impression **1:1 mm** (rouleaux prédécoupés) **et** tracé vectoriel **`CutContour`** via **Hot Folder PTCreate Pro** (rouleaux continus avec découpe lame).
- Remonter automatiquement le **Fulfillment / Shipment + numéro de suivi** dans Medusa v2.

## Documentation Complète

- **Guide complet pas-à-pas** (Coolify Dev IP / Prod HTTPS, Medusa v2, Colissimo, Dymo 4XL, **Primera LX610e**, Alertes > 4 h SMTP, Rôles & Tablettes) : **[docs/CONFIGURATION.md](docs/CONFIGURATION.md)**
- **Guide interactif intégré** : accessible directement dans l'interface web d'Intercom via l'onglet **Guide** (`/guide`), avec toutes les commandes pré-remplies avec l'URL de votre serveur.

## Structure du Monorepo

```text
intercom/
├── docs/
│   └── CONFIGURATION.md            # Documentation complète d'installation et configuration
├── packages/
│   ├── shared/                     # Schémas Zod sans tarifs, RBAC, contrats WebSocket
│   └── medusa-webhook-subscriber/  # Subscriber prêt à copier dans vos backends Medusa v2
├── apps/
│   ├── api/                        # Hub Central (Fastify, Prisma/PostgreSQL, Socket.IO, Colissimo)
│   ├── web/                        # PWA Tactile Préparateurs, Admin & Guide intégré (React 19, Vite, Tailwind)
│   └── print-agent/                # Pont d'impression USB Dymo 4XL (Windows + Linux/CUPS + script RPi)
├── scripts/
│   ├── dev-local.mjs               # Lancement local tout-en-un sans Docker (PostgreSQL embarqué)
│   └── coolify-create-resources.sh # Création automatique des ressources Coolify via API
├── docker-compose.coolify.dev.yml  # Déploiement Coolify tout-en-un sur IP brute HTTP (:8088)
├── docker-compose.coolify.yml      # Déploiement Coolify Production HTTPS (Traefik + Let's Encrypt)
└── docker-compose.yml              # Stack Docker locale complète (+ Print Agent DRY_RUN)
```

## Démarrage Rapide (Local sans Docker)

```bash
pnpm install
pnpm dev:local
```

- **Interface PWA** : http://localhost:5173
- **Hub API** : http://localhost:4000
- **Étiquettes simulées 10×15** : `./printed-labels/`
- **Comptes de démo** : Admin (`admin@intercom.local` / `admin1234`, PIN `1234`), Lucas (PIN `1111`), Sarah (PIN `2222`).

## Tests & Build

```bash
pnpm test
pnpm build
```
