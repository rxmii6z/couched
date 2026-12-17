// Couched : recherche de mise à jour. Demande à GitHub le numéro de la dernière version publiée,
// au démarrage puis une fois par jour. Rien n'est téléchargé ni installé automatiquement :
// le bouton qui apparaît ouvre la page de la version dans le navigateur.
(() => {
  const REPO = "https://github.com/rxmii6z/couched";
  const API = REPO.replace("https://github.com/", "https://api.github.com/repos/") + "/releases/latest";
  const CHECK_EVERY = 24 * 3600e3, RETRY_AFTER_ERROR = 3600e3, FIRST_DELAY = 8e3;
  const { t } = window.__couchedI18n;
  const invoke = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a);
  const button = document.getElementById("update");
  let current = null, release = null, timer = null;

  /** `v1.2.3` / `1.2.3-beta` → [1, 2, 3]. */
  function parse(s) {
    const parts = String(s).trim().replace(/^v/i, "").split(/[-+]/)[0].split(".");
    return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : null;
  }
  function isNewer(latest, mine) {
    const a = parse(latest), b = parse(mine);
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }
    return false;
  }

  async function check() {
    current ??= await invoke("plugin:app|version");
    const r = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const v = await r.json();
    if (v.draft || v.prerelease || !isNewer(v.tag_name, current)) return null;
    // On n'ouvre que des pages du dépôt officiel.
    const url = typeof v.html_url === "string" && v.html_url.startsWith(REPO + "/releases/") ? v.html_url : REPO + "/releases/latest";
    return { version: String(v.tag_name).replace(/^v/i, ""), url };
  }

  function show() {
    button.hidden = !release;
    if (release) button.textContent = t("Mise à jour {v} disponible").replace("{v}", release.version);
  }

  async function run() {
    clearTimeout(timer);
    if (!window.__couchedUpdate.enabled) return;
    let next = CHECK_EVERY;
    try { release = await check(); } catch (e) { next = RETRY_AFTER_ERROR; }
    show();
    timer = setTimeout(run, next);
  }

  button.addEventListener("click", () => release && invoke("open_release", { url: release.url }).catch(() => {}));

  window.__couchedUpdate = {
    enabled: true,
    isNewer,
    /** Appelé par settings.js : réglage « Vérifier les mises à jour » et changement de langue. */
    set(enabled) {
      const was = this.enabled;
      this.enabled = enabled;
      if (!enabled) { clearTimeout(timer); release = null; }
      else if (!was) run();
      show();
    },
  };
  timer = setTimeout(run, FIRST_DELAY);
})();
