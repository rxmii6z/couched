// Couched : navigation à la manette injectée dans les pages.
//
// Modes (window.__COUCHED_MODE) :
//   "spatial" : on gère nous-mêmes le focus (lanceur, Netflix…)
//   "keys"    : on traduit la manette en touches clavier (YouTube TV le gère déjà)
(() => {
  if (window.__couchedLoaded || window.top !== window) return;
  window.__couchedLoaded = true;

  const MODE = window.__COUCHED_MODE || "spatial";
  const isNetflix = /netflix\.com$/.test(location.hostname);
  const isPrime = /(^|\.)primevideo\.com$/.test(location.hostname) ||
    (/(^|\.)amazon\.(com|fr)$/.test(location.hostname) && location.pathname.includes("/video"));
  const isYouTube = /(^|\.)youtube\.com$/.test(location.hostname);
  const isLauncher = !!window.__COUCHED_KEYBOARD;
  const kb = window.__couchedKb;
  const i18n = window.__couchedI18n, { t } = i18n;
  const invoke = (cmd, args) => {
    try { return window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke(cmd, args); } catch (e) {}
  };

  // Accueil en laissant l'app ouverte (B maintenu), ou en la fermant (B sur la première page).
  function goHome() { if (!isLauncher) invoke("go_home"); }
  function closeApp() { if (!isLauncher) invoke("close_current"); }

  // ------------------------------------------------------------ interface (anneau + toast + curseur)
  // Réglages choisis dans le lanceur, transmis par l'app à chaque service.
  const prefs = { accent: "#ffffff", cursor: 64, motion: 120, keyboard: "azerty", buttons: "auto", ...window.__COUCHED_PREFS };
  // Grosse flèche visible depuis le canapé. Chromium refuse plus de 128 pixels réels.
  const cursorPx = () => Math.min(prefs.cursor, Math.floor(128 / devicePixelRatio));
  const cursor = () => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${cursorPx()}" height="${cursorPx()}" ` +
    'viewBox="0 0 64 64"><path d="M6 4v48l12-11 8 19 10-4-8-19h17z" fill="#fff" stroke="#111" stroke-width="4" stroke-linejoin="round"/></svg>');
  let ring, toastEl, toastTimer, sheet = null;
  function css() {
    const tip = Math.round((cursorPx() / 64) * 5);
    return `
      #couched-ring{position:fixed;box-sizing:border-box;pointer-events:none;z-index:2147483647;border:4px solid ${prefs.accent};border-radius:10px;
        box-shadow:0 0 0 3px rgba(0,0,0,.55),0 0 28px ${prefs.accent}8c;transition:all ${prefs.motion}ms ease;display:none}
      #couched-toast{position:fixed;left:50%;bottom:7vh;transform:translateX(-50%);z-index:2147483647;
        background:rgba(15,15,20,.92);color:#fff;font:600 22px/1.45 "Segoe UI",system-ui,sans-serif;padding:14px 26px;
        border-radius:14px;pointer-events:none;opacity:0;transition:opacity .25s;white-space:pre-line;text-align:center}
      html, html *{cursor:url("${cursor()}") ${tip} ${tip},auto!important}
      html.couched-pad, html.couched-pad *, html.couched-idle, html.couched-idle *{cursor:none!important}
      #couched-ghost{position:fixed;pointer-events:none;z-index:2147483647;opacity:0}
      html::-webkit-scrollbar, body::-webkit-scrollbar{display:none!important}`;
  }
  function ensureUi() {
    const root = document.documentElement;
    if (!root) return false;
    // Pas de balise <style> : YouTube, entre autres, les interdit (CSP). Une feuille construite passe partout.
    if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(css()); }
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    if (!ring || !ring.isConnected) { ring = document.createElement("div"); ring.id = "couched-ring"; root.appendChild(ring); }
    if (!toastEl || !toastEl.isConnected) { toastEl = document.createElement("div"); toastEl.id = "couched-toast"; root.appendChild(toastEl); }
    return true;
  }
  function setPrefs(p) {
    Object.assign(prefs, p);
    i18n.set(prefs.lang);
    if (kb) kb.layout = prefs.keyboard;
    sheet?.replaceSync(css());
    ensureUi();
    drawHints();
  }
  // Pointeur immobile 3 s, ou manette utilisée : il s'efface en fondu. Pendant le mouvement, c'est le vrai
  // pointeur (aucun retard) ; pour le fondu, une copie dessinée à sa place prend le relais.
  let mouseX = -1, mouseY = -1, idleTimer = 0, ghost = null, cursorShown = true;
  function fadeCursor() {
    clearTimeout(idleTimer);
    const root = document.documentElement;
    if (!cursorShown || !ensureUi()) return;
    cursorShown = false;
    root.classList.add("couched-idle");
    if (mouseX < 0) return;
    const px = cursorPx(), tip = Math.round((px / 64) * 5);
    if (!ghost || !ghost.isConnected) { ghost = document.createElement("img"); ghost.id = "couched-ghost"; ghost.alt = ""; root.appendChild(ghost); }
    ghost.src = cursor();
    Object.assign(ghost.style, { left: mouseX - tip + "px", top: mouseY - tip + "px", width: px + "px", height: px + "px", transition: "none", opacity: "1" });
    ghost.getBoundingClientRect();
    ghost.style.transition = `opacity ${Math.max(150, prefs.motion * 3)}ms ease`;
    ghost.style.opacity = "0";
  }
  function wakeCursor(e) {
    mouseX = e.clientX;
    mouseY = e.clientY;
    if (!cursorShown) {
      cursorShown = true;
      document.documentElement.classList.remove("couched-idle");
      if (ghost) { ghost.style.transition = "none"; ghost.style.opacity = "0"; }
    }
    clearTimeout(idleTimer);
    idleTimer = setTimeout(fadeCursor, 3000);
  }
  addEventListener("mousedown", wakeCursor, true);
  // Pas de menu du clic droit (Recharger, Inspecter…) : rien à y faire depuis le canapé.
  addEventListener("contextmenu", (e) => e.preventDefault(), true);

  function toast(msg, ms = 1800) {
    if (!ensureUi()) return;
    toastEl.textContent = msg;
    toastEl.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.style.opacity = "0"), ms);
  }

  // ------------------------------------------------------------ navigation spatiale
  const SEL = 'a[href],button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],' +
    '[role="option"],[role="checkbox"],[tabindex]:not([tabindex="-1"]),[data-couched-focus]';
  let cur = null;

  function usable(el) {
    if (el.disabled || el.closest("[aria-hidden='true'],[inert]")) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    // Horizontalement : seulement ce qui est à l'écran (les carrousels gardent des éléments hors champ).
    if (r.right < 4 || r.left > innerWidth - 4) return false;
    if (r.bottom < -innerHeight * 1.5 || r.top > innerHeight * 2.5) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.05;
  }
  // Une fenêtre modale ouverte retient le focus.
  const scope = () => [...document.querySelectorAll('[aria-modal="true"]')].filter((d) => d.getBoundingClientRect().width > 0).pop() || document;
  const candidates = () => [...scope().querySelectorAll(SEL)].filter((e) => e !== cur && usable(e));

  let ringAt = "";
  function drawRing() {
    if (document.hidden || !ensureUi()) return;
    if (!cur || !cur.isConnected || kb?.isOpen || window.__couchedPlayer?.active) { ringAt = ""; ring.style.display = "none"; return; }
    const r = cur.getBoundingClientRect(), at = [r.left, r.top, r.width, r.height].join();
    // Rien n'a bougé : on ne redessine pas.
    if (at === ringAt && ring.style.display === "block") return;
    ringAt = at;
    Object.assign(ring.style, {
      borderRadius: Math.min((parseFloat(getComputedStyle(cur).borderTopLeftRadius) || 4) + 6, r.height / 2 + 6) + "px",
      display: "block", left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px",
    });
  }
  // En mode "keys" (YouTube), la page montre elle-même sa sélection.
  if (MODE === "spatial") {
    setInterval(drawRing, 100);
    addEventListener("scroll", drawRing, true);
  }

  function setFocus(el) {
    if (!el) return;
    cur = el;
    ringAt = "";
    try { el.focus({ preventScroll: true }); } catch (e) {}
    // Déclenche les effets de survol (aperçus Netflix, etc.).
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 0.12 || r.bottom > innerHeight * 0.88) el.scrollIntoView({ block: "center", behavior: "smooth" });
    drawRing();
  }

  function initial() {
    const c = candidates().filter((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    const pref = c.find((e) => e.matches("[data-couched-first]"));
    if (pref) return pref;
    c.sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); });
    return c[0];
  }

  function move(dir) {
    if (!cur || !cur.isConnected || !usable(cur)) return setFocus(initial());
    const a = cur.getBoundingClientRect();
    const acx = a.left + a.width / 2, acy = a.top + a.height / 2;
    const found = [];
    for (const e of scope().querySelectorAll(SEL)) {
      if (e === cur) continue;
      const b = e.getBoundingClientRect();
      const bcx = b.left + b.width / 2, bcy = b.top + b.height / 2;
      let main, cross, overlap;
      if (dir === "left" || dir === "right") {
        if (dir === "right" ? bcx <= acx + 2 || b.left < a.right - a.width * 0.4 : bcx >= acx - 2 || b.right > a.left + a.width * 0.4) continue;
        main = dir === "right" ? Math.max(0, b.left - a.right) : Math.max(0, a.left - b.right);
        overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;
        cross = Math.abs(bcy - acy);
      } else {
        if (dir === "down" ? bcy <= acy + 2 || b.top < a.bottom - a.height * 0.4 : bcy >= acy - 2 || b.bottom > a.top + a.height * 0.4) continue;
        main = dir === "down" ? Math.max(0, b.top - a.bottom) : Math.max(0, a.top - b.bottom);
        overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0;
        cross = Math.abs(bcx - acx);
      }
      found.push([main + (overlap ? cross * 0.3 : cross * 2 + 200), e]);
    }
    // Du mieux placé au moins bien : la vérification complète (styles calculés) s'arrête au premier utilisable.
    const best = found.sort((x, y) => x[0] - y[0]).find(([, e]) => usable(e))?.[1];
    if (best) return setFocus(best);

    // Bout de rangée : flèche « suivant » des carrousels.
    if (dir === "left" || dir === "right") {
      let p = cur;
      const re = dir === "right" ? /handleNext|next|suivant/i : /handlePrev|prev|précédent/i;
      for (let i = 0; i < 8 && p; i++, p = p.parentElement) {
        const h = [...p.querySelectorAll('[role="button"],button,span')].find(
          (x) => re.test(x.className + " " + (x.getAttribute("aria-label") || "")) && x.getBoundingClientRect().width > 0);
        if (h) {
          const row = cur.getBoundingClientRect().top;
          h.click();
          setTimeout(() => {
            const c = candidates().filter((e) => Math.abs(e.getBoundingClientRect().top - row) < 40);
            c.sort((x, y) => (dir === "right" ? x.getBoundingClientRect().left - y.getBoundingClientRect().left
              : y.getBoundingClientRect().left - x.getBoundingClientRect().left));
            if (c[0]) setFocus(c[0]);
          }, 700);
          return;
        }
      }
    } else {
      // Rien plus bas / haut : on fait défiler pour charger la suite.
      scrollBy({ top: (dir === "down" ? 1 : -1) * innerHeight * 0.6, behavior: "smooth" });
    }
  }

  function activate() {
    if (!cur || !cur.isConnected) return setFocus(initial());
    if (kb?.isText(cur)) return kb.open(cur, psButtons());
    if (cur.tagName === "SELECT") {
      // La liste native de Windows ne se pilote pas à la manette : A passe au choix suivant.
      cur.selectedIndex = (cur.selectedIndex + 1) % cur.options.length;
      cur.dispatchEvent(new Event("change", { bubbles: true }));
      return toast(cur.options[cur.selectedIndex].text);
    }
    const before = document.activeElement;
    cur.click();
    // Une loupe de recherche, par exemple, fait apparaître un champ déjà sélectionné.
    setTimeout(() => {
      const now = document.activeElement;
      if (now !== before && kb?.isText(now) && !kb.isOpen) { cur = now; kb.open(now, psButtons()); }
    }, 400);
  }

  // B recule d'une étape à la fois : fenêtre ouverte, page précédente, puis accueil.
  let lastDlg = null, lastDlgAt = 0, backTimer = 0;
  const cancelBack = () => { clearTimeout(backTimer); backTimer = 0; };
  addEventListener("popstate", cancelBack);
  addEventListener("pagehide", cancelBack);
  function back() {
    if (isLauncher) return window.__couchedOnBack && window.__couchedOnBack();
    // Page locale (films) : elle recule elle-même tant qu'elle le peut.
    if (window.__couchedBack?.()) { cur = null; return; }
    const dlg = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].find((d) => d.getBoundingClientRect().width > 0);
    // Certains bandeaux (cookies) ne se ferment pas : au deuxième appui, on passe outre.
    const stuck = dlg === lastDlg && performance.now() - lastDlgAt < 5000;
    if (dlg && !stuck) {
      lastDlg = dlg;
      lastDlgAt = performance.now();
      const close = dlg.querySelector('[aria-label*="close" i],[aria-label*="fermer" i],[data-uia*="close"]');
      if (close) { close.click(); cur = null; return; }
      key("Escape", 27);
      return;
    }
    if (backTimer || history.length <= 1) return closeApp();
    history.back();
    if (window.navigation && navigation.canGoBack) { cur = null; return; }
    // Peut-être déjà la première page (impossible à savoir d'avance) : si rien ne bouge, accueil.
    backTimer = setTimeout(closeApp, 1500);
    toast("⌂", 1200);
  }

  // ------------------------------------------------------------ lecteur vidéo
  // Les bandes-annonces de fond des pages d'accueil sont aussi de grandes vidéos : sur les
  // services connus, on ne passe en mode lecteur que si le vrai lecteur est ouvert.
  const PRIME_PLAYER = ".dv-player-fullscreen, .atvwebplayersdk-player-container";
  function bigVideo() {
    if (isNetflix && !location.pathname.startsWith("/watch")) return null;
    if (isPrime) {
      const box = [...document.querySelectorAll(PRIME_PLAYER)].find((b) => b.getBoundingClientRect().height > innerHeight * 0.7);
      if (!box) return null;
      const vids = [...box.querySelectorAll("video")];
      return vids.find((v) => v.currentSrc && v.getBoundingClientRect().width > innerWidth * 0.5) || null;
    }
    const v = [...document.querySelectorAll("video")].find((v) => { const r = v.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * 0.5; });
    return v || null;
  }
  function nfPlayer() {
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const ids = vp.getAllPlayerSessionIds();
      return vp.getVideoPlayerBySessionId(ids.find((s) => s.startsWith("watch")) || ids[0]);
    } catch (e) { return null; }
  }
  // DRM réellement utilisé par la page, pas seulement disponible (Y pendant une vidéo).
  let drmInUse = "";
  if (!isLauncher && window.MediaKeySystemAccess) {
    const create = MediaKeySystemAccess.prototype.createMediaKeys;
    MediaKeySystemAccess.prototype.createMediaKeys = function () {
      try {
        const ks = this.keySystem, rob = (this.getConfiguration().videoCapabilities || []).map((c) => c.robustness).join(" ");
        drmInUse = /playready/.test(ks) ? "PlayReady" + (/3000|hardware/.test(ks + " " + rob) ? " " + t("(matériel)") : "")
          : /widevine/.test(ks) ? "Widevine" + (/HW_SECURE/.test(rob) ? " L1" : "") : ks;
      } catch (e) {}
      return create.apply(this, arguments);
    };
  }
  const fmt = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };

  function player(action, video) {
    const nf = nfPlayer();
    const now = () => (nf ? nf.getCurrentTime() / 1000 : video.currentTime);
    const dur = () => (nf ? nf.getDuration() / 1000 : video.duration);
    const seek = (d) => { const t = Math.min(Math.max(0, now() + d), dur() - 1); nf ? nf.seek(t * 1000) : (video.currentTime = t);
      toast((d > 0 ? "⏩ " : "⏪ ") + fmt(t) + " / " + fmt(dur()), 1200); };
    switch (action) {
      case "a": case "x": {
        const paused = nf ? nf.isPaused() : video.paused;
        paused ? (nf ? nf.play() : video.play()) : (nf ? nf.pause() : video.pause());
        toast((paused ? "▶  " : "⏸  ") + fmt(now()) + " / " + fmt(dur()), 1500);
        break;
      }
      case "left": seek(-10); break;
      case "right": seek(10); break;
      case "lb": seek(-60); break;
      case "rb": seek(60); break;
      case "up": case "down": {
        const vol = Math.min(1, Math.max(0, (nf ? nf.getVolume() : video.volume) + (action === "up" ? 0.1 : -0.1)));
        nf ? nf.setVolume(vol) : (video.volume = vol);
        toast("🔊 " + Math.round(vol * 100) + " %", 1000);
        break;
      }
      case "y": toast([fmt(now()) + " / " + fmt(dur()), drmInUse, video?.videoHeight ? video.videoHeight + "p" : ""].filter(Boolean).join("  ·  "), 3000); break;
      case "b": {
        cur = null;
        // Prime ouvre son lecteur par-dessus la fiche, sans changer de page : on le ferme.
        const close = isPrime && document.querySelector('[class*="atvwebplayersdk-closebutton"]');
        close ? close.click() : back();
        break;
      }
    }
  }

  // ------------------------------------------------------------ mode "keys" (YouTube TV)
  function key(k, code) {
    const target = document.activeElement || document.body || document;
    for (const type of ["keydown", "keyup"]) {
      const ev = new KeyboardEvent(type, { key: k, code: k, bubbles: true, cancelable: true });
      Object.defineProperty(ev, "keyCode", { get: () => code });
      Object.defineProperty(ev, "which", { get: () => code });
      target.dispatchEvent(ev);
    }
  }
  const KEYS = { up: ["ArrowUp", 38], down: ["ArrowDown", 40], left: ["ArrowLeft", 37], right: ["ArrowRight", 39],
    a: ["Enter", 13], b: ["Escape", 27], x: [" ", 32], lb: ["MediaRewind", 227], rb: ["MediaFastForward", 228] };

  // ------------------------------------------------------------ dispatch
  function act(action) {
    fadeCursor();
    document.documentElement && document.documentElement.classList.add("couched-pad");
    if (action === "home") return invoke("toggle_menu");
    if (kb?.isOpen) return kb.handle(action);
    if (action === "start") return invoke("toggle_menu");
    // Lecteur propre à la page (films) : il gère toutes les touches.
    if (window.__couchedPlayer?.active && window.__couchedPlayer.handle(action)) return;
    if (isLauncher && action === "x") return window.__couchedOnX?.();
    if (isLauncher && action === "y") return window.__couchedOnY?.();
    if (isLauncher && REPEATS.has(action) && window.__couchedOnMove?.(action)) return;
    if (MODE === "keys") { const k = KEYS[action]; if (k) key(k[0], k[1]); return; }
    if (isLauncher && (action === "lb" || action === "rb")) return window.__couchedOnShoulder?.(action === "lb" ? -1 : 1);
    const v = bigVideo();
    if (v) return player(action, v);
    switch (action) {
      case "up": case "down": case "left": case "right": move(action); break;
      case "a": activate(); break;
      case "b": back(); break;
      case "lb": scrollBy({ top: -innerHeight * 0.8, behavior: "smooth" }); break;
      case "rb": scrollBy({ top: innerHeight * 0.8, behavior: "smooth" }); break;
    }
  }

  // Souris (pavé tactile PlayStation ou vraie souris) : la sélection suit le pointeur.
  let mouseAt = "";
  addEventListener("mousemove", (e) => {
    // Chromium émet aussi des « mouvements » quand la page défile sous un pointeur immobile.
    const at = e.screenX + "," + e.screenY;
    if (at === mouseAt) return;
    const first = !mouseAt;
    mouseAt = at;
    if (first) { mouseX = e.clientX; mouseY = e.clientY; clearTimeout(idleTimer); idleTimer = setTimeout(fadeCursor, 3000); return; }
    wakeCursor(e);
    document.documentElement.classList.remove("couched-pad");
    if (MODE !== "spatial" || kb?.isOpen) return;
    const t = e.target.closest && e.target.closest(SEL);
    if (!t || t === cur || !usable(t)) return;
    cur = t;
    ringAt = "";
    // Dans le lanceur, l'effet de la tuile suit aussi (sauf dans la liste des réglages, qui défilerait sous la souris).
    if (isLauncher && !t.closest("#content")) t.focus({ preventScroll: true });
    drawRing();
  }, true);
  addEventListener("click", (e) => {
    if (MODE === "spatial" && e.isTrusted && kb?.isText(e.target)) { cur = e.target; kb.open(e.target, psButtons()); }
  }, true);

  // Après une heure sans appui, YouTube TV met en pause et demande « Poursuivre la lecture ? » ; répondre oui
  // laisse souvent un écran noir ou change de vidéo. Tant qu'une vidéo joue, on renouvelle la date du dernier
  // appui (`_lact`, lue par YouTube) : la question n'est jamais posée.
  if (isYouTube) addEventListener("timeupdate", () => { if (window._lact) window._lact = Date.now(); }, true);

  // YouTube TV propose de quitter : fermer la page ramène à l'accueil.
  if (!isLauncher) window.close = closeApp;

  // ------------------------------------------------------------ lecture de la manette (API Gamepad)
  const getPads = navigator.getGamepads.bind(navigator);
  // En mode "keys", la page ne voit pas la manette : évite les doubles déplacements.
  if (MODE === "keys") navigator.getGamepads = () => [];

  const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 };
  const REPEATS = new Set(["up", "down", "left", "right"]);
  const BUTTONS = [...REPEATS, "a", "b", "x", "y", "lb", "rb", "start"];
  const HOLD_HOME = 900; // ms : B maintenu = accueil, même si la page bloque le retour.
  let isPs = false;
  const setPad = (p) => setPs(/054c|dualsense|dualshock/i.test(p.id));
  function setPs(now) {
    if (now === isPs) return;
    isPs = now;
    drawHints();
  }
  // Symboles à afficher : ceux choisis dans les réglages, sinon ceux de la manette utilisée.
  function psButtons() { return prefs.buttons === "auto" ? isPs : prefs.buttons === "ps"; }
  function drawHints() {
    if (!isLauncher) return;
    const ps = psButtons();
    document.querySelectorAll("[data-pad]").forEach((x) => x.replaceChildren(kb.icon(x.dataset.pad, ps)));
    document.querySelectorAll("[data-pad-menu]").forEach((x) => x.replaceChildren(kb.icon(ps ? "ps" : "start", ps)));
  }
  const state = {};
  let away = false;
  const loadedAt = performance.now();
  function poll() {
    // Une fenêtre en arrière-plan (ex. le lanceur derrière Netflix) ne doit pas réagir.
    // Au retour, un bouton encore enfoncé ne compte pas tant qu'il n'a pas été relâché.
    if (!document.hasFocus()) {
      if (away) return;
      away = true;
      for (const n of BUTTONS) state[n] = { down: true, held: true, next: Infinity, since: 0 };
      state.home = true;
      return;
    }
    away = false;
    const pressed = {};
    for (const p of getPads()) {
      if (!p || !p.connected) continue;
      if (p.buttons.some((b) => b.pressed)) setPad(p);
      for (const [name, i] of Object.entries(BTN)) if (p.buttons[i] && p.buttons[i].pressed) pressed[name] = true;
      const [x = 0, y = 0] = p.axes;
      if (x < -0.55) pressed.left = true;
      if (x > 0.55) pressed.right = true;
      if (y < -0.55) pressed.up = true;
      if (y > 0.55) pressed.down = true;
    }
    const now = performance.now();
    if (pressed.back && pressed.start) {
      if (!state.home) { state.home = true; act("home"); }
      return;
    }
    state.home = false;
    for (const name of BUTTONS) {
      const s = state[name] || (state[name] = { down: false, next: 0 });
      if (pressed[name]) {
        // Bouton encore enfoncé depuis la page précédente : ce n'est pas un nouvel appui.
        if (!s.down && now - loadedAt < 500) { s.down = true; s.next = now + 380; s.since = now; }
        else if (!s.down) { s.down = true; s.next = now + 380; s.since = now; s.held = false; act(name); }
        else if (name === "b" && !s.held && now - s.since > HOLD_HOME) { s.held = true; goHome(); }
        else if (REPEATS.has(name) && now >= s.next) { s.next = now + 110; act(name); }
      } else s.down = false;
    }
  }
  setInterval(poll, 16);

  // Retour à l'accueil au clavier, partout : touche « Accueil » des télécommandes, ou Ctrl+Maj+H.
  addEventListener("keydown", (e) => {
    if (e.key === "BrowserHome" || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "h")) { e.preventDefault(); act("home"); }
  }, true);

  // Clavier (lanceur seulement) : pratique pour tester sans manette.
  if (window.__COUCHED_KEYBOARD) {
    const map = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "a", Escape: "b", Backspace: "b" };
    addEventListener("keydown", (e) => {
      // Le clavier à l'écran envoie aussi un « Entrée » simulé à la page : on l'ignore.
      const a = e.isTrusted && map[e.key];
      if (!a || (e.key === "Backspace" && kb?.isText(document.activeElement))) return;
      e.preventDefault();
      act(a);
    }, true);
  }

  // ------------------------------------------------------------ diagnostic DRM (Netflix, Prime Video)
  async function drmReport() {
    const cfg = [{ initDataTypes: ["cenc"], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }];
    const systems = [["Widevine", "com.widevine.alpha"], ["PlayReady", "com.microsoft.playready.recommendation"],
      ["PlayReady HW", "com.microsoft.playready.recommendation.3000"]];
    const out = [];
    for (const [name, ks] of systems) {
      try { await navigator.requestMediaKeySystemAccess(ks, cfg); out.push(name + " ✓"); } catch (e) { out.push(name + " ✗"); }
    }
    toast("DRM : " + out.join("  ·  "), 6000);
  }

  // ------------------------------------------------------------ passage d'une app à l'autre (apps.rs)
  let paused = [], cover = null;
  const watching = () => isNetflix && location.pathname.startsWith("/watch") && nfPlayer();

  window.__couched = {
    get drm() { return drmInUse; },
    focus: setFocus, toast, setPrefs, setPs,
    // L'app passe en arrière-plan : on met en pause ce qui joue, pour le reprendre au retour.
    leave() {
      paused = [...document.querySelectorAll("video")].filter((v) => !v.paused && !v.ended);
      const nf = watching();
      if (nf) nf.pause(); else paused.forEach((v) => v.pause());
    },
    // Écran sombre posé juste avant d'afficher la fenêtre, puis retiré en fondu.
    cover() {
      if (cover) return;
      cover = document.createElement("div");
      cover.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#0b0d14;pointer-events:none;opacity:1;transition:opacity .4s ease";
      document.documentElement.append(cover);
    },
    enter() {
      const c = cover, nf = paused.length && watching();
      cover = null;
      if (nf) nf.play(); else paused.forEach((v) => v.play().catch(() => {}));
      paused = [];
      if (!c) return;
      setTimeout(() => (c.style.opacity = "0"), 50);
      setTimeout(() => c.remove(), 600);
    },
    onHome() { cur = null; setTimeout(() => setFocus(initial()), 50); },
  };

  const start = () => {
    setPrefs({});
    if (isNetflix || isPrime) setTimeout(drmReport, 1500);
    if (MODE === "spatial") setTimeout(() => { if (!cur) setFocus(initial()); }, 300);
  };
  document.readyState === "loading" ? addEventListener("DOMContentLoaded", start) : start();
})();
