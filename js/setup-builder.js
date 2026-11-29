/* =========================================================
   Setup Builder (beta): the page.
   The maths and auto build live in setup-core.js (MH_SETUP).
   Saved in this browser as mh-setup-builder-v1 (the setup) and
   mh-setup-owned-v1 (ticked items); both follow your wiki account.
   ========================================================= */
(() => {
  const C = window.MH_SETUP;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = m => (window.MH && MH.toast ? MH.toast(m) : console.log(m));
  const SRC = p => (window.MH_SRC ? MH_SRC(p) : "../" + p);
  if (window.MH_SUFFIX && MH_SUFFIX.suffixes) C.setSuffixes(MH_SUFFIX.suffixes);

  const CAT = C.buildCatalog(window.MH_ITEMS || [], window.MH_MPU || {});
  const BY = new Map(CAT.map(c => [c.n, c]));
  const KINDS = { upgrader: "Upgraders", mine: "Mines", furnace: "Furnaces", platform: "Platforms", conveyor: "Conveyors", cannon: "Cannon" };
  const KCOL = { upgrader: "#5ad8ff", mine: "#ffc857", furnace: "#ff7a59", platform: "#9aa5b8", conveyor: "#7cffc0", cannon: "#ff5c8a" };

  /* ---------- saved state ---------- */
  const KEY = "mh-setup-builder-v1", OWN = "mh-setup-owned-v1";
  const DEF = { v: 1, sac: "second", exec: false, custom: "", placed: [], mainId: null, ctx: { life: 1, inferno: 0, pumpkin: 0, mastery: 1, boxes: 0 },
    auto: { onlyMine: false, events: true, retired: true, turn: true, gap: "0.7", mid: 20, tricks: true, ghosts: true, varies: false, mine: "", mineMode: "mine" } };
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? v : d; } catch (e) { return d; } };
  const S = Object.assign(structuredClone(DEF), load(KEY, {}));
  S.ctx = Object.assign({}, DEF.ctx, S.ctx); S.auto = Object.assign({}, DEF.auto, S.auto);
  S.placed = (S.placed || []).filter(p => BY.has(p.n));
  const owned = new Set((load(OWN, { names: [] }).names || []).filter(n => BY.has(n)));
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }, 300); };
  const saveOwned = () => { try { localStorage.setItem(OWN, JSON.stringify({ v: 1, names: [...owned].sort() })); } catch (e) {} };
  let nextId = 1 + Math.max(0, ...S.placed.map(p => +String(p.id).replace(/\D/g, "") || 0));
  const newId = () => "p" + nextId++;

  /* ---------- undo ---------- */
  const undo = [], redo = [];
  const snap = () => JSON.stringify({ placed: S.placed, mainId: S.mainId });
  function remember() { undo.push(snap()); if (undo.length > 80) undo.shift(); redo.length = 0; }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snap());
    const v = JSON.parse(from.pop());
    S.placed = v.placed; S.mainId = v.mainId; sel = null;
    changed();
  }

  /* ---------- layout ---------- */
  const bar = $("#suBar"), pal = $("#suPal"), board = $("#suBoard"), scroll = $("#suScroll"), side = $("#suSide"), stageBar = $("#suStageBar"), tip = $("#suTip");
  let N = C.plotSize(S.sac, S.exec, S.custom), cell = 12, zoom = 1, sel = null, placing = null, drag = null, kind = "upgrader", q = "", lastEval = null, report = null;

  bar.innerHTML = `
    <label class="su-f"><span>Sacrifice</span><select id="suSac"><option value="none">None (50×50)</option><option value="ultimate">Ultimate · s-</option><option value="second">Second · S+</option></select></label>
    <label class="su-chk"><input type="checkbox" id="suExec" /><span>Executive</span></label>
    <span class="su-size" id="suSize"></span>
    <label class="su-f su-custom"><span>Custom size</span><input id="suCustom" inputmode="numeric" placeholder="auto" maxlength="3" /></label>
    <span class="su-gap"></span>
    <button type="button" class="su-btn" id="suUndo" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
    <button type="button" class="su-btn" id="suRedo" title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
    <button type="button" class="su-btn" id="suClear">Clear</button>
    <button type="button" class="su-btn" id="suMine">My items <b id="suOwnN"></b></button>
    <button type="button" class="su-btn pri" id="suAuto">✨ Auto build</button>`;
  $("#suSac").value = S.sac; $("#suExec").checked = !!S.exec; $("#suCustom").value = S.custom || "";
  const plotChange = () => { S.sac = $("#suSac").value; S.exec = $("#suExec").checked; S.custom = $("#suCustom").value.replace(/\D/g, ""); N = C.plotSize(S.sac, S.exec, S.custom); fit(); changed(); };
  $("#suSac").addEventListener("change", plotChange); $("#suExec").addEventListener("change", plotChange);
  $("#suCustom").addEventListener("change", plotChange);
  $("#suUndo").addEventListener("click", () => restore(undo, redo));
  $("#suRedo").addEventListener("click", () => restore(redo, undo));
  $("#suClear").addEventListener("click", () => { if (!S.placed.length || !confirm("Remove everything from the plot?")) return; remember(); S.placed = []; sel = null; report = null; changed(); });
  $("#suMine").addEventListener("click", ownedWindow);
  $("#suAuto").addEventListener("click", autoWindow);

  stageBar.innerHTML = `
    <div class="su-zoom"><button type="button" data-z="-1" aria-label="Zoom out">−</button><button type="button" data-z="0" title="Fit the plot">Fit</button><button type="button" data-z="1" aria-label="Zoom in">+</button></div>
    <span id="suMode" class="su-mode"></span>`;
  stageBar.addEventListener("click", e => { const b = e.target.closest("[data-z]"); if (!b) return; const z = +b.dataset.z; zoom = z === 0 ? 1 : Math.min(4, Math.max(.5, zoom * (z > 0 ? 1.25 : .8))); drawBoard(); });

  /* ---------- palette ---------- */
  pal.innerHTML = `
    <div class="su-pal-top">
      <input type="search" id="suQ" placeholder="Search items…" aria-label="Search items" autocomplete="off" />
      <div class="su-kinds" role="tablist">${Object.entries(KINDS).map(([k, n]) => `<button type="button" role="tab" data-k="${k}" style="--kc:${KCOL[k]}">${n}</button>`).join("")}</div>
      <label class="su-chk sm"><input type="checkbox" id="suPalMine" /><span>Only my items</span></label>
    </div>
    <ul class="su-list" id="suList"></ul>`;
  $("#suQ").addEventListener("input", e => { q = e.target.value.trim().toLowerCase(); drawList(); });
  pal.querySelector(".su-kinds").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (!b) return; kind = b.dataset.k; drawList(); });
  $("#suPalMine").addEventListener("change", drawList);
  const mpuOf = it => it.mult > 0 && it.L ? Math.pow(it.mult, 1 / it.L) : null;
  const metaOf = it => {
    const sz = `${it.L}×${it.W} · h${it.H}${it.Hmax ? "–" + it.Hmax : ""}`;
    if (it.kind === "upgrader" || it.kind === "cannon") return `${sz} · ${it.mult > 0 ? "x" + (+it.mult.toFixed(3)) : "x?"}${mpuOf(it) ? ` · MPU ${mpuOf(it).toFixed(2)}` : ""}`;
    if (it.kind === "furnace") return `${sz} · ${it.mult > 0 ? "x" + it.mult : "x?"}${it.cell ? " · un-upgraded only" : ""}`;
    if (it.kind === "mine") { const w = C.parseWorth(it.worthText, S.ctx); return `${sz} · ${w ? C.fmtMoney(w.l) : "?"}${it.rate ? ` · ${+it.rate.toFixed(2)}/s` : ""}${it.ghost ? " · ghosts" : ""}`; }
    return sz;
  };
  function drawList() {
    pal.querySelectorAll(".su-kinds [data-k]").forEach(b => b.classList.toggle("on", b.dataset.k === kind));
    const mineOnly = $("#suPalMine").checked;
    let list = CAT.filter(c => c.kind === kind && (!q || c.n.toLowerCase().includes(q)) && (!mineOnly || owned.has(c.n)));
    if (kind === "upgrader" && !q) list = list.slice().sort((a, b) => (mpuOf(b) || 0) - (mpuOf(a) || 0));
    const shown = list.slice(0, 150);
    $("#suList").innerHTML = shown.map(it => `
      <li class="${placing && placing.n === it.n ? "on" : ""}">
        <button type="button" class="su-pick" data-n="${esc(it.n)}" title="Place ${esc(it.n)}">
          <span class="su-pic"><img src="${esc(SRC(it.img))}" alt="" loading="lazy" /></span>
          <span class="su-nm"><b>${esc(it.n)}</b><small>${esc(metaOf(it))}</small></span>
        </button>
        <button type="button" class="su-own${owned.has(it.n) ? " on" : ""}" data-own="${esc(it.n)}" title="${owned.has(it.n) ? "In my items" : "Add to my items"}" aria-pressed="${owned.has(it.n)}">★</button>
      </li>`).join("") + (list.length > shown.length ? `<li class="su-more">${list.length - shown.length} more: search to narrow it down</li>` : "") + (!list.length ? `<li class="su-more">${mineOnly ? "None of your ticked items match." : "Nothing matches."}</li>` : "");
  }
  pal.addEventListener("click", e => {
    const o = e.target.closest("[data-own]");
    if (o) { const n = o.dataset.own; owned.has(n) ? owned.delete(n) : owned.add(n); saveOwned(); drawList(); drawOwnCount(); return; }
    const b = e.target.closest(".su-pick");
    if (!b) return;
    const n = b.dataset.n;
    placing = placing && placing.n === n ? null : { n, r: 0, z: 0 };
    sel = null; drawList(); drawBoard(); drawSide();
  });
  const drawOwnCount = () => { $("#suOwnN").textContent = owned.size ? owned.size : ""; };

  /* ---------- board ---------- */
  function fit() {
    const w = Math.max(300, scroll.clientWidth - 4);
    cell = Math.max(6, Math.min(26, Math.floor(w / N)));
  }
  const cs = () => cell * zoom;
  function itemBox(p, it) {
    const f = C.foot(p, it), c = cs();
    return `left:${f.x * c}px;top:${f.y * c}px;width:${f.w * c}px;height:${f.h * c}px`;
  }
  function drawBoard() {
    const c = cs();
    board.style.width = board.style.height = N * c + "px";
    board.style.setProperty("--c", c + "px");
    board.style.setProperty("--c5", c * 5 + "px");
    const probs = lastEval ? lastEval.problems : new Map();
    const order = S.placed.slice().sort((a, b) => (+a.z || 0) - (+b.z || 0) || (BY.get(b.n).kind === "platform") - (BY.get(a.n).kind === "platform"));
    board.innerHTML = order.map(p => {
      const it = BY.get(p.n), f = C.foot(p, it), big = Math.min(f.w, f.h) * c;
      const main = lastEval && lastEval.mainId === p.id;
      return `<div class="su-it k-${it.kind}${sel === p.id ? " on" : ""}${probs.has(p.id) ? " bad" : ""}${p.mode === "ghost" ? " ghost" : ""}${main ? " main" : ""}" data-id="${p.id}" style="${itemBox(p, it)};--kc:${KCOL[it.kind]};z-index:${10 + (+p.z || 0) + (it.kind === "platform" ? 0 : 1)}" title="${esc(it.n)}${p.z ? ` · height ${p.z}` : ""}${probs.has(p.id) ? " · " + esc(probs.get(p.id)) : ""}">
        ${big >= 14 ? `<img src="${esc(SRC(it.img))}" alt="" draggable="false" loading="lazy" />` : ""}
        ${f.w * c >= 52 && f.h * c >= 30 ? `<span class="su-lbl">${esc(it.n)}</span>` : ""}
        ${+p.z ? `<i class="su-z">${+p.z > 0 ? "+" : ""}${+p.z}</i>` : ""}${main ? `<i class="su-star" title="Your mine">⛏</i>` : ""}${p.mode === "ghost" ? `<i class="su-star" title="Ghosts only">👻</i>` : ""}
      </div>`;
    }).join("") + `<div class="su-ghost" id="suGhost" hidden></div>`;
    $("#suMode").innerHTML = placing ? `Placing <b>${esc(placing.n)}</b> · <kbd>R</kbd> turn · <kbd>Esc</kbd> stop` : sel ? `<kbd>R</kbd> turn · <kbd>Del</kbd> remove · arrows move · drag to move` : `${N}×${N} plot · pick an item on the left to place it`;
  }
  const cellAt = e => { const r = board.getBoundingClientRect(), c = cs(); return { x: Math.floor((e.clientX - r.left) / c), y: Math.floor((e.clientY - r.top) / c) }; };
  // would this item fit here? (in the plot and not bumping into anything at the same height)
  function fitsAt(n, x, y, r, z, ignore) {
    const test = { id: "__t", n, x, y, r, z };
    const others = S.placed.filter(p => p.id !== ignore);
    return !C.problems(others.concat([test]), CAT, N).has("__t");
  }
  function showGhost(e) {
    const g = $("#suGhost");
    if (!placing || !g) { if (g) g.hidden = true; return; }
    const it = BY.get(placing.n), at = cellAt(e), f = C.foot({ x: 0, y: 0, r: placing.r }, it);
    const x = at.x - Math.floor((f.w - 1) / 2), y = at.y - Math.floor((f.h - 1) / 2);
    placing.x = x; placing.y = y;
    g.hidden = false;
    g.style.cssText = itemBox({ x, y, r: placing.r }, it) + `;--kc:${KCOL[it.kind]}`;
    g.classList.toggle("bad", !fitsAt(placing.n, x, y, placing.r, placing.z));
    g.innerHTML = `<img src="${esc(SRC(it.img))}" alt="" draggable="false" />`;
  }
  board.addEventListener("pointermove", e => {
    if (drag) { moveDrag(e); return; }
    showGhost(e);
  });
  board.addEventListener("pointerleave", () => { const g = $("#suGhost"); if (g && !drag) g.hidden = true; });
  board.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    if (placing) {
      showGhost(e);
      const p = placing;
      if (!fitsAt(p.n, p.x, p.y, p.r, p.z)) { toast("That doesn't fit there"); return; }
      remember();
      const it = BY.get(p.n), np = { id: newId(), n: p.n, x: p.x, y: p.y, r: p.r, z: p.z };
      if (it.kind === "mine") np.mode = it.ghost && S.placed.some(q => BY.get(q.n).kind === "mine" && q.mode !== "ghost") ? "ghost" : "mine";
      S.placed.push(np);
      changed();
      return;
    }
    const el = e.target.closest(".su-it");
    if (!el) { if (sel) { sel = null; drawBoard(); drawSide(); } return; }
    const p = S.placed.find(x => x.id === el.dataset.id);
    if (!p) return;
    sel = p.id;
    const at = cellAt(e);
    drag = { id: p.id, dx: at.x - p.x, dy: at.y - p.y, ox: p.x, oy: p.y, moved: false };
    board.setPointerCapture(e.pointerId);
    drawBoard(); drawSide();
  });
  function moveDrag(e) {
    const p = S.placed.find(x => x.id === drag.id); if (!p) return;
    const at = cellAt(e), x = at.x - drag.dx, y = at.y - drag.dy;
    if (x === p.x && y === p.y) return;
    if (!drag.moved) { remember(); drag.moved = true; }
    p.x = x; p.y = y;
    const el = board.querySelector(`.su-it[data-id="${p.id}"]`);
    if (el) { el.style.cssText = itemBox(p, BY.get(p.n)) + `;--kc:${KCOL[BY.get(p.n).kind]};z-index:99`; el.classList.toggle("bad", !fitsAt(p.n, p.x, p.y, p.r, +p.z || 0, p.id)); }
  }
  const endDrag = () => { if (!drag) return; const moved = drag.moved; drag = null; if (moved) changed(); };
  board.addEventListener("pointerup", endDrag); board.addEventListener("pointercancel", endDrag);
  board.addEventListener("contextmenu", e => { if (placing) { e.preventDefault(); placing = null; drawList(); drawBoard(); } });

  document.addEventListener("keydown", e => {
    if (e.target.closest("input, textarea, select, [contenteditable]") || document.querySelector(".su-modal")) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); restore(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); return; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); restore(redo, undo); return; }
    if (k === "escape") { placing = null; sel = null; drawList(); drawBoard(); drawSide(); return; }
    if (k === "r") {
      if (placing) { placing.r = placing.r ? 0 : 1; const g = $("#suGhost"); if (g && !g.hidden) g.hidden = true; toast(placing.r ? "Turned" : "Straight"); return; }
      if (sel) { turn(sel); return; }
    }
    if (!sel) return;
    if (k === "delete" || k === "backspace") { e.preventDefault(); removeItem(sel); return; }
    const mv = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (mv) { e.preventDefault(); const p = S.placed.find(x => x.id === sel); if (!p) return; remember(); p.x += mv[0]; p.y += mv[1]; changed(); }
  });
  function turn(id) { const p = S.placed.find(x => x.id === id); if (!p) return; remember(); p.r = p.r ? 0 : 1; changed(); }
  function removeItem(id) { remember(); S.placed = S.placed.filter(x => x.id !== id); if (S.mainId === id) S.mainId = null; sel = null; changed(); }

  /* ---------- side panel: results, selected item, your stats ---------- */
  function drawSide() {
    const r = lastEval || C.evaluate(S, CAT, S.ctx);
    const p = sel && S.placed.find(x => x.id === sel), it = p && BY.get(p.n);
    const mines = S.placed.filter(x => BY.get(x.n).kind === "mine" && x.mode !== "ghost");
    side.innerHTML = `
      <div class="su-card glass su-res">
        <small>Earns</small>
        <b class="su-big">${r.perSecL != null ? esc(C.fmtMoney(r.perSecL)) + "<span>/s</span>" : "–"}</b>
        <dl>
          <div><dt>Ore value at the furnace</dt><dd>${r.oreL != null ? esc(C.fmtMoney(r.oreL)) : "–"}</dd></div>
          <div><dt>Total multiplier</dt><dd>${esc(C.fmtMult(r.multL))}</dd></div>
          <div><dt>Upgrader MPU</dt><dd>${r.mpu ? "x" + r.mpu.toFixed(3) + ` <small>over ${r.units} units</small>` : "–"}</dd></div>
          <div><dt>Your mine</dt><dd>${r.mine ? esc(r.mine) + (r.worth && r.worth.approx ? ` <small title="${esc(r.worth.note)}">≈</small>` : "") : "–"}</dd></div>
          <div><dt>Furnace</dt><dd>${r.furnace ? esc(r.furnace) : "–"}</dd></div>
          <div><dt>Items placed</dt><dd>${r.items}</dd></div>
        </dl>
        ${r.worth && r.worth.note ? `<p class="su-note">Ore value: ${esc(r.worth.note)}.</p>` : ""}
        ${r.warnings.length ? `<ul class="su-warn">${r.warnings.slice(0, 6).map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
      </div>
      ${p ? selCard(p, it, mines) : ""}
      ${report ? `<div class="su-card glass su-report"><h3>Auto build</h3><ul>${report.map(t => `<li>${esc(t)}</li>`).join("")}</ul><button type="button" class="su-link" id="suRepX">Hide</button></div>` : ""}
      <details class="su-card glass su-stats"${S.placed.some(x => /life|box|mastery/i.test(BY.get(x.n).worthText || "")) ? " open" : ""}>
        <summary>Your stats <small>for mines that scale with them</small></summary>
        <div class="su-grid2">
          <label class="su-f"><span>Life</span><input data-ctx="life" inputmode="numeric" value="${esc(S.ctx.life)}" /></label>
          <label class="su-f"><span>Inferno Boxes</span><input data-ctx="inferno" inputmode="numeric" value="${esc(S.ctx.inferno)}" /></label>
          <label class="su-f"><span>Pumpkin Boxes</span><input data-ctx="pumpkin" inputmode="numeric" value="${esc(S.ctx.pumpkin)}" /></label>
          <label class="su-f"><span>Total Mastery</span><input data-ctx="mastery" inputmode="numeric" value="${esc(S.ctx.mastery)}" /></label>
          <label class="su-f"><span>Regular boxes</span><input data-ctx="boxes" inputmode="numeric" value="${esc(S.ctx.boxes)}" /></label>
        </div>
      </details>`;
  }
  function selCard(p, it, mines) {
    const f = C.foot(p, it);
    const w = it.kind === "mine" ? C.parseWorth(it.worthText, S.ctx) : null;
    return `<div class="su-card glass su-sel" style="--kc:${KCOL[it.kind]}">
      <div class="su-sel-h"><span class="su-pic"><img src="${esc(SRC(it.img))}" alt="" /></span><div><b>${esc(it.n)}</b><small>${KINDS[it.kind].replace(/s$/, "")} · ${f.w}×${f.h} · height ${it.H} · at ${p.x}, ${p.y}</small></div></div>
      <div class="su-row">
        <button type="button" class="su-btn" data-do="turn">Turn <kbd>R</kbd></button>
        <button type="button" class="su-btn" data-do="dup">Copy</button>
        <button type="button" class="su-btn warn" data-do="del">Remove</button>
      </div>
      <label class="su-f"><span>Height <small>(0 = ground / cannon level)</small></span><input type="number" step="1" data-set="z" value="${+p.z || 0}" /></label>
      ${it.kind === "upgrader" || it.kind === "cannon" || it.kind === "furnace" ? `<label class="su-f"><span>Multiplier <small>${it.mult > 0 ? "wiki: x" + it.mult : "not on the wiki"}</small></span><input inputmode="decimal" data-set="mult" value="${p.mult != null ? esc(p.mult) : ""}" placeholder="${it.mult > 0 ? it.mult : "type it"}" /></label>` : ""}
      ${it.kind === "mine" ? `
        ${it.ghost ? `<div class="su-seg" role="radiogroup" aria-label="Use this mine for"><button type="button" data-mode="mine" aria-checked="${p.mode !== "ghost"}">My mine</button><button type="button" data-mode="ghost" aria-checked="${p.mode === "ghost"}">Ghosts only</button></div>
          <label class="su-f"><span>${esc(it.ghost.label)} <small>x${it.ghost.mult} each, up to ${it.ghost.maxUses}</small></span><input type="number" min="0" max="${it.ghost.maxUses}" data-set="hits" value="${p.hits != null ? esc(p.hits) : it.ghost.uses}" /></label>` : ""}
        ${p.mode !== "ghost" ? `
          ${mines.length > 1 ? `<label class="su-chk"><input type="checkbox" data-main ${lastEval && lastEval.mainId === p.id ? "checked" : ""} /><span>This is the mine that makes ore</span></label>` : ""}
          <label class="su-f"><span>Ore value <small>${esc(it.worthText ? it.worthText.slice(0, 70) : "")}</small></span><input data-set="worth" value="${p.worth != null ? esc(p.worth) : ""}" placeholder="${w ? esc(C.fmtMoney(w.l).slice(1)) : "e.g. 5Qn"}" /></label>
          <label class="su-f"><span>Ores per second <small>${esc(it.rateText || "")}</small></span><input inputmode="decimal" data-set="rate" value="${p.rate != null ? esc(p.rate) : ""}" placeholder="${it.rate ? +it.rate.toFixed(3) : "type it"}" /></label>` : ""}` : ""}
      ${it.note ? `<p class="su-note">${esc(it.note)}</p>` : ""}
    </div>`;
  }
  side.addEventListener("click", e => {
    if (e.target.id === "suRepX") { report = null; drawSide(); return; }
    const p = sel && S.placed.find(x => x.id === sel); if (!p) return;
    const b = e.target.closest("[data-do], [data-mode]"); if (!b) return;
    if (b.dataset.do === "turn") turn(p.id);
    else if (b.dataset.do === "del") removeItem(p.id);
    else if (b.dataset.do === "dup") {
      const it = BY.get(p.n), f = C.foot(p, it);
      let spot = null;
      for (const [dx, dy] of [[f.w, 0], [0, f.h], [-f.w, 0], [0, -f.h]]) if (fitsAt(p.n, p.x + dx, p.y + dy, p.r, +p.z || 0)) { spot = [p.x + dx, p.y + dy]; break; }
      if (!spot) { toast("No room right next to it"); return; }
      remember(); const np = { ...p, id: newId(), x: spot[0], y: spot[1] }; S.placed.push(np); sel = np.id; changed();
    } else if (b.dataset.mode) { remember(); p.mode = b.dataset.mode; changed(); }
  });
  side.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.ctx) { S.ctx[t.dataset.ctx] = Math.max(0, +String(t.value).replace(/[^\d.]/g, "") || 0); changed(); return; }
    const p = sel && S.placed.find(x => x.id === sel); if (!p) return;
    if (t.hasAttribute("data-main")) { remember(); S.mainId = t.checked ? p.id : null; changed(); return; }
    const k = t.dataset.set; if (!k) return;
    const v = t.value.trim();
    const cur = k === "z" ? String(+p.z || 0) : p[k] == null ? "" : String(p[k]);
    if ((k === "z" ? String(Math.round(+v || 0)) : v) === cur) return;   // nothing changed
    remember();
    if (k === "z") p.z = Math.round(+v || 0);
    else if (k === "worth") { if (!v) delete p.worth; else if (C.parseMoney(v) == null) { toast("Use a value like 5Qn, 2.5e30 or 1,000,000"); return; } else p.worth = v; }
    else if (v === "") delete p[k];
    else if (!(+v >= 0)) { toast("Type a number"); return; }
    else p[k] = +v;
    changed();
  });

  /* ---------- Auto build ---------- */
  function modal(title, body, foot) {
    const back = document.createElement("div");
    back.className = "su-modal";
    back.innerHTML = `<div class="su-win glass" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="su-win-h"><h3>${esc(title)}</h3><button type="button" class="su-x" data-close aria-label="Close">×</button></div><div class="su-win-b">${body}</div>${foot ? `<div class="su-win-f">${foot}</div>` : ""}</div>`;
    document.body.appendChild(back);
    document.documentElement.classList.add("su-lock");
    const close = () => { back.remove(); document.documentElement.classList.remove("su-lock"); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    back.addEventListener("click", e => { if (e.target === back || e.target.closest("[data-close]")) close(); });
    return { el: back, close };
  }
  function autoWindow() {
    const a = S.auto;
    const mines = CAT.filter(c => c.kind === "mine");
    const curMain = lastEval && lastEval.mainId && S.placed.find(p => p.id === lastEval.mainId);
    if (!a.mine && curMain) a.mine = curMain.n;
    const m = modal("Auto build", `
      <label class="su-f"><span>Your mine</span><input id="abMine" list="abMines" value="${esc(a.mine)}" placeholder="Search a mine…" autocomplete="off" /></label>
      <datalist id="abMines">${mines.map(c => `<option value="${esc(c.n)}"></option>`).join("")}</datalist>
      <div class="su-seg" id="abMode" role="radiogroup" aria-label="Use the mine for"><button type="button" data-v="mine">Use it as my mine</button><button type="button" data-v="ghost">Only for its ghosts</button></div>
      <p class="su-note" id="abModeNote"></p>
      <div class="su-tg">
        <label class="su-chk"><input type="checkbox" id="abOnly" ${a.onlyMine ? "checked" : ""} /><span>Only my items <small>${owned.size} ticked · <button type="button" class="su-link" id="abPickMine">choose</button></small></span></label>
        <label class="su-chk"><input type="checkbox" id="abEv" ${a.events ? "checked" : ""} /><span>Use event items</span></label>
        <label class="su-chk"><input type="checkbox" id="abRet" ${a.retired ? "checked" : ""} /><span>Use retired items</span></label>
        <label class="su-chk"><input type="checkbox" id="abGh" ${a.ghosts ? "checked" : ""} /><span>Add ghost mines <small>(SpookDemon and others, for their ghosts)</small></span></label>
        <label class="su-chk"><input type="checkbox" id="abVar" ${a.varies ? "checked" : ""} /><span>Use upgraders whose multiplier varies</span></label>
        <label class="su-chk"><input type="checkbox" id="abTr" ${a.tricks ? "checked" : ""} /><span>MPU tricks <small>(Reaper's Fortress / Pineapple Cake + Green Tea Latte, Eternal Cake over Rainbow Refiner + The Trinity)</small></span></label>
      </div>
      <fieldset class="su-turn">
        <label class="su-chk big"><input type="checkbox" id="abTurn" ${a.turn ? "checked" : ""} /><span>Turn setup (Dragon Cannons)</span></label>
        <div class="su-grid2" id="abTurnOpts">
          <label class="su-f"><span>Cells between cannons</span><select id="abGap">${C.GAPS.map(g => `<option value="${g.k}" ${a.gap === g.k ? "selected" : ""}>${esc(g.label)}</option>`).join("")}</select></label>
          <label class="su-f"><span>Mid plat <small>(4 above the cannons)</small></span><select id="abMid"><option value="0">None</option><option value="19" ${+a.mid === 19 ? "selected" : ""}>At 19 units</option><option value="20" ${+a.mid === 20 ? "selected" : ""}>At 20 units</option></select></label>
        </div>
        <p class="su-note">Turn items aren't placed: add them yourself where each row ends.</p>
      </fieldset>
      ${S.placed.length ? `<p class="su-note warn">This replaces what's on your plot now. You can undo it.</p>` : ""}`,
      `<button type="button" class="su-btn" data-close>Cancel</button><button type="button" class="su-btn pri" id="abGo">Build</button>`);
    const E = s => m.el.querySelector(s);
    const syncMode = () => {
      const it = BY.get(E("#abMine").value.trim());
      const g = !!(it && it.ghost);
      E("#abMode").hidden = !g;
      E("#abModeNote").textContent = g ? `${it.n}'s ghosts upgrade ore by x${it.ghost.mult} (up to ${it.ghost.maxUses} hits). Pick "Only for its ghosts" if another mine makes your ore.` : it ? "" : E("#abMine").value.trim() ? "Pick a mine from the list." : "";
      E("#abMode").querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.v === (a.mineMode || "mine"))));
      E("#abTurnOpts").classList.toggle("off", !E("#abTurn").checked);
    };
    E("#abMine").addEventListener("input", syncMode);
    E("#abTurn").addEventListener("change", syncMode);
    E("#abMode").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return; a.mineMode = b.dataset.v; syncMode(); });
    E("#abPickMine").addEventListener("click", e => { e.preventDefault(); m.close(); ownedWindow(); });
    syncMode();
    E("#abGo").addEventListener("click", () => {
      const mine = E("#abMine").value.trim();
      if (mine && !(BY.get(mine) && BY.get(mine).kind === "mine")) { E("#abModeNote").textContent = "Pick a mine from the list (or leave it empty)."; return; }
      Object.assign(a, { mine, onlyMine: E("#abOnly").checked, events: E("#abEv").checked, retired: E("#abRet").checked, ghosts: E("#abGh").checked, varies: E("#abVar").checked, tricks: E("#abTr").checked, turn: E("#abTurn").checked, gap: E("#abGap").value, mid: +E("#abMid").value });
      if (a.onlyMine && !owned.size) { toast("Tick some items first (My items)"); return; }
      const res = C.autoBuild(CAT, { ...a, owned: [...owned], sac: S.sac, exec: S.exec, custom: S.custom });
      if (!res.placed.length) { toast(res.notes[0] || "Nothing to build with those settings"); return; }
      remember();
      S.placed = res.placed.map(p => ({ ...p, id: newId() }));
      S.mainId = null; sel = null; placing = null;
      report = res.notes;
      m.close(); changed();
      toast("Built! Check it over, then tweak anything.");
    });
  }

  /* ---------- My items ---------- */
  function ownedWindow() {
    let k = "upgrader", qq = "";
    const m = modal("My items", `
      <p class="su-note">Tick the items you have. Auto build's <b>Only my items</b> uses just these, and the ★ in the item list does the same.</p>
      <div class="su-own-top"><input type="search" id="owQ" placeholder="Search…" autocomplete="off" aria-label="Search items" /><div class="su-kinds" id="owK">${Object.entries(KINDS).map(([kk, n]) => `<button type="button" data-k="${kk}" style="--kc:${KCOL[kk]}">${n}</button>`).join("")}</div></div>
      <div class="su-row"><button type="button" class="su-btn" id="owAll">Tick all shown</button><button type="button" class="su-btn" id="owNone">Untick all shown</button><span class="su-cnt" id="owN"></span></div>
      <ul class="su-own-list" id="owList"></ul>`, `<button type="button" class="su-btn pri" data-close>Done</button>`);
    const E = s => m.el.querySelector(s);
    const shown = () => CAT.filter(c => c.kind === k && (!qq || c.n.toLowerCase().includes(qq)));
    const draw = () => {
      E("#owK").querySelectorAll("[data-k]").forEach(b => b.classList.toggle("on", b.dataset.k === k));
      const list = shown();
      E("#owList").innerHTML = list.slice(0, 400).map(c => `<li><label><input type="checkbox" data-n="${esc(c.n)}" ${owned.has(c.n) ? "checked" : ""} /><span class="su-pic"><img src="${esc(SRC(c.img))}" alt="" loading="lazy" /></span><span>${esc(c.n)}</span></label></li>`).join("") + (list.length > 400 ? `<li class="su-more">${list.length - 400} more: search to narrow it down</li>` : "");
      E("#owN").textContent = `${owned.size} ticked in all`;
    };
    E("#owQ").addEventListener("input", e => { qq = e.target.value.trim().toLowerCase(); draw(); });
    E("#owK").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (b) { k = b.dataset.k; draw(); } });
    E("#owList").addEventListener("change", e => { const n = e.target.dataset.n; if (!n) return; e.target.checked ? owned.add(n) : owned.delete(n); saveOwned(); E("#owN").textContent = `${owned.size} ticked in all`; });
    E("#owAll").addEventListener("click", () => { shown().forEach(c => owned.add(c.n)); saveOwned(); draw(); });
    E("#owNone").addEventListener("click", () => { shown().forEach(c => owned.delete(c.n)); saveOwned(); draw(); });
    m.el.addEventListener("click", e => { if (e.target.closest("[data-close]")) { drawList(); drawOwnCount(); } });
    draw();
  }

  /* ---------- redraw ---------- */
  function changed() {
    N = C.plotSize(S.sac, S.exec, S.custom);
    lastEval = C.evaluate(S, CAT, S.ctx);
    $("#suSize").textContent = `${N} × ${N}`;
    $("#suUndo").disabled = !undo.length; $("#suRedo").disabled = !redo.length;
    drawBoard(); drawSide(); save();
    tip.textContent = S.placed.length ? "" : "Tip: press ✨ Auto build to start from a full setup, then move things around.";
  }
  let rT = 0;
  window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { fit(); drawBoard(); }, 150); });
  fit(); drawList(); drawOwnCount(); changed();
})();
