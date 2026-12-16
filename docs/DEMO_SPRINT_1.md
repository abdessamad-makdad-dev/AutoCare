# Démonstration du Sprint 1 — AutoCare

Prévoyez 4 minutes 20 pour créer un compte, retrouver un véhicule enregistré et comparer des prestations.

## Préparation avant la réunion

1. Démarrer MongoDB et vérifier la configuration locale en suivant le [README](../README.md#démarrage-local).
2. Depuis la racine, alimenter le catalogue. Le seed conserve les services déjà présents.

   ```powershell
   npm.cmd run seed:services
   ```

3. Dans deux terminaux, lancer le serveur et le client.

   ```powershell
   npm.cmd run dev:server
   npm.cmd run dev:client
   ```

4. Vérifier que `Invoke-RestMethod http://127.0.0.1:5173/api/health` indique `status = ok` et `database = connected`. Ouvrir [l’inscription](http://127.0.0.1:5173/inscription) dans une fenêtre privée. Préparer un e-mail de démonstration inédit, par exemple `demo-sprint1-01@example.test`, et un mot de passe de démonstration d’au moins 12 caractères.

## Déroulé

| Temps | À l’écran | À expliquer |
| --- | --- | --- |
| 0:00–0:30 | Ouvrir l’inscription. | « AutoCare propose un espace personnel, un garage et un catalogue de services. » |
| 0:30–1:20 | Créer le compte. Sur le tableau de bord, se déconnecter, puis se reconnecter avec le compte créé. | « L’inscription ouvre une session. La reconnexion retrouve le même compte. » |
| 1:20–2:20 | Ouvrir **Mes véhicules**, montrer le garage vide, puis choisir **Ajouter un véhicule**. Saisir Toyota, Corolla, 2022 et `DEMO-101`. Enregistrer. | « Le garage affiche les véhicules du compte connecté. » |
| 2:20–2:50 | Actualiser la page et montrer la Corolla. Ouvrir sa fiche de modification et revenir au garage. | « Le véhicule reste disponible après actualisation. Les informations enregistrées sont modifiables. » |
| 2:50–4:00 | Ouvrir **Services**, montrer les trois catégories, filtrer sur **Vidange** et ouvrir **Vidange moteur**. Sélectionner deux formules à tour de rôle. | « Le catalogue vient de MongoDB. Les formules indiquent les durées, les prestations incluses, les types et marques d’huile et les prix de démonstration en MAD. » |
| 4:00–4:20 | Montrer le récapitulatif de la formule sélectionnée. | « La sélection sert à comparer les formules. La réservation, le paiement et le suivi des prestations restent au backlog. » |

Si la répétition a déjà utilisé l’adresse prévue, changer son suffixe avant la présentation. Le compte créé pendant la démonstration commence avec un garage vide.
