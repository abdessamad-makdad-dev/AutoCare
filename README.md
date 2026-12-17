# AutoCare

AutoCare utilise React et Vite dans `client/`, Express et Mongoose dans `server/`, et les workspaces npm à la racine.

## Démarrage local

Prérequis : Node.js 22.13 ou plus récent, npm et une instance MongoDB accessible.

Depuis la racine du projet, installez les dépendances et créez le fichier de configuration s’il manque.

```powershell
npm.cmd ci
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

Si `SESSION_SECRET` est vide, générez une valeur avec la commande suivante et renseignez-la dans `server/.env`. Gardez la même valeur entre deux redémarrages pour conserver les sessions existantes.

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

### MongoDB

Sur ce poste, l’instance locale écoute sur `127.0.0.1:27183`. Si elle est arrêtée, relancez-la avec son répertoire de données existant depuis la racine du projet.

```powershell
& .\.local\mongodb\mongod.exe --bind_ip 127.0.0.1 --port 27183 --dbpath .local/mongodb/data --logpath .local/mongodb/mongo.log --logappend
```

Le binaire et ses données sont locaux à ce poste. Sur une autre machine, démarrez une instance MongoDB installée localement ou utilisez Docker avec un volume nommé.

```powershell
docker run -d --name autocare-mongo --restart unless-stopped -p 127.0.0.1:27017:27017 -v autocare-mongo:/data/db mongo:8.0
```

Ajustez `MONGODB_URI` dans `server/.env` au port choisi. Pour Atlas, utilisez l’URI réelle fournie par Atlas avec un utilisateur de base autorisé et l’accès réseau configuré. Le compte MongoDB doit pouvoir créer les index sur les collections d’utilisateurs et de sessions. Les variables dans `server/.env` restent locales.

### MongoDB avec Docker

AutoCare utilise MongoDB dans un conteneur Docker.

Configuration locale actuelle :

- Conteneur : mongodb-server
- Port hôte : 27018
- Base de données : autocare
- Volume persistant : mongodb_data

Démarrer le conteneur existant :

```cmd
docker start mongodb-server
```

Vérifier son fonctionnement :

```cmd
docker ps
```

Configurer le fichier `server/.env` :

```env
MONGODB_URI=mongodb://127.0.0.1:27018/autocare
```

La base de données est conservée dans le volume
Docker `mongodb_data`.

Le fichier `.env`, les mots de passe et les
sauvegardes MongoDB ne doivent pas être publiés.

L'ancienne instance MongoDB locale sur le port
27183 n'est plus utilisée par la configuration
principale du projet.

### Lancement de l’application

Lancez ensuite les deux commandes dans des terminaux distincts :

```powershell
npm.cmd run dev:server
npm.cmd run dev:client
```

Ouvrez `http://127.0.0.1:5173`. Vite relaie les requêtes `/api` vers Express sur le port `3000`, configurable via `API_PORT`.

L’accueil public est accessible à `/`. **Commencer** et **Créer un compte** ouvrent `/inscription`. **Se connecter** ouvre `/connexion`. Une session active mène directement au tableau de bord de son rôle.

## Authentification

| Route                     | Rôle                                                           |
| ------------------------- | -------------------------------------------------------------- |
| `POST /api/auth/register` | Valide les données, enregistre le compte et ouvre une session. |
| `POST /api/auth/login`    | Vérifie les identifiants et ouvre une nouvelle session.        |
| `GET /api/auth/me`        | Retourne l’utilisateur de la session active, sinon HTTP `401`. |
| `POST /api/auth/logout`   | Révoque la session dans MongoDB et efface le cookie.           |

Les formulaires sont accessibles sur `/inscription` et `/connexion`. La page `/tableau-de-bord` utilise la session vérifiée par l’API. Les sessions durent huit heures. Le cookie est `HttpOnly` et `SameSite=Lax`. Les requêtes POST utilisent JSON et l’en-tête `X-AutoCare-Request: 1`. Le client et l’API partagent la même origine. L’API refuse les requêtes POST provenant d’une origine différente de celles configurées. Les limites d’inscription et de connexion sont distinctes. Chacune autorise huit requêtes par IP et par période de 15 minutes pour le processus Express.

