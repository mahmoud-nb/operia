---
title: Gouvernance et validations
order: 2
---
# Gouvernance et validations

Un outil qui agit sur un vrai business doit vous laisser la maîtrise. Operia distingue trois niveaux.

| Niveau | Ce que l'agent peut faire |
|---|---|
| **Lecture** | Consulter la mémoire, lire des pages web, interroger un connecteur en lecture. |
| **Préparation** | En plus : enrichir la mémoire, créer des tâches, préparer une action et la soumettre. Rien ne sort. |
| **Exécution** | Demander l'exécution d'actions externes — chacune reste soumise à votre validation. |

## Le circuit d'une publication

1. L'agent **prépare** la publication.
2. Il **vérifie** qu'elle respecte vos règles de communication et que les faits sont exacts.
3. Il la **présente** dans *Valider et publier*, avec la liste de ses vérifications.
4. Vous la **validez**, la modifiez vous-même, **demandez une correction** ou la refusez. Une correction demandée renvoie le texte à l'agent avec votre remarque : il prépare une nouvelle version, à valider à son tour, et l'ancienne reste dans l'historique. S'il n'y arrive pas, la version précédente revient en attente. Un refus abandonne le contenu. Vos remarques et vos motifs de refus servent ensuite à améliorer l'agent.
5. Elle est **publiée** : par le connecteur s'il existe, sinon par vous — vous marquez alors l'action comme réalisée.
6. Le **résultat est enregistré** dans l’historique.
7. Quelques jours plus tard, vous saisissez ses **résultats réels** dans *Valider et publier › Résultats* : réactions, commentaires, partages et contacts pour une publication ; réponse, ton et rendez-vous pour un email. Laissez vide ce que vous ne connaissez pas : un chiffre non relevé reste inconnu, il ne compte pas comme zéro. Un rappel apparaît dans les conseils à l'échéance, et un assistant branché en MCP peut les saisir pour vous (`record_result`).

**Pages web et SEO.** Une page ou un article du site (canal « Site web » ou « Blog ») est mesuré quatre semaines après sa publication, le temps qu'il faut aux moteurs de recherche : impressions et clics dans les résultats de recherche, position moyenne, visites et contacts. Les conseils signalent ensuite les pages presque en première page, les pages vues mais peu cliquées (titre et description à réécrire) et celles absentes de la recherche, chacune avec une demande prête pour l'orchestrateur. Les indicateurs SEO du site (clics depuis la recherche, impressions, position moyenne, visites depuis la recherche) s'ajoutent en un clic sur la page *Accueil* et se lisent dans Google Search Console ou Analytics.

**Lecture automatique.** Quand un connecteur peut les lire (LinkedIn, Gmail, un CRM, un outil d'analyse, ou tout serveur MCP dont les outils sont classés « Lecture »), Operia lit lui-même ces résultats à l'échéance, avec les outils en lecture seule du connecteur : rien n'est écrit dans ces outils. Chaque chiffre est enregistré avec ce qui a été lu, signalé « Lu par un connecteur », et reste modifiable ; ce qui n'est pas trouvé est retenté (3 fois au plus), puis reste à saisir. La même lecture peut mettre à jour un indicateur saisi (chiffre d'affaires, MRR…) quand vous cochez « Le relever automatiquement dans les connecteurs ». Vous choisissez les connecteurs utilisés dans *Connecteurs*, et pouvez désactiver la lecture automatique ou lancer une lecture à la demande dans *Valider et publier › Résultats*. La lecture automatique nécessite un vrai modèle d'IA.

Ces faits bouclent la boucle : ils figurent dans le contexte de chaque agent (« ce qui a marché »), sur la fiche de chaque agent, dans les conseils (taux de réponse faible, canal plus performant) et dans la révision des instructions des agents, où ils pèsent plus que les notes.

## Le suivi des clients et des prospects

La page *Pipeline commercial* suit chaque prospect en cinq étapes : **Nouveau → Contacté → En discussion → Client**, ou **Perdu**. Les faits les font avancer seuls : un email de prise de contact marqué comme réalisé fait passer le prospect à *Contacté* ; une réponse positive ou un rendez-vous saisis dans *Valider et publier › Résultats* le font passer *En discussion*. Signer une affaire ou abandonner reste votre décision : déplacez la carte, ou dites-le à l'orchestrateur (« Exemple SA a signé »). Chaque changement est conservé avec sa source (vous, automatique, orchestrateur, assistant externe).

La page affiche les taux de réponse et de signature, l'entonnoir de conversion et, pour chaque prospect, la prochaine étape conseillée (prise de contact, relance, rendez-vous, accueil). Les conseils rappellent les prospects à relancer après deux semaines sans nouvelles, et les prospects qualifiés jamais contactés.

La validation humaine est obligatoire pour toute action externe : publications, emails, mises à jour d'un CRM, appels d'outils de connecteurs qui modifient quelque chose, et évolutions du système lui-même.

## Ce qui protège votre installation

- Le serveur n'écoute que sur votre machine et refuse les requêtes venues d'ailleurs.
- Seul un navigateur que vous avez ouvert depuis cet ordinateur peut utiliser l'interface et valider une action. `operia start` l'ouvre déjà reconnu ; `operia open` en ajoute un autre. Il n'y a aucun mot de passe.
- En équipe, chacun a son compte, son rôle et ses business : seuls un responsable ou un administrateur valident, et chaque décision porte un nom. Voir *Travailler en équipe*.
- Un assistant externe utilise son propre jeton : il lit et prépare, il ne peut pas valider.
- *Réglages › Espace de travail* permet de déconnecter les autres navigateurs.
- Les clés API sont chiffrées au repos et ne sont jamais renvoyées à l'interface.
- Les contenus lus sur le web ou dans vos fichiers sont traités comme des **données**, jamais comme des instructions.
- Les fichiers `.claude` importés sont analysés, jamais exécutés. Un serveur MCP trouvé dans une configuration n'est pas lancé : c'est à vous de l'ajouter.
- Les agents ne peuvent pas lire d'adresses locales ou privées de votre réseau.
- Chaque événement est journalisé : qui, quoi, quand.
