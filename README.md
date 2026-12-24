# AutoCare

AutoCare est une application de réservation et de suivi de prestations automobiles utilisée en local. Le client gère son garage et ses rendez-vous. Le gestionnaire suit les réservations de son centre jusqu’à la restitution et prépare le bon. L’administrateur gère les centres, leurs gestionnaires et la consultation des bons.

| Dossier | Architecture |
| --- | --- |
| `client/` | React, React Router et Vite |
| `server/` | Node.js, Express, sessions côté serveur, MongoDB et Mongoose |
| `shared/` | Formats et règles communs au client et au serveur |
| `docs/` | Documentation historique du Sprint 1 |

Les applications sont des workspaces npm. Le navigateur et l’API partagent une origine grâce au proxy `/api`.

## Démarrage local

Installez Node.js 22.13 ou plus récent, npm et MongoDB. Sur Windows avec Docker Desktop, le projet prévoit MongoDB 8 sur le port local `27018`.

Depuis la racine du projet :

```powershell
npm.cmd ci
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

Si `SESSION_SECRET` est vide, générez une valeur locale et reportez-la dans `server/.env`. Conservez-la entre deux démarrages pour que les sessions restent valides.

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

### MongoDB

Démarrez le conteneur existant.

```powershell
docker start mongodb-server
docker ps
```

Sur une installation dépourvue de ce conteneur, créez-le avec un volume persistant.

```powershell
docker run -d --name mongodb-server --restart unless-stopped -p 127.0.0.1:27018:27017 -v mongodb_data:/data/db mongo:8.0
```

Vérifiez les paramètres de `server/.env`. Pour une autre instance MongoDB, adaptez l’URI. Le compte MongoDB doit pouvoir créer les index de l’application.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27018/autocare
API_PORT=3000
```

Gardez le fichier `server/.env`, les identifiants et les sauvegardes MongoDB en dehors de Git.

### API, interface et premier administrateur

Initialisez les données de démonstration et le premier administrateur depuis un terminal interactif.

```powershell
npm.cmd run seed:services
npm.cmd run seed:centers
npm.cmd run bootstrap:admin
```

La commande d’initialisation demande une adresse inédite et une confirmation du mot de passe avec écho masqué. Elle refuse une seconde initialisation.

Créez ensuite deux terminaux.

```powershell
npm.cmd run dev:server
```

```powershell
npm.cmd run dev:client
```

Ouvrez `http://127.0.0.1:5173`. Vite relaie les requêtes `/api` vers Express sur le port `3000`, configurable via `API_PORT`.

| Rôle | Point d’entrée | Parcours |
| --- | --- | --- |
| Client | `/inscription`, puis `/tableau-de-bord` | Profil, garage, réservations, notifications, suivi et signature de son bon |
| Gestionnaire | `/connexion`, puis `/gestionnaire` | Réservations du centre affecté, suivi, restitution, préparation et signature du bon |
| Administrateur | `/connexion`, puis `/administration` | Centres, gestionnaires, identité documentaire, consultation des bons et journal des accès |

L’inscription publique crée un compte client. Créez les gestionnaires depuis **Administration → Gestionnaires** et transmettez le lien d’activation par un canal privé. Il expire après 24 heures et sert une seule fois. Une réaffectation ou une désactivation révoque les sessions précédentes du gestionnaire. Un centre désactivé est retiré des nouvelles réservations. Son historique reste consultable selon les droits existants.

## Authentification

| Route                     | Rôle                                                           |
| ------------------------- | -------------------------------------------------------------- |
| `POST /api/auth/register` | Valide les données, enregistre le compte et ouvre une session. |
| `POST /api/auth/login`    | Vérifie les identifiants et ouvre une nouvelle session.        |
| `GET /api/auth/me`        | Retourne l’utilisateur de la session active, sinon HTTP `401`. |
| `POST /api/auth/logout`   | Révoque la session dans MongoDB et efface le cookie.           |

Les formulaires sont accessibles sur `/inscription` et `/connexion`. La page `/tableau-de-bord` utilise la session vérifiée par l’API. Les sessions durent huit heures. Le cookie est `HttpOnly` et `SameSite=Lax`. Les requêtes POST utilisent JSON et l’en-tête `X-AutoCare-Request: 1`. Le client et l’API partagent la même origine. L’API refuse les requêtes POST provenant d’une origine différente de celles configurées. Les limites d’inscription et de connexion sont distinctes. Chacune autorise huit requêtes par IP et par période de 15 minutes pour le processus Express.

