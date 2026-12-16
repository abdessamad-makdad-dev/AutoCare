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

### Lancement de l’application

Lancez ensuite les deux commandes dans des terminaux distincts :

```powershell
npm.cmd run dev:server
npm.cmd run dev:client
```

Ouvrez `http://127.0.0.1:5173`. Vite relaie les requêtes `/api` vers Express sur le port `3000`, configurable via `API_PORT`.

## Authentification

| Route | Rôle |
| --- | --- |
| `POST /api/auth/register` | Valide les données, enregistre le compte et ouvre une session. |
| `POST /api/auth/login` | Vérifie les identifiants et ouvre une nouvelle session. |
| `GET /api/auth/me` | Retourne l’utilisateur de la session active, sinon HTTP `401`. |
| `POST /api/auth/logout` | Révoque la session dans MongoDB et efface le cookie. |

Les formulaires sont accessibles sur `/inscription` et `/connexion`. La page `/tableau-de-bord` utilise la session vérifiée par l’API. Les sessions durent huit heures. Le cookie est `HttpOnly` et `SameSite=Lax`. Les requêtes POST utilisent JSON et l’en-tête `X-AutoCare-Request: 1`. Le client et l’API partagent la même origine. L’API refuse les requêtes POST provenant d’une origine différente de celles configurées. Les limites d’inscription et de connexion sont distinctes. Chacune autorise huit requêtes par IP et par période de 15 minutes pour le processus Express.

En production, définissez `NODE_ENV=production` et `APP_ORIGIN` avec l’origine HTTPS exacte de l’application. Le proxy HTTPS doit servir `client/dist` avec un repli vers `index.html` pour les routes React et transmettre `/api` à Express sur l’interface de boucle locale. Le proxy doit remplacer `X-Forwarded-Proto` par le protocole réel et `X-Forwarded-For` par l’adresse du client. Le cookie de production utilise l’attribut `Secure`.

## Gestion des véhicules

Le lien **Mes véhicules** du menu ouvre `/mes-vehicules`. Les formulaires sont accessibles sur `/mes-vehicules/ajouter` et `/mes-vehicules/:id/modifier`. La marque, le modèle, l’année et l’immatriculation sont requis. Le kilométrage, le type de véhicule, l’énergie, la transmission et la photo sont facultatifs. Les photos JPEG, PNG et WebP sont limitées à 1 Mo.

| Route | Rôle |
| --- | --- |
| `GET /api/vehicles` | Liste les véhicules du compte connecté. |
| `POST /api/vehicles` | Enregistre un véhicule pour le compte connecté. |
| `GET /api/vehicles/:id` | Retourne une fiche appartenant au compte connecté. |
| `PATCH /api/vehicles/:id` | Met à jour les champs transmis. La valeur `null` efface un champ facultatif. |
| `DELETE /api/vehicles/:id` | Supprime le véhicule et sa photo après confirmation dans l’interface. |
| `GET /api/vehicles/:id/photo` | Retourne la photo au propriétaire. |

Une session valide est requise. L’API renvoie `404` si le véhicule demandé ne figure pas dans le garage du compte. Les écritures exigent l’en-tête `X-AutoCare-Request: 1` et utilisent la même politique d’origine que l’authentification. Pour l’ajout ou la modification, le champ JSON `photo` accepte une URL `data:` en base64.

## Catalogue des services

Une fois MongoDB démarré, exécutez depuis la racine du projet :

```powershell
npm.cmd run seed:services
```

Le seed insère le lavage, la vidange et l’entretien avec des prix de démonstration en MAD. Il ajoute les services manquants par `slug` et conserve les fiches déjà présentes, y compris leur statut et leurs tarifs. Le catalogue se met à jour depuis la collection `services` de MongoDB. Les types et marques d’huile sont rangés dans le champ `oil` des formules de vidange.

Après connexion, ouvrez **Services** dans le menu pour accéder à `/services`. Les fiches sont accessibles sous `/services/:id`. La sélection d’une formule est conservée pendant la consultation de sa fiche.

| Route | Rôle |
| --- | --- |
| `GET /api/services` | Liste des services actifs. Le filtre `?category=` accepte `car-wash`, `oil-change` ou `maintenance`. |
| `GET /api/services/:id` | Détail d’un service actif avec ses formules. `id` accepte l’identifiant MongoDB ou le `slug`. |

Les deux routes utilisent la session existante. Un service indisponible renvoie `404`.

## Vérification

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/health
npm.cmd test --workspace server
npm.cmd run build
```

Les tests d’intégration utilisent `TEST_MONGODB_URI` si elle est définie, sinon `MONGODB_URI`. Ils créent et suppriment une base isolée dédiée aux tests. La compilation génère `client/dist/`. Pour la prévisualiser, laissez l’API tourner et lancez `npm.cmd run preview`.
