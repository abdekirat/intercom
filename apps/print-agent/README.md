# Intercom Print Agent (Dymo LabelWriter 4XL)

Pont d'impression léger à installer sur un **PC Windows**, un **Mac**, ou un **Raspberry Pi / Linux** connecté en USB à la **Dymo LabelWriter 4XL**.

## Comment ça fonctionne ?
- La Dymo 4XL n'a pas de connexion Internet.
- Le PC (ou Raspberry Pi) exécute ce Print Agent qui ouvre une **connexion WebSocket sortante** (`ws://` / `wss://`) vers votre Hub Intercom (aucune ouverture de port sur la box).
- Dès qu'un préparateur clique sur **« Valider et imprimer l'étiquette »** sur sa tablette (Wi-Fi, 4G ou PC), le Hub pousse le PDF 10×15 Colissimo au Print Agent, qui déclenche immédiatement l'impression silencieuse :
  - **Windows** : impression silencieuse directe vers le spooler Windows (`pdf-to-printer` / SumatraPDF embarqué, zéro popup).
  - **Linux / macOS / Raspberry Pi** : impression silencieuse via CUPS (`lp -d DYMO_LabelWriter_4XL -o media=w288h432 -o fit-to-page`).

## Lancer sur Windows (Dymo 4XL branchée en USB)

1. Installez le pilote officiel **DYMO Connect / LabelWriter 4XL** sur Windows et vérifiez dans *Paramètres Windows → Imprimantes* le nom exact (ex. `DYMO LabelWriter 4XL`) et le format par défaut **1744907 4 in x 6 in** (104 × 159 mm).
2. Dans Intercom → onglet **Imprimantes** → **Ajouter une imprimante** → `Agent Maison`, créez votre poste (ex. `Dymo 4XL Windows`) et copiez le `PRINT_AGENT_TOKEN`.
3. Dans PowerShell sur le PC Windows (après `pnpm install && pnpm build`) :
   ```powershell
   .\apps\print-agent\scripts\start-windows.ps1 -HubUrl "http://localhost:4000" -Token "pa_VOTRE_TOKEN" -PrinterName "DYMO LabelWriter 4XL"
   ```
   *(Pour lister les noms exacts des imprimantes Windows : `node apps/print-agent/dist/index.js --list-printers`)*

## Déploiement sur Raspberry Pi + Dymo 4XL
Voir `scripts/install-rpi.sh` pour l'installation automatique de `cups`, `printer-driver-dymo` et du service `systemd`.