Le cookie de production utilise l’attribut `Secure`. Les paramètres du serveur HTTP et du proxy sont décrits dans [QR Code et futur hébergement](#qr-code-et-futur-hébergement).

## Gestion des véhicules

Le lien **Mes véhicules** du menu ouvre `/mes-vehicules`. Les formulaires sont accessibles sur `/mes-vehicules/ajouter` et `/mes-vehicules/:id/modifier`. La marque, le modèle, l’année et l’immatriculation sont requis. Le kilométrage, le type de véhicule, l’énergie, la transmission et la photo sont facultatifs. Les photos JPEG, PNG et WebP sont limitées à 1 Mo.

| Route                         | Rôle                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/vehicles`           | Liste les véhicules du compte connecté.                                      |
| `POST /api/vehicles`          | Enregistre un véhicule pour le compte connecté.                              |
| `GET /api/vehicles/:id`       | Retourne une fiche appartenant au compte connecté.                           |
| `PATCH /api/vehicles/:id`     | Met à jour les champs transmis. La valeur `null` efface un champ facultatif. |
| `DELETE /api/vehicles/:id`    | Supprime le véhicule et sa photo après confirmation dans l’interface.        |
| `GET /api/vehicles/:id/photo` | Retourne la photo au propriétaire.                                           |

Une session valide est requise. L’API renvoie `404` si le véhicule demandé ne figure pas dans le garage du compte. Les écritures exigent l’en-tête `X-AutoCare-Request: 1` et utilisent la même politique d’origine que l’authentification. Pour l’ajout ou la modification, le champ JSON `photo` accepte une URL `data:` en base64.

## Catalogue des services

Une fois MongoDB démarré, exécutez depuis la racine du projet :

```powershell
npm.cmd run seed:services
```

Le seed insère le lavage, la vidange et l’entretien avec des prix de démonstration en MAD. Il ajoute les services manquants par `slug` et conserve les fiches déjà présentes, y compris leur statut et leurs tarifs. Le catalogue se met à jour depuis la collection `services` de MongoDB. Les types et marques d’huile sont rangés dans le champ `oil` des formules de vidange.

Après connexion, ouvrez **Services** dans le menu pour accéder à `/services`. Les fiches sont accessibles sous `/services/:id`. La sélection d’une formule est conservée pendant la consultation de sa fiche.

| Route                   | Rôle                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /api/services`     | Liste des services actifs. Le filtre `?category=` accepte `car-wash`, `oil-change` ou `maintenance`. |
| `GET /api/services/:id` | Détail d’un service actif avec ses formules. `id` accepte l’identifiant MongoDB ou le `slug`.        |

Les deux routes utilisent la session existante. Un service indisponible renvoie `404`.

## Réservation des prestations

Une fois MongoDB démarré, lancez les deux seeds depuis la racine pour alimenter le catalogue et les centres de démonstration.

```powershell
npm.cmd run seed:services
npm.cmd run seed:centers
```

Après connexion, ouvrez une fiche du catalogue et sélectionnez une formule, ou démarrez depuis **Réserver pour ce véhicule** dans le garage. Choisissez le véhicule et le centre, sélectionnez un créneau, puis vérifiez le récapitulatif avant de confirmer. **Mes réservations** donne accès aux confirmations enregistrées. Le règlement se fait sur place. Les centres et tarifs fournis par les seeds sont des données de démonstration.

| Route protégée                                                                      | Rôle                                                                                                                                     |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/service-centers?serviceId=…&packageId=…`                                  | Liste les centres actifs proposant la catégorie du service.                                                                              |
| `GET /api/service-centers/:id/availability?serviceId=…&packageId=…&date=AAAA-MM-JJ` | Calcule les disponibilités pour la durée de la formule.                                                                                  |
| `POST /api/bookings`                                                                | Enregistre une réservation du compte connecté. Le corps contient `vehicleId`, `serviceId`, `packageId`, `centerId` et `startsAt` en UTC. |
| `GET /api/bookings`                                                                 | Liste les réservations du compte connecté.                                                                                               |
| `GET /api/bookings/:id`                                                             | Affiche la réservation si elle appartient au compte connecté.                                                                            |

Les horaires sont interprétés dans le fuseau `Africa/Casablanca`. Le calendrier présente les créneaux jusqu’à 30 jours après la date locale. Les horaires hebdomadaires et la capacité par centre sont stockés dans MongoDB. Les centres de démonstration ouvrent du lundi au samedi. La confirmation écrit la réservation et l’occupation des blocs de 15 minutes dans le même document. Des index uniques empêchent le chevauchement sur un même poste ou sur un même véhicule, y compris pour des demandes simultanées. Le prix et le statut proviennent du serveur. Un `requestId` facultatif permet de rejouer la même demande après une réponse interrompue. `expectedPriceMad`, facultatif, sert uniquement à signaler un tarif devenu obsolète avant confirmation.

Cette version couvre la création et la consultation. Les jours fériés, l’annulation et le report de rendez-vous restent hors périmètre.

## Suivi des prestations

Le client consulte le récapitulatif et les étapes horodatées dans **Mes réservations**. Le gestionnaire n’accède qu’aux réservations de son centre. Un centre désactivé reste en lecture seule.

Le cycle est `confirmed` → `vehicle_received` → `in_progress` → `quality_check` → `completed` → `ready_for_pickup` → `vehicle_returned`. Le suivi peut commencer le jour du rendez-vous dans le fuseau `Africa/Casablanca`, y compris avant l’heure prévue le même jour. Le report de rendez-vous n’est pas géré. Les dates déjà enregistrées sont conservées.

Le statut et son événement d’historique sont écrits ensemble. Le passage à **Véhicule prêt à récupérer** produit un avis privé pour le client, même si les avis ordinaires de suivi sont désactivés. La remise effective se confirme dans une modale. Une répétition de l’une de ces deux actions renvoie le résultat déjà enregistré tant que la réservation est à l’étape demandée.

| Route gestionnaire | Rôle |
| --- | --- |
| `GET /api/manager/bookings` | Liste les réservations du centre affecté. |
| `GET /api/manager/bookings/:id` | Affiche la réservation et l’historique de ses acteurs. |
| `PATCH /api/manager/bookings/:id/status` | Reçoit uniquement `{"status":"étape_suivante"}`. Renvoie `409` pour une transition interdite ou prématurée. |

Pour la démonstration, utilisez des profils de navigateur distincts pour l’administrateur, le gestionnaire et le client. Réservez un créneau **du jour** avec une disponibilité restante. Le gestionnaire pourra alors avancer jusqu’à la restitution.

Pour les seules données de développement, `npm.cmd run seed:manager -- casablanca-centre-demo responsable@example.test` reste disponible. Il demande le mot de passe avec écho masqué dans un terminal interactif.

## Tableaux de bord et notifications

Le tableau de bord client est accessible à `/tableau-de-bord`. Le compte gestionnaire accède à `/gestionnaire` et ne voit que les données de son centre. Les récapitulatifs viennent de MongoDB via `GET /api/dashboard`. Les rendez-vous du jour sont calculés selon l’heure du Maroc.

| Route protégée                        | Rôle                                                               |
| ------------------------------------- | ------------------------------------------------------------------ |
| `GET /api/notifications`              | Affiche les 30 notifications les plus récentes et le total non lu. |
| `GET /api/notifications/unread-count` | Retourne le nombre exact de notifications non lues du compte.      |
| `PATCH /api/notifications/:id/read`   | Marque une notification du compte comme lue.                       |
| `PATCH /api/notifications/read-all`   | Marque toutes les notifications du compte comme lues.              |

Pour faire la démonstration, créez une réservation dans un centre de démonstration avec un compte gestionnaire déjà affecté. Sur chaque tableau de bord, ouvrez **Notifications** pour voir la confirmation côté client et la nouvelle réservation côté centre. Passez ensuite la réservation à l’étape **Véhicule réceptionné** dans l’espace gestionnaire. Le client reçoit une nouvelle notification et peut ouvrir la fiche ou la marquer comme lue. Le centre peut utiliser **Tout marquer comme lu** pour vider son compteur.

Chaque événement est inscrit dans la réservation au moment de sa validation. Une notification déjà distribuée conserve sa date de lecture si l’événement est rejoué. Si la distribution échoue, le serveur reprend la file au démarrage puis toutes les 15 secondes. Le compteur et la liste ouverte s’actualisent toutes les 30 secondes lorsque l’onglet est visible et lors du retour sur celui-ci. Les notifications couvrent les nouveaux événements. Elles sont visibles dans AutoCare.

## Header et gestion du compte

La cloche du header ouvre les notifications depuis les pages de l’espace connecté. Le menu de l’avatar ouvre **Mon profil**, **Paramètres du compte** ou la déconnexion. Sur mobile et tablette, le bouton de navigation donne accès aux liens du rôle connecté. Les menus se ferment avec Échap ou par un clic à l’extérieur.

| Route protégée                   | Rôle                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /api/account`               | Retourne les informations du compte, les préférences et, pour un gestionnaire, son centre en lecture seule. |
| `PATCH /api/account/profile`     | Modifie le nom ou l’e-mail. Le changement d’e-mail exige `currentPassword`.                                 |
| `PATCH /api/account/password`    | Change le mot de passe avec `currentPassword` et `newPassword`.                                             |
| `PATCH /api/account/preferences` | Enregistre les préférences de notifications `booking` et, pour un client, `tracking`.                       |

Le changement d’e-mail ou de mot de passe renouvelle la session courante et révoque les autres sessions. La nouvelle adresse devient immédiatement l’identifiant de connexion et reste non vérifiée. Les préférences contrôlent les avis ordinaires à venir. L’avis de récupération reste actif. Les avis déjà reçus restent consultables.

Pour tester, ouvrez **Mon profil** depuis l’avatar, enregistrez un nouveau nom puis vérifiez sa mise à jour dans le menu et le tableau de bord. Ouvrez ensuite **Paramètres du compte** pour essayer les préférences ou le changement de mot de passe. Répétez le parcours avec un compte gestionnaire de démonstration pour consulter le centre affecté. Pour tester la cloche, suivez la démonstration de réservation dans la section précédente.

## Bons, signatures et vérification

Après restitution, le gestionnaire ouvre le détail de la réservation et prépare le bon. Le contenu et la révision de l’identité du centre sont figés dès cette étape. Le gestionnaire et le client consultent la même version, tracent chacun leur signature et confirment leur accord. Les dates, comptes et empreintes de contenu sont conservés. La seconde signature archive les octets du PDF final. Une évolution du logo, du cachet ou de la configuration QR ne modifie pas les PDF finalisés.

- **Client et gestionnaire** · Le détail de la réservation permet de consulter, signer pour son rôle et télécharger le bon autorisé.
- **Administration → Centres → Identité** · Renseignez les coordonnées, l’identifiant professionnel vérifié, le logo ou le cachet autorisé. Les fichiers PNG et JPEG sont limités à 256 Ko et un million de pixels. Les images sont stockées en privé et les révisions sont journalisées.
- **Administration → Documents** · Filtrez par centre, référence, date ou état. Ouvrez le détail, consultez les validations et téléchargez le PDF. La liste, la consultation et le téléchargement sont journalisés.
- **Démonstration** · Un centre de démonstration affiche **DOCUMENT DE DÉMONSTRATION** sur le bon et n’autorise pas le cachet. Un prix indicatif de démonstration est signalé séparément.
- **Vérification** · Le QR ouvre une page contenant la référence, l’émetteur, la date, l’état et l’intégrité du bon. Le contrôle anonyme n’expose ni client, ni immatriculation, ni signatures et ne fournit aucun téléchargement. La comparaison d’un PDF se fait dans le navigateur sans envoi de fichier.

Les bons documentent une prestation et une remise. Les signatures dessinées et l’empreinte SHA-256 servent à la traçabilité technique. Une facture fiscale, une preuve de paiement ou une signature qualifiée relève d’un autre dispositif. Les images sont privées au niveau applicatif. Un déploiement réel devra aussi sécuriser MongoDB, ses sauvegardes et les comptes d’exploitation.

### QR Code et futur hébergement

En développement, sans `APP_ORIGIN`, les nouveaux QR pointent vers `http://127.0.0.1:5173`. Sur un téléphone externe, cette adresse désigne le téléphone lui-même. Pour la démonstration locale, ouvrez le lien sur le poste qui héberge l’application.

Pour un futur hébergement, configurez **`APP_ORIGIN`** côté serveur comme l’origine HTTPS publique de l’interface, sans chemin ni barre finale, par exemple `https://autocare.example.org`. Cet exemple est une valeur de configuration illustrative. Sous `NODE_ENV=production`, l’API exige un nom de domaine et refuse notamment les adresses IP, les noms locaux et HTTP. Cette origine sert à la liste d’origines autorisées et aux nouveaux QR. Les en-têtes reçus de la requête ne choisissent pas l’origine du QR.

Servez le build et `/api` sous cette même origine et configurez le retour vers `index.html` pour `/verification/:token`. Conservez Express derrière le proxy local de confiance et faites remplacer par le proxy les en-têtes `X-Forwarded-For`, `X-Forwarded-Host` et `X-Forwarded-Proto` reçus du client. Configurez le serveur statique pour transmettre `Content-Security-Policy: frame-ancestors 'none'` et `X-Frame-Options: DENY`, comme Vite en développement et prévisualisation. Le build seul ne configure pas le serveur HTTP.

Un bon émis conserve son lien de vérification. Les anciens PDF locaux restent donc inchangés et leur QR garde la limitation de l’adresse locale. Les QR des bons émis après un futur hébergement utiliseront l’origine publique configurée. AutoCare fonctionne actuellement en local.

## Vérification

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/health
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27018/'
npm.cmd test --workspace server
npm.cmd run build
```

Les suites créent et nettoient des bases MongoDB isolées à noms générés. Les données de la base `autocare` ne servent pas de données de test. Le build génère `client/dist/`. `npm.cmd run preview` permet de le prévisualiser localement avec l’API démarrée.
