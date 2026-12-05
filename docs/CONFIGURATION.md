# Guide Complet de Configuration — Intercom WMS

Ce document regroupe toute la procédure pour déployer **Intercom**, connecter vos backends **Medusa v2**, configurer vos **utilisateurs et rôles par boutique**, générer vos étiquettes **Colissimo 10×15** et imprimer silencieusement sur **Dymo LabelWriter 4XL** (Windows, Raspberry Pi ou PrintNode).

> **Astuce :** toute cette documentation est également accessible directement dans l'interface web d'Intercom (onglet **Guide** en haut), avec toutes les commandes pré-remplies avec l'URL réelle de votre serveur.

---

## 1. Déploiement sur Coolify

### Mode Dev / Test sur IP brute (HTTP, sans nom de domaine)
Fichier : `docker-compose.coolify.dev.yml`

1. Dans Coolify : **Projects → + Add → + Add New Resource → Public Repository**.
2. Repo : `https://github.com/abdekirat/intercom` (branche `main`).
3. **Build Pack** : `Docker Compose` · **Docker Compose Location** : `/docker-compose.coolify.dev.yml`.
4. Cochez **Raw Compose Deployment** puis cliquez sur **Deploy**.
5. Variables principales (valeurs par défaut déjà définies pour démarrer immédiatement) :

| Variable | Rôle | Défaut |
|---|---|---|
| `APP_DOMAIN` | IP publique du VPS | `141.94.246.150` |
| `WEB_PORT` | Port HTTP public (évite tout conflit port 80) | `8088` |
| `ADMIN_DEFAULT_EMAIL` | Email du Super Admin initial | `admin@intercom.local` |
| `ADMIN_DEFAULT_PASSWORD` | Mot de passe du Super Admin initial | `admin1234` |
| `SEED_DEMO` | `true` pour créer 2 boutiques d'exemple | `false` |
| `JWT_SECRET` | Clé secrète JWT (à changer en prod) | générée / par défaut |
| `ENCRYPTION_KEY` | Clé AES-256-GCM 64 hex chars (à sauvegarder !) | générée / par défaut |

Accès : `http://<APP_DOMAIN>:<WEB_PORT>` (ex. `http://141.94.246.150:8088`).

### Mode Production avec nom de domaine & HTTPS Let's Encrypt
Fichier : `docker-compose.coolify.yml`

1. Pointez un enregistrement DNS `A` (ex. `intercom.votre-domaine.fr`) vers l'IP du VPS.
2. Dans Coolify, sélectionnez `/docker-compose.coolify.yml` en **Raw Compose Deployment**.
3. Définissez obligatoirement `APP_DOMAIN`, `JWT_SECRET` (`openssl rand -hex 32`), `ENCRYPTION_KEY` (`openssl rand -hex 32`), `POSTGRES_PASSWORD`, `ADMIN_DEFAULT_EMAIL`, `ADMIN_DEFAULT_PASSWORD` et `SEED_DEMO=false`.
4. Traefik génère automatiquement le certificat HTTPS Let's Encrypt et débloque l'installation **PWA plein écran** sur tablettes.

---

## 2. Connecter vos backends Medusa v2

Dans Intercom → onglet **Projets → Connecter un Medusa v2** :

1. **URL du Backend Medusa v2** : URL racine de l'API Medusa (ex. `https://preprod-1.greenbeu.fr`, **sans `/dashboard`**).
2. **Authentification** :
   - **Compte Admin Medusa (Email + Mot de passe)** *(recommandé pour Medusa multi-franchises comme Greenbeu)* : Intercom s'authentifie via `POST /auth/user/emailpass`, stocke les identifiants chiffrés en AES-256-GCM et renouvelle automatiquement le JWT.
   - **Secret API Key (`sk_...`)** *(Medusa v2 standard)* : créée dans *Medusa Admin → Settings → Secret API Keys → Create* (ne pas utiliser une Publishable Key `pk_...`).
3. **Préprod SSL auto-signé** : cochez *« Accepter un certificat SSL auto-signé »* uniquement pour les serveurs de préprod sans certificat valide.
4. Cliquez sur **« Tester cette connexion Medusa »**, vérifiez le nombre de commandes détectées, puis **« Enregistrer & Connecter »**.

### Activer le temps réel instantané (Webhook Medusa v2)
En complément de la synchronisation automatique toutes les 90 secondes :
1. Copiez `packages/medusa-webhook-subscriber/intercom-webhook.ts` dans `src/subscribers/` de votre backend Medusa v2.
2. Dans Intercom → **Projets**, cliquez sur le bouton **Webhook** de la boutique.
3. Ajoutez `INTERCOM_WEBHOOK_URL` et `INTERCOM_WEBHOOK_SECRET` dans le `.env` du backend Medusa v2 puis redémarrez-le.

### Remontée automatique des expéditions vers Medusa v2
Lorsqu'un préparateur valide et imprime une commande dans Intercom :
- Si le backend Medusa a déjà créé un fulfillment ouvert (ex. auto-fulfillment sur `order.placed`), Intercom crée directement le **shipment** avec le numéro de suivi Colissimo et l'URL de suivi.
- Sinon, Intercom crée d'abord le **fulfillment** puis le **shipment** + tracking.

---

