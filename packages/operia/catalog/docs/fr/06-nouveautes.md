---
title: Nouveautés
order: 6
---
# Nouveautés

Ce qui change d'une version à l'autre. Après une mise à jour, *Réglages › Espace de travail* affiche les nouveautés de la version installée.

## 0.2.0

**Une licence pour plusieurs clients ou à plusieurs.**
- Pour une personne et un seul business, Operia reste gratuit, avec tous ses agents. La simulation reste complète.
- Une clé de licence, installée dans *Réglages › Licence*, ajoute des business, des comptes et les fonctions Pro ou Agence : résultats relevés par les connecteurs, budget par client, rapports en PDF, routines communes, équipe, relecture par les clients et rapports à votre marque. Le guide *Licence et offres* en donne la liste.
- **Si vous venez de la version 0.1.0** : ces fonctions y étaient ouvertes à tous, elles demandent maintenant une licence. Ce que vous aviez mis en place est conservé : un budget fixé reste appliqué, un lien déjà envoyé à un client reste ouvert.
- Sans licence, vos données restent toutes accessibles. Si vous avez plusieurs business, vous choisissez celui pour lequel les agents travaillent ; si vous avez plusieurs comptes, celui du propriétaire garde ses droits et les autres passent en lecture seule.

**La ligne de commande en anglais.** `operia` et `create-operia` affichent leurs messages en anglais. L'interface garde ses trois langues.

## 0.1.0

Première version : orchestrateur, agents et skills, mémoire, gouvernance et validations, passerelle multi-fournisseurs, connecteurs MCP, Business Advisor, parcours d'initialisation.

**Suivre chaque client.**
- *Budget par client* : un plafond mensuel par business, un avertissement avant de l'atteindre, puis l'arrêt des agents de ce business. Les missions en cours se mettent en pause et reprennent sans rien perdre.
- *Crédit des fournisseurs* : le solde de votre compte DeepSeek ou OpenRouter, lu directement ; pour les autres, une estimation à partir du montant que vous saisissez.
- *Rapports* : l'activité d'une période dans un document à relire, à adapter et à exporter en PDF. Avec le logo, le nom et la couleur de votre agence si vous le souhaitez.
- *Routines* : des étapes qui s'enchaînent chaque jour, chaque semaine ou chaque mois (recherche, emails, publications, lecture des résultats, rapport), pour un business, une sélection ou tous. Cinq modèles prêts à l'emploi.
- Une mise à jour de la base ne peut pas effacer les données liées à une table modifiée.

**Travailler en équipe, si vous en avez besoin.**
- Seul, vous n'avez besoin d'aucun compte ni mot de passe. Le mode équipe s'active dans *Réglages › Équipe*.
- Quatre rôles (lecteur, contributeur, responsable, administrateur) et un accès business par business : un membre ne voit que ceux que vous lui confiez.
- Chaque validation, refus et action porte le nom de la personne.
- Chacun a son propre jeton pour brancher son assistant.
- Une adresse HTTPS interne permet d'ouvrir Operia depuis les autres postes de l'entreprise.
- *Double authentification* : un code du téléphone en plus du mot de passe, avec des codes de secours. Un administrateur peut l'exiger de toute l'équipe.

**Faire relire par vos clients.**
- Un lien suffit : le client lit les publications et les emails que vous choisissez, sans compte, puis les accepte ou demande une correction. Vous gardez la décision.
- Le texte exact qu'il a accepté est conservé, et Operia signale toute retouche faite ensuite.
- Une adresse réservée aux clients n'ouvre que cette page. Le guide *Faire relire par un client* explique comment la mettre en place.
- Un texte retouché peut être enregistré sans être validé aussitôt.

**Un accès protégé, sans mot de passe.**
- Operia ne répond qu'aux navigateurs ouverts depuis votre ordinateur. `operia start` ouvre le vôtre déjà reconnu ; `operia open` en ajoute un autre.
- Les assistants branchés par MCP ont besoin d'un jeton : copiez la commande de la page *Connecteurs*. Ils préparent, vous seul validez.

**Un menu simple.**
- Deux groupes : *Pilotage* pour le quotidien, *Business* pour l'entreprise, ses agents et ses outils. Les *Réglages* sont en bas du menu, à côté de la version, et la documentation s'ouvre par une icône à côté de la recherche.
- Le *Centre d'activité* suit les missions, les exécutions, les erreurs et les événements ; le *Journal d'activités* garde les coûts et les décisions. L'organigramme est dans *Équipe d'agents*.
- Le menu se réduit à ses icônes pour laisser plus de place à la page, et chaque connecteur a la sienne.
- Les nombres du menu correspondent au bouton *À faire* : en bleu ce qui attend votre réponse, en gris ce que vous pouvez regarder quand vous voulez.
- La recherche comprend les mots courants : « prix », « publier », « résultats », « budget »…
- Le prix d'une offre, d'un produit ou d'un service se lit et se change dans une simple case, dans *Mon entreprise*.

**Langues.** Interface en anglais, français et arabe (de droite à gauche) ; chaque business garde sa langue de travail.

**Mémoire et modèles.**
- Recherche par le sens dans toute la mémoire (documents, entités, sources, livrables, décisions), utilisée automatiquement par les agents.
- Choix des modèles par stratégie (*Qualité d'abord*, *Équilibrée*, *Économie*), avec repli automatique si un fournisseur échoue et reprise des étapes jugées faibles.
- Tarifs vérifiés et comparatif des modèles ; les résultats réels comptent dans le choix d'un modèle.

**Résultats réels.**
- L'engagement des publications, les réponses aux emails et la visibilité des pages (SEO) sont mesurés après coup, à la main ou par les connecteurs.
- Un chiffre non relevé reste inconnu au lieu de compter comme zéro, et un contact généré compte comme un succès.
- Pipeline commercial : étapes des prospects, conversion, actions guidées.
- Objectifs et indicateurs mesurés automatiquement à partir des faits.

**Pilotage guidé.**
- Le tableau de bord indique à tout moment la prochaine étape utile et l'ouvre en un clic.
- Activité semaine par semaine et parcours du prospect au client, d'après les faits enregistrés.
- Validations à la suite, éléments validés à marquer comme réalisés un par un ou tous ensemble.
- « Demander une correction » : l'agent prépare une nouvelle version d'après votre remarque, et les versions précédentes restent dans l'historique.
- Agents de prospection proposés dès le démarrage quand vos objectifs le demandent.

**Simulation d'un business.** Sans clé API, les agents travaillent sur votre activité, vos offres et vos objectifs ; vous faites avancer le temps et le marché simulé réagit. Une démonstration prête à explorer se crée en un clic.

**Automatisation.** Éditeur visuel de workflows : créer, modifier, dupliquer, masquer ; brouillon rédigé par l'orchestrateur à partir d'une description ; pause pour votre validation entre deux étapes et étapes conditionnelles.

**Installation.**
- Base de données au choix : SQLite intégrée, PostgreSQL ou MySQL / MariaDB, avec copie des données depuis les Réglages.
- Mises à jour gérées par l'application : vérification de la dernière version, installation en un clic dans un workspace, redémarrage, copie de la base avant migration et retour à la version précédente.
