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
    const m = info(f);
    el.style.backgroundImage = m.poster ? `url("${m.poster}")` : "";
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
      b.addEventListener("click", () => showDetail(f, true));
      return b;
    }));
  }

  function showDetail(f, focus) {
    current = f;
    const m = info(f), p = pos[f.path];
    $("#grid-view").hidden = true;
    $("#detail").hidden = false;
    poster($("#d-poster"), f);
    $("#backdrop").style.backgroundImage = m.poster ? `url("${m.poster}")` : "";
    $("#backdrop").classList.toggle("on", !!m.poster);
    $("#d-title").textContent = m.title;
    $("#meta").textContent = [m.year, p?.d ? Math.round(p.d / 60) + " min" : ""].filter(Boolean).join("  ·  ");
    $("#desc").textContent = m.desc || "";
    const resume = p && p.t > 30;
    $("#play span").textContent = t(resume ? "Reprendre" : "Lire");
    $("#restart").hidden = !resume;
    if (focus) window.__couched.focus($("#play"));
  }
  function showGrid() {
    const was = current;
    current = null;
    $("#detail").hidden = true;
    $("#backdrop").classList.remove("on");
    $("#grid-view").hidden = false;
    grid();
    window.__couched.focus((was && $(`.film[data-i="${films.indexOf(was)}"]`)) || $(".film"));
  }

  // ------------------------------------------------------------ lecteur
  const video = $("#video");
  let lastSave = 0, soundChecked = false;
  function play(fromStart) {
    const f = current, p = pos[f.path];
    video.src = "http://media.localhost/" + encodeURIComponent(f.path.replace(/\\/g, "/")).replace(/%2F/g, "/").replace(/%3A/g, ":");
    video.currentTime = !fromStart && p ? p.t : 0;
    video.hidden = false;
    soundChecked = false;
    video.play().catch(() => {});
    document.activeElement?.blur();
  }
  function stop() {
    remember(true);
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.hidden = true;
  }
  function remember(force) {
    const f = current;
    if (!f || !video.duration || (!force && Date.now() - lastSave < 5000)) return;
    lastSave = Date.now();
    // Presque fini : vu, on repartira du début.
    if (video.currentTime > video.duration - 180) delete pos[f.path];
    else pos[f.path] = { t: Math.floor(video.currentTime), d: Math.floor(video.duration) };
    save(POS_KEY, pos);
  }
  video.addEventListener("timeupdate", () => {
    remember(false);
    // Pistes AC-3 / DTS : l'image passe mais pas le son.
    if (!soundChecked && video.currentTime > 6) {
      soundChecked = true;
      if (video.webkitAudioDecodedByteCount === 0) window.__couched.toast("🔇", 3000);
    }
  });
  video.addEventListener("ended", () => { remember(true); back(); });
  // Image non décodée (HEVC sans l'extension de Windows) : le son passe sur un écran noir.
  video.addEventListener("timeupdate", () => { if (video.currentTime > 2 && !video.videoWidth) unsupported(); });
  video.addEventListener("error", unsupported);
  function unsupported() {
    if (video.hidden) return;
    stop();
    window.__couched.toast(t("Format illisible"), 3000);
    showDetail(current, false);
    setTimeout(() => window.__couched.focus($("#external")), 150); // après que nav.js a quitté le mode lecteur
  }

  $("#play").addEventListener("click", () => play(false));
  $("#restart").addEventListener("click", () => play(true));
  $("#external").addEventListener("click", () => invoke("open_external", { path: current.path }).catch((e) => window.__couched.toast(String(e), 3000)));

  // B : lecteur → fiche → grille → accueil (géré par nav.js).
  function back() {
    if (!video.hidden) { stop(); showDetail(current, true); return true; }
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
    window.__couched.focus($(".film"));
    films.forEach(fetchMeta);
  }
  addEventListener("DOMContentLoaded", load);
  // Dossier changé dans les réglages pendant que la page restait ouverte en arrière-plan.
  addEventListener("focus", () => { if (store("couched.settings", {}).films_dir !== loadedDir && video.hidden) { current = null; $("#detail").hidden = true; $("#grid-view").hidden = false; load(); } });
})();
