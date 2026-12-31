---
title: Travailler en équipe
order: 7
---
# Travailler en équipe

*Demande une licence Agence : voir « Licence et offres ».*

Seul, vous n'avez besoin d'aucun compte : Operia s'ouvre sans mot de passe sur votre ordinateur. Le mode équipe s'active quand d'autres personnes doivent utiliser le même Operia : des collègues, ou un client qui suit son business. Pour lui faire seulement relire un contenu, un lien suffit : voir *Faire relire par un client*.

## Activer le mode équipe

1. Ouvrez *Réglages › Équipe* et créez votre compte de **propriétaire** : nom, email et mot de passe d'au moins 12 caractères.
2. Cliquez sur *Inviter une personne*, choisissez son rôle et les business qu'elle peut ouvrir.
3. Copiez le lien affiché et transmettez-le vous-même : **Operia n'envoie aucun email**. Il sert une seule fois et expire après 7 jours. La personne y choisit son mot de passe, que personne d'autre ne connaît.

Dès l'activation, tous les navigateurs déjà ouverts sont déconnectés, sauf le vôtre.

## Les quatre rôles

Chaque rôle comprend les droits du précédent.

| Rôle | Ce qu'il peut faire |
|---|---|
| **Lecteur** | Consulter ses business. Convient à un client qui suit l'avancement. |
| **Contributeur** | Parler à l'orchestrateur, lancer des missions et des routines, corriger les contenus, tenir la mémoire, les tâches et les prospects à jour. |
| **Responsable** | Valider et publier, fixer le budget, régler les agents, les règles et les routines de ses business. |
| **Administrateur** | Tout : créer un business, clés API, connecteurs, base de données, mises à jour et équipe. |

Les trois premiers rôles ne voient que les business que vous leur confiez : les autres n'apparaissent nulle part, ni dans la recherche, ni dans le journal. Un administrateur les voit tous. Les clés, les commandes des connecteurs et les dossiers de l'ordinateur ne sont montrés qu'aux administrateurs.

Une routine commune à tous les business n'est visible que des personnes qui ont accès à tous.

**À savoir.** À l'intérieur d'un business, tout est partagé : les conversations avec l'orchestrateur, les missions et les contenus sont lus par toutes les personnes qui y ont accès.

## Savoir qui a fait quoi

*Valider et publier* indique qui a validé, refusé ou demandé une correction. Le *Centre d'activité* et le *Journal d'activités* donnent le nom de la personne pour chaque action. *Réglages › Équipe* garde les changements de l'équipe elle-même : invitations, rôles et départs. Le nom d'une personne retirée reste dans l'historique.

## Ouvrir Operia depuis un autre poste

Par défaut, Operia ne répond que sur l'ordinateur où il est installé. Pour une équipe, installez-le sur un poste ou un serveur qui reste allumé, puis donnez-lui une **adresse HTTPS** dans le réseau de l'entreprise ou son VPN.

1. Choisissez un nom interne, par exemple `operia.monagence.lan`, qui pointe vers cette machine dans le DNS de l'entreprise.
2. Sur **cette même machine**, installez un serveur web qui reçoit les visites en HTTPS et les transmet à Operia. Avec Caddy, ce fichier suffit :

```
operia.monagence.lan {
  tls internal
  reverse_proxy 127.0.0.1:4747
}
```

3. Enregistrez `https://operia.monagence.lan` dans *Réglages › Équipe › Adresse pour l'équipe*.
4. Créez les liens d'invitation **après** cette étape : ils contiennent l'adresse.

Avec `tls internal`, Caddy fabrique son propre certificat : installez son autorité sur chaque poste, ou utilisez un certificat de l'entreprise. Avec un autre serveur web, transmettez le nom d'origine (`Host`) et désactivez la mise en tampon, sinon l'interface ne se met plus à jour en direct.

Operia refuse toute adresse que vous n'avez pas enregistrée, toute connexion sans HTTPS depuis un autre poste, et tout accès à distance tant que le mode équipe est désactivé. Préférez le réseau de l'entreprise ou son VPN. Si Operia doit être joignable depuis internet, exigez d'abord la double authentification de toute l'équipe et installez les mises à jour sans attendre. Pour vos clients, utilisez l'adresse de relecture, qui n'ouvre qu'une page.

## Double authentification

En plus du mot de passe, la personne saisit un code à 6 chiffres affiché par une application de son téléphone : Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden… Un mot de passe volé ne suffit plus pour entrer. Operia calcule ces codes sur place : aucun service extérieur, aucun SMS.

1. Ouvrez *Réglages › Mon compte › Double authentification* et cliquez sur *Activer*.
2. Scannez le QR code avec l'application, puis saisissez le code affiché.
3. Gardez les **10 codes de secours** ailleurs que sur ce téléphone. Ils ne sont montrés qu'une fois ; chacun sert une seule fois à la place du téléphone.

**L'exiger de tous.** Un administrateur qui utilise déjà la double authentification peut la rendre obligatoire dans *Réglages › Équipe*. Les personnes qui ne l'ont pas sont déconnectées aussitôt et la règlent à leur prochaine connexion ; leur assistant externe s'arrête jusque-là.

**Nouveau téléphone.** *Changer de téléphone*, dans *Mon compte*, demande le mot de passe et un code, de l'application ou de secours.

**Téléphone et codes perdus.** Un administrateur ouvre la fiche de la personne et clique sur *Réinitialiser la double authentification*, après avoir vérifié de vive voix que la demande vient bien d'elle. Un lien pour changer de mot de passe ne suffit pas : le code reste demandé.

## Mots de passe et départs

- **Mot de passe oublié** : un administrateur ouvre la fiche de la personne et crée un *lien pour changer de mot de passe*.
- **Le propriétaire a oublié le sien, ou perdu son téléphone** : sur l'ordinateur où Operia est installé, `operia open` le connecte sans mot de passe ni code. Pendant les 15 minutes qui suivent, *Mon compte* lui permet de choisir un nouveau mot de passe ou un nouveau téléphone sans redonner les anciens.
- **Trop d'essais** : après 5 erreurs, il faut attendre 30 secondes, puis de plus en plus longtemps, jusqu'à 15 minutes. Les codes sont comptés à part, avec la même règle.
- **Départ** : *Retirer de l'équipe* déconnecte la personne aussitôt et coupe l'assistant qu'elle avait branché.
- **Changement de rôle ou de business** : il s'applique immédiatement, sans se reconnecter.

## Les assistants externes

Chaque personne a son propre jeton dans *Réglages › Mon compte*. L'assistant branché avec ce jeton n'accède qu'à ses business, avec les droits de son rôle. Il ne peut jamais valider, et ce qu'il prépare est noté au nom de la personne.

## Revenir au mode solo

Le propriétaire peut désactiver le mode équipe depuis l'ordinateur où Operia est installé. Les comptes et l'accès à distance sont supprimés ; vos données et les noms dans l'historique sont conservés.
