---
title: Faire relire par un client
order: 8
---
# Faire relire par un client

*Demande une licence Agence : voir « Licence et offres ».*

Un client peut lire une publication ou un email avant qu'il ne parte, sans compte et sans voir le reste d'Operia. Vous lui envoyez un lien ; il accepte, ou demande une correction. **Sa réponse ne publie rien et ne valide rien** : vous gardez la décision.

## Envoyer des contenus

1. Dans *Valider et publier*, ouvrez un contenu en attente et cliquez sur *Envoyer au client*. Pour en envoyer plusieurs, passez par le bouton *Relecture client*, en haut de la page.
2. Indiquez le nom du client, le nom à afficher de votre côté et la durée du lien : 7, 14, 30 ou 90 jours.
3. Copiez le lien, ou le message déjà rédigé, et transmettez-le par votre messagerie habituelle : **Operia n'envoie rien**.

Seuls les publications et les emails en attente peuvent être envoyés. Les décisions internes, les actions des connecteurs et les évolutions du système restent chez vous.

## Ce que voit le client

Une page simple, dans la langue de travail du business, lisible sur téléphone. Elle montre le titre, le canal, le destinataire et le texte des contenus que vous avez choisis. Les remarques des agents, les vérifications et l'avis de l'orchestrateur n'y figurent pas.

Pour chaque contenu, il clique sur *Accepter* ou sur *Demander une correction*, avec un commentaire. Il peut changer d'avis tant que vous n'avez pas décidé.

## Suivre les réponses

Chaque contenu en attente indique où il en est : envoyé, ouvert, accepté ou à corriger. Tant que le client n'a pas répondu, le guide du tableau de bord ne vous propose plus de le valider ; dès qu'il répond, le contenu passe en premier.

- **Il accepte** : le texte exact qu'il a lu est conservé, avec la date. Si le texte change ensuite, Operia le signale et vous pouvez reprendre celui qu'il avait accepté.
- **Il demande une correction** : sa remarque est déjà recopiée dans la demande de correction à l'agent. La nouvelle version vous revient d'abord ; elle n'arrive chez le client que si vous cliquez sur *Envoyer au client*, et par le même lien.
- **Vous retouchez le texte vous-même** : enregistrez-le ; le client le retrouve à la même adresse et doit répondre à nouveau.

Valider avant sa réponse, ou malgré sa remarque, reste possible : Operia demande simplement confirmation.

## Donner une adresse aux liens

Sans réglage, un lien ne s'ouvre que sur l'ordinateur où Operia est installé. C'est utile pour voir la page ou pour saisir une réponse reçue par téléphone : elle est alors marquée « saisie sur cet ordinateur ».

Pour qu'un client ouvre le lien de chez lui, il faut une **adresse HTTPS publique qui n'ouvre que la page de relecture** :

1. Choisissez un nom, par exemple `relecture.monagence.fr`, qui mène à la machine où tourne Operia.
2. Sur cette machine, le serveur web ne transmet que cette page. Avec Caddy :

```
relecture.monagence.fr {
  handle /review {
    reverse_proxy 127.0.0.1:4747
  }
  handle {
    respond 404
  }
}
```

3. Enregistrez `https://relecture.monagence.fr` dans *Réglages › Équipe › Adresse pour les clients*. Il n'est pas nécessaire d'activer le mode équipe.

Cette adresse doit être différente de celle de l'équipe. Operia y refuse lui aussi tout ce qui n'est pas la page de relecture : ni l'interface, ni les données, ni les assistants n'y répondent. Si vous n'indiquez aucune adresse et que le mode équipe en a une, les liens utilisent celle de l'équipe : ils ne s'ouvrent alors que dans votre réseau.

Votre machine doit rester allumée tant que des liens sont en cours.

## Sécurité des liens

- Le lien tient lieu de clé : **toute personne qui l'a peut lire ces contenus et répondre**. Envoyez-le à une seule personne.
- *Retirer le lien* le ferme aussitôt. Les réponses déjà reçues sont conservées.
- Le code se trouve après le signe `#` : il n'est enregistré ni par les serveurs web, ni par les aperçus de lien des messageries.
- La base ne contient qu'une empreinte et une version chiffrée du code. Après une copie de la base vers une autre installation, les liens déjà envoyés restent ouverts, mais il faut en créer un nouveau pour le recopier.

Créer, copier et retirer un lien demande le rôle de responsable ; indiquer l'adresse, celui d'administrateur.
