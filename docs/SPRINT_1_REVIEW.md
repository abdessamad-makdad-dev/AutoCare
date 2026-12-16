# Sprint Review 1 — AutoCare

## Objectif du sprint

Livrer un premier parcours AutoCare dans lequel un client crée son compte, retrouve son garage personnel et consulte les services automobiles et leurs formules. Les comptes, les sessions, les véhicules et le catalogue utilisent MongoDB.

## Fonctionnalités réalisées

| Domaine | Incrément livré |
| --- | --- |
| Socle MERN | Client React avec Vite, API Express, persistance MongoDB avec Mongoose et contrôle de disponibilité `/api/health`. |
| Authentification | Inscription, connexion, déconnexion et tableau de bord protégé. La session est stockée dans MongoDB et se rétablit après actualisation tant qu’elle est valide. |
| Garage | Ajout, consultation, modification et suppression des véhicules. Photo facultative et accès limité au propriétaire. |
| Catalogue | Lavage, vidange et entretien avec filtre par catégorie. Les fiches présentent les formules, les durées, les prestations, les prix de démonstration en MAD et les références d’huile. Le seed est réexécutable. |

## Vérifications et résultats

| Vérification | Résultat |
| --- | --- |
| `npm.cmd test --workspace server` | **19 réussis sur 19**, avec MongoDB. Les tests couvrent notamment l’authentification, le cloisonnement du garage et le catalogue. |
| `npm.cmd run build` | Compilation React/Vite réussie. |
| Parcours Edge sur ordinateur et mobile | Inscription, déconnexion, reconnexion, tableau de bord, garage, ajout d’un véhicule, actualisation, catalogue et sélection d’une formule vérifiés en 1280 × 900 et 390 × 844. |
| Persistance et cloisonnement | Comptes et véhicules relus directement dans MongoDB. Le véhicule reste visible après actualisation chez son propriétaire. Le second compte ne peut pas ouvrir sa fiche. Les tests API couvrent aussi le refus de modification, de suppression et de lecture de la photo d’un autre compte. |
| Erreurs et chargement | Confirmation de mot de passe, identifiants incorrects, immatriculation invalide et accès sans session vérifiés. L’état de chargement et le bouton de reprise du catalogue ont été exercés avec une réponse `503` injectée dans le navigateur. La reprise a utilisé l’API réelle. Les adresses inconnues et les services inexistants ont un message dédié. |
| Cohérence visuelle | Palette AutoCare et chargement de Plus Jakarta Sans confirmés. Aucun défilement horizontal sur les écrans du parcours aux deux largeurs testées. |

Les essais navigateur ont utilisé une base MongoDB isolée. Les prix présentés dans le catalogue sont des prix de démonstration. La formule sélectionnée reste temporaire sur la fiche.

## Corrections de finalisation

- Une adresse inconnue affiche désormais **Page introuvable** avec un lien de retour adapté à la session. Elle redirigeait auparavant silencieusement.
- La colonne e-mail du tableau de bord dispose de plus de place sur ordinateur pour éviter la coupure constatée sur l’adresse de test.

## Fonctionnalités non réalisées et backlog restant

| Hors Sprint 1 | Reste à faire |
| --- | --- |
| Réservation | Définir le parcours et relier le véhicule et la formule à une réservation. |
| Paiement | Définir le parcours de paiement et ses états. |
| Suivi des prestations | Définir les statuts et leur consultation par le client. |

## État de l’incrément

Le parcours local est prêt pour la démonstration. Le scénario de [démonstration](DEMO_SPRINT_1.md) dure environ 4 minutes 20. La validation de l’incrément par les participants relève de la Sprint Review.
