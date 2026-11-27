// Agenda CAPES — calendrier partagé (GitHub Pages + Supabase)
(() => {
  "use strict";
  const CFG = window.AGENDA_CONFIG || {};
  const TYPES = [
    ["cours", "Cours / formation"],
    ["revision", "Révision"],
    ["ecrit", "Écrit blanc"],
    ["oral", "Oral blanc"],
    ["reunion", "Réunion du groupe"],
    ["epreuve", "Épreuve du concours"],
    ["autre", "Autre"],
  ];
  const TYPE_LABEL = Object.fromEntries(TYPES);
  const DOW = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
  const $ = (id) => document.getElementById(id);

  // ---------- stockage local (pratique, jamais indispensable) ----------
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  // Session (code + activité) : propre à l'onglet, effacée quand l'onglet ou la fenêtre est fermé.
  const sess = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} },
  };
  store.del("agenda-code"); store.del("agenda-active"); // anciennes versions : le code était gardé dans le navigateur

  const S = {
    view: "week", // vue affichée à chaque ouverture du site
    cursor: startOfDay(new Date()),
    selected: ymd(new Date()),
    events: [],
    hidden: new Set(),
    code: sess.get("agenda-code"),
    me: store.get("agenda-name") || "",
    editing: null,
    selEv: null,
    clip: null, // événement copié, en attente d’être collé
    loading: false,
  };

  try { const h = JSON.parse(store.get("agenda-hidden") || "[]"); if (Array.isArray(h)) S.hidden = new Set(h); } catch (e) {}

  // ---------- Supabase ----------
  async function rpc(fn, args) {
    const key = CFG.supabaseKey || "";
    const headers = { "Content-Type": "application/json", apikey: key };
    if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key;
    const r = await fetch(String(CFG.supabaseUrl || "").replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, {
      method: "POST", headers, body: JSON.stringify(args),
    });
    const text = await r.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) {}
    if (!r.ok) {
      const msg = (body && body.message) || text || ("Erreur " + r.status);
      const err = new Error(msg);
      err.badCode = /code invalide/.test(msg);
      throw err;
    }
    return body;
  }

  // ---------- dates ----------
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function mondayOf(d) { return addDays(startOfDay(d), -((d.getDay() + 6) % 7)); }
  const fmt = (o) => new Intl.DateTimeFormat("fr-FR", o);
  const fMonth = fmt({ month: "long", year: "numeric" });
  const fLong = fmt({ weekday: "long", day: "numeric", month: "long" });
  const fFull = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const fShortM = fmt({ month: "short" });
  const fDayMonth = fmt({ day: "numeric", month: "short" });
  const todayStr = () => ymd(new Date());
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const mins = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const hm = (m) => pad(Math.floor(m / 60)) + ":" + pad(m % 60);

  // ---------- outils ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "style") n.setAttribute("style", v);
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c);
    return n;
  }
  const typeColor = (t) => "--c: var(--t-" + (TYPE_LABEL[t] ? t : "autre") + ")";
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2600);
  }
  function setStatus(msg, warn) {
    const s = $("status");
    if (!msg) { s.hidden = true; return; }
    s.hidden = false; s.textContent = msg; s.classList.toggle("warn", !!warn);
  }
  function timeRange(e) { return !e.start ? "Journée" : e.end ? e.start + "–" + e.end : e.start; }
  function visible() { return S.events.filter((e) => !S.hidden.has(TYPE_LABEL[e.type] ? e.type : "autre")); }
  function cmp(a, b) {
    return (a.date + (a.start || "00:00")).localeCompare(b.date + (b.start || "00:00")) || a.title.localeCompare(b.title);
  }
  function byDay() {
    const m = new Map();
    for (const e of visible()) { if (!m.has(e.date)) m.set(e.date, []); m.get(e.date).push(e); }
    for (const list of m.values()) list.sort(cmp);
    return m;
  }
  function hue(name) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
  function initials(name) {
    const span = el("span", { class: "ini", style: "--av: hsl(" + hue(name) + " 45% 42%)", title: name, "aria-hidden": "true" });
    span.textContent = name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    return span;
  }
  function knownNames() {
    const set = new Set();
    for (const e of S.events) {
      if (e.owner) set.add(e.owner);
      if (e.createdBy && e.createdBy !== "Import ADE") set.add(e.createdBy);
    }
    if (S.me) set.add(S.me);
    return [...set].sort((a, b) => a.localeCompare(b, "fr"));
  }

  // ---------- rendu ----------
  function renderFilters() {
    const f = $("filters"); f.replaceChildren(el("span", { class: "lbl", text: "Types" }));
    for (const [k, label] of TYPES) {
      f.append(el("button", {
        class: "chip", style: typeColor(k), "aria-pressed": String(!S.hidden.has(k)),
        onclick: () => {
          S.hidden.has(k) ? S.hidden.delete(k) : S.hidden.add(k);
          store.set("agenda-hidden", JSON.stringify([...S.hidden]));
          render();
        },
      }, el("span", { class: "sw" }), label));
    }
  }

  function renderPeople() {
    const names = knownNames();
    const av = el("div", { class: "avatars" }, names.slice(0, 8).map(initials));
    $("people").replaceChildren(av, el("span", { text: S.me ? "Connecté·e : " + S.me : "" }));
  }

  function pill(e) {
    return el("button", Object.assign({ class: "pill" + selCls(e), style: typeColor(e.type), title: e.title }, evAttrs(e)),
      e.start ? el("time", { text: e.start }) : null, e.title);
  }

  function renderMonth(map) {
    const board = $("board"); board.replaceChildren();
    const first = new Date(S.cursor.getFullYear(), S.cursor.getMonth(), 1);
    const start = mondayOf(first);
    const last = new Date(S.cursor.getFullYear(), S.cursor.getMonth() + 1, 0);
    const weeks = Math.ceil((((first.getDay() + 6) % 7) + last.getDate()) / 7);
    board.append(el("div", { class: "dow", "aria-hidden": "true" }, DOW.map((d) => el("div", { text: d }))));
    const grid = el("div", { class: "month", role: "grid", "aria-label": fMonth.format(first) });
    const t = todayStr();
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i), key = ymd(d), list = map.get(key) || [];
      const off = i % 7 >= 5;
      const cls = ["cell"];
      if (d.getMonth() !== first.getMonth()) cls.push("out");
      if (key === t) cls.push("today");
      if (key === S.selected) cls.push("sel");
      if (off) cls.push("weekend");
      const label = fFull.format(d) + (list.length ? ", " + list.length + " événement" + (list.length > 1 ? "s" : "") : ", aucun événement") + (off ? ", banalisé" : "");
      const cell = el("div", { class: cls.join(" "), role: "gridcell", "aria-selected": String(key === S.selected), onclick: () => select(key) },
        el("button", { class: "daynum", "data-day": key, tabindex: key === S.selected ? "0" : "-1", "aria-label": label, text: String(d.getDate()),
          onclick: (ev) => { ev.stopPropagation(); select(key); }, onkeydown: (ev) => gridKey(ev, d) }),
        off ? el("span", { class: "ban", "aria-hidden": "true", text: "Banalisé" }) : null);
      list.slice(0, 3).forEach((e) => cell.append(pill(e)));
      if (list.length > 3) cell.append(el("button", { class: "more", text: "+" + (list.length - 3) + " autre" + (list.length > 4 ? "s" : ""), onclick: (ev) => { ev.stopPropagation(); select(key); } }));
      if (list.length) cell.append(el("div", { class: "dots", "aria-hidden": "true" }, list.slice(0, 4).map((e) => el("i", { style: typeColor(e.type) }))));
      grid.append(cell);
    }
    board.append(grid);
  }

  function gridKey(ev, d) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
    if (ev.key === "Enter") { ev.preventDefault(); openForm(null, ymd(d)); return; }
    if (!step) return;
    ev.preventDefault();
    const nd = addDays(d, step);
    S.selected = ymd(nd);
    if (nd.getMonth() !== S.cursor.getMonth()) S.cursor = nd;
    render();
    const b = document.querySelector('[data-day="' + S.selected + '"]'); if (b) b.focus();
  }

  function evCard(e, withDate) {
    const meta = el("div", { class: "meta" },
      el("span", { class: "tag", text: TYPE_LABEL[e.type] || "Autre" }),
      el("time", { text: (withDate ? fDayMonth.format(parse(e.date)) + " · " : "") + timeRange(e) }));
    meta.append(e.owner ? el("span", { class: "who" }, initials(e.owner), e.owner) : el("span", { text: "Tout le groupe" }));
    if (e.place) meta.append(el("span", { text: e.place }));
    if (e.prep.length) meta.append(el("span", { text: "À préparer " + e.prep.filter((p) => p.done).length + "/" + e.prep.length }));
    return el("button", Object.assign({ class: "ev" + selCls(e), style: typeColor(e.type) }, evAttrs(e)),
      el("span", { class: "t", text: e.title }), meta);
  }

  // ---------- grille horaire ----------
  const H0 = 7, H1 = 21, HH = 56;
  function hourRange(days, map) {
    let a = H0, b = H1;
    for (const k of days) for (const e of map.get(k) || []) {
      if (!e.start) continue;
      const s = mins(e.start), en = e.end ? mins(e.end) : s + 60;
      a = Math.min(a, Math.floor(s / 60)); b = Math.max(b, Math.ceil(en / 60));
    }
    return [a, Math.min(24, b)];
  }
  function layoutDay(list) {
    const items = list.filter((e) => e.start).map((e) => {
      const s = mins(e.start); let en = e.end ? mins(e.end) : s + 60; if (en <= s) en = s + 30;
      return { e, s, en, col: 0, cols: 1 };
    }).sort((x, y) => x.s - y.s || y.en - x.en);
    const out = []; let cluster = [], cend = -1;
    const flush = () => {
      const ends = [];
      for (const it of cluster) {
        let c = ends.findIndex((t) => t <= it.s);
        if (c < 0) { c = ends.length; ends.push(it.en); } else ends[c] = it.en;
        it.col = c;
      }
      for (const it of cluster) it.cols = ends.length;
      out.push(...cluster); cluster = [];
    };
    for (const it of items) {
      if (cluster.length && it.s >= cend) { flush(); cend = -1; }
      cluster.push(it); cend = Math.max(cend, it.en);
    }
    if (cluster.length) flush();
    return out;
  }
  let gridKey_ = "", keepScroll = 0;
  function renderTimeGrid(days, map) {
    const board = $("board");
    const old = board.querySelector(".tg");
    const key = days[0] + "/" + days.length;
    keepScroll = old && key === gridKey_ ? old.scrollLeft : -1; // -1 : nouvelle semaine
    gridKey_ = key;
    board.replaceChildren();
    const [a, b] = hourRange(days, map), t = todayStr(), H = (b - a) * HH;
    const isOff = (k) => { const g = parse(k).getDay(); return g === 0 || g === 6; };
    const inner = el("div", { class: "tg-inner" + (days.length > 1 ? " multi" : ""), style: "--n:" + days.length + ";--hh:" + HH + "px" });
    inner.append(el("div", { class: "tg-corner" }));
    for (const k of days) {
      const d = parse(k);
      inner.append(el("button", {
        class: "tg-head" + (k === t ? " today" : "") + (k === S.selected ? " sel" : ""),
        "aria-label": days.length > 1 ? "Voir le " + fFull.format(d) + " heure par heure" : fFull.format(d),
        onclick: () => { S.selected = k; if (S.view !== "day") setView("day"); else render(); },
      }, el("small", { text: fmt({ weekday: days.length > 1 ? "short" : "long" }).format(d) }), el("b", { text: String(d.getDate()) }),
        isOff(k) ? el("span", { class: "ban", text: "Banalisé" }) : null));
    }
    inner.append(el("div", { class: "tg-lbl", text: "Journée" }));
    for (const k of days) inner.append(el("div", { class: "tg-allday" + (isOff(k) ? " off" : "") }, (map.get(k) || []).filter((e) => !e.start).map(pill)));
    const gut = el("div", { class: "tg-gutter", style: "height:" + H + "px", "aria-hidden": "true" });
    for (let h = a; h < b; h++) gut.append(el("span", { style: "top:" + (h - a) * HH + "px", text: pad(h) + "h" }));
    inner.append(gut);
    for (const k of days) {
      const col = el("div", { class: "tg-col can" + (k === t ? " today" : "") + (isOff(k) ? " off" : ""), style: "height:" + H + "px", role: "group", "aria-label": fFull.format(parse(k)) });
      col.addEventListener("click", (ev) => {
        if (ev.target !== col) return;
        const r = col.getBoundingClientRect();
        const m = a * 60 + Math.max(0, Math.floor(((ev.clientY - r.top) / HH) * 2)) * 30;
        S.selected = k;
        const at = hm(Math.min(m, 23 * 60 + 30));
        if (S.clip) pasteAt(k, S.clip.start ? at : "");
        else openForm(null, k, at);
      });
      for (const it of layoutDay(map.get(k) || [])) {
        const e = it.e;
        const top = ((Math.max(it.s, a * 60) - a * 60) / 60) * HH;
        const h = Math.max(22, ((Math.min(it.en, b * 60) - Math.max(it.s, a * 60)) / 60) * HH - 2);
        col.append(el("button", Object.assign({
          class: "tg-ev" + (h < 40 ? " short" : h < 72 ? " mid" : "") + selCls(e),
          style: typeColor(e.type) + ";top:" + top + "px;height:" + h + "px;left:calc(" + (it.col / it.cols) * 100 + "% + 2px);width:calc(" + 100 / it.cols + "% - 4px)",
          "aria-label": timeRange(e) + ", " + e.title + ", " + (TYPE_LABEL[e.type] || "Autre") + (e.place ? ", " + e.place : ""),
          title: e.title,
        }, evAttrs(e)), el("time", { text: timeRange(e) }), el("span", { class: "t", text: e.title }), h >= 66 && e.place ? el("span", { class: "pl", text: e.place }) : null));
      }
      if (k === t) {
        const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
        if (m >= a * 60 && m <= b * 60) col.append(el("div", { class: "tg-now", style: "top:" + ((m - a * 60) / 60) * HH + "px", "aria-hidden": "true" }));
      }
      inner.append(col);
    }
    const tg = el("div", { class: "tg" }, inner);
    board.append(tg, el("p", { class: "hint", text: "Cliquez sur un créneau vide pour ajouter un événement à cette heure." }));
    if (keepScroll >= 0) tg.scrollLeft = keepScroll;
    else if (tg.scrollWidth > tg.clientWidth) {
      // Nouvelle semaine sur petit écran : amener le jour sélectionné (ou aujourd'hui) en vue.
      const target = inner.querySelector(".tg-head.sel") || inner.querySelector(".tg-head.today");
      if (target) tg.scrollLeft = Math.max(0, target.offsetLeft - 56);
    }
  }

  // ---------- volet latéral ----------
  function renderSide(map) {
    renderDayList(map);
    renderEvCard();

    const t = todayStr();
    renderPrep(t);
    const ep = S.events.filter((e) => e.type === "epreuve" && e.date >= t).sort(cmp)[0];
    const cd = $("countdown");
    if (ep) {
      const days = Math.round((parse(ep.date) - parse(t)) / 86400000);
      cd.replaceChildren(el("div", { class: "countdown" },
        el("span", { class: "j", text: days === 0 ? "Jour J" : "J-" + days }),
        el("span", { class: "what", text: ep.title }),
        el("span", { class: "when", text: fFull.format(parse(ep.date)) + (ep.start ? " · " + timeRange(ep) : "") })));
    } else {
      cd.replaceChildren(el("p", { class: "empty", text: "Ajoutez les dates des épreuves d’admissibilité et d’admission avec le type « Épreuve du concours » pour voir le compte à rebours." }));
    }
    const items = visible().filter((e) => e.date >= t).sort(cmp).slice(0, 6);
    $("upcoming").replaceChildren(...(items.length ? items.map((e) => {
      const dd = parse(e.date);
      return el("div", { class: "upc" },
        el("div", { class: "d", "aria-hidden": "true" }, el("b", { text: String(dd.getDate()) }), el("small", { text: fShortM.format(dd).replace(".", "") })),
        evCard(e, true));
    }) : [el("p", { class: "empty", text: "Aucun événement à venir." })]));
  }

  function renderDayList(map) {
    $("dayTitle").textContent = cap(fLong.format(parse(S.selected)));
    const list = map.get(S.selected) || [];
    $("dayList").replaceChildren(...(list.length ? list.map((e) => evCard(e, false))
      : [el("p", { class: "empty", text: "Rien de prévu ce jour. Ajoutez une séance de travail ou un oral blanc." })]));
  }

  function renderPrep(t) {
    const box = $("prepList");
    const list = S.events.filter((e) => e.date >= t && (e.type === "revision" || e.prep.length)).sort(cmp).slice(0, 5);
    if (!list.length) {
      box.replaceChildren(el("p", { class: "empty", text: "Aucune séance de révision prévue. Créez une séance de type « Révision » et indiquez ce qu’il faut préparer." }));
      return;
    }
    box.replaceChildren(...list.map((e) => {
      const done = e.prep.filter((p) => p.done).length, n = e.prep.length;
      const card = el("div", { class: "prep", style: typeColor(e.type) },
        el("div", { class: "ph" },
          el("button", Object.assign({ class: selCls(e).trim() || null, text: e.title }, evAttrs(e))),
          n ? el("span", { class: "count" + (done === n ? " done" : ""), text: done + "/" + n }) : null),
        el("span", { class: "when", text: fLong.format(parse(e.date)) + " · " + timeRange(e) }));
      if (n) {
        card.append(el("div", { class: "bar", "aria-hidden": "true" }, el("i", { style: "width:" + Math.round((done / n) * 100) + "%" })));
        e.prep.forEach((p, i) => {
          const id = "prep-" + e.id + "-" + i;
          card.append(el("label", { class: "todo" + (p.done ? " done" : ""), for: id },
            el("input", { type: "checkbox", id, checked: p.done, onchange: (ev) => togglePrep(e, i, ev.target) }),
            el("span", { text: p.text })));
        });
      } else {
        card.append(el("button", { class: "linkbtn", text: "+ Indiquer ce qu’il faut préparer", onclick: () => { pick(e); setTimeout(() => { const i = $("evAddInput"); if (i) i.focus(); }, 0); } }));
      }
      return card;
    }));
  }
  const prepBusy = new Set();
  async function savePrep(e, prep, failMsg) {
    if (prepBusy.has(e.id)) { render(); return false; }
    prepBusy.add(e.id);
    e.prep = prep; render();
    try { await rpc("set_prep", { p_code: S.code, p_id: e.id, p_prep: prep }); return true; }
    catch (err) { toast(failMsg); await load(); return false; }
    finally { prepBusy.delete(e.id); }
  }
  function togglePrep(e, i, box) {
    return savePrep(e, e.prep.map((p, j) => ({ text: p.text, done: j === i ? box.checked : p.done })), "La case n’a pas pu être enregistrée. Réessayez.");
  }

  // ---------- événement sélectionné ----------
  function selCls(e) { return e.id === S.selEv ? " is-sel" : ""; }
  function evAttrs(e) {
    return {
      "data-ev": e.id,
      "aria-pressed": String(e.id === S.selEv),
      onclick: (ev) => { ev.stopPropagation(); pick(e); },
      ondblclick: (ev) => { ev.stopPropagation(); openForm(e); },
    };
  }
  // Sélection sans reconstruire le calendrier : le double-clic doit retomber sur le même bouton.
  function pick(e) {
    S.selEv = e.id;
    document.querySelectorAll("[data-ev]").forEach((n) => {
      const on = n.getAttribute("data-ev") === e.id;
      n.classList.toggle("is-sel", on); n.setAttribute("aria-pressed", String(on));
    });
    if (S.selected !== e.date) {
      S.selected = e.date;
      document.querySelectorAll(".cell.sel").forEach((c) => { c.classList.remove("sel"); c.setAttribute("aria-selected", "false"); });
      const b = document.querySelector('.daynum[data-day="' + e.date + '"]');
      if (b) { b.parentElement.classList.add("sel"); b.parentElement.setAttribute("aria-selected", "true"); }
      renderDayList(byDay());
    }
    renderEvCard();
    if (window.matchMedia("(max-width: 960px)").matches) $("evcard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function unpick() { S.selEv = null; render(); }

  function renderEvCard() {
    const box = $("evcard");
    const e = S.events.find((x) => x.id === S.selEv);
    if (!e) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    box.setAttribute("style", typeColor(e.type));
    const done = e.prep.filter((p) => p.done).length, n = e.prep.length;
    const facts = el("dl", { class: "facts" },
      el("dt", { text: "Quand" }), el("dd", { text: cap(fFull.format(parse(e.date))) + " · " + timeRange(e) }),
      el("dt", { text: "Responsable" }), el("dd", null, e.owner ? el("span", { class: "who" }, initials(e.owner), " " + e.owner) : "Tout le groupe"),
      e.place ? el("dt", { text: "Lieu" }) : null, e.place ? el("dd", { text: e.place }) : null);
    const list = el("div", { class: "stack tight" });
    e.prep.forEach((p, i) => {
      const id = "evprep-" + i;
      list.append(el("div", { class: "todo-row" },
        el("label", { class: "todo" + (p.done ? " done" : ""), for: id },
          el("input", { type: "checkbox", id, checked: p.done, onchange: (ev) => togglePrep(e, i, ev.target) }),
          el("span", { text: p.text })),
        el("button", { class: "x", "aria-label": "Retirer la tâche « " + p.text + " »", text: "×",
          onclick: () => savePrep(e, e.prep.filter((_, j) => j !== i), "La tâche n’a pas pu être retirée. Réessayez.") })));
    });
    if (!n) list.append(el("p", { class: "empty", text: "Rien à préparer pour l’instant. Ajoutez la première tâche ci-dessous." }));
    const input = el("input", { id: "evAddInput", maxlength: "200", placeholder: "Ex. Relire le CM du 1er décembre", "aria-label": "Nouvelle tâche à préparer" });
    const add = el("form", { class: "addtask", onsubmit: async (ev) => {
      ev.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      if (e.prep.length >= 40) { toast("40 tâches au maximum par séance."); return; }
      const ok = await savePrep(e, e.prep.concat([{ text, done: false }]), "La tâche n’a pas pu être ajoutée. Réessayez.");
      if (ok) { const i = $("evAddInput"); if (i) i.focus(); }
    } }, input, el("button", { class: "btn", type: "submit", text: "Ajouter" }));
    box.replaceChildren(...[
      el("div", { class: "head" },
        el("span", { class: "tag", text: TYPE_LABEL[e.type] || "Autre" }),
        el("button", { class: "btn ghost icon-btn", "aria-label": "Fermer", text: "×", onclick: unpick })),
      el("h2", { class: "evtitle", text: e.title }),
      facts,
      el("div", { class: "head" },
        el("h3", { text: "À préparer" }),
        n ? el("span", { class: "count" + (done === n ? " done" : ""), text: done + "/" + n }) : null),
      n ? el("div", { class: "bar", "aria-hidden": "true" }, el("i", { style: "width:" + Math.round((done / n) * 100) + "%" })) : null,
      list, add,
      e.notes ? el("div", { class: "notes" }, el("h3", { text: "Notes" }), el("p", { text: e.notes })) : null,
      el("div", { class: "evactions" },
        el("button", { class: "btn", text: "Copier", title: "Copier puis toucher un autre jour ou créneau (Ctrl+C / Ctrl+V)", onclick: () => copyEvent(e) }),
        el("button", { class: "btn", text: "Copier à la semaine suivante", onclick: () => pasteAt(ymd(addDays(parse(e.date), 7)), e.start, e) })),
      el("div", { class: "evactions" },
        el("button", { class: "btn primary", text: "Modifier l’événement", onclick: () => openForm(e) }),
        el("span", { class: "hint-inline", text: "ou double-cliquez sur l’événement" })),
    ].filter(Boolean));
  }

  function render() {
    const map = byDay();
    for (const v of ["month", "week", "day"]) $("v-" + v).setAttribute("aria-pressed", String(S.view === v));
    $("hourly").hidden = S.view === "day";
    if (S.view === "month") {
      $("period").textContent = cap(fMonth.format(S.cursor));
      renderMonth(map);
    } else if (S.view === "week") {
      const s = mondayOf(S.cursor), e = addDays(s, 6);
      $("period").textContent = "Semaine du " + fDayMonth.format(s) + " au " + fDayMonth.format(e);
      renderTimeGrid([...Array(7)].map((_, i) => ymd(addDays(s, i))), map);
    } else {
      $("period").textContent = cap(fFull.format(parse(S.selected)));
      renderTimeGrid([S.selected], map);
    }
    $("export").hidden = !S.events.length;
    renderFilters();
    renderClipBar();
    renderSide(map);
    renderPeople();
  }

  // ---------- copier / coller ----------
  function copyEvent(e) {
    S.clip = { title: e.title, type: e.type, start: e.start, end: e.end, owner: e.owner, place: e.place, notes: e.notes,
      prep: e.prep.map((p) => ({ text: p.text, done: false })) };
    renderClipBar();
  }
  function cancelCopy() { S.clip = null; renderClipBar(); }
  function renderClipBar() {
    const bar = $("clipbar");
    document.body.classList.toggle("pasting", !!S.clip);
    $("addDay").textContent = S.clip ? "Coller ce jour" : "+ Ajouter";
    if (!S.clip) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.replaceChildren(
      el("p", null, el("b", { text: "« " + S.clip.title + " »" }), " copié (" + timeRange(S.clip) + "). ",
        S.view === "month" ? "Touchez un jour pour le coller." : "Touchez un créneau pour le coller à cette heure."),
      el("button", { class: "btn", text: "Terminer", onclick: cancelCopy }));
  }
  // Crée une copie de `src` (ou du presse-papiers) le jour `date`, à l'heure `start` en gardant la durée.
  let pasting = false;
  async function pasteAt(date, start, src) {
    const c = src || S.clip;
    if (!c || pasting) return;
    let end = "";
    if (start && c.start) {
      const dur = c.end ? mins(c.end) - mins(c.start) : 60;
      end = hm(Math.min(mins(start) + Math.max(dur, 15), 23 * 60 + 59));
    }
    const body = { title: c.title, date, start: start || "", end: start ? end : "", type: c.type, owner: c.owner,
      place: c.place, notes: c.notes, prep: c.prep.map((p) => ({ text: p.text, done: false })), by: S.me };
    pasting = true;
    try {
      const id = await rpc("save_event", { p_code: S.code, p_event: body });
      S.selEv = typeof id === "string" ? id : S.selEv;
      S.selected = date; S.cursor = parse(date);
      toast("Copié le " + fLong.format(parse(date)) + (start ? " à " + start : ""));
      await load();
    } catch (e) {
      if (e.badCode) logout("Le code du groupe a changé. Entrez le nouveau code.");
      else toast("La copie n’a pas pu être enregistrée. Réessayez.");
    } finally { pasting = false; }
  }

  function select(key) {
    if (S.clip) { S.selected = key; pasteAt(key, S.clip.start); return; }
    S.selected = key;
    render();
    if (window.matchMedia("(max-width: 960px)").matches) $("daycard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function shift(dir) {
    if (S.view === "month") S.cursor = new Date(S.cursor.getFullYear(), S.cursor.getMonth() + dir, 1);
    else if (S.view === "week") S.cursor = addDays(mondayOf(S.cursor), 7 * dir);
    else { S.selected = ymd(addDays(parse(S.selected), dir)); S.cursor = parse(S.selected); }
    render();
  }
  function setView(v) {
    S.view = v;
    S.cursor = parse(S.selected);
    render();
  }

  $("prev").onclick = () => shift(-1);
  $("next").onclick = () => shift(1);
  $("today").onclick = () => { S.cursor = startOfDay(new Date()); S.selected = todayStr(); render(); };
  $("v-month").onclick = () => setView("month");
  $("v-week").onclick = () => setView("week");
  $("v-day").onclick = () => setView("day");
  $("hourly").onclick = () => setView("day");
  $("add").onclick = () => openForm(null, S.selected);
  $("addDay").onclick = () => (S.clip ? pasteAt(S.selected, S.clip.start) : openForm(null, S.selected));

  // ---------- fiche événement ----------
  const F = (id) => $("f-" + id);
  F("type").replaceChildren(...TYPES.map(([k, l]) => el("option", { value: k, text: l })));
  let lastFocus = null;

  function openForm(e, date, start, focusPrep) {
    lastFocus = document.activeElement;
    S.editing = e ? e.id : null;
    $("formTitle").textContent = e ? "Modifier l’événement" : "Nouvel événement";
    F("title").value = e ? e.title : "";
    F("type").value = e && TYPE_LABEL[e.type] ? e.type : "revision";
    F("date").value = e ? e.date : (date || todayStr());
    F("start").value = e ? e.start : (start || "");
    F("end").value = e ? e.end : (start ? hm(Math.min(mins(start) + 60, 23 * 60 + 59)) : "");
    F("place").value = e ? e.place : "";
    F("notes").value = e ? e.notes : "";
    F("prep").value = e ? e.prep.map((p) => p.text).join("\n") : "";
    F("owner").value = e ? e.owner : "";
    $("names").replaceChildren(...knownNames().map((n) => el("option", { value: n })));
    F("repeat").value = "";
    $("repeatField").hidden = !!e;
    F("err").hidden = true;
    const del = F("del"); del.hidden = !e; del.classList.remove("armed"); del.textContent = "Supprimer";
    if (e && e.createdBy) {
      F("by").hidden = false;
      F("by").textContent = (e.createdBy === "Import ADE" ? "Importé de l’emploi du temps ADE" : "Ajouté par " + e.createdBy)
        + (e.createdAt ? " le " + fDayMonth.format(new Date(e.createdAt)) : "");
    } else F("by").hidden = true;
    $("backdrop").hidden = false;
    setTimeout(() => F(focusPrep ? "prep" : "title").focus(), 0);
  }
  function closeForm() {
    $("backdrop").hidden = true; S.editing = null;
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }
  function formError(msg) { F("err").textContent = msg; F("err").hidden = false; }

  F("cancel").onclick = closeForm;
  $("backdrop").addEventListener("mousedown", (ev) => { if (ev.target === $("backdrop")) closeForm(); });
  document.addEventListener("keydown", (ev) => {
    if ($("backdrop").hidden) {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      const mod = ev.ctrlKey || ev.metaKey;
      const textSel = String(window.getSelection() || "");
      if (mod && ev.key.toLowerCase() === "c" && S.selEv && !textSel) {
        const e = S.events.find((x) => x.id === S.selEv);
        if (e) { ev.preventDefault(); copyEvent(e); }
      } else if (mod && ev.key.toLowerCase() === "v" && S.clip) {
        ev.preventDefault(); pasteAt(S.selected, S.clip.start);
      } else if (ev.key === "Escape") {
        if (S.clip) cancelCopy(); else if (S.selEv) unpick();
      }
      return;
    }
    if (ev.key === "Escape") { ev.preventDefault(); closeForm(); }
    if (ev.key === "Tab") {
      const f = [...$("form").querySelectorAll("input,select,textarea,button")].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });

  $("form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const title = F("title").value.trim();
    const date = F("date").value;
    const start = F("start").value, end = F("end").value;
    if (!title) { formError("Donnez un intitulé à l’événement."); F("title").focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { formError("Choisissez une date."); F("date").focus(); return; }
    if (start && end && end <= start) { formError("L’heure de fin doit être après l’heure de début."); F("end").focus(); return; }
    const repeat = S.editing ? "" : F("repeat").value;
    if (repeat && repeat <= date) { formError("La date de fin de répétition doit être après la date de l’événement."); F("repeat").focus(); return; }
    const prev = S.editing ? (S.events.find((x) => x.id === S.editing) || { prep: [] }) : { prep: [] };
    const prep = F("prep").value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 40)
      .map((text) => ({ text, done: !!(prev.prep.find((p) => p.text === text) || {}).done }));
    const body = { title, date, start, end: start ? end : "", type: F("type").value, owner: F("owner").value.trim(),
      place: F("place").value.trim(), notes: F("notes").value.trim(), prep, by: S.me };
    F("save").disabled = true;
    try {
      if (S.editing) {
        await rpc("save_event", { p_code: S.code, p_event: Object.assign({ id: S.editing }, body) });
        toast("Événement modifié");
      } else {
        const dates = [date];
        if (repeat) for (let d = addDays(parse(date), 7); ymd(d) <= repeat && dates.length < 60; d = addDays(d, 7)) dates.push(ymd(d));
        for (const d of dates) await rpc("save_event", { p_code: S.code, p_event: Object.assign({}, body, { date: d }) });
        toast(dates.length > 1 ? dates.length + " séances ajoutées" : "Événement ajouté");
      }
      S.selected = date; S.cursor = parse(date);
      closeForm();
      await load();
    } catch (e) {
      if (e.badCode) logout("Le code du groupe a changé. Entrez le nouveau code.");
      else formError("L’enregistrement a échoué. Vérifiez votre connexion puis réessayez.");
    } finally { F("save").disabled = false; }
  });

  F("del").onclick = async () => {
    const b = F("del");
    if (!b.classList.contains("armed")) { b.classList.add("armed"); b.textContent = "Confirmer la suppression"; return; }
    try {
      if (S.selEv === S.editing) S.selEv = null;
      await rpc("delete_event", { p_code: S.code, p_id: S.editing });
      closeForm(); toast("Événement supprimé");
      await load();
    } catch (e) { formError("La suppression a échoué. Réessayez."); }
  };

  // ---------- export .ics ----------
  function icsText() {
    const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Agenda CAPES//FR", "CALSCALE:GREGORIAN"];
    for (const e of [...S.events].sort(cmp)) {
      const d = e.date.replace(/-/g, "");
      lines.push("BEGIN:VEVENT", "UID:" + e.id + "@agenda-capes", "DTSTAMP:" + stamp);
      if (e.start) {
        lines.push("DTSTART:" + d + "T" + e.start.replace(":", "") + "00");
        const end = e.end || hm(Math.min(mins(e.start) + 60, 23 * 60 + 59));
        lines.push("DTEND:" + d + "T" + end.replace(":", "") + "00");
      } else {
        lines.push("DTSTART;VALUE=DATE:" + d, "DTEND;VALUE=DATE:" + ymd(addDays(parse(e.date), 1)).replace(/-/g, ""));
      }
      lines.push("SUMMARY:" + esc(e.title), "CATEGORIES:" + esc(TYPE_LABEL[e.type] || "Autre"));
      if (e.place) lines.push("LOCATION:" + esc(e.place));
      if (e.notes) lines.push("DESCRIPTION:" + esc(e.notes));
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }
  $("export").onclick = () => {
    const url = URL.createObjectURL(new Blob([icsText()], { type: "text/calendar" }));
    const a = el("a", { href: url, download: "agenda-capes.ics" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // ---------- données ----------
  function clean(x) {
    return {
      id: String(x.id), title: String(x.title || "Sans titre"),
      date: /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : todayStr(),
      start: typeof x.start === "string" ? x.start : "", end: typeof x.end === "string" ? x.end : "",
      type: String(x.type || "autre"), owner: typeof x.owner === "string" ? x.owner : "",
      place: typeof x.place === "string" ? x.place : "", notes: typeof x.notes === "string" ? x.notes : "",
      createdBy: typeof x.createdBy === "string" ? x.createdBy : "", createdAt: +x.createdAt || 0,
      prep: Array.isArray(x.prep) ? x.prep.filter((p) => p && typeof p.text === "string").map((p) => ({ text: p.text, done: !!p.done })) : [],
    };
  }
  async function load() {
    if (S.loading || !S.code) return;
    S.loading = true;
    try {
      const rows = await rpc("list_events", { p_code: S.code });
      S.events = (Array.isArray(rows) ? rows : []).map(clean);
      setStatus(S.events.length ? "" : "Le calendrier est vide. Cliquez sur « + Nouvel événement » pour ajouter la première séance.");
      render();
    } catch (e) {
      if (e.badCode) logout("Le code du groupe a changé. Entrez le nouveau code.");
      else setStatus("Le calendrier partagé ne répond pas. Vérifiez votre connexion ; il se remettra à jour tout seul.", true);
    } finally { S.loading = false; }
  }

  function showApp() { lastSaved = 0; touch(); $("login").hidden = true; $("app").hidden = false; render(); load(); }
  // ---------- expiration après inactivité ----------
  const IDLE_MS = 10 * 60 * 1000; // 10 minutes sans clic, touche ni défilement
  const IDLE_MSG = "Session fermée après 10 minutes d’inactivité. Entrez le code pour revenir au calendrier.";
  let lastSaved = 0;
  function touch() {
    if (!S.code) return;
    const now = Date.now();
    S.lastActive = now;
    if (now - lastSaved > 15000) { lastSaved = now; sess.set("agenda-active", String(now)); }
  }
  function lastActivity() {
    return Math.max(S.lastActive || 0, +sess.get("agenda-active") || 0);
  }
  function checkIdle() {
    if (S.code && Date.now() - lastActivity() > IDLE_MS) logout(IDLE_MSG);
  }
  ["pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((t) =>
    window.addEventListener(t, touch, { passive: true, capture: true }));
  setInterval(checkIdle, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkIdle(); });

  function logout(msg) {
    S.code = null; sess.del("agenda-code"); sess.del("agenda-active");
    $("backdrop").hidden = true; S.editing = null; S.clip = null; S.selEv = null;
    document.body.classList.remove("pasting");
    $("app").hidden = true; $("login").hidden = false;
    $("l-name").value = S.me;
    $("l-code").value = "";
    $("l-err").hidden = !msg; $("l-err").textContent = msg || "";
    (S.me ? $("l-code") : $("l-name")).focus();
  }
  $("logout").onclick = () => logout();

  $("loginForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const name = $("l-name").value.trim(), code = $("l-code").value;
    const err = (m) => { $("l-err").textContent = m; $("l-err").hidden = false; };
    if (!name) { err("Indiquez votre prénom : il apparaît sur les séances que vous ajoutez."); $("l-name").focus(); return; }
    if (!code) { err("Entrez le code du groupe."); $("l-code").focus(); return; }
    $("l-go").disabled = true;
    try {
      const rows = await rpc("list_events", { p_code: code });
      S.code = code; S.me = name;
      sess.set("agenda-code", code); store.set("agenda-name", name);
      S.events = (Array.isArray(rows) ? rows : []).map(clean);
      showApp();
    } catch (e) {
      err(e.badCode ? "Ce code n’est pas le bon. Demandez-le à la personne qui a créé le calendrier." : "Impossible de joindre le calendrier. Vérifiez votre connexion puis réessayez.");
    } finally { $("l-go").disabled = false; }
  });

  // Rafraîchit toutes les 30 s (et au retour sur l'onglet) pour voir les ajouts des autres.
  setInterval(() => { if (!document.hidden && $("backdrop").hidden && S.code) load(); }, 30000);
  setInterval(() => { if (S.view !== "month" && $("backdrop").hidden && S.code) render(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.code) load(); });

  if (!CFG.supabaseUrl || !CFG.supabaseKey) {
    $("login").hidden = false;
    $("l-err").hidden = false;
    $("l-err").textContent = "Le site n’est pas encore relié à sa base de données (fichier config.js à remplir).";
    $("l-go").disabled = true;
  } else if (S.code && Date.now() - (+sess.get("agenda-active") || 0) > IDLE_MS) logout(IDLE_MSG);
  else if (S.code) showApp();
  else logout();
})();