En production, définissez `NODE_ENV=production` et `APP_ORIGIN` avec l’origine HTTPS exacte de l’application. Le proxy HTTPS doit servir `client/dist` avec un repli vers `index.html` pour les routes React et transmettre `/api` à Express sur l’interface de boucle locale. Le proxy doit remplacer `X-Forwarded-Proto` par le protocole réel et `X-Forwarded-For` par l’adresse du client. Le cookie de production utilise l’attribut `Secure`.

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

Le suivi est disponible dans **Mes réservations**. La fiche `/mes-reservations/:id` présente le récapitulatif, le statut actuel et les étapes horodatées. Le client propriétaire peut consulter la fiche. L’espace `/gestionnaire/reservations` est réservé aux comptes affectés à un centre actif et permet de faire avancer ses réservations.

Le cycle est `confirmed` → `vehicle_received` → `in_progress` → `quality_check` → `completed`. Une mise à jour enregistre le statut et son événement d’historique dans la même écriture MongoDB. Deux demandes concurrentes pour la même transition produisent un seul événement. Pour une réservation antérieure au suivi, l’heure de création sert d’heure de confirmation et l’événement est conservé dans le journal à la première transition.

| Route protégée du gestionnaire           | Rôle                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GET /api/manager/bookings`              | Liste les réservations du centre affecté au compte.                                                                    |
| `GET /api/manager/bookings/:id`          | Affiche une réservation du centre et son historique avec les acteurs.                                                  |
| `PATCH /api/manager/bookings/:id/status` | Accepte uniquement `{"status":"étape_suivante"}`. Renvoie `409` si la transition est invalide ou a déjà été effectuée. |

### Démonstration avec deux sessions

1. Initialisez le catalogue et les centres de démonstration, puis créez le gestionnaire dans le terminal local. Le script génère un mot de passe et l’affiche une seule fois. Utilisez une adresse inédite. Un compte existant conserve ses droits.

   ```powershell
   npm.cmd run seed:services
   npm.cmd run seed:centers
   npm.cmd run seed:manager -- casablanca-centre-demo responsable@example.test
   ```

2. Dans une première fenêtre, connectez-vous comme client, ajoutez un véhicule si nécessaire, puis réservez une prestation à **AutoCare Casablanca Centre**. Gardez la fiche de réservation ouverte.
3. Dans une fenêtre privée, connectez-vous avec les identifiants générés. Ouvrez la réservation dans **Réservations du centre** et passez à **Véhicule réceptionné**.
4. Actualisez la fiche côté client. La nouvelle étape apparaît dans la timeline avec sa date et son heure. L’espace gestionnaire affiche le nom de l’acteur. Son API expose aussi l’identifiant journalisé.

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

Le changement d’e-mail ou de mot de passe renouvelle la session courante et révoque les autres sessions. La nouvelle adresse devient immédiatement l’identifiant de connexion et reste non vérifiée. Les préférences contrôlent la distribution des prochaines notifications. Celles déjà reçues restent consultables.

Pour tester, ouvrez **Mon profil** depuis l’avatar, enregistrez un nouveau nom puis vérifiez sa mise à jour dans le menu et le tableau de bord. Ouvrez ensuite **Paramètres du compte** pour essayer les préférences ou le changement de mot de passe. Répétez le parcours avec un compte gestionnaire de démonstration pour consulter le centre affecté. Pour tester la cloche, suivez la démonstration de réservation dans la section précédente.

## Vérification

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/health
npm.cmd test --workspace server
npm.cmd run build
```

Les tests d’intégration utilisent `TEST_MONGODB_URI` si elle est définie, sinon `MONGODB_URI`. Ils créent et suppriment une base isolée dédiée aux tests. La compilation génère `client/dist/`. Pour la prévisualiser, laissez l’API tourner et lancez `npm.cmd run preview`.
