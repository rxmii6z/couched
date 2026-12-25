// Couched : films du dossier choisi dans les réglages. Grille d'affiches, fiche, lecteur.
// Titre, résumé et affiche viennent de Wikipédia (API publique, sans clé), gardés en cache.
(() => {
  const { t } = window.__couchedI18n;
  const $ = (s) => document.querySelector(s);
  const invoke = (c, a) => window.__TAURI_INTERNALS__.invoke(c, a);
  const lang = () => (window.__COUCHED_PREFS?.lang === "en" ? "en" : window.__COUCHED_PREFS?.lang || "fr");
  const store = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } };
  const META_KEY = "couched.films.meta", POS_KEY = "couched.films.pos";
  const meta = store(META_KEY, {}), pos = store(POS_KEY, {});
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  let films = [], current = null, loadedDir;

  // ------------------------------------------------------------ animations
  // Durées suivies du réglage « Transitions » du lanceur (0 : aucune animation).
  const speed = () => { const m = window.__COUCHED_PREFS?.motion; return m === undefined ? 1 : Math.min(1.6, m / 150); };
  document.documentElement.style.setProperty("--m", speed());
  const EASE = "cubic-bezier(.2, .8, .2, 1)";
  function anim(el, frames, ms, opts = {}) {
    const d = ms * speed();
    if (!el || !d) return Promise.resolve();
    return el.animate(frames, { duration: d, easing: EASE, fill: "backwards", ...opts }).finished.catch(() => {});
  }
  // Éléments qui arrivent l'un après l'autre, en montant.
  function rise(els, step = 45, from = "2.5vh") {
    els.filter(Boolean).forEach((el, i) => anim(el, [{ opacity: 0, transform: `translateY(${from})` }, { opacity: 1, transform: "none" }], 420, { delay: i * step * speed() }));
  }
  // Disparition, puis `hidden`.
  async function vanish(el, frames, ms) {
    await anim(el, frames || [{ opacity: 1 }, { opacity: 0 }], ms || 200, { fill: "forwards" });
    el.hidden = true;
    el.getAnimations().forEach((a) => a.cancel());
  }

  // ------------------------------------------------------------ nom de fichier → titre et année
  const JUNK = /\b(2160p|1080p|720p|576p|480p|4k|uhd|hdr\d*|dv|10bit|bluray|blu-ray|bdrip|brrip|bdremux|remux|webrip|web-dl|webdl|web|hdtv|dvdrip|dvd|hdlight|x264|x265|h264|h265|hevc|avc|aac\d*|ac3|eac3|ddp?\d?|dts\S*|truehd|atmos|multi|vff|vfq|vfi|vf2|vf|vostfr|vo|truefrench|french|subfrench|english|proper|repack|extended|unrated|remastered|imax|internal|complete)\b.*$/i;
  function guess(f) {
    let s = /^(movie|film|video|sample|vts_\d+)/i.test(f.file) || f.file.length < 3 ? f.folder : f.file;
    s = s.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
    let year = null;
    const y = [...s.matchAll(/(?:^|[\s(\[])((?:19|20)\d{2})(?=$|[\s)\]])/g)].find((m) => m.index > 0);
    if (y) { year = y[1]; s = s.slice(0, y.index); }
    s = s.replace(/[\[(].*$/, "").replace(JUNK, "").replace(/[\s-]+$/, "").trim();
    return { title: s || f.file, year };
  }

  // ------------------------------------------------------------ Wikipédia
  const HEADERS = { "Api-User-Agent": "Couched (https://github.com/rxmii6z/couched)" };
  async function wiki(site, params) {
    const q = new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*", ...params });
    const r = await fetch(`https://${site}.wikipedia.org/w/api.php?${q}`, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(r.status);
    return (await r.json()).query?.pages || [];
  }
  const POSTER = { prop: "pageimages|description|extracts|langlinks", piprop: "thumbnail", pithumbsize: "500", pilicense: "any",
    exintro: "1", explaintext: "1", exsentences: "5", exlimit: "max", lllimit: "max" };
  const clean = (title) => title.replace(/\s*\((?:film|[^)]*film[^)]*)\)$/i, "");
  // Une page de film, de préférence de la bonne année.
  const words = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  // Part des mots du titre de la page présents dans le nom du fichier.
  const match = (page, title) => { const a = words(clean(page)), b = new Set(words(title)); return a.length ? a.filter((w) => b.has(w)).length / a.length : 0; };
  function pick(pages, { title, year }) {
    const films = pages
      .filter((p) => /\bfilm\b|\bmovie\b/i.test(p.description || "") && !/festival|award|series|soundtrack|novel|character|franchise/i.test(p.description || ""))
      .filter((p) => match(p.title, title) >= 0.5)
      .sort((a, b) => a.index - b.index);
    return films.find((p) => !year || ((p.description || "") + (p.extract || "")).includes(year)) || (year ? null : films[0]) || null;
  }
  async function lookup({ title, year }) {
    const search = (site) => wiki(site, { generator: "search", gsrsearch: `${title} ${year || ""} film`.trim(), gsrlimit: "5", ...POSTER, lllang: site === "en" ? "fr" : "en" });
    // L'affiche n'est que sur la Wikipédia anglaise : on y cherche d'abord.
    let en = pick(await search("en"), { title, year }), fr = null;
    if (!en) {
      fr = pick(await search("fr"), { title, year });
      const link = fr?.langlinks?.[0]?.title;
      if (link) en = (await wiki("en", { titles: link, ...POSTER, lllang: "fr" }))[0] || null;
    } else if (lang() === "fr" && en.langlinks?.[0]?.title) {
      fr = (await wiki("fr", { titles: en.langlinks[0].title, ...POSTER, lllang: "en" }))[0] || null;
    }
    const page = (lang() === "fr" && fr) || en || fr;
    if (!page) return null;
    return {
      title: clean(page.title),
      year: year || ((page.description || "").match(/(?:19|20)\d{2}/) || [])[0] || null,
      desc: (page.extract || "").replace(/\n+/g, " "),
      poster: en?.thumbnail?.source || fr?.thumbnail?.source || null,
    };
  }
  // Une recherche à la fois, pour rester discret avec Wikipédia. Échec : on réessaie dans une semaine.
  let queue = Promise.resolve();
  function fetchMeta(f) {
    const key = f.path, known = meta[key];
    if (known && (known.title || Date.now() - known.at < 7 * 864e5) && known.lang === lang()) return;
    queue = queue.then(async () => {
      try {
        const m = await lookup(guess(f));
        meta[key] = m ? { ...m, lang: lang() } : { at: Date.now(), lang: lang() };
      } catch (e) { return; } // hors ligne : on réessaiera au prochain passage
      save(META_KEY, meta);
      paint(f);
    });
  }

  // ------------------------------------------------------------ affichage
  const info = (f) => ({ ...guess(f), ...(meta[f.path]?.title ? meta[f.path] : {}) });
  function poster(el, f) {
    const m = info(f), url = m.poster ? `url("${m.poster}")` : "";
    // Affiche trouvée après coup : elle apparaît en fondu une fois chargée.
    if (url && el.style.backgroundImage !== url && el.isConnected) {
      const img = new Image();
      img.onload = () => anim(el, [{ filter: "brightness(.2) blur(.6vw)" }, { filter: "none" }], 600);
      img.src = m.poster;
    }
    el.style.backgroundImage = url;
    el.classList.toggle("none", !m.poster);
    el.dataset.title = m.title;
  }
  function paint(f) {
    const b = $(`.film[data-i="${films.indexOf(f)}"]`);
    if (b) { poster(b.querySelector(".poster"), f); b.querySelector(".name").textContent = info(f).title; }
    if (current === f) showDetail(f, false);
  }
  function progress(f) {
    const p = pos[f.path];
    return p && p.d ? Math.min(1, p.t / p.d) : 0;
  }
  function grid() {
    $("#grid").replaceChildren(...films.map((f, i) => {
      const b = document.createElement("button"), p = document.createElement("span"), n = document.createElement("div");
      b.className = "film";
      b.dataset.i = i;
      p.className = "poster";
      n.className = "name";
      poster(p, f);
      n.textContent = info(f).title;
      const done = progress(f);
      if (done > 0.02) { const s = document.createElement("i"); s.className = "seen"; s.style.width = done * 100 + "%"; p.append(s); }
      b.append(p, n);
      b.addEventListener("click", () => showDetail(f, true, b));
      return b;
    }));
  }
  function enterGrid() {
    rise([$("#heading"), ...[...document.querySelectorAll(".film")].slice(0, 24)], 30, "3vh");
  }

  // `from` : la tuile de la grille (l'affiche s'agrandit jusqu'à sa place) ou "player" (retour du lecteur).
  function showDetail(f, focus, from) {
    current = f;
    const m = info(f), p = pos[f.path], wasHidden = $("#detail").hidden;
    const start = from instanceof Element ? from.querySelector(".poster").getBoundingClientRect() : null;
    if (!$("#grid-view").hidden) vanish($("#grid-view"), [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.97)" }], 260);
    $("#detail").hidden = false;
    poster($("#d-poster"), f);
    $("#backdrop").style.backgroundImage = m.poster ? `url("${m.poster}")` : "";
    $("#backdrop").classList.toggle("on", !!m.poster);
    $("#d-title").textContent = m.title;
    const resume = p && p.t > 30;
    $("#meta").textContent = [m.year, p?.d ? Math.round(p.d / 60) + " min" : "",
      resume ? t("Reste {n} min").replace("{n}", Math.max(1, Math.round((p.d - p.t) / 60))) : ""].filter(Boolean).join("  ·  ");
    $("#d-progress").hidden = !resume;
    if (resume) $("#d-progress i").style.width = (p.t / p.d) * 100 + "%";
    $("#desc").textContent = m.desc || "";
    $("#play span").textContent = t(resume ? "Reprendre" : "Lire");
    $("#restart").hidden = !resume;
    if (focus) window.__couched.focus($("#play"));
    if (!wasHidden && !from) return; // simple mise à jour (infos arrivées de Wikipédia)
    const dp = $("#d-poster");
    if (start) {
      // L'affiche part de sa place dans la grille.
      const end = dp.getBoundingClientRect();
      anim(dp, [{ transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width})`, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" }], 520);
    } else anim(dp, [{ opacity: 0, transform: "scale(.94)" }, { opacity: 1, transform: "none" }], 450);
    rise([$("#d-title"), $("#meta"), $("#d-progress"), $("#desc"), $("#actions")], 55);
  }
  function showGrid() {
    const was = current;
    current = null;
    vanish($("#detail"), [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(3vw)" }], 220);
    $("#backdrop").classList.remove("on");
    $("#grid-view").hidden = false;
    grid();
    const back = (was && $(`.film[data-i="${films.indexOf(was)}"]`)) || $(".film");
    anim($("#grid-view"), [{ opacity: 0, transform: "scale(1.03)" }, { opacity: 1, transform: "none" }], 380);
    if (back) anim(back.querySelector(".poster"), [{ transform: "scale(1.25)", opacity: .4 }, { transform: "scale(1.06)", opacity: 1 }], 480);
    window.__couched.focus(back);
  }

  // ------------------------------------------------------------ lecteur
  // Commandes à la manette (voir handle) ; nav.js lui passe la main tant que le lecteur est ouvert.
  const playerEl = $("#player"), video = $("#video"), bar = $("#bar"), ctls = [...document.querySelectorAll("#controls button")];
  const PLAY_BTN = ctls.indexOf($("#c-play"));
  let lastSave = 0, soundChecked = false, uiTimer = 0, zone = "bar", btn = PLAY_BTN, scrub = null, scrubTimer = 0, streak = 0, lastStep = 0;
  const playing = () => !playerEl.hidden;
  const clock = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };

  // Source : le fichier lu directement, ou le flux converti par FFmpeg (src/stream.rs). Un flux converti
  // repart de zéro à chaque recherche : `base` est sa position de départ dans le film.
  let source = { direct: true, url: null, duration: 0 }, base = 0, playToken = 0;
  const now = () => (source.direct ? 0 : base) + video.currentTime;
  const dur = () => (source.direct && Number.isFinite(video.duration) && video.duration) || source.duration || 0;
  const fileUrl = (f) => "http://media.localhost/" + encodeURIComponent(f.path.replace(/\\/g, "/")).replace(/%2F/g, "/").replace(/%3A/g, ":");
  const canHevc = () => { try { return MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L93.B0"'); } catch (e) { return false; } };
  async function describe(f, force) {
    try { return await invoke("media_info", { path: f.path, hevc: canHevc(), force, lang: lang() }); }
    catch (e) { return force ? null : { direct: true, url: null, duration: 0 }; } // FFmpeg absent : on tente la lecture directe.
  }
  function startAt(at) {
    if (source.direct) { video.src = fileUrl(current); video.currentTime = at; }
    else { base = at; video.src = source.url + "?t=" + at.toFixed(1); }
    video.play().catch(() => {});
  }
  function seekTo(at) {
    at = Math.min(Math.max(0, at), Math.max(0, dur() - 1));
    if (source.direct) video.currentTime = at;
    else {
      const paused = video.paused, token = playToken;
      startAt(at);
      spinner(true);
      // Le flux repart en lecture : on le remet en pause, sauf si on est passé à un autre film entre-temps.
      if (paused) video.addEventListener("playing", () => { if (token === playToken) video.pause(); }, { once: true });
    }
  }
  // La lecture directe a échoué (image ou son illisible) : on passe au flux converti, au même endroit.
  async function convert() {
    if (!source.direct || !playing()) return false;
    const at = now(), token = playToken, info = await describe(current, true);
    if (!info || token !== playToken || !playing()) return !!info;
    source = info;
    soundChecked = false;
    startAt(at);
    spinner(true);
    return true;
  }

  async function play(fromStart) {
    const f = current, p = pos[f.path], token = ++playToken;
    // On reprend quelques secondes avant, pour retrouver le fil.
    const at = !fromStart && p ? Math.max(0, p.t - 5) : 0;
    $("#p-title").textContent = info(f).title;
    // La fiche s'éloigne, le noir arrive, puis l'image.
    vanish($("#detail"), [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(1.04)" }], 300);
    $("#backdrop").classList.remove("on");
    playerEl.hidden = false;
    anim(playerEl, [{ opacity: 0 }, { opacity: 1 }], 380);
    video.style.opacity = 0;
    video.addEventListener("playing", () => anim(video, [{ opacity: 0, transform: "scale(1.02)" }, { opacity: 1, transform: "none" }], 700).then(() => {}), { once: true });
    video.addEventListener("playing", () => (video.style.opacity = ""), { once: true });
    spinner(true);
    soundChecked = false;
    scrub = null;
    zone = "bar";
    btn = PLAY_BTN;
    document.activeElement?.blur();
    showUi();
    source = await describe(f, false);
    if (token !== playToken || !playing()) return;
    startAt(at);
  }
  function stop() {
    remember(true);
    playToken++;
    clearTimeout(uiTimer);
    clearTimeout(scrubTimer);
    scrub = null;
    video.pause();
    video.removeAttribute("src");
    video.load();
    playerEl.hidden = true;
    playerEl.classList.remove("ui");
  }
  let exiting = false;
  async function exit() {
    if (exiting) return;
    exiting = true;
    remember(true);
    video.pause();
    await anim(playerEl, [{ opacity: 1 }, { opacity: 0 }], 260, { fill: "forwards" });
    stop();
    playerEl.getAnimations().forEach((a) => a.cancel());
    exiting = false;
    showDetail(current, true, "player");
  }
  function remember(force) {
    const f = current;
    const d = dur(), at = now();
    if (!f || !d || (!force && Date.now() - lastSave < 5000)) return;
    lastSave = Date.now();
    // Presque fini : vu, on repartira du début.
    if (at > d - Math.min(180, d * 0.1)) delete pos[f.path];
    else pos[f.path] = { t: Math.floor(at), d: Math.floor(d) };
    save(POS_KEY, pos);
  }

  // Commandes à l'écran : visibles en pause, cachées après 4 s de lecture sans toucher à rien.
  function showUi() {
    playerEl.classList.add("ui");
    clearTimeout(uiTimer);
    if (!video.paused && scrub === null) uiTimer = setTimeout(hideUi, 4000);
    render();
  }
  function hideUi() {
    if (video.paused || scrub !== null) return;
    playerEl.classList.remove("ui");
    zone = "bar";
    btn = PLAY_BTN;
  }
  function render() {
    if (!playing()) return;
    const d = dur(), at = scrub ?? now(), off = source.direct ? 0 : base, pct = (x) => (d ? Math.min(100, (x / d) * 100) : 0) + "%";
    let buffered = 0;
    for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 1) buffered = Math.max(buffered, off + video.buffered.end(i));
    $("#buf").style.width = pct(buffered);
    $("#done").style.width = $("#knob").style.left = pct(at);
    $("#tip").hidden = scrub === null;
    $("#tip").style.left = pct(at);
    $("#tip").textContent = clock(at);
    $("#t-now").textContent = clock(at);
    $("#t-left").textContent = d ? "-" + clock(d - at) : "";
    const end = new Date(Date.now() + Math.max(0, d - at) * 1000);
    $("#t-end").textContent = d ? t("Fin à {h}").replace("{h}", end.toLocaleTimeString(window.__couchedI18n.locale, { hour: "2-digit", minute: "2-digit" })) : "";
    playerEl.classList.toggle("paused", video.paused);
    bar.classList.toggle("focus", zone === "bar");
    ctls.forEach((b, i) => b.classList.toggle("focus", zone === "buttons" && i === btn));
    playerEl.classList.toggle("scrubbing", scrub !== null);
    seekHint();
  }

  // Gauche / droite : 10 s, puis 30 s et 60 s si on insiste. La vidéo ne bouge qu'une fois la position choisie.
  function seekBy(dir, fixed) {
    const at = performance.now();
    streak = at - lastStep < 450 ? streak + 1 : 0;
    lastStep = at;
    const step = fixed || (streak < 6 ? 10 : streak < 16 ? 30 : 60), d = dur();
    scrub = Math.min(Math.max(0, (scrub ?? now()) + dir * step), Math.max(0, d - 1));
    showUi();
    clearTimeout(scrubTimer);
    scrubTimer = setTimeout(commit, 700);
  }
  function commit() {
    clearTimeout(scrubTimer);
    if (scrub === null) return;
    const to = scrub;
    scrub = null;
    seekTo(to);
    showUi();
  }
  function togglePause() {
    commit();
    const was = video.paused;
    if (was) video.play().catch(() => {}); else video.pause();
    flash(was ? "play" : "pause");
    showUi();
  }
  // Grand symbole au centre, qui grossit et s'efface (lecture, pause).
  function flash(kind) {
    const el = $("#flash");
    el.dataset.kind = kind;
    anim(el, [{ opacity: 1, transform: "translate(-50%, -50%) scale(.7)" }, { opacity: 0, transform: "translate(-50%, -50%) scale(1.25)" }], 650, { fill: "none", easing: "ease-out" });
  }
  // Rond qui tourne quand la vidéo attend des données.
  let spinTimer = 0;
  function spinner(on) {
    clearTimeout(spinTimer);
    // Petit délai : pas de clignotement pour une attente très courte.
    if (on) spinTimer = setTimeout(() => $("#spin").classList.add("on"), 250);
    else $("#spin").classList.remove("on");
  }
  for (const ev of ["waiting", "seeking"]) video.addEventListener(ev, () => spinner(true));
  for (const ev of ["playing", "seeked", "canplay", "pause"]) video.addEventListener(ev, () => spinner(false));
  // Décalage choisi pendant une recherche (« +30 s »), du côté où l'on va.
  function seekHint() {
    const el = $("#jump");
    if (scrub === null) { el.classList.remove("on"); return; }
    const delta = Math.round(scrub - now());
    const abs = Math.abs(delta);
    el.textContent = (delta >= 0 ? "+" : "−") + (abs < 60 ? abs + " s" : clock(abs));
    el.classList.toggle("left", delta < 0);
    el.classList.add("on");
  }
  const ACTIONS = {
    "c-restart": () => { seekTo(0); showUi(); },
    "c-back": () => { seekTo(now() - 10); pulse("c-back"); showUi(); },
    "c-play": () => { pulse("c-play"); togglePause(); },
    "c-fwd": () => { seekTo(now() + 10); pulse("c-fwd"); showUi(); },
    "c-exit": exit,
  };
  const pulse = (id) => anim($("#" + id), [{ transform: "scale(.85)" }, { transform: "scale(1.08)" }], 260, { fill: "none" });
  ctls.forEach((b, i) => b.addEventListener("click", (e) => { e.stopPropagation(); btn = i; ACTIONS[b.id](); }));

  function handle(action) {
    const visible = playerEl.classList.contains("ui"), inButtons = visible && zone === "buttons";
    switch (action) {
      case "a": inButtons ? ctls[btn].click() : togglePause(); break;
      case "x": togglePause(); break;
      case "left": case "right": {
        const dir = action === "left" ? -1 : 1;
        if (inButtons) { btn = Math.min(ctls.length - 1, Math.max(0, btn + dir)); showUi(); } else seekBy(dir);
        break;
      }
      case "lb": seekBy(-1, 60); break;
      case "rb": seekBy(1, 60); break;
      case "down": if (visible) zone = "buttons"; showUi(); break;
      case "up": zone = "bar"; showUi(); break;
      case "y": window.__couched.toast([clock(now()) + " / " + clock(dur()), source.direct ? "" : "FFmpeg", video.videoHeight ? video.videoHeight + "p" : ""].filter(Boolean).join("  ·  "), 2500); break;
      case "b":
        // Recherche en cours : annulée. Commandes affichées pendant la lecture : cachées. Sinon : on quitte.
        if (scrub !== null) { clearTimeout(scrubTimer); scrub = null; showUi(); }
        else if (visible && !video.paused) { playerEl.classList.remove("ui"); clearTimeout(uiTimer); zone = "bar"; btn = PLAY_BTN; }
        else exit();
        break;
      default: return false;
    }
    return true;
  }
  window.__couchedPlayer = { get active() { return playing(); }, handle, get state() { return { direct: source.direct, t: now(), d: dur() }; } };

  // Clavier et souris, pour qui n'a pas de manette sous la main.
  const KEYMAP = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Enter: "a", " ": "x", Escape: "b", Backspace: "b", PageUp: "lb", PageDown: "rb" };
  addEventListener("keydown", (e) => {
    if (!playing() || !e.isTrusted || !KEYMAP[e.key]) return;
    e.preventDefault();
    handle(KEYMAP[e.key]);
  }, true);
  let mouseAt = "";
  playerEl.addEventListener("mousemove", (e) => { const at = e.screenX + "," + e.screenY; if (at !== mouseAt) { mouseAt = at; showUi(); } });
  video.addEventListener("click", togglePause);
  bar.addEventListener("click", (e) => {
    e.stopPropagation();
    const r = bar.getBoundingClientRect();
    if (dur()) { seekTo(((e.clientX - r.left) / r.width) * dur()); showUi(); }
  });

  // Commandes cachées : rien à redessiner.
  for (const ev of ["timeupdate", "progress", "durationchange"]) video.addEventListener(ev, () => { if (playerEl.classList.contains("ui")) render(); });
  video.addEventListener("play", showUi);
  // Pause (bouton, changement d'app) : position enregistrée tout de suite.
  video.addEventListener("pause", () => { remember(true); showUi(); });
  addEventListener("pagehide", () => remember(true));
  document.addEventListener("visibilitychange", () => remember(true));
  video.addEventListener("timeupdate", () => {
    remember(false);
    // Pistes AC-3 / DTS : l'image passe mais pas le son.
    if (!soundChecked && video.currentTime > 6) {
      soundChecked = true;
      if (video.webkitAudioDecodedByteCount === 0) convert().then((ok) => ok || window.__couched.toast("🔇", 3000));
    }
  });
  video.addEventListener("ended", () => { remember(true); exit(); });
  // Image non décodée (HEVC sans l'extension de Windows) : le son passe sur un écran noir.
  video.addEventListener("timeupdate", () => { if (video.currentTime > 2 && !video.videoWidth) unsupported(); });
  video.addEventListener("error", unsupported);
  async function unsupported() {
    if (!playing() || exiting) return;
    if (source.direct && await convert()) return;
    if (!playing()) return;
    stop();
    window.__couched.toast(t("Format illisible"), 3000);
    showDetail(current, false, "player");
    setTimeout(() => window.__couched.focus($("#external")), 150);
  }

  $("#play").addEventListener("click", () => play(false));
  $("#restart").addEventListener("click", () => play(true));
  $("#external").addEventListener("click", () => invoke("open_external", { path: current.path }).catch((e) => window.__couched.toast(String(e), 3000)));

  // B : lecteur → fiche → grille → accueil (géré par nav.js).
  function back() {
    if (playing()) { exit(); return true; }
    if (current) { showGrid(); return true; }
    return false;
  }
  window.__couchedBack = back;

  // ------------------------------------------------------------ chargement
  async function load() {
    $("#heading").textContent = t("Films");
    $("#play span").textContent = t("Lire");
    $("#restart span").textContent = t("Début");
    $("#external span").textContent = t("Autre lecteur");
    const dir = loadedDir = store("couched.settings", {}).films_dir;
    try { films = dir ? await invoke("list_films", { dir }) : []; } catch (e) { films = []; }
    $("#empty").hidden = films.length > 0;
    $("#empty").textContent = t(dir ? "Aucun film" : "Aucun dossier");
    grid();
    enterGrid();
    window.__couched.focus($(".film"));
    films.forEach(fetchMeta);
  }
  addEventListener("DOMContentLoaded", load);
  // Dossier changé dans les réglages pendant que la page restait ouverte en arrière-plan.
  addEventListener("focus", () => { if (store("couched.settings", {}).films_dir !== loadedDir && !playing()) { current = null; $("#detail").hidden = true; $("#grid-view").hidden = false; load(); } });
})();
