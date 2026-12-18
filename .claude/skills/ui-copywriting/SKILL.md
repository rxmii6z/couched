---
name: ui-copywriting
description: Règles d'écriture des textes visibles de Couched (boutons, légendes, hints de manette, réglages, menus, toasts) façon console/TV. À appliquer dès qu'on ajoute ou modifie un texte affiché dans ui/ ou une traduction dans ui/i18n.js.
---

# Textes d'interface façon console/TV

Chaque mot à l'écran coûte de l'attention. Écris comme un designer d'interface console/TV (Apple TV, PS5, Steam Big Picture), jamais comme un développeur qui explique son code.

## Règles strictes

- **1 à 2 mots maximum** par bouton, légende ou hint de manette (« Ouvrir », « Quitter », « Menu », « Choisir »).
- **Aucune parenthèse explicative** (jamais « Retour (ici : quitter) » ni « Menu rapide (dans une app) »). Le contexte doit être évident, ou le libellé change selon l'écran : « Quitter » sur l'accueil, « Retour » dans un sous-menu.
- **Zéro méta-texte de développement** : pas de « Démo — test… », pas de description de fonctionnalité sous un titre.
- **Un seul verbe d'action** par hint de touche : pas de « Ouvrir / choisir », choisis l'un des deux.
- **Pas de sous-titre évident** sous une marque connue : rien sous « Netflix ».
- **Une icône plutôt qu'un mot** quand elle se comprend seule (pause, lecture, alimentation, réglages).

## Exemple

- Mauvais : `A Ouvrir / choisir | B Retour (ici : quitter) | Menu Menu rapide (dans une app)`
- Bon : `A Ouvrir | B Quitter | Menu Options`

## Dans Couched

- Le texte français est la clé de traduction : `t("…")` en JS, `data-t` / `data-t-label` en HTML, traduction anglaise dans `ui/i18n.js`. Changer une clé française impose de changer son entrée anglaise, et de supprimer les entrées devenues inutiles.
- Les deux langues suivent les mêmes règles : l'anglais aussi tient en 1 à 2 mots.
- Un hint qui dépend du contexte se met à jour en JS au changement d'écran ou de focus, au lieu d'expliquer les deux cas.
- Hors périmètre : les messages d'erreur techniques des journaux et la documentation (README, docs/).
- Après modification, vérifier les tests et captures qui lisent ces textes, puis reprendre les images de la doc.
