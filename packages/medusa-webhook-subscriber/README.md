# Kit Webhook Medusa v2 → Intercom

Pour recevoir vos commandes **en temps réel** dans Intercom depuis une boutique Medusa v2 :

1. Dans l'interface Intercom (`Projets → Nouveau projet Medusa v2`), créez votre boutique et récupérez :
   - `INTERCOM_WEBHOOK_URL`
   - `INTERCOM_WEBHOOK_SECRET`
2. Copiez `intercom-webhook.ts` dans `src/subscribers/intercom-webhook.ts` de votre backend Medusa v2.
3. Ajoutez les deux variables d'environnement dans votre backend Medusa v2 et redémarrez-le.

> En complément du webhook temps réel, Intercom exécute automatiquement une synchronisation de secours toutes les 90 secondes via l'API Admin Medusa v2 pour garantir zéro commande perdue en cas de coupure réseau.
