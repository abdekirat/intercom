# Intercom Print Agent (Dymo 4XL & Primera LX610e)

Pont d'impression léger à installer sur un **PC Windows**, un **Mac**, ou un **Raspberry Pi / Linux** connecté en USB à vos imprimantes (**Dymo LabelWriter 4XL** et **Primera LX610e**).

## Comment ça fonctionne ?
- Le PC (ou Raspberry Pi) exécute ce Print Agent qui ouvre une **connexion WebSocket sortante** (`ws://` / `wss://`) vers votre Hub Intercom (aucune ouverture de port sur la box).
- Dès qu'un opérateur imprime depuis une tablette (Wi-Fi, 4G ou PC), le Hub pousse le PDF au Print Agent selon le mode configuré sur l'imprimante :
  - **Dymo 4XL (`FIT`, 10×15 Colissimo)** : impression silencieuse via SumatraPDF embarqué (`-print-settings fit`) sur Windows ou CUPS (`lp -o media=w288h432 -o fit-to-page`) sur Linux/macOS.
  - **Primera LX610e Prédécoupé (`NOSCALE`, 1:1 mm)** : impression silencieuse à l'échelle exacte 1:1 (`-print-settings noscale`) sans redimensionnement ni logiciel Primera.
  - **Primera LX610e Continu (`AGENT_HOTFOLDER`, découpe `CutContour`)** : dépôt atomique (`.tmp → .pdf`) de chaque copie dans le dossier surveillé par **PTCreate Pro**.

## Utilisation rapide sur Windows (`.exe` autonome sans Node.js)

1. Téléchargez le binaire Windows depuis **Imprimantes → Agent Windows (.exe)** dans Intercom (ou via les GitHub Releases `print-agent-latest`).
2. Double-cliquez sur `intercom-print-agent-win-x64.exe` et suivez l'assistant interactif (URL du Hub, Token `pa_...`, choix de l'imprimante détectée).
3. La configuration est mémorisée dans `intercom-agent.json` à côté de l'exécutable (relancez avec `--configure` pour modifier ou `--list-printers` pour lister les imprimantes Windows).

> **Plusieurs imprimantes sur le même PC Windows (ex. Dymo 4XL + Primera LX610e)** : placez simplement une copie de `intercom-print-agent-win-x64.exe` dans deux dossiers distincts (`C:\Intercom-Dymo\` et `C:\Intercom-Primera\`), chacun lié à son propre token `pa_...`.

## Lancer depuis les sources (PowerShell)

```powershell
.\apps\print-agent\scripts\start-windows.ps1 -HubUrl "http://141.94.246.150:8088" -Token "pa_VOTRE_TOKEN" -PrinterName "Primera LX610e"
```

## Déploiement sur Raspberry Pi + CUPS
Voir `scripts/install-rpi.sh` pour l'installation automatique de `cups`, `printer-driver-dymo` et du service `systemd`.
