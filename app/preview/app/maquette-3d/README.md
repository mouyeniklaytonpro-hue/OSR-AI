# Maquette illustrée isolée

Cette route est une démonstration de la prévisualisation locale, sans accès aux
API métier. Elle ne modifie pas l'application principale. Les portraits sont
servis par la route locale de prévisualisation existante.

Depuis `app/`, démarrer `npm run preview:local`, puis ouvrir `/maquette-3d`
sur le port privé 3000.

La maquette Hybrid 2D utilise une navigation commune, des composants React
et des illustrations décoratives ; elle ne charge pas la scène 3D interactive.
La vue d'ensemble propose une illustration WebP statique, un plan et une liste
HTML d'accès rapides. L'illustration n'est pas à l'échelle : le plan séparé est
la référence pour les dimensions et la disposition. Aucun WebGL n'est requis.
Les six autres vues de la maquette ont des compositions distinctes ; elles ne
sont pas de nouvelles routes métier. Le suivi des missions et les widgets
utilisent des représentations locales en lecture seule et l'API fictive de prévisualisation.
Celle-ci est en lecture seule et refuse les mutations.

Mission Control propose quatre vues locales. La salle est une illustration SVG
décorative ; la supervision provient de l'API fictive et utilise le suivi de
missions existant. Les missions prioritaires sont celles marquées haute ou
urgente ; l'avancement affiché est le nombre de tâches terminées. L'historique
d'activité et les performances sur 30 jours ne sont pas disponibles.

Le plan conceptuel fait `36 m × 30 m` : unités en mètres, façade sud à
`z = 15`, entrée centrale, hall `12 m × 30 m` et six pièces `12 m × 10 m`.
La disposition et les ouvertures sont vérifiables avec
`node --test layout.test.mjs`. Les écrans de l'illustration sont décoratifs et
ne représentent pas des données réelles.
Ce modèle n'est pas un plan d'exécution ou une validation réglementaire.

Les cartes d'agents et de départements reprennent les spécialités et identités
officielles : Lina pour la création et Elena pour les ventes. Les widgets et le
panneau des missions utilisent ces mêmes identifiants de profil.
La navigation
est commune aux sept espaces. Les sélecteurs de ressources, de période et de
catégorie changent uniquement l'affichage local ; aucune action externe n'est
exécutée. Les échanges et ressources affichés dans l'espace de travail sont
des exemples fictifs, et les courbes sans valeurs sont décoratives. Les fiches
des agents reprennent leurs missions et expertises configurées. Conversations,
documents et statistiques réelles ne sont pas connectés à cette maquette.
Le sélecteur d'agent change l'espace affiché sans action externe. La page
Départements reprend les cinq profils spécialistes et leurs rattachements
déclarés dans `AGENT_PROFILES`; Jarvis reste coordinateur central et n'est pas
compté comme un pôle opérationnel. Ses onglets d'équipe, de missions, de
ressources et d'activité restent une prévisualisation locale en lecture seule.
Les missions et tâches affichées viennent de l'API fictive dédiée; aucun
historique d'événements ni stockage documentaire n'est connecté. Les actions
d'envoi, de modification et de suppression de fichiers sont absentes.
Les autres pages métier et les interactions restent à valider avant toute
intégration supplémentaire.

L'application principale réutilise la présentation des départements, sans
charger ni afficher les données réelles de missions, tâches ou alertes.
L'accès à l'espace de Jarvis reste disponible.

Illustrations réutilisées : `siege-concept.webp` sert à la vue d'ensemble,
aux bandeaux Agents, Espace de travail, Analytics et Paramètres, ainsi qu'aux
fiches d'agents. La page Départements utilise l'image existante
`osr-ai-headquarters.webp` une seule fois dans son en-tête et cinq illustrations
éditoriales distinctes, inspirées des portraits officiels, sur les cartes des
pôles. Les portraits restent inchangés dans les espaces individuels. Mission Control conserve son
illustration `MissionRoom.jsx` et le visuel de conférence préexistant.

Capture locale : les deux exécutables Chromium préinstallés ne démarrent pas
car des bibliothèques système, notamment `libatk-1.0.so.0`, sont absentes.
Aucune bibliothèque système n'a été installée. Une alternative autorisée est
d'ouvrir l'URL privée sur un ordinateur ou une tablette disposant d'un navigateur
fonctionnel et de réaliser les captures après authentification au Codespace.
