// Couched : traductions. Chargé en premier, dans le lanceur, le menu et les pages des services.
//
// Les textes sont écrits en français dans le code et servent de clé : t("Fermer") donne "Close".
// Ajouter une langue : un dictionnaire dans LANGS, puis une option au réglage « lang » de settings.js.
(() => {
  if (window.__couchedI18n) return;

  const en = {
    // Lanceur
    "Toutes les apps": "All apps",
    "Favori": "Favorite",
    "Quitter": "Quit",
    "Retour": "Back",
    "Quitter Couched ?": "Quit Couched?",
    "Annuler": "Cancel",
    "Erreur : ": "Error: ",
    "Réglages": "Settings",
    // Menu rapide
    "Menu rapide": "Quick menu",
    "Accueil": "Home",
    "Ouvrir": "Open",
    "Reprendre": "Resume",
    // Messages dans les services
    "(matériel)": "(hardware)",
    // Clavier à l'écran
    "espace": "space",
    "Voir": "Show",
    "Valider": "Enter",
    "Fermer": "Close",
    "taper": "type",
    "effacer": "delete",
    "majuscule": "shift",
    "symboles": "symbols",
    "valider": "enter",
    "fermer": "close",
    // Réglages : fond
    "Fond": "Background",
    "Assombrir": "Dim",
    "Non": "No",
    "Oui": "Yes",
    "Un peu": "A little",
    "Moyen": "Medium",
    "Beaucoup": "A lot",
    "Flou": "Blur",
    "Léger": "Light",
    "Fort": "Strong",
    "Fond d'écran": "Wallpaper",
    "Nuit": "Night",
    "Océan": "Ocean",
    "Crépuscule": "Sunset",
    "Forêt": "Forest",
    "Néon": "Neon",
    "Braise": "Ember",
    "Acier": "Steel",
    "Noir": "Black",
    "Chargement…": "Loading…",
    "Aucune photo": "No photos",
    // Réglages : animations
    "Animations": "Animations",
    "Fond animé": "Animated background",
    "Aucun": "None",
    "Aurore": "Aurora",
    "Étoiles": "Stars",
    "Bulles": "Bubbles",
    "Neige": "Snow",
    "Vitesse": "Speed",
    "Lente": "Slow",
    "Normale": "Normal",
    "Rapide": "Fast",
    "Sélection": "Focus",
    "Zoom": "Zoom",
    "Soulevée": "Lift",
    "Pulsation": "Pulse",
    "Transitions": "Transitions",
    "Désactivées": "Off",
    "Rapides": "Fast",
    "Normales": "Normal",
    "Douces": "Smooth",
    // Réglages : apparence
    "Apparence": "Appearance",
    "Couleur": "Color",
    "Tuiles": "Tiles",
    "Coloré": "Colorful",
    "Verre": "Glass",
    "Sombre": "Dark",
    "Taille": "Size",
    "Petite": "Small",
    "Grande": "Large",
    "Coins": "Corners",
    "Carrés": "Square",
    "Arrondis": "Rounded",
    "Très ronds": "Very round",
    // Réglages : accueil
    "Langue": "Language",
    "Automatique": "Automatic",
    "Démarrage auto": "Auto start",
    "Titre": "Title",
    "Horloge": "Clock",
    "Heure": "Time",
    "Secondes": "Seconds",
    "Masquée": "Hidden",
    "Date": "Date",
    "Aide": "Hints",
    "Mises à jour": "Updates",
    "Mise à jour {v}": "Update {v}",
    "Réglage impossible : ": "Could not change this setting: ",
    // Réglages : commandes
    "Commandes": "Controls",
    "Sons": "Sounds",
    "Discrets": "Quiet",
    "Forts": "Loud",
    "Souris": "Mouse",
    "Assez lente": "Fairly slow",
    "Très rapide": "Very fast",
    "Pointeur": "Pointer",
    "Énorme": "Huge",
    "Boutons": "Buttons",
    "Clavier": "Keyboard",
    "Réinitialiser": "Reset",
    "Confirmer ?": "Confirm?",
    // Films
    "Films": "Movies",
    "Dossier films": "Movies folder",
    "Choisir": "Choose",
    "Localiser": "Browse",
    "Disque": "Disk",
    "Réseau": "Network",
    "Retirer": "Remove",
    "Accès refusé": "Access denied",
    "Lire": "Play",
    "Début": "Start over",
    "Autre lecteur": "Other player",
    "Aucun film": "No movies",
    "Aucun dossier": "No folder",
    "Format illisible": "Unsupported",
    "Fin à {h}": "Ends at {h}",
    "Reste {n} min": "{n} min left",
  };
  const LANGS = { fr: {}, en };

  // Langue de Windows, donnée par l'app (src/apps.rs). Anglais pour toute autre langue.
  const os = (window.__COUCHED_OS_LANG || navigator.language || "en").slice(0, 2).toLowerCase();
  const system = LANGS[os] ? os : "en";
  let lang = window.__COUCHED_PREFS?.lang || system;

  const t = (text) => LANGS[lang][text] ?? text;

  /** Traduit les éléments marqués data-t (texte) et data-t-label (nom lu par les lecteurs d'écran). */
  function translate() {
    document.querySelectorAll("[data-t]").forEach((e) => { e.dataset.t ||= e.textContent; e.textContent = t(e.dataset.t); });
    document.querySelectorAll("[data-t-label]").forEach((e) => e.setAttribute("aria-label", t(e.dataset.tLabel)));
  }

  window.__couchedI18n = {
    t, system, en,
    get lang() { return lang; },
    /** Format des dates : celui de Windows si c'est la même langue (« en-GB », « fr-CA »…). */
    get locale() { return navigator.language.startsWith(lang) ? navigator.language : lang; },
    set(value) {
      lang = LANGS[value] ? value : system;
      if (!window.__COUCHED_KEYBOARD) return; // Page d'un service : ne pas toucher à son contenu.
      document.documentElement.lang = lang;
      translate();
    },
  };
})();
