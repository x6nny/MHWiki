/* =========================================================
   Setup Builder core (no page code here, so it can be tested on its own)
   - Turns Items.json + MPU.json into a catalog of placeable items
   - Reads item sizes, ore worth, drop rates and furnace multipliers
   - Works out what a setup earns (all money maths is done in log10,
     because Miner's Haven cash goes far past what normal numbers hold)
   - Auto build: picks and lays out the best upgraders for the plot
   ========================================================= */
(function (root) {
  "use strict";

  /* ---------- money: suffixes, parsing and formatting (all in log10) ---------- */
  let SUF = [["k", 3], ["M", 6], ["B", 9], ["T", 12], ["qd", 15], ["Qn", 18], ["sx", 21], ["Sp", 24], ["O", 27], ["N", 30], ["de", 33]];
  function setSuffixes(list) {
    if (Array.isArray(list) && list.length) SUF = list.filter(s => s && s.ab && Number.isFinite(s.e)).map(s => [String(s.ab), s.e]).sort((a, b) => a[1] - b[1]);
  }
  // "$5Qn", "5 qn", "2.5e30", "1,000,000" → log10 value (or null)
  function parseMoney(t) {
    t = String(t == null ? "" : t).trim().replace(/^\$/, "").replace(/,/g, "").replace(/\s+/g, "");
    if (!t) return null;
    let m = /^(\d+(?:\.\d+)?)e\+?(\d+)$/i.exec(t);
    if (m) return Math.log10(+m[1]) + +m[2];
    m = /^(\d+(?:\.\d+)?)([A-Za-z+-]*)$/.exec(t);
    if (!m || !(+m[1] > 0)) return null;
    const n = Math.log10(+m[1]);
    if (!m[2]) return n;
    const exact = SUF.find(s => s[0] === m[2]);
    const loose = exact || SUF.find(s => s[0].toLowerCase() === m[2].toLowerCase());
    return loose ? n + loose[1] : null;
  }
  function fmtMoney(l, digits = 2) {
    if (l == null || !Number.isFinite(l)) return "–";
    if (l < 3) return "$" + (Math.round(Math.pow(10, l) * 100) / 100).toLocaleString("en-US");
    let best = null;
    for (const s of SUF) if (s[1] <= l + 1e-9) best = s;
    if (!best || l - best[1] >= 3) return "$" + Math.pow(10, l % 1).toFixed(digits) + "e" + Math.floor(l);
    const v = Math.pow(10, l - best[1]);
    return "$" + (v >= 100 ? v.toFixed(Math.max(0, digits - 2)) : v >= 10 ? v.toFixed(Math.max(0, digits - 1)) : v.toFixed(digits)) + best[0];
  }
  // multipliers are shown like x1.84 / x12.5k / x1.2e40
  function fmtMult(l) {
    if (l == null || !Number.isFinite(l)) return "–";
    if (l < 3) { const v = Math.pow(10, l); return "x" + (v >= 100 ? Math.round(v).toLocaleString("en-US") : v >= 10 ? v.toFixed(1) : v.toFixed(2)); }
    return "x" + fmtMoney(l).slice(1);
  }

  /* ---------- reading item stats ---------- */
  // "5x4 · height 2", "Both: 2x2 · height 3", "12x12 · height 1-16"
  function parseSize(t) {
    t = String(t || "");
    const m = /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(t);
    if (!m) return null;
    const h = /height\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/i.exec(t);
    return { L: Math.max(1, Math.round(+m[1])), W: Math.max(1, Math.round(+m[2])), H: h ? Math.max(1, Math.round(+h[1])) : 1, Hmax: h && h[2] ? Math.round(+h[2]) : null };
  }
  // ores per second, or null when it isn't a timed drop (button / remote / coal input…)
  function parseRate(t) {
    t = String(t || "").replace(/[≈~]/g, "").toLowerCase();
    let m = /(\d+(?:\.\d+)?)\s*(?:ores?|bottles?)\s*(?:\/|per)\s*(\d+(?:\.\d+)?)?\s*(?:to\s*\d+(?:\.\d+)?\s*)?(s\b|sec|second)/.exec(t);
    if (m) return +m[1] / (m[2] ? +m[2] : 1);
    return null;
  }
  // ore worth text → log10 value, using the player's life and boxes where the text asks for them
  function parseWorth(t, ctx = {}) {
    t = String(t || "").replace(/\n/g, " ");
    const money = [...t.matchAll(/\$\s?(\d[\d,.]*)\s?([A-Za-z]{0,3})\b/g)].map(m => parseMoney(m[1] + m[2])).filter(x => x != null);
    if (!money.length) return null;
    let l, approx = false, note = "";
    const range = /\$[\d,.]+\s?[A-Za-z]{0,3}\s*(?:to|-|–)\s*\$?[\d,.]+\s?[A-Za-z]{0,3}/.test(t);
    if (range && money.length >= 2) { l = (money[0] + money[1]) / 2; approx = true; note = "middle of " + fmtMoney(money[0]) + "–" + fmtMoney(money[1]); }
    else l = money[0];
    const lg = x => Math.log10(Math.max(1, x));
    const life = Math.max(1, +ctx.life || 1), inf = Math.max(0, +ctx.inferno || 0), pump = Math.max(0, +ctx.pumpkin || 0);
    const used = [];
    if (/inferno boxes\s*\+\s*pumpkin boxes/i.test(t)) { l += lg(inf + pump); used.push("Inferno + Pumpkin boxes"); }
    else if (/inferno boxes\s*\+\s*1/i.test(t)) { l += lg(inf + 1); used.push("Inferno boxes + 1"); }
    if (/(player'?s life|your life)/i.test(t)) { l += lg(life); used.push("life"); }
    if (/total mastery/i.test(t)) { l += lg(Math.max(1, +ctx.mastery || 1)); used.push("mastery"); }
    if (/\$1M x number of regular boxes/i.test(t)) { l = lg(1e6 * (1 + Math.max(0, +ctx.boxes || 0))); used.push("boxes"); }
    if (/\^|seconds ?on ?base|depends|based on|highest value|value of ore/i.test(t)) approx = true;
    if (used.length) note = (note ? note + " · " : "") + "uses your " + used.join(", ");
    return { l, approx, note };
  }
  // furnace multiplier (x10, 3x…), null if it can't be read
  function furnaceMult(e) {
    e = String(e || "");
    const m = /(?:\bx\s?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?x\b)/i.exec(e);
    return m ? +(m[1] || m[2]) : null;
  }

  /* ---------- catalog ---------- */
  const PLATFORM = /platform/i;
  const isEvent = it => !!(it.event || (it.f && (it.f.item_events || /event|gift of/i.test(it.f.source || ""))));
  const isRetired = it => !!(it.f && (it.f.date_retired || it.f.retire_reason || it.f.date_removed));
  function buildCatalog(items, mpu) {
    const byName = new Map(), out = [];
    (items || []).forEach(it => byName.set(it.n, it));
    const mpuItems = new Map(((mpu && mpu.items) || []).map(x => [x.n, x]));
    const ghostMines = new Map(((mpu && mpu.mines) || []).map(x => [x.n, x]));
    for (const it of items || []) {
      const f = it.f || {}, size = parseSize(f.item_size);
      if (!size) continue;
      let kind = null;
      if (it.type === "Upgrader") kind = /dragon cannon/i.test(it.n) ? "cannon" : "upgrader";
      else if (it.type === "Dropper") kind = "mine";
      else if (it.type === "Furnace") kind = "furnace";
      else if (it.type === "Conveyor") kind = "conveyor";
      else if (it.type === "Utility" && PLATFORM.test(it.n)) kind = "platform";
      if (!kind) continue;
      const m = mpuItems.get(it.n), g = ghostMines.get(it.n);
      const e = {
        n: it.n, img: it.img || "", kind, tier: it.tier || "", L: size.L, W: size.W, H: size.H, Hmax: size.Hmax,
        event: isEvent(it), retired: isRetired(it), note: (f.effects || "").replace(/\s+/g, " ").slice(0, 220),
      };
      if (kind === "upgrader" || kind === "cannon") {
        e.mult = m && m.mult != null ? +m.mult : null;
        if (m && m.len) e.L = m.len;
        e.varies = !!(m && m.varies);
        if (kind === "cannon" && e.mult == null) e.mult = 15;
      }
      if (kind === "mine") {
        e.worthText = f.ore_worth || ""; e.rateText = f.drop_rate || ""; e.rate = parseRate(f.drop_rate);
        if (g) e.ghost = { mult: +g.mult || 1, uses: +g.uses || 1, maxUses: +g.maxUses || +g.uses || 1, label: g.usesLabel || "Ghost hits", note: g.note || "" };
      }
      if (kind === "furnace") { e.mult = furnaceMult(f.effects); e.cell = /un-?upgraded/i.test(f.effects || ""); }
      out.push(e);
    }
    out.sort((a, b) => a.n.localeCompare(b.n));
    return out;
  }

  /* ---------- plot size ---------- */
  // 50×50, 56×56 after the Ultimate Sacrifice, 62×62 after the Second; Executive adds 12 per side (74×74 at S+)
  function plotSize(sac, exec, custom) {
    if (custom && +custom >= 10) return Math.min(120, Math.round(+custom));
    const base = sac === "second" ? 62 : sac === "ultimate" ? 56 : 50;
    return base + (exec ? 12 : 0);
  }

  /* ---------- geometry ---------- */
  // a placed item's footprint: r = 0 → length along x; r = 1 → turned, length along y
  const foot = (p, it) => (p.r ? { x: p.x, y: p.y, w: it.W, h: it.L } : { x: p.x, y: p.y, w: it.L, h: it.W });
  const ov1 = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  function problems(placed, cat, N) {
    const by = new Map(cat.map(c => [c.n, c])), bad = new Map(), add = (id, why) => { if (!bad.has(id)) bad.set(id, why); };
    const P = placed.map(p => ({ p, it: by.get(p.n) })).filter(o => o.it);
    for (const o of P) {
      const f = foot(o.p, o.it);
      if (f.x < 0 || f.y < 0 || f.x + f.w > N || f.y + f.h > N) add(o.p.id, "Goes past the edge of your plot");
    }
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j], fa = foot(a.p, a.it), fb = foot(b.p, b.it);
      if (!ov1(fa.x, fa.x + fa.w, fb.x, fb.x + fb.w) || !ov1(fa.y, fa.y + fa.h, fb.y, fb.y + fb.h)) continue;
      const za = +a.p.z || 0, zb = +b.p.z || 0;
      if (ov1(za, za + a.it.H, zb, zb + b.it.H) > 0) { add(a.p.id, "Overlaps " + b.it.n); add(b.p.id, "Overlaps " + a.it.n); }
    }
    return bad;
  }

  /* ---------- what a setup earns ---------- */
  function evaluate(state, cat, ctx = {}) {
    const by = new Map(cat.map(c => [c.n, c]));
    const placed = (state.placed || []).filter(p => by.has(p.n));
    const N = plotSize(state.sac, state.exec, state.custom);
    const res = { N, warnings: [], parts: [], multL: 0, lineL: 0, units: 0, items: placed.length };
    // your mine: the one picked, else the first placed mine that isn't set to "ghosts only"
    const mines = placed.filter(p => by.get(p.n).kind === "mine");
    const main = mines.find(p => p.id === state.mainId && p.mode !== "ghost") || mines.find(p => p.mode !== "ghost");
    res.mainId = main ? main.id : null;
    let oreL = null, rate = null;
    if (main) {
      const it = by.get(main.n);
      const ov = parseMoney(main.worth);
      const w = ov != null ? { l: ov, approx: false, note: "your value" } : parseWorth(it.worthText, ctx);
      if (w) { oreL = w.l; res.worth = w; } else res.warnings.push(`Type ${it.n}'s ore value; the wiki doesn't give a single number for it.`);
      rate = +main.rate > 0 ? +main.rate : it.rate;
      if (!(rate > 0)) res.warnings.push(`Type how many ores ${it.n} drops per second (it's ${it.rateText || "not timed"}).`);
      res.mine = it.n;
    } else res.warnings.push("Place a mine, or pick one under Your mine.");
    // upgraders: each counts once (upgrade limit 1); ghost mines add their ghost hits
    const seen = new Set();
    for (const p of placed) {
      const it = by.get(p.n);
      if (it.kind === "upgrader" || it.kind === "cannon") {
        const m = p.mult != null && p.mult !== "" ? +p.mult : it.mult;
        if (!(m > 0)) { res.warnings.push(`${it.n} has no set multiplier; type one in its settings.`); continue; }
        if (seen.has(it.n)) { if (it.kind !== "cannon") res.warnings.push(`${it.n} is placed more than once; it only upgrades each ore once.`); continue; }
        seen.add(it.n);
        res.multL += Math.log10(m);
        if (it.kind === "upgrader") { res.lineL += Math.log10(m); res.units += it.L; }
        res.parts.push({ n: it.n, l: Math.log10(m) });
      } else if (it.kind === "mine" && it.ghost && (p.mode === "ghost" || p.id === (main && main.id))) {
        const hits = Math.max(0, Math.min(it.ghost.maxUses, p.hits != null ? +p.hits : it.ghost.uses));
        if (hits && it.ghost.mult > 1) { const l = hits * Math.log10(it.ghost.mult); res.multL += l; res.parts.push({ n: it.n + " ghosts", l }); }
      }
    }
    // stacked upgraders (one over another) share length
    const ups = placed.filter(p => by.get(p.n).kind === "upgrader");
    for (let i = 0; i < ups.length; i++) for (let j = i + 1; j < ups.length; j++) {
      const a = ups[i], b = ups[j], ia = by.get(a.n), ib = by.get(b.n), fa = foot(a, ia), fb = foot(b, ib);
      const ox = ov1(fa.x, fa.x + fa.w, fb.x, fb.x + fb.w), oy = ov1(fa.y, fa.y + fa.h, fb.y, fb.y + fb.h);
      if (ox && oy) res.units -= (a.r || b.r) ? Math.min(ox, oy) : ox;
    }
    res.units = Math.max(0, res.units);
    // furnace: the best one placed
    const furn = placed.map(p => ({ p, it: by.get(p.n) })).filter(o => o.it.kind === "furnace");
    let fL = 0;
    if (!furn.length) res.warnings.push("Add a furnace to sell the ore.");
    else {
      const ms = furn.map(o => ({ o, m: o.p.mult != null && o.p.mult !== "" ? +o.p.mult : o.it.mult }));
      const best = ms.filter(x => x.m > 0).sort((a, b) => b.m - a.m)[0];
      if (best) { fL = Math.log10(best.m); res.furnace = best.o.it.n; if (best.o.it.cell) res.warnings.push(`${best.o.it.n} only processes un-upgraded ore at full value.`); }
      else res.warnings.push("Type your furnace's multiplier in its settings.");
    }
    res.furnaceL = fL;
    res.oreL = oreL == null ? null : oreL + res.multL + fL;
    res.rate = rate;
    res.perSecL = res.oreL == null || !(rate > 0) ? null : res.oreL + Math.log10(rate);
    res.mpu = res.units > 0 ? Math.pow(10, res.lineL / res.units) : null;
    res.problems = problems(placed, cat, N);
    if (res.problems.size) res.warnings.unshift(`${res.problems.size} item${res.problems.size === 1 ? "" : "s"} overlap or go past the edge (shown in red).`);
    return res;
  }

  /* ---------- auto build ---------- */
  // Dragon Cannon gaps (cells between cannons) and the mid platform positions
  const GAPS = [{ k: "0.6a", label: "0.6 · 38 units", len: 38 }, { k: "0.6b", label: "0.6 · 40 units", len: 40 }, { k: "0.7", label: "0.7 · 44 units", len: 44 }, { k: "0.8", label: "0.8 · 49 units", len: 49 }, { k: "0.9", label: "0.9 · 53 units", len: 53 }];
  const MID = { name: "Small Platform", z: 4 };   // 4 height above the cannons
  // MPU tricks. pos is where each item starts (units into the package), z its height above the cannons.
  const TRICKS = [
    { k: "reaper", name: "Reaper's Fortress + Green Tea Latte", parts: [{ n: "Reaper's Fortress", at: 0 }, { n: "Green Tea Latte", at: 3 }] },
    { k: "pineapple", name: "Pineapple Cake + Green Tea Latte", parts: [{ n: "Freshly Baked Upsidedown Pineapple Cake", at: 0 }, { n: "Green Tea Latte", at: 4 }] },
    // directly after a mid plat at 20 units: Eternal Cake sits over the Rainbow Refiner and 2 units of The Trinity
    { k: "eternal", name: "Eternal Cake + Rainbow Refiner + The Trinity", afterMid: 20, parts: [{ n: "Rainbow Refiner", at: 0, dz: -2 }, { n: "The Trinity", at: 2, dz: -5 }, { n: "Eternal Cake", at: 0, dz: 0 }] },
  ];

  function pool(cat, opts) {
    const owned = opts.onlyMine ? new Set(opts.owned || []) : null;
    return cat.filter(c => (!owned || owned.has(c.n)) && (opts.events || !c.event) && (opts.retired !== false || !c.retired));
  }
  // best set of items for one line of `cap` units (0/1 knapsack on log multiplier)
  function knap(cands, cap) {
    const best = new Float64Array(cap + 1), pick = Array.from({ length: cap + 1 }, () => []);
    for (const c of cands) {
      if (c.len > cap) continue;
      for (let u = cap; u >= c.len; u--) {
        const v = best[u - c.len] + c.l;
        if (v > best[u] + 1e-12) { best[u] = v; pick[u] = pick[u - c.len].concat([c]); }
      }
    }
    let u = 0; for (let i = 1; i <= cap; i++) if (best[i] > best[u] + 1e-12) u = i;
    return { l: best[u], items: pick[u], used: u };
  }
  // a line split into stretches (before the mid plat, on it, after it…): fill the biggest stretch first, then the rest
  function knapSegs(cands, caps) {
    const order = caps.map((c, i) => i).sort((a, b) => caps[b] - caps[a]);
    const out = new Array(caps.length);
    let left = cands, l = 0;
    for (const i of order) {
      const k = caps[i] > 0 ? knap(left, caps[i]) : { l: 0, items: [], used: 0 };
      out[i] = k; l += k.l;
      left = left.filter(c => !k.items.includes(c));
    }
    return { parts: out, l };
  }

  function autoBuild(cat, opts) {
    const N = plotSize(opts.sac, opts.exec, opts.custom);
    const by = new Map(cat.map(c => [c.n, c]));
    const P = pool(cat, opts);
    const has = n => P.some(c => c.n === n);
    const placed = [], notes = [];
    const put = (n, x, y, z = 0, extra = {}) => { const p = { id: "p" + (placed.length + 1), n, x, y, r: 0, z, ...extra }; placed.push(p); return p; };
    // does an item fit here without leaving the plot or bumping into something at the same height?
    const fits = (it, x, y, z = 0) => {
      if (x < 0 || y < 0 || x + it.L > N || y + it.W > N) return false;
      for (const q of placed) {
        const qi = by.get(q.n), f = foot(q, qi);
        if (ov1(x, x + it.L, f.x, f.x + f.w) && ov1(y, y + it.W, f.y, f.y + f.h) && ov1(z, z + it.H, +q.z || 0, (+q.z || 0) + qi.H)) return false;
      }
      return true;
    };
    const findSpot = (it, from = 0) => {
      const rows = []; for (let y = from; y + it.W <= N; y++) rows.push(y); for (let y = 0; y < from && y + it.W <= N; y++) rows.push(y);
      for (const y of rows) for (let x = 0; x + it.L <= N; x++) if (fits(it, x, y)) return { x, y };
      return null;
    };
    // upgraders it can use: known multiplier above x1 ("varies" ones only if allowed)
    let ups = P.filter(c => c.kind === "upgrader" && c.mult > 1 && (!c.varies || opts.varies)).map(c => ({ n: c.n, len: c.L, l: Math.log10(c.mult), W: c.W }));
    const mine = opts.mine && by.get(opts.mine) && by.get(opts.mine).kind === "mine" ? by.get(opts.mine) : null;
    const mineIsGhost = !!(mine && mine.ghost && opts.mineMode === "ghost");
    // furnace: the best one in the pool that takes upgraded ore
    const furnace = P.filter(c => c.kind === "furnace" && c.mult > 0 && !c.cell).sort((a, b) => b.mult - a.mult || a.L * a.W - b.L * b.W)[0] || by.get("Basic Furnace");
    // ghost mines (SpookDemon etc.) placed only for their ghosts
    const ghosts = opts.ghosts ? P.filter(c => c.kind === "mine" && c.ghost && c.ghost.mult > 1 && (!mine || c.n !== mine.n || mineIsGhost))
      .sort((a, b) => b.ghost.maxUses * Math.log10(b.ghost.mult) - a.ghost.maxUses * Math.log10(a.ghost.mult)) : [];
    const used = new Set();
    const lines = [];
    const trickOk = t => opts.tricks !== false && t.parts.every(p => has(p.n) && by.get(p.n) && by.get(p.n).kind === "upgrader" && by.get(p.n).mult > 0);
    const pack = t => {
      const items = t.parts.map(p => by.get(p.n));
      return { n: "#" + t.k, t, len: Math.max(...t.parts.map(p => p.at + by.get(p.n).L)), l: items.reduce((s, it) => s + Math.log10(it.mult), 0), W: Math.max(...items.map(i => i.W)) };
    };

    if (opts.turn) {
      const cannon = by.get("Dragon Cannon");
      if (!cannon) return { placed, notes: ["Dragon Cannon isn't in the item list."], N, lines };
      if (opts.onlyMine && !has("Dragon Cannon")) notes.push("Dragon Cannon isn't ticked in your items, but cannon setups need it, so it's used anyway.");
      const gap = (GAPS.find(g => g.k === opts.gap) || GAPS[2]).len;
      const midIt = by.get(MID.name);
      const mid = (opts.mid === 19 || opts.mid === 20) && midIt ? opts.mid : 0;
      if (mid && opts.onlyMine && !has(MID.name)) notes.push("Small Platform (for the mid plat) isn't ticked in your items; it's a cheap shop item, so it's used anyway.");
      const cw = cannon.L, mineLen = mine && !mineIsGhost ? mine.L : 0;
      // a gap is split into stretches so nothing straddles the mid plat's edge:
      // [before the plat] [on the plat, 4 up] [Eternal Cake trick, if used] [after]
      const stretches = fixed => {
        if (!mid) return [{ from: 0, len: gap, z: 0 }];
        const P2 = midIt.L, out = [{ from: 0, len: mid, z: 0 }, { from: mid, len: Math.min(P2, gap - mid), z: MID.z }];
        let at = mid + P2;
        if (fixed) at += fixed.len;
        if (at < gap) out.push({ from: at, len: gap - at, z: 0 });
        return out;
      };
      // best items for one gap; the Eternal Cake trick only right after a mid plat at 20
      const planLine = () => {
        const left = ups.filter(u => !used.has(u.n));
        const packs = TRICKS.filter(trickOk).filter(t => t.parts.every(p => !used.has(p.n))).map(pack);
        const pairs = packs.filter(pk => !pk.t.afterMid), eternal = packs.find(pk => pk.t.afterMid);
        let best = null;
        const tryCombo = (fixed, free) => {
          if (fixed && mid + midIt.L + fixed.len > gap) return;
          const taken = new Set(free.concat(fixed ? [fixed] : []).flatMap(pk => pk.t.parts.map(p => p.n)));
          const cands = left.filter(u => !taken.has(u.n)).concat(free);
          const segs = stretches(fixed);
          const r = knapSegs(cands, segs.map(g => g.len));
          r.segs = segs;
          if (fixed) { r.l += fixed.l; r.at = mid + midIt.L; }
          if (!best || r.l > best.l + 1e-12) best = { ...r, fixed };
        };
        for (const mx of [[]].concat(pairs.map(p => [p]))) {
          tryCombo(null, mx);
          if (eternal && mid === 20) tryCombo(eternal, mx);
        }
        return best && best.l > 0 ? best : null;
      };
      let yTop = 0;
      for (let row = 0; row < 40; row++) {
        const startX = row === 0 ? mineLen : 0;
        const segXs = [];
        for (let x = startX; x + cw + gap + cw <= N; x += cw + gap) segXs.push(x + cw);
        if (!segXs.length) { if (row === 0) notes.push(`A ${gap}-unit gap with two cannons doesn't fit across a ${N}×${N} plot.`); break; }
        const plans = [];
        for (const sx of segXs) {
          const pl = planLine();
          if (!pl) break;
          pl.sx = sx;
          pl.items = pl.parts.flatMap(k => k.items);
          pl.items.forEach(c => (c.t ? c.t.parts.map(p => p.n) : [c.n]).forEach(n => used.add(n)));
          if (pl.fixed) pl.fixed.t.parts.forEach(p => used.add(p.n));
          plans.push(pl);
        }
        if (!plans.length) break;
        const allW = plans.flatMap(pl => pl.items.map(c => c.W).concat(pl.fixed ? [pl.fixed.W] : []));
        const rowW = Math.max(cannon.W, row === 0 && mine && !mineIsGhost ? mine.W : 0, mid ? midIt.W : 0, ...allW);
        if (yTop + rowW > N) { notes.push("The plot is full, so the rest of the upgraders weren't placed."); break; }
        const cy = yTop + Math.floor(rowW / 2);
        const at = (it, x, z = 0, extra) => put(it.n, x, cy - Math.floor(it.W / 2), z, extra);
        if (row === 0 && mine && !mineIsGhost) at(mine, 0, 0, { mode: "mine" });
        // cannons: one before each gap and one after the last
        for (let k = 0; k <= plans.length; k++) at(cannon, startX + k * (cw + gap));
        for (const pl of plans) {
          pl.segs.forEach((g, i) => {
            let u = g.from;
            for (const c of pl.parts[i].items) {
              if (c.t) c.t.parts.forEach(p => at(by.get(p.n), pl.sx + u + p.at, g.z));
              else at(by.get(c.n), pl.sx + u, g.z);
              u += c.len;
            }
          });
          if (pl.fixed) pl.fixed.t.parts.forEach(p => at(by.get(p.n), pl.sx + pl.at + p.at, MID.z + (p.dz || 0)));
          if (mid) at(midIt, pl.sx + mid, 0, { support: true });
          const count = pl.items.reduce((s, c) => s + (c.t ? c.t.parts.length : 1), 0) + (pl.fixed ? pl.fixed.t.parts.length : 0);
          const tricks = pl.items.filter(c => c.t).map(c => c.t.name).concat(pl.fixed ? [pl.fixed.t.name] : []);
          lines.push({ x: pl.sx, y: cy, len: gap, l: pl.l, count, tricks });
        }
        yTop += rowW + 1;
        if (!ups.some(u => !used.has(u.n))) break;
      }
      if (mine && mineIsGhost) { const s = findSpot(mine, yTop); if (s) put(mine.n, s.x, s.y, 0, { mode: "ghost" }); }
      if (furnace) { const s = findSpot(furnace, Math.max(0, yTop - 1)); if (s) put(furnace.n, s.x, s.y, 0); }
      ghosts.slice(0, 3).forEach(g => { const s = findSpot(g, yTop); if (s) put(g.n, s.x, s.y, 0, { mode: "ghost" }); });
      lines.forEach((l, i) => notes.push(`Line ${i + 1}: ${l.count} items, ${fmtMult(l.l)} over ${l.len} units (MPU x${Math.pow(10, l.l / l.len).toFixed(3)})${l.tricks.length ? " · " + l.tricks.join(", ") : ""}`));
      if (!lines.length) notes.push("No upgraders with a known multiplier were found for these settings.");
      return { placed, notes, N, lines };
    }

    // ----- no cannons: one long line snaking across the plot (turn items not placed) -----
    for (const t of TRICKS.filter(t => !t.afterMid).filter(trickOk)) {
      if (!t.parts.every(p => ups.some(u => u.n === p.n))) continue;
      ups = ups.filter(u => !t.parts.some(p => p.n === u.n)).concat([pack(t)]);
    }
    ups.sort((a, b) => b.l / b.len - a.l / a.len);
    let x = 0, y = 0, rowW = 0;
    if (mine) { put(mine.n, 0, 0, 0, { mode: mineIsGhost ? "ghost" : "mine" }); x = mine.L; rowW = mine.W; }
    const line = { count: 0, l: 0, len: 0, tricks: [] };
    for (const u of ups) {
      if (x + u.len > N) { y += rowW + 1; x = 0; rowW = 0; }
      if (y + u.W > N) { notes.push("The plot is full, so the rest of the upgraders weren't placed."); break; }
      if (u.t) { u.t.parts.forEach(p => put(p.n, x + p.at, y, 0)); line.tricks.push(u.t.name); line.count += u.t.parts.length; }
      else { put(u.n, x, y, 0); line.count++; }
      x += u.len; rowW = Math.max(rowW, u.W); line.l += u.l; line.len += u.len;
    }
    const yEnd = y + rowW + 1;
    if (furnace) { const s = findSpot(furnace, Math.max(0, y)); if (s) put(furnace.n, s.x, s.y, 0); }
    ghosts.slice(0, 3).forEach(g => { const s = findSpot(g, yEnd); if (s) put(g.n, s.x, s.y, 0, { mode: "ghost" }); });
    lines.push(line);
    notes.push(`${line.count} upgraders, ${fmtMult(line.l)} over ${line.len} units${line.len ? ` (MPU x${Math.pow(10, line.l / line.len).toFixed(3)})` : ""}${line.tricks.length ? " · " + line.tricks.join(", ") : ""}. Turn items aren't placed; add them where the line changes rows.`);
    return { placed, notes, N, lines };
  }

  const API = { setSuffixes, parseMoney, fmtMoney, fmtMult, parseSize, parseRate, parseWorth, furnaceMult, buildCatalog, plotSize, foot, problems, evaluate, autoBuild, GAPS, TRICKS, MID };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.MH_SETUP = API;
})(typeof window !== "undefined" ? window : globalThis);
