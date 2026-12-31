---
title: Licence et offres
order: 9
---
# Licence et offres

Operia est gratuit pour une personne qui gère un seul business, le sien, avec tous ses agents. Pour gérer des clients ou plusieurs business, travailler à plusieurs, ou utiliser les fonctions listées ci-dessous, il faut une **clé de licence**.

## Ce que contient chaque offre

| | Sans clé | Pro | Agence |
|---|---|---|---|
| Business | 1 | 5 | 25 |
| Comptes, propriétaire compris | 1 | 1 | 5 |
| Fonctions Pro | Non | Oui | Oui |
| Fonctions Agence | Non | Non | Oui |

Votre licence indique vos nombres exacts : ils peuvent être différents. Une démonstration ne compte pas comme un business.

## Fonctions qui demandent une clé de licence

| Fonction | À partir de | Sans clé, vous pouvez toujours |
|---|---|---|
| Résultats relevés par vos connecteurs | Pro | Saisir vos résultats à la main |
| Budget d'IA par client | Pro | Suivre la dépense, garder ou retirer un plafond déjà fixé |
| Rapports en PDF | Pro | Créer, consulter et imprimer vos rapports |
| Routines communes à plusieurs business | Pro | Créer des routines pour un seul business |
| Comptes et rôles pour votre équipe | Agence | Travailler seul, sans compte |
| Relecture par vos clients avec un lien | Agence | Laisser ouverts les liens déjà envoyés |
| Rapports à votre marque | Agence | Créer des rapports sans logo ni couleur |

Toutes les autres fonctions sont comprises dans la version gratuite.

## Ce qui n'est jamais limité

- **La simulation.** Tant qu'aucun vrai modèle d'IA n'est connecté, tout est ouvert : essayez plusieurs business, l'équipe et la relecture avant de choisir une offre.
- **Vos données.** Avec ou sans licence, elles restent sur votre machine. Vous pouvez toujours les lire, les modifier et les copier.

## Installer une licence

1. Ouvrez *Réglages › Licence*.
2. Collez le contenu du fichier `.lic` reçu par email, ou choisissez ce fichier.
3. Cliquez sur *Installer*. Les fonctions s'ouvrent aussitôt, sans redémarrage.

Operia vérifie la licence sur votre machine, hors ligne. Elle est rangée dans `data/license.json`, dans votre espace de travail.

Sur un serveur, vous pouvez aussi la donner dans la variable d'environnement `OPERIA_LICENSE`. Elle passe alors avant celle de l'écran, qui ne permet plus de la changer.

## Quand la licence ne couvre pas tout

- **Trop de business** : ceux qui dépassent restent consultables et modifiables à la main, mais leurs agents ne travaillent plus. *Réglages › Licence* permet de choisir les business couverts ; sinon, ce sont les plus anciens.
- **Trop de comptes** : le propriétaire, puis les comptes les plus anciens, gardent leurs droits. Les autres passent en lecture seule.
- **Une mission était en cours** : elle se met en pause, garde ce qui est fait et reprend quand la licence couvre à nouveau le business.

## Échéance et renouvellement

Operia vous prévient 30 jours avant l'échéance. Après cette date, tout continue de fonctionner pendant 30 jours, le temps d'installer le renouvellement. Ensuite, la version gratuite s'applique ; rien n'est effacé.

Vous pouvez installer le renouvellement en avance : Operia garde les deux licences et passe de l'une à l'autre à la bonne date.

Pour obtenir une licence : licensing@surgeup.org.
