// Couched : traductions. Chargé en premier, dans le lanceur, le menu et les pages des services.
//
// Les textes sont écrits en français dans le code et servent de clé : t("Fermer") donne "Close".
// Ajouter une langue : un dictionnaire dans LANGS, puis une option au réglage « lang » de settings.js.
(() => {
  if (window.__couchedI18n) return;

  const en = {
    // Lanceur
    "Démo — test Netflix à la manette": "Demo — testing Netflix with a controller",
    "Services": "Services",
    "Films et séries": "Movies and series",
    "Interface TV": "TV interface",
    "Quitter": "Quit",
    "Ouvrir / valider": "Open / select",
    "Retour (ici : quitter)": "Back (here: quit)",
    "Menu rapide (dans une app)": "Quick menu (in an app)",
    "Fermer l'app": "Close app",
    "En pause": "Paused",
    "Quitter Couched ?": "Quit Couched?",
    "Annuler": "Cancel",
    "Erreur : ": "Error: ",
    "Réglages": "Settings",
    // Menu rapide
    "Menu rapide": "Quick menu",
    "Accueil": "Home",
    "À l'écran": "On screen",
    "Ouverte, en pause": "Open, paused",
    "Retour au lanceur": "Back to the launcher",
    "Ouvrir": "Open",
    "Reprendre": "Resume",
    "Fermer le menu": "Close menu",
    // Messages dans les services
    "Retour à l'accueil…": "Going home…",
    "(matériel)": "(hardware)",
    "Touche PS : menu rapide": "PS button: quick menu",
    "Menu : menu rapide": "Menu button: quick menu",
    // Clavier à l'écran
    "espace": "space",
    "Voir": "Show",
    "Valider": "Enter",
    "Fermer": "Close",
    "taper": "type",
    "effacer": "delete",
    "majuscule": "shift",
    "accents et symboles": "accents and symbols",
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
    "Recherche de tes images…": "Looking for your pictures…",
    "Tes images récentes viennent du dossier Images de Windows.": "Your recent pictures come from the Windows Pictures folder.",
    "Pour utiliser tes photos, ajoute-les au dossier Images de Windows.": "To use your own photos, add them to the Windows Pictures folder.",
    // Réglages : animations
    "Animations": "Animations",
    "Fond animé": "Animated background",
    "Aucun": "None",
    "Aurore": "Aurora",
    "Étoiles": "Stars",
    "Bulles": "Bubbles",
    "Neige": "Snow",
    "Vitesse du fond animé": "Background speed",
    "Lente": "Slow",
    "Normale": "Normal",
    "Rapide": "Fast",
    "Tuile sélectionnée": "Selected tile",
    "Zoom": "Zoom",
    "Soulevée": "Lift",
    "Pulsation": "Pulse",
    "Aucun effet": "No effect",
    "Transitions": "Transitions",
    "Désactivées": "Off",
    "Rapides": "Fast",
    "Normales": "Normal",
    "Douces": "Smooth",
    // Réglages : apparence
    "Apparence": "Appearance",
    "Couleur de sélection": "Highlight color",
    "Style des tuiles": "Tile style",
    "Coloré": "Colorful",
    "Verre": "Glass",
    "Sombre": "Dark",
    "Taille des tuiles": "Tile size",
    "Petite": "Small",
    "Grande": "Large",
    "Coins": "Corners",
    "Carrés": "Square",
    "Arrondis": "Rounded",
    "Très ronds": "Very round",
    // Réglages : accueil
    "Langue": "Language",
    "Automatique": "Automatic",
    "Lancer Couched au démarrage de Windows": "Start Couched with Windows",
    "Titre": "Title",
    "Sous-titre": "Subtitle",
    "Horloge": "Clock",
    "Heure": "Time",
    "Avec secondes": "With seconds",
    "Masquée": "Hidden",
    "Date": "Date",
    "Aide des boutons": "Button hints",
    "Vérifier les mises à jour": "Check for updates",
    "Mise à jour {v} disponible": "Update {v} available",
    "Afficher Netflix": "Show Netflix",
    "Afficher Prime Video": "Show Prime Video",
    "Afficher YouTube": "Show YouTube",
    "Réglage impossible : ": "Could not change this setting: ",
    // Réglages : commandes
    "Commandes": "Controls",
    "Sons de navigation": "Navigation sounds",
    "Discrets": "Quiet",
    "Forts": "Loud",
    "Vitesse de la souris (pavé tactile)": "Mouse speed (touchpad)",
    "Assez lente": "Fairly slow",
    "Très rapide": "Very fast",
    "Taille du pointeur": "Pointer size",
    "Énorme": "Huge",
    "Boutons affichés": "Button symbols",
    "Clavier à l'écran": "On-screen keyboard",
    "Tout réinitialiser": "Reset everything",
    "Appuie encore pour tout effacer": "Press again to reset everything",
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
      document.documentElement.style.setProperty("--t-paused", JSON.stringify(t("En pause")));
      translate();
    },
  };
})();
