// Couched : réglages du lanceur (panneau de droite) et leur application.
// Ajouter un réglage : une ligne dans SECTIONS, puis son effet dans apply().
(() => {
  const KEY = "couched.settings";
  const i18n = window.__couchedI18n, { t } = i18n;
  const $ = (s) => document.querySelector(s);
  const invoke = async (c, a) => window.__TAURI_INTERNALS__.invoke(c, a);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const WALLPAPERS = {
    night: ["Nuit", "radial-gradient(62vw 65vh at 15% 0%,#23315c 0%,transparent 60%),radial-gradient(47vw 56vh at 100% 100%,#3a1d4d 0%,transparent 55%),#0b0d14"],
    ocean: ["Océan", "radial-gradient(70vw 80vh at 80% 0%,#0e7490 0%,transparent 60%),radial-gradient(60vw 70vh at 0% 100%,#1e3a8a 0%,transparent 60%),#04121c"],
    sunset: ["Crépuscule", "linear-gradient(170deg,#1b1035 0%,#5b1f58 45%,#b4453c 80%,#e08a3c 100%)"],
    forest: ["Forêt", "radial-gradient(70vw 70vh at 20% 10%,#166534 0%,transparent 60%),radial-gradient(60vw 60vh at 100% 100%,#134e4a 0%,transparent 60%),#05130d"],
    neon: ["Néon", "radial-gradient(50vw 60vh at 0% 20%,#be185d 0%,transparent 60%),radial-gradient(55vw 65vh at 100% 80%,#4338ca 0%,transparent 60%),#0a0614"],
    ember: ["Braise", "radial-gradient(80vw 70vh at 50% 110%,#9a3412 0%,transparent 65%),#120806"],
    steel: ["Acier", "linear-gradient(135deg,#334155 0%,#1e293b 45%,#0f172a 100%)"],
    black: ["Noir", "#000"],
  };
  const ACCENTS = ["#ffffff", "#6f8cff", "#22d3ee", "#34d399", "#facc15", "#fb923c", "#f87171", "#f472b6", "#c084fc"];
  const ONOFF = [["on", "Oui"], ["off", "Non"]];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // [clé, libellé, type, valeur par défaut, options]
  const SECTIONS = [
    ["Fond", [
      ["dim", "Assombrir", "choice", "0", [["0", "Non"], ["25", "Un peu"], ["50", "Moyen"], ["70", "Beaucoup"]]],
      ["blur", "Flou", "choice", "0", [["0", "Non"], ["0.6", "Léger"], ["1.6", "Fort"]]],
      ["wallpaper", "Fond d'écran", "wallpaper", "night"],
    ]],
    ["Animations", [
      ["fx", "Fond animé", "choice", "stars", [["none", "Aucun"], ["aurora", "Aurore"], ["stars", "Étoiles"], ["bubbles", "Bulles"], ["snow", "Neige"]]],
      ["fxSpeed", "Vitesse", "choice", "1", [["0.4", "Lente"], ["1", "Normale"], ["2.2", "Rapide"]]],
      ["focusFx", "Sélection", "choice", "zoom", [["zoom", "Zoom"], ["lift", "Soulevée"], ["pulse", "Pulsation"], ["none", "Aucun"]]],
      ["motion", "Transitions", "choice", calm ? "0" : "150", [["0", "Désactivées"], ["80", "Rapides"], ["150", "Normales"], ["320", "Douces"]]],
    ]],
    ["Apparence", [
      ["accent", "Couleur", "color", "#ffffff", ACCENTS.map((c) => [c, c])],
      ["tileStyle", "Tuiles", "choice", "color", [["color", "Coloré"], ["glass", "Verre"], ["dark", "Sombre"]]],
      ["tileSize", "Taille", "choice", "13", [["10", "Petite"], ["13", "Normale"], ["16", "Grande"]]],
      ["corners", "Coins", "choice", "1.2", [["0.2", "Carrés"], ["1.2", "Arrondis"], ["2.6", "Très ronds"]]],
    ]],
    ["Accueil", [
      ["startup", "Démarrage auto", "startup", ""],
      ["lang", "Langue", "choice", "auto", [["auto", "Automatique"], ["fr", "Français"], ["en", "English"]]],
      ["title", "Titre", "text", "Couched"],
      ["clock", "Horloge", "choice", "hm", [["hm", "Heure"], ["hms", "Secondes"], ["off", "Masquée"]]],
      ["date", "Date", "choice", "off", ONOFF],
      ["help", "Aide", "choice", "on", ONOFF],
      ["updates", "Mises à jour", "choice", "on", ONOFF],
      ["films_dir", "Dossier films", "folder", ""],
    ]],
    ["Commandes", [
      ["sound", "Sons", "choice", "0", [["0", "Non"], ["0.25", "Discrets"], ["0.7", "Forts"]]],
      ["mouse", "Souris", "choice", "100", [["50", "Lente"], ["75", "Assez lente"], ["100", "Normale"], ["150", "Rapide"], ["200", "Très rapide"]]],
      ["cursor", "Pointeur", "choice", "64", [["40", "Petite"], ["64", "Grande"], ["96", "Énorme"]]],
      ["buttons", "Boutons", "choice", "auto", [["auto", "Automatique"], ["xbox", "Xbox"], ["ps", "PlayStation"]]],
      ["keyboard", "Clavier", "choice", "auto", [["auto", "Automatique"], ["azerty", "AZERTY"], ["qwerty", "QWERTY"]]],
    ]],
  ];
  const ITEMS = SECTIONS.flatMap(([, items]) => items);
  const defaults = Object.fromEntries(ITEMS.map(([k, , , d]) => [k, d]));

  // ------------------------------------------------------------ valeurs
  function valid([, , type, , options], v) {
    if (typeof v !== "string") return false;
    if (type === "startup") return false; // Enregistré dans Windows, pas ici.
    if (type === "text") return v.length <= 60;
    if (type === "folder") return v.length < 1000;
    if (type === "wallpaper") return v in WALLPAPERS || v.startsWith("pic:");
    return options.some(([o]) => o === v);
  }
  const S = { ...defaults };
  try {
    // Réglages de l'époque où l'app s'appelait « Salon » : tout y était enregistré, même le titre par défaut.
    const old = JSON.parse(localStorage.getItem("salon.settings"));
    if (old && !localStorage.getItem(KEY)) {
      if (old.title === "Salon") delete old.title;
      localStorage.setItem(KEY, JSON.stringify(old));
    }
    localStorage.removeItem("salon.settings");
  } catch (e) {}
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) || {};
    for (const item of ITEMS) if (valid(item, saved[item[0]])) S[item[0]] = saved[item[0]];
  } catch (e) {}
  function set(k, v) {
    S[k] = v;
    // Seulement ce qui a été changé : le reste suit les valeurs par défaut (et leur traduction).
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(S).filter(([key, value]) => value !== defaults[key]))));
    apply(k);
  }
  // Ce que les pages des services doivent connaître.
  const lang = () => (S.lang === "auto" ? i18n.system : S.lang);
  const prefs = () => ({
    accent: S.accent, cursor: +S.cursor, motion: +S.motion, buttons: S.buttons, lang: lang(),
    keyboard: S.keyboard === "auto" ? (lang() === "fr" ? "azerty" : "qwerty") : S.keyboard,
  });

  // ------------------------------------------------------------ application
  let picUrl = null, picToken = 0;
  async function wallpaper() {
    const token = ++picToken;
    let css = (WALLPAPERS[S.wallpaper] || WALLPAPERS.night)[1], url = null;
    if (S.wallpaper.startsWith("pic:")) {
      try {
        url = URL.createObjectURL(new Blob([await invoke("read_picture", { name: S.wallpaper.slice(4) })]));
        const img = new Image();
        img.src = url;
        await img.decode(); // Évite de voir l'image arriver par morceaux.
        css = `#000 url("${url}") center/cover no-repeat`;
      } catch (e) {} // Image supprimée ou déplacée : fond par défaut.
    }
    if (token !== picToken) { if (url) URL.revokeObjectURL(url); return; }
    $("#bg").style.background = css;
    if (picUrl) URL.revokeObjectURL(picUrl);
    picUrl = url;
  }

  function tick() {
    const now = new Date();
    const opt = { hour: "2-digit", minute: "2-digit", ...(S.clock === "hms" && { second: "2-digit" }) };
    $("#time").textContent = S.clock === "off" ? "" : now.toLocaleTimeString(i18n.locale, opt);
    $("#date").textContent = S.date === "on" ? now.toLocaleDateString(i18n.locale, { weekday: "long", day: "numeric", month: "long" }) : "";
  }

  function apply(changed) {
    i18n.set(lang());
    const root = document.documentElement, css = (k, v) => root.style.setProperty(k, v);
    css("--accent", S.accent);
    css("--dim", S.dim / 100);
    css("--blur", S.blur + "vw");
    css("--tile", S.tileSize + "vw");
    css("--corner", S.corners + "vw");
    css("--motion", S.motion + "ms");
    Object.assign(root.dataset, { focusFx: S.focusFx, tileStyle: S.tileStyle });
    $("h1").textContent = S.title;
    $("#help").style.visibility = S.help === "on" ? "" : "hidden";
    window.__couchedUpdate?.set(S.updates === "on");
    tick();
    window.__couchedFx.set(S.fx, +S.fxSpeed, S.accent);
    window.__couched.setPrefs(prefs());
    invoke("set_prefs", { prefs: prefs() }).catch(() => {});
    const shown = !changed || changed === "wallpaper" ? wallpaper() : null;
    if (!changed || changed === "mouse") invoke("set_pointer_speed", { percent: +S.mouse }).catch(() => {});
    if (changed === "lang") { relabel(); window.__couchedOnLang?.(); }
    return shown;
  }

  // ------------------------------------------------------------ sons
  let audio;
  function sound(freq, ms = 45) {
    if (!+S.sound) return;
    audio = audio || new AudioContext();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(S.sound * 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + ms / 1000);
  }
  document.addEventListener("focusin", () => sound(520));
  document.addEventListener("click", () => sound(780, 90), true);

  // ------------------------------------------------------------ panneau
  const panel = $("#settings"), tabs = $("#tabs"), content = $("#content");
  let tab = 0, thumbToken = 0, resetArmed = false;

  function option(item, value, label, cls) {
    const b = el("button", cls, t(label));
    b.dataset.key = item[0];
    b.dataset.value = value;
    b.setAttribute("aria-pressed", S[item[0]] === value);
    b.addEventListener("click", () => {
      set(item[0], value);
      content.querySelectorAll(`[data-key="${item[0]}"]`).forEach((x) => x.setAttribute("aria-pressed", x.dataset.value === value));
    });
    return b;
  }

  const BUILD = {
    choice(item, box) {
      for (const [v, label] of item[4]) {
        const b = option(item, v, label, "chip");
        if (item[0] === "buttons" && v !== "auto") b.append(...["a", "b"].map((n) => window.__couchedKb.icon(n, v === "ps")));
        box.append(b);
      }
    },
    color(item, box) {
      for (const [v] of item[4]) {
        const b = option(item, v, "", "swatch");
        b.style.background = v;
        b.setAttribute("aria-label", v);
        box.append(b);
      }
    },
    text(item, box) {
      const i = el("input", "field");
      i.type = "text";
      i.maxLength = 60;
      i.value = t(S[item[0]]);
      i.setAttribute("aria-label", t(item[1]));
      i.addEventListener("input", () => set(item[0], i.value));
      box.append(i);
    },
    startup(item, box) {
      const paint = (on) => [...box.children].forEach((b, i) => b.setAttribute("aria-pressed", (i === 0) === on));
      for (const [v, label] of ONOFF) {
        const b = el("button", "chip", t(label));
        b.addEventListener("click", async () => {
          try { await invoke("set_startup", { enabled: v === "on" }); } catch (e) { window.__couched.toast(t("Réglage impossible : ") + e, 4000); }
          paint(await invoke("get_startup"));
        });
        box.append(b);
      }
      invoke("get_startup").then(paint, () => {});
    },
    // Le dossier se choisit dans un écran à part (picker) : un bouton ici, plus « Retirer » s'il y en a un.
    folder(item, box) {
      const name = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
      const pick = el("button", "chip", S[item[0]] ? "📁 " + name(S[item[0]]) : t("Localiser"));
      pick.addEventListener("click", () => picker.open(item[0], pick));
      box.append(pick);
      if (S[item[0]]) {
        const off = el("button", "chip", t("Retirer"));
        off.addEventListener("click", () => { set(item[0], ""); show(tab); window.__couched.focus(content.querySelector(`[data-key-folder="${item[0]}"]`)); });
        box.append(off);
      }
      pick.dataset.keyFolder = item[0];
    },
    wallpaper(item, box) {
      box.classList.add("thumbs");
      for (const [id, [label, css]] of Object.entries(WALLPAPERS)) {
        const b = option(item, id, label, "thumb");
        b.style.background = css.replace(/(\d+)(vw|vh)/g, (_, n, u) => n * 0.12 + u);
        box.append(b);
      }
      pictures(item, box);
    },
  };

  // Miniatures chargées l'une après l'autre, pour ne pas garder toutes les photos en mémoire.
  async function pictures(item, box) {
    const token = ++thumbToken, alive = () => token === thumbToken;
    const note = el("p", "note", t("Chargement…"));
    setTimeout(() => box.after(note), 0);
    const names = await invoke("list_pictures").catch(() => []);
    if (!alive()) return;
    if (names.length) note.remove();
    else note.textContent = t("Aucune photo");
    for (const name of names) {
      try {
        const bmp = await createImageBitmap(new Blob([await invoke("read_picture", { name })]), { resizeWidth: 320, resizeQuality: "medium" });
        if (!alive()) return bmp.close();
        const c = el("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d").drawImage(bmp, 0, 0);
        bmp.close();
        const b = option(item, "pic:" + name, "", "thumb");
        b.setAttribute("aria-label", name);
        b.append(c);
        box.append(b);
      } catch (e) {} // Fichier illisible : on passe au suivant.
      if (!alive()) return;
    }
  }

  // ------------------------------------------------------------ choix d'un dossier
  // Plein écran : les lecteurs, puis leurs dossiers. B remonte d'un cran, puis ferme.
  const picker = (() => {
    const box = $("#picker"), list = $("#picker-list"), where = $("#picker-path");
    const ICON = {
      disk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="17" cy="12" r="1.2" fill="currentColor"/></svg>',
      usb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="7" y="9" width="10" height="13" rx="2"/><path d="M9 9V3h6v6M11 5.5h.01M13 5.5h.01"/></svg>',
      network: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5h.01M8 17.5h.01"/></svg>',
      optical: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>',
      dir: '<svg viewBox="0 0 24 24" fill="currentColor" opacity=".85"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
      ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M5 12l5 5 9-10"/></svg>',
    };
    let key = null, from = null, path = "", token = 0, done = null;
    const isDrive = (p) => /^[A-Z]:\\?$/i.test(p);
    const parent = (p) => (isDrive(p) ? "" : p.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "") || "").replace(/^([A-Z]:)$/i, "$1\\");
    const KINDS = { disk: "Disque", usb: "USB", network: "Réseau", optical: "DVD" };
    function row(icon, label, cls, click, sub) {
      const b = el("button", "dir" + (cls ? " " + cls : ""));
      b.innerHTML = ICON[icon];
      const text = el("span", "", label);
      if (sub) text.append(el("small", "", sub));
      b.append(text);
      b.addEventListener("click", click);
      list.append(b);
      return b;
    }
    async function draw(p, focusPath) {
      const me = ++token;
      const dirs = await invoke("list_dirs", { path: p || null }).catch(() => null);
      if (me !== token) return;
      if (!dirs && p && focusPath && !path) return draw("", null); // Dossier enregistré disparu : on repart des lecteurs.
      path = p;
      where.textContent = p || "";
      list.replaceChildren();
      list.scrollTop = 0;
      let first = p ? row("ok", t("Choisir"), "pick", () => { set(key, path); close(true); }) : null, target = null;
      for (const d of dirs || []) {
        const b = p ? row("dir", d.name, "", () => draw(d.path))
          : row(ICON[d.kind] ? d.kind : "disk", d.label || d.name, "drive", () => draw(d.path), [d.label && d.name, t(KINDS[d.kind] || "Disque")].filter(Boolean).join(" · "));
        b.dataset.path = d.path;
        first = first || b;
        if (d.path === focusPath) target = b;
      }
      if (!dirs || !dirs.length) list.append(el("p", "note", t(dirs ? "Aucun dossier" : "Accès refusé")));
      window.__couched.focus(target || first || list);
    }
    function close(chosen = false) {
      token++;
      box.hidden = true;
      list.replaceChildren();
      // Ouvert depuis les réglages : on y revient. Sinon (tuile Films), on rend la main.
      if (!panel.hidden) show(tab);
      window.__couched.focus((!panel.hidden && content.querySelector(`[data-key-folder="${key}"]`)) || from);
      const then = done;
      key = done = null;
      then?.(chosen);
    }
    return {
      get shown() { return !box.hidden; },
      open(k, button, then) {
        key = k;
        from = button;
        done = then || null;
        path = "";
        box.hidden = false;
        // On repart du dossier déjà choisi, s'il existe encore.
        draw(S[k] ? parent(S[k]) : "", S[k]);
      },
      back() {
        if (box.hidden) return false;
        if (!path) close();
        else draw(parent(path), path);
        return true;
      },
    };
  })();

  function show(i) {
    tab = (i + SECTIONS.length) % SECTIONS.length;
    thumbToken++;
    resetArmed = false;
    [...tabs.children].forEach((t, n) => t.setAttribute("aria-selected", n === tab));
    content.replaceChildren();
    content.scrollTop = 0;
    for (const item of SECTIONS[tab][1]) {
      const box = el("div", "options");
      content.append(el("h3", "", t(item[1])), box);
      BUILD[item[2]](item, box);
    }
    const reset = el("button", "chip reset", t("Réinitialiser"));
    reset.addEventListener("click", () => {
      if (!resetArmed) { resetArmed = true; reset.textContent = t("Confirmer ?"); return; }
      Object.assign(S, defaults);
      localStorage.removeItem(KEY);
      apply();
      show(tab);
      window.__couched.focus(tabs.children[tab]);
    });
    content.append(reset);
  }
  SECTIONS.forEach(([name], i) => {
    const b = el("button", "tab", t(name));
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => show(i));
    tabs.append(b);
  });
  // La langue a changé pendant que le panneau est ouvert : on le réécrit sans perdre la sélection.
  function relabel() {
    [...tabs.children].forEach((b, i) => (b.textContent = t(SECTIONS[i][0])));
    setTimeout(() => {
      if (panel.hidden) return;
      show(tab);
      window.__couched.focus(content.querySelector('[data-key="lang"][aria-pressed="true"]') || tabs.children[tab]);
    });
  }
  // Garde l'option sélectionnée visible dans la liste qui défile.
  content.addEventListener("focusin", (e) => e.target.scrollIntoView({ block: "center", behavior: +S.motion ? "smooth" : "auto" }));

  window.__couchedSettings = {
    prefs,
    ready: apply(),
    get isOpen() { return !panel.hidden; },
    open() { panel.hidden = false; show(tab); window.__couched.focus(tabs.children[tab]); },
    get picking() { return picker.shown; },
    get: (k) => S[k],
    // Choix d'un dossier hors des réglages ; `then(choisi)` à la fermeture.
    pickFolder: (k, from, then) => picker.open(k, from, then),
    pickBack: () => picker.back(),
    close() { thumbToken++; panel.hidden = true; content.replaceChildren(); window.__couched.focus($("#gear")); },
    turn(d) { show(tab + d); window.__couched.focus(tabs.children[tab]); },
  };
  $("#gear").addEventListener("click", window.__couchedSettings.open);
  setInterval(tick, 1000);
})();
