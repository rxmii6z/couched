// Couched : les apps proposées, pour l'accueil (ui/index.html) et le menu rapide (ui/menu.html).
// Ajouter une app : une ligne ici, sa ligne dans `service` (src/apps.rs) et son domaine dans capabilities/services.json.
// Logos : Simple Icons (CC0), marques de leurs propriétaires.
(() => {
  const svg = (body, attrs = "") => `<svg viewBox="0 0 24 24" aria-hidden="true" ${attrs}>${body}</svg>`;
  const word = (id, name, bg, text, size = "") => ({ id, name, tile: bg, menu: bg, logo: `<b class="word ${size}">${text}</b>` });
  const APPS = [
    {
      id: "netflix", name: "Netflix", tile: "#000", menu: "linear-gradient(135deg, #3b0a0a, #b20710)",
      logo: svg('<path fill="#e50914" d="m5.398 0 8.348 23.602c2.346.059 4.856.398 4.856.398L10.113 0H5.398zm8.489 0v9.172l4.715 13.33V0h-4.715zM5.398 1.5V24c1.873-.225 2.81-.312 4.715-.398V14.83L5.398 1.5z"/>'),
    },
    {
      id: "prime", name: "Prime Video", tile: "linear-gradient(135deg, #0f79af, #0a2540)", menu: "linear-gradient(135deg, #0f79af, #0a2540)",
      logo: '<b class="word">prime video</b>',
    },
    {
      id: "youtube", name: "YouTube", tile: "#212121", menu: "linear-gradient(135deg, #e52d27, #8e0e00)",
      logo: svg('<path fill="#fff" d="M8 7h9v10H8z"/><path fill="#ff0000" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>') + "<b>YouTube</b>",
    },
    {
      id: "twitch", name: "Twitch", tile: "linear-gradient(135deg, #9146ff, #3b1d73)", menu: "linear-gradient(135deg, #9146ff, #3b1d73)",
      logo: svg('<path fill="#fff" d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/>') + "<b>Twitch</b>",
    },
    // Nom écrit en guise de logo (pas d'image de marque) : couleur du service, police du lanceur.
    word("disney", "Disney+", "linear-gradient(135deg, #0b3a8c, #050f2c)", "Disney+"),
    word("crunchyroll", "Crunchyroll", "linear-gradient(135deg, #f78b2c, #d9480f)", "crunchyroll", "small"),
    word("canal", "Canal+", "#000", "CANAL+"),
    word("hbomax", "HBO Max", "linear-gradient(135deg, #1f3cff, #0a0f3d)", "HBO Max"),
    word("appletv", "Apple TV", "linear-gradient(135deg, #2b2b2e, #0a0a0b)", "Apple TV"),
    word("paramount", "Paramount+", "linear-gradient(135deg, #0a6cff, #00205b)", "Paramount+", "small"),
    word("adn", "ADN", "linear-gradient(135deg, #1aa3ff, #0b3d91)", "ADN"),
    {
      id: "films", name: "Films", local: true, tile: "linear-gradient(135deg, #f59e0b, #b45309)", menu: "linear-gradient(135deg, #f59e0b, #b45309)",
      logo: svg('<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 4.5v15M17 4.5v15M3 9h4M3 15h4M17 9h4M17 15h4"/>', 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"'),
    },
  ];
  const DEFAULT = ["netflix", "prime", "youtube", "films"];
  const KEY = "couched.favorites";

  // Favoris : les apps de la première ligne de l'accueil et du menu rapide.
  function favorites() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(saved)) return saved.filter((id) => APPS.some((a) => a.id === id));
    } catch (e) {}
    // Première fois : on reprend les anciens réglages « Afficher … » s'il y en a.
    let old = {};
    try { old = JSON.parse(localStorage.getItem("couched.settings")) || {}; } catch (e) {}
    return DEFAULT.filter((id) => old["show_" + id] !== "off");
  }
  function setFavorites(ids) {
    localStorage.setItem(KEY, JSON.stringify(APPS.map((a) => a.id).filter((id) => ids.includes(id))));
  }

  // Les anciens réglages disparaissent au prochain enregistrement : on fige les favoris tout de suite.
  try { if (localStorage.getItem(KEY) === null) setFavorites(favorites()); } catch (e) {}

  window.__couchedApps = { list: APPS, favorites, setFavorites, byId: (id) => APPS.find((a) => a.id === id) };
})();