## 3. Affranchissement Colissimo (10×15 thermique)

Chaque boutique Medusa configurée dans Intercom possède sa propre configuration :
- **Mode Test (`MOCK`)** : génère localement un vrai PDF thermique **10×15 cm** (`288 × 432 pt`) avec numéro de suivi simulé (`6A...`), idéal pour tester votre Dymo 4XL sans aucun frais postal.
- **Colissimo Pro (`COLISSIMO_DIRECT`)** : appelle directement le Web Service La Poste SLS (`outputPrintingType: "PDF_10x15_300dpi"`) avec le n° de contrat, mot de passe, code produit (`DOM` sans signature / `DOS` avec signature) et adresse expéditeur propres à cette boutique.

---

## 4. Configurer l'imprimante Dymo LabelWriter 4XL

La Dymo LabelWriter 4XL étant USB uniquement (sans Wi-Fi ni Ethernet), un **pont d'impression** est installé sur la machine reliée en USB à la Dymo.

### Option A — PC Windows relié en USB (0 €/mois)
1. Installez le pilote officiel **DYMO** et vérifiez le format papier par défaut **1744907 (4 in × 6 in / 104 × 159 mm)** dans *Paramètres Windows → Imprimantes → DYMO LabelWriter 4XL → Préférences d'impression*.
2. Installez **Node.js 22 LTS**, **Git** et `pnpm` (`npm install -g pnpm@11.5.2`).
3. Dans Intercom → **Imprimantes** → cliquez sur **« Nouveau token Agent »** sur votre imprimante et copiez `pa_...`.
4. Dans PowerShell sur Windows :
   ```powershell
   git clone https://github.com/abdekirat/intercom.git
   cd intercom
   pnpm install
   pnpm --filter @intercom/shared build
   pnpm --filter @intercom/print-agent build

   # Vérifier le nom exact de la Dymo sur Windows :
   node apps\print-agent\dist\index.js --list-printers

   # Lancer le Print Agent :
   $env:PRINT_AGENT_HUB_URL="http://141.94.246.150:8088"
   $env:PRINT_AGENT_TOKEN="pa_VOTRE_TOKEN"
   $env:PRINT_AGENT_CUPS_PRINTER="DYMO LabelWriter 4XL"
   $env:PRINT_AGENT_DRY_RUN="false"
   node apps\print-agent\dist\index.js
   ```
5. Dans Intercom → **Imprimantes**, l'imprimante passe **En ligne (vert)** → cliquez sur **« Étiquette de test 10×15 »**.

### Option B — Raspberry Pi dédié + CUPS (0 €/mois, 24h/24)
```bash
git clone https://github.com/abdekirat/intercom.git /opt/intercom
cd /opt/intercom
npm install -g pnpm@11.5.2
pnpm install
pnpm --filter @intercom/shared build
pnpm --filter @intercom/print-agent build

sudo PRINT_AGENT_HUB_URL="https://intercom.votre-domaine.fr" \
     PRINT_AGENT_TOKEN="pa_VOTRE_TOKEN" \
     PRINT_AGENT_CUPS_PRINTER="DYMO_LabelWriter_4XL" \
     bash apps/print-agent/scripts/install-rpi.sh
```
Le script installe `cups` + `printer-driver-dymo`, détecte la Dymo USB, règle le format `w288h432` et configure le service `systemd` `intercom-print-agent.service`.

### Option C — PrintNode Cloud (~10 €/mois, zéro terminal)
1. Installez le client **PrintNode** sur le PC Windows/Mac relié à la Dymo.
2. Dans Intercom → **Imprimantes → Ajouter une imprimante → `PrintNode Cloud API`**, renseignez le **PrintNode Printer ID** et votre **clé API PrintNode**.

---

## 5. Utilisateurs, Rôles & Utilisation Préparateur

### Rôles par boutique (RBAC)
Depuis **Projets → Nouvel utilisateur** (avec PIN tablette 4–6 chiffres optionnel) puis **Rôles** sur chaque boutique :
- **Super Admin** : gestion complète de tous les projets, utilisateurs et imprimantes.
- **Admin Boutique** : configure son backend Medusa/Colissimo et les rôles de sa boutique.
- **Responsable Logistique** : prépare les commandes, synchronise manuellement et peut **forcer le déverrouillage** d'une commande verrouillée.
- **Préparateur** : accès strictement limité à ses boutiques autorisées, **aucun tarif affiché** (filtré côté serveur par DTO strict), checklist obligatoire à 100 % avant impression.

### Douchette code-barres Bluetooth
Appairez n'importe quelle douchette Bluetooth en mode clavier **HID** sur la tablette ou le PC : sur l'écran de préparation d'une commande, chaque scan de SKU ou code-barres EAN coche automatiquement l'article correspondant (+1 unité) avec confirmation sonore et visuelle.

---

## 6. Développement local (sans Docker)

```bash
cd intercom
pnpm install
pnpm dev:local
```
Démarre automatiquement PostgreSQL embarqué (`.pgdata/`), applique le schéma Prisma, lance le seed de démo, le Hub API (`http://localhost:4000`), la PWA (`http://localhost:5173`) et le Print Agent en mode `DRY_RUN=true` (étiquettes sauvegardées dans `./printed-labels/`).
