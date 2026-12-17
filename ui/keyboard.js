// Couched : clavier à l'écran (AZERTY ou QWERTY), utilisable à la manette ou à la souris du pavé tactile.
// Chargé avant nav.js, qui lui transmet les boutons tant qu'il est ouvert.
//
// Tout est construit avec createElement (pas d'innerHTML) et isolé dans un shadow root :
// certains sites interdisent le HTML injecté, et leur CSS ne doit pas déformer le clavier.
(() => {
  if (window.__couchedKb || window.top !== window) return;

  const { t } = window.__couchedI18n;
  const chars = (s) => [...s].map((c) => ({ label: c, text: c }));
  const K = (label, action, grow = 1) => ({ label, action, grow });
  const bottom = (other) => [
    K(other, "page", 1.6), ...chars("@."), { label: "espace", text: " ", grow: 4 },
    { label: ".com", text: ".com", grow: 1.3 }, K("Voir", "reveal", 1.3), K("Valider", "enter", 2), K("Fermer", "close", 1.6),
  ];
  const letters = (a, b, c) => [
    chars("1234567890"), chars(a), chars(b),
    [K("⇧", "shift", 1.5), ...chars(c), K("⌫", "delete", 1.5)],
    bottom("é #+="),
  ];
  const LAYOUTS = {
    azerty: letters("azertyuiop", "qsdfghjklm", "wxcvbn'-_"),
    qwerty: letters("qwertyuiop", "asdfghjkl'", "zxcvbnm-_"),
  };
  const PAGES = {
    letters: LAYOUTS.azerty,
    symbols: [
      chars("éèêëàâçùûôîï"), chars("!?,;:/\\|&#%*"), chars("+=<>()[]{}\"~"),
      [...chars("€$£^`°§œ"), K("⌫", "delete", 1.5)],
      bottom("abc"),
    ],
  };

  const CSS = `
    :host{all:initial}
    .kb{position:fixed;left:50%;bottom:3vh;transform:translateX(-50%);width:min(1180px,94vw);z-index:2147483647;
      box-sizing:border-box;padding:18px;border-radius:22px;background:rgba(16,18,26,.97);color:#f4f5f8;
      box-shadow:0 20px 70px rgba(0,0,0,.7);font:600 26px/1 "Segoe UI",system-ui,sans-serif;user-select:none}
    .preview{height:56px;line-height:56px;padding:0 18px;margin-bottom:12px;border-radius:12px;background:#05060a;
      font-size:28px;font-weight:500;white-space:pre;overflow:hidden;direction:ltr;display:flex;justify-content:flex-end}
    .preview span{margin-right:auto}
    .row{display:flex;gap:8px;margin-top:8px}
    .key{flex:1 1 0;height:60px;display:grid;place-items:center;border-radius:12px;background:#2a2e3c}
    .key.fn{background:#1c1f2a;font-size:20px}
    .key.on{background:#3d5afe}
    .key.sel{background:#fff;color:#0b0d14;box-shadow:0 0 0 4px #6f8cff}
    .help{margin-top:14px;font-size:17px;font-weight:500;opacity:.8;display:flex;flex-wrap:wrap;justify-content:center;gap:8px 26px}
    .hint{display:flex;align-items:center;gap:8px}
    .hint svg{overflow:visible;width:26px;height:26px}
    .pad-text{display:flex;align-items:center;height:26px;padding:0 9px;border-radius:7px;background:#4a4d57;font-size:14px;font-weight:700;line-height:1}`;

  const TEXT_TYPES = new Set(["text", "search", "email", "password", "tel", "url", "number"]);
  function isText(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.tagName === "TEXTAREA" || el.isContentEditable) return true;
    return el.tagName === "INPUT" && TEXT_TYPES.has(el.type);
  }

  // ------------------------------------------------------------ dessins des boutons de manette
  // Formes dessinées dans un carré de 24, centrées sur 12,12 (un caractère de police ne l'est jamais vraiment).
  // [couleur du bouton, couleur du symbole, tracé]
  const ICONS = {
    xbox: {
      a: ["#3fae49", "#fff", "M8 16.6L12 7.4L16 16.6M9.5 13.5H14.5"],
      b: ["#d9443a", "#fff", "M9.1 7.4H12.2A2.25 2.25 0 0 1 12.2 11.9H9.1M12.2 11.9H12.7A2.35 2.35 0 0 1 12.7 16.6H9.1V7.4"],
      x: ["#2f7fd6", "#fff", "M8.4 7.4L15.6 16.6M15.6 7.4L8.4 16.6"],
      y: ["#d9a514", "#fff", "M8 7.4L12 12.4L16 7.4M12 12.4V16.6"],
    },
    ps: {
      a: ["#2b2f3b", "#8fb0ff", "M7.8 7.8L16.2 16.2M16.2 7.8L7.8 16.2"],
      b: ["#2b2f3b", "#ff7b7b", "M12 7.1A4.9 4.9 0 1 1 12 16.9A4.9 4.9 0 1 1 12 7.1Z"],
      x: ["#2b2f3b", "#f2a0d0", "M7.9 7.9H16.1V16.1H7.9Z"],
      y: ["#2b2f3b", "#6fdcb4", "M12 6.9L17 15.6H7Z"],
    },
  };
  const NAMES = { lb: ["LB", "L1"], rb: ["RB", "R1"], start: ["Menu", "Options"], ps: ["PS", "PS"] };

  function icon(name, isPs) {
    const def = ICONS[isPs ? "ps" : "xbox"][name];
    if (!def) return el("pad-text", NAMES[name][isPs ? 1 : 0]);
    const svg = (tag, attrs) => {
      const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const k in attrs) e.setAttribute(k, attrs[k]);
      return e;
    };
    const s = svg("svg", { viewBox: "0 0 24 24", class: "pad-icon", "aria-hidden": "true" });
    s.append(svg("circle", { cx: 12, cy: 12, r: 11.5, fill: def[0] }),
      svg("path", { d: def[2], fill: "none", stroke: def[1], "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
    return s;
  }

  let host, root, box, previewEl, helpEl, field = null;
  let page = "letters", shift = 0, reveal = false, r = 1, c = 0, ps = false;
  let keyEls = [];

  const el = (cls, text) => { const d = document.createElement("div"); d.className = cls; if (text) d.textContent = text; return d; };

  function build() {
    host = document.createElement("div");
    host.id = "couched-keyboard";
    root = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    // Cliquer sur une touche ne doit pas retirer le focus du champ de la page.
    for (const t of ["mousedown", "pointerdown"]) host.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
  }

  function render() {
    box = el("kb");
    const pv = el("preview");
    previewEl = document.createElement("span");
    pv.appendChild(previewEl);
    box.appendChild(pv);
    keyEls = PAGES[page].map((row, ri) => {
      const line = el("row");
      box.appendChild(line);
      return row.map((k, ci) => {
        const d = el("key" + (k.action ? " fn" : ""), shift && k.text && k.text.length === 1 ? k.text.toUpperCase() : t(k.label));
        d.style.flexGrow = k.grow || 1;
        if ((k.action === "shift" && shift) || (k.action === "reveal" && reveal)) d.classList.add("on");
        if (k.action === "shift" && shift === 2) d.textContent = "⇪";
        d.addEventListener("click", (e) => { e.stopPropagation(); r = ri; c = ci; press(); });
        line.appendChild(d);
        return d;
      });
    });
    helpEl = el("help");
    for (const [name, label] of [["a", "taper"], ["x", "effacer"], ["y", "espace"], ["lb", "majuscule"],
      ["rb", "accents et symboles"], ["start", "valider"], ["b", "fermer"]]) {
      const hint = el("hint");
      hint.append(icon(name, ps), t(label));
      helpEl.appendChild(hint);
    }
    box.appendChild(helpEl);
    root.replaceChildren(box);
    select();
    preview();
  }

  function select() {
    r = Math.min(r, keyEls.length - 1);
    c = Math.min(c, keyEls[r].length - 1);
    keyEls.flat().forEach((k) => k.classList.remove("sel"));
    keyEls[r][c].classList.add("sel");
  }

  const value = () => (field.isContentEditable ? field.textContent : field.value);
  function preview() {
    if (!field || !previewEl) return;
    const v = value();
    previewEl.textContent = (field.type === "password" && !reveal ? "•".repeat(v.length) : v) + "|";
  }

  // Les sites modernes recréent parfois le champ pendant la frappe : on suit celui qui a le focus.
  function ensureField() {
    if (!field || !field.isConnected) field = isText(document.activeElement) ? document.activeElement : null;
    if (!field) { close(); return false; }
    if (document.activeElement !== field) field.focus({ preventScroll: true });
    return true;
  }
  function setNative(v) {
    const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(field, v);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function type(text) {
    if (!ensureField()) return;
    if (!document.execCommand("insertText", false, text) && !field.isContentEditable) setNative(field.value + text);
    if (shift === 1) { shift = 0; render(); }
    preview();
  }
  function erase() {
    if (!ensureField()) return;
    if (value() && !document.execCommand("delete") && !field.isContentEditable) setNative(field.value.slice(0, -1));
    preview();
  }
  function enter() {
    if (!ensureField()) return;
    const f = field;
    const opts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const handled = !f.dispatchEvent(new KeyboardEvent("keydown", opts));
    f.dispatchEvent(new KeyboardEvent("keyup", opts));
    close();
    if (!handled && f.form) {
      const submit = f.form.querySelector('[type="submit"],button:not([type])');
      submit ? submit.click() : f.form.requestSubmit();
    }
  }

  function press() {
    select();
    const k = PAGES[page][r][c];
    if (k.text) return type(shift && k.text.length === 1 ? k.text.toUpperCase() : k.text);
    run(k.action);
  }
  function run(action) {
    switch (action) {
      case "shift": shift = (shift + 1) % 3; render(); break;
      case "page": page = page === "letters" ? "symbols" : "letters"; render(); break;
      case "reveal": reveal = !reveal; render(); break;
      case "delete": erase(); break;
      case "enter": enter(); break;
      case "close": close(); break;
    }
  }

  const center = (k) => { const b = k.getBoundingClientRect(); return b.left + b.width / 2; };
  function vertical(d) {
    const x = center(keyEls[r][c]);
    r = (r + d + keyEls.length) % keyEls.length;
    c = keyEls[r].reduce((best, k, i, row) => (Math.abs(center(k) - x) < Math.abs(center(row[best]) - x) ? i : best), 0);
    select();
  }
  function handle(action) {
    const n = keyEls[r].length;
    switch (action) {
      case "up": vertical(-1); break;
      case "down": vertical(1); break;
      case "left": c = (c - 1 + n) % n; select(); break;
      case "right": c = (c + 1) % n; select(); break;
      case "a": press(); break;
      case "b": close(); break;
      case "x": erase(); break;
      case "y": type(" "); break;
      case "lb": run("shift"); break;
      case "rb": run("page"); break;
      case "start": enter(); break;
    }
  }

  function open(target, isPs) {
    if (!isText(target)) return;
    if (!host) build();
    if (field !== target) { page = "letters"; shift = 0; reveal = false; r = 1; c = 0; }
    field = target;
    ps = !!isPs;
    document.documentElement.appendChild(host);
    field.focus({ preventScroll: true });
    render();
  }
  function close() {
    field = null;
    if (host) host.remove();
  }

  addEventListener("input", () => { if (field) preview(); }, true);
  // Un vrai clavier est utilisé : celui de l'écran s'efface.
  addEventListener("keydown", (e) => { if (field && e.isTrusted && e.key.length === 1) close(); }, true);

  window.__couchedKb = {
    open, close, handle, isText, icon,
    set layout(name) { PAGES.letters = LAYOUTS[name] || LAYOUTS.azerty; },
    get isOpen() { return !!field; },
  };
})();
