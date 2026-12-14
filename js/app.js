/* =========================================================================
   MCX DataEdge — Intelligent Adaptive Trading Partner (v5 Controller)
   Connects Smart Shortlist, 4-Strategy Behaviour Lab, Descriptive Stats,
   Paper Trading Journal & Official MCX Bhavcopy Vault. Zero Dropdowns!
   ========================================================================= */

(function () {
  "use strict";

  var STORAGE_KEY = "mcx_dataedge_intelligent_v5";

  var state = {
    dataset: null,
    system: null,
    activeView: "view-shortlist",
    // Global Trading Slicers
    tradeMode: "BOTH",
    tierMode: "SMALL_ACCT",
    capital: 100000,
    riskPct: 2.0,
    dailyLossLimitPct: 3.0,
    brokeragePerOrder: 20,
    // Intelligent Strategy Acceptance Criteria (1-Click Slicers)
    minWinRate: 50,
    minRR: 1.4,
    maxDrawdown: 10,
    includeCosts: true,
    // View-specific selections
    inspectSym: "GOLDTEN",
    labSym: "GOLDTEN",
    labStratId: null, // auto-selects #1 tournament winner
    dsSym: "GOLDTEN",
    dsMetric: "return_pct",
    dsWindow: 0,
    dataSym: "GOLDTEN",
    costSym: "GOLDTEN",
    // Paper Trading & Guardrails
    killSwitch: false,
    openPositions: [],
    closedTrades: [],
    pendingOrder: null
  };

  function $(id) { return document.getElementById(id); }

  function fmtINR(v) {
    var sign = v < 0 ? "-" : "";
    return sign + "₹" + Math.abs(Math.round(v)).toLocaleString("en-IN");
  }

  function fmtPrice(v, tick) {
    return tick < 1 ? Number(v).toFixed(2) : Math.round(v).toLocaleString("en-IN");
  }

  function modeLabel(m) {
    if (m === "BUY_ONLY") return "Buy Only";
    if (m === "SELL_ONLY") return "Sell Only";
    return "Buy & Sell";
  }

  function toast(msg) {
    var el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("show"); }, 3400);
  }

  function copyTicker(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () {
        toast("Copied exact Kite search name: " + txt);
      }).catch(function () { toast("Search in Kite: " + txt); });
    } else {
      toast("Search in Kite: " + txt);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        tradeMode: state.tradeMode,
        tierMode: state.tierMode,
        capital: state.capital,
        riskPct: state.riskPct,
        minWinRate: state.minWinRate,
        minRR: state.minRR,
        maxDrawdown: state.maxDrawdown,
        killSwitch: state.killSwitch,
        openPositions: state.openPositions,
        closedTrades: state.closedTrades
      }));
    } catch (e) {}
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d.tradeMode === "BUY_ONLY" || d.tradeMode === "SELL_ONLY" || d.tradeMode === "BOTH") state.tradeMode = d.tradeMode;
      if (d.tierMode === "SMALL_ACCT" || d.tierMode === "ALL") state.tierMode = d.tierMode;
      if (typeof d.capital === "number") state.capital = d.capital;
      if (typeof d.riskPct === "number") state.riskPct = d.riskPct;
      if (typeof d.minWinRate === "number") state.minWinRate = d.minWinRate;
      if (typeof d.minRR === "number") state.minRR = d.minRR;
      if (typeof d.maxDrawdown === "number") state.maxDrawdown = d.maxDrawdown;
      if (typeof d.killSwitch === "boolean") state.killSwitch = d.killSwitch;
      if (Array.isArray(d.openPositions)) state.openPositions = d.openPositions;
      if (Array.isArray(d.closedTrades)) state.closedTrades = d.closedTrades;
    } catch (e) {}
  }

  function getContract(sym) {
    return state.dataset.contracts.find(function (c) { return c.symbol === sym; }) || state.dataset.contracts[0];
  }

  function getLatestBar(sym) {
    var arr = state.dataset.series[sym];
    return arr[arr.length - 1];
  }

  function getVisibleSymbols() {
    var list = state.tierMode === "SMALL_ACCT"
      ? state.dataset.contracts.filter(function (c) { return c.beginnerFriendly; })
      : state.dataset.contracts;
    return (list.length ? list : state.dataset.contracts).map(function (c) { return c.symbol; });
  }

  function ensureValidSymbols() {
    var first = state.dataset.contracts[0].symbol;
    ["inspectSym", "labSym", "dsSym", "dataSym", "costSym"].forEach(function (k) {
      if (!state.dataset.series[state[k]]) state[k] = first;
    });
  }

  function recomputeIntelligentSystem() {
    ensureValidSymbols();
    state.system = MCXIntelligent.runIntelligentSystem(state.dataset, {
      tradeMode: state.tradeMode,
      capital: state.capital,
      riskPct: state.riskPct,
      brokeragePerOrder: state.brokeragePerOrder,
      minWinRate: state.minWinRate,
      minRR: state.minRR,
      maxDrawdown: state.maxDrawdown,
      includeCosts: state.includeCosts
    });
  }

  function getPortfolioStats() {
    var unrealized = 0;
    state.openPositions.forEach(function (p) {
      var c = getContract(p.symbol);
      if (!state.dataset.series[p.symbol]) return;
      var ltp = getLatestBar(p.symbol).close;
      var diff = p.dir === "BUY" ? (ltp - p.entry) : (p.entry - ltp);
      var cost = MCXIntelligent.calcMcxCosts(c, p.entry, ltp, p.lots, state.brokeragePerOrder).total;
      unrealized += diff * c.multiplier * p.lots - cost;
    });
    var realized = state.closedTrades.reduce(function (a, t) { return a + t.netPnl; }, 0);
    var equity = state.capital + realized + unrealized;
    var maxDailyLoss = state.capital * (state.dailyLossLimitPct / 100);
    var locked = state.killSwitch || (realized + unrealized <= -maxDailyLoss);
    return { unrealized: unrealized, realized: realized, equity: equity, maxDailyLoss: maxDailyLoss, locked: locked };
  }

  function switchView(viewId) {
    state.activeView = viewId;
    Array.prototype.forEach.call(document.querySelectorAll(".nav-item"), function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-view") === viewId);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".view-panel"), function (p) {
      p.classList.toggle("active", p.id === viewId);
    });
    setTimeout(renderAll, 15);
  }

  function renderSymbolSlicer(containerId, activeSym, onPick) {
    var el = $(containerId);
    if (!el) return;
    el.innerHTML = state.dataset.contracts.map(function (c) {
      return '<button type="button" class="pill-btn' + (c.symbol === activeSym ? " active" : "") + '" data-sym="' + c.symbol + '">' + c.symbol + '</button>';
    }).join("");
    Array.prototype.forEach.call(el.querySelectorAll("button"), function (btn) {
      btn.addEventListener("click", function () { onPick(btn.getAttribute("data-sym")); });
    });
  }

  // ==================== SHARED CHROME ====================

  function renderChrome() {
    var pf = getPortfolioStats();
    var meta = state.dataset.meta;
    var visSet = {};
    getVisibleSymbols().forEach(function (s) { visSet[s] = true; });

    var visShortlist = state.system.shortlist.filter(function (x) { return !!visSet[x.symbol]; });
    var verifiedCount = state.system.watchlist.filter(function (x) { return x.hasVerifiedStrategy; }).length;

    $("nav-shortlist-count").textContent = String(visShortlist.length);
    $("nav-open-count").textContent = String(state.openPositions.length);

    $("rail-end-date").textContent = meta.endDate;
    $("rail-days").textContent = meta.tradingDays + " days";
    $("rail-verified").textContent = verifiedCount + " / " + state.system.watchlist.length;

    $("top-date").textContent = meta.endDate;
    $("top-balance").textContent = fmtINR(pf.equity);

    var dmBar = $("data-mode-bar");
    var dmText = $("data-mode-text");
    if (meta.isRealData) {
      dmBar.className = "data-mode-bar is-real";
      dmText.innerHTML = "<strong>100% REAL OFFICIAL ZERODHA KITE MCX DATA LOADED</strong> (" + meta.startDate + " → " + meta.endDate + " • " + meta.tradingDays + " days) — Tournament &amp; Shortlist running on real Kite/MCX history!";
    } else {
      dmBar.className = "data-mode-bar";
      dmText.innerHTML = "<strong>PREVIEW DATA MODE</strong> (Calibrated to Kite Close) — Click <strong>⬆ Upload Official MCX CSV(s)</strong> anytime to run this Intelligent Engine on 100% real MCX Bhavcopy history.";
    }

    var kb = $("btn-kill-switch");
    var lockBanner = $("lock-alert");
    if (pf.locked) {
      kb.classList.add("active");
      kb.textContent = state.killSwitch ? "STOPPED (UNLOCK)" : "DAILY LOSS LIMIT HIT";
      lockBanner.classList.add("show");
      $("lock-alert-text").textContent = state.killSwitch
        ? "EMERGENCY STOP ACTIVE — All new paper trades paused."
        : "DAILY LOSS LIMIT HIT — Auto-locked to protect your capital.";
    } else {
      kb.classList.remove("active");
      kb.textContent = "Emergency Stop";
      lockBanner.classList.remove("show");
    }

    // Global Slicer Highlights
    $("sl-dir-buy").className = "pill-btn" + (state.tradeMode === "BUY_ONLY" ? " active-buy" : "");
    $("sl-dir-sell").className = "pill-btn" + (state.tradeMode === "SELL_ONLY" ? " active-sell" : "");
    $("sl-dir-both").className = "pill-btn" + (state.tradeMode === "BOTH" ? " active" : "");

    $("sl-tier-small").className = "pill-btn" + (state.tierMode === "SMALL_ACCT" ? " active" : "");
    $("sl-tier-all").className = "pill-btn" + (state.tierMode === "ALL" ? " active" : "");

    [100000, 250000, 500000].forEach(function (v) {
      var b = $("sl-cap-" + v);
      if (b) b.className = "pill-btn" + (state.capital === v ? " active" : "");
    });
    if (document.activeElement !== $("input-cap-custom")) $("input-cap-custom").value = state.capital;

    [1.0, 1.5, 2.0, 2.5].forEach(function (r) {
      var b = $("sl-risk-" + String(r).replace(".", "_"));
      if (b) b.className = "pill-btn" + (state.riskPct === r ? " active" : "");
    });

    // Criteria Slicer Highlights
    [45, 50, 55, 60].forEach(function (w) {
      var b = $("cr-wr-" + w);
      if (b) b.className = "pill-btn" + (state.minWinRate === w ? " active" : "");
    });
    [1.2, 1.4, 1.7, 2.0].forEach(function (rr) {
      var b = $("cr-rr-" + String(rr).replace(".", "_"));
      if (b) b.className = "pill-btn" + (state.minRR === rr ? " active" : "");
    });
    [5, 8, 10, 15].forEach(function (dd) {
      var b = $("cr-dd-" + dd);
      if (b) b.className = "pill-btn" + (state.maxDrawdown === dd ? " active" : "");
    });
  }

  // ==================== VIEW 1: SMART SHORTLIST (MASTER PAGE) ====================

  function renderShortlistView() {
    var visSyms = getVisibleSymbols();
    var visSet = {};
    visSyms.forEach(function (s) { visSet[s] = true; });

    var visibleBoard = state.system.watchlist.filter(function (x) { return !!visSet[x.symbol]; });
    var rawShortlist = state.system.shortlist.filter(function (x) { return !!visSet[x.symbol]; });

    // Hide oversized twin (e.g., GOLDM) if smallerAlt (GOLDTEN) fits capital cleanly and twin doesn't
    var shortlist = rawShortlist.filter(function (item) {
      if (item.contract.smallerAlt && item.sizing.recLots === 0) return false;
      return true;
    });
    if (shortlist.length === 0 && rawShortlist.length > 0) shortlist = rawShortlist;

    var pf = getPortfolioStats();
    var verifiedInView = visibleBoard.filter(function (x) { return x.hasVerifiedStrategy; });

    // Human Partner Daily Briefing
    var brief = $("mentor-brief");
    if (pf.locked) {
      brief.className = "mentor-brief calm-wait";
      $("brief-kicker").textContent = "PARTNER SAFETY LOCK";
      $("brief-title").textContent = "Step Back — Capital Protection Lock Is Active";
      $("brief-body").textContent = "We protect your ₹" + state.capital.toLocaleString("en-IN") + " first. Review your open paper risk before taking another setup.";
    } else if (shortlist.length > 0) {
      var top = shortlist[0];
      brief.className = "mentor-brief";
      $("brief-kicker").textContent = "PARTNER DAILY BRIEFING • " + modeLabel(state.tradeMode).toUpperCase() + " • CRITERIA: WR ≥ " + state.minWinRate + "% | R:R ≥ " + state.minRR + " | DD ≤ " + state.maxDrawdown + "%";
      $("brief-title").textContent = shortlist.length + " High-Probability Trade" + (shortlist.length > 1 ? "s" : "") + " Shortlisted — Top Pick: " + top.status + " " + top.symbol + " (" + top.activeMatch.evalC.grade + ")";
      $("brief-body").innerHTML = "Instead of forcing one rule on every commodity, our tournament matched <strong>" + top.symbol +
        "</strong> to its winning strategy (<strong>" + top.activeMatch.bt.strategy.name + "</strong> — " + top.activeMatch.evalC.effWR.toFixed(0) +
        "% Win Prob, 1:" + top.activeMatch.evalC.effRR.toFixed(2) + " R:R, " + top.activeMatch.evalC.effDD.toFixed(1) +
        "% Max DD). " + (verifiedInView.length - shortlist.length > 0 ? ("Another " + (verifiedInView.length - shortlist.length) + " verified commodity(s) are patiently waiting for their entry trigger.") : "");
    } else {
      brief.className = "mentor-brief calm-wait";
      $("brief-kicker").textContent = "PARTNER DAILY BRIEFING • " + modeLabel(state.tradeMode).toUpperCase();
      $("brief-title").textContent = "No Trade Shortlisted Right Now — Patience Pays";
      var hint = verifiedInView.length > 0
        ? "Good news: " + verifiedInView.map(function (v) { return v.symbol + " (" + v.winner.bt.strategy.shortTag + ")"; }).join(", ") + " passed all strategy tests — they simply haven't fired a fresh entry trigger today (or are filtered by your Buy/Sell slicer)."
        : "None of the watched contracts passed your current strict criteria (Win ≥ " + state.minWinRate + "%, R:R ≥ " + state.minRR + ", Max DD ≤ " + state.maxDrawdown + "%). Try testing 45%+ Win Rate or inspect the Behaviour Lab!";
      $("brief-body").textContent = hint;
    }

    // Shortlist Cards
    var stack = $("shortlist-stack");
    if (shortlist.length === 0) {
      var radarCards = verifiedInView.map(function (v) {
        var vc = v.contract;
        var w = v.watchInfo;
        var winBt = v.winner.bt;
        var winEv = v.winner.evalC;
        var biasNote = w.drift15Pct <= -1.0
          ? '15-Day Trend is <strong>Bearish (' + w.drift15Pct.toFixed(2) + '%)</strong> — watch <strong>SELL</strong> breakdown below'
          : (w.drift15Pct >= 1.0
            ? '15-Day Trend is <strong>Bullish (+' + w.drift15Pct.toFixed(2) + '%)</strong> — watch <strong>BUY</strong> breakout above'
            : '15-Day Trend is <strong>Flat (' + (w.drift15Pct >= 0 ? "+" : "") + w.drift15Pct.toFixed(2) + '%)</strong> — needs ±1.0% trend + expansion');

        return '<div class="card" style="border-left:4px solid var(--accent);margin-bottom:0">' +
          '<div class="rec-top" style="margin-bottom:10px">' +
            '<div>' +
              '<span class="rec-rank">TONIGHT\'S TRIGGER RADAR • ' + winBt.strategy.name.toUpperCase() + '</span>' +
              '<div class="rec-title" style="font-size:18px">' + vc.brokerTicker + ' <span class="muted" style="font-size:13px">(' + vc.name + ')</span></div>' +
              '<div class="rec-meta">Verified Edge: <strong>' + winEv.effWR.toFixed(0) + '% Win</strong> • PF <strong>' + winEv.effPF.toFixed(2) + '</strong> • Max DD <strong>' + winEv.effDD.toFixed(1) + '%</strong> • Exit by <strong>' + vc.lastSafeExit + '</strong></div>' +
            '</div>' +
            '<span class="badge badge-info">WATCHING</span>' +
          '</div>' +
          '<div class="why-box" style="margin-bottom:10px">' + biasNote + '. Today\'s range is <strong>' + fmtPrice(w.todayRange, vc.tick) + ' pts</strong> (' + (w.rngRatio * 100).toFixed(0) + '% of required ' + fmtPrice(w.reqRange, vc.tick) + ' pts expansion).</div>' +
          '<div class="price-trio" style="margin-bottom:10px">' +
            '<div class="pbox"><div class="plbl">SELL Alert Level</div><div class="pval neg">₹' + fmtPrice(w.sellTrigger, vc.tick) + '</div><div class="psub">' + fmtPrice(w.distSellPts, vc.tick) + ' pts below LTP</div></div>' +
            '<div class="pbox"><div class="plbl">BUY Alert Level</div><div class="pval pos">₹' + fmtPrice(w.buyTrigger, vc.tick) + '</div><div class="psub">' + fmtPrice(w.distBuyPts, vc.tick) + ' pts above LTP</div></div>' +
            '<div class="pbox"><div class="plbl">Est. 1-Lot Risk / Tgt</div><div class="pval">' + fmtINR(w.slRs) + '</div><div class="psub">Target: +' + fmtINR(w.tgtRs) + ' (1:2)</div></div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" class="btn-ghost btn-copy-alert" data-val="' + Math.round(w.sellTrigger) + '" style="font-size:12px">Copy SELL Alert ₹' + fmtPrice(w.sellTrigger, vc.tick) + '</button>' +
            '<button type="button" class="btn-ghost btn-copy-alert" data-val="' + Math.round(w.buyTrigger) + '" style="font-size:12px">Copy BUY Alert ₹' + fmtPrice(w.buyTrigger, vc.tick) + '</button>' +
            '<button type="button" class="link-btn btn-radar-lab" data-sym="' + vc.symbol + '">Inspect Tournament →</button>' +
          '</div>' +
        '</div>';
      }).join("");

      stack.innerHTML = radarCards +
        '<div class="card">' +
          '<div class="card-title">Evening Check Routine (10:30 – 11:25 PM IST)</div>' +
          '<p class="muted" style="margin-top:6px">Set Kite alerts at the exact levels above and close your screen. Only log a paper trade if price breaks the level AND closes in the top/bottom 22% of the daily candle near the evening close.</p>' +
          '<div style="margin-top:12px"><button type="button" class="btn-primary" id="btn-empty-goto-lab">Inspect 4-Strategy Tournament Lab →</button></div>' +
        '</div>';

      var bLab = $("btn-empty-goto-lab");
      if (bLab) bLab.addEventListener("click", function () { switchView("view-lab"); });
      Array.prototype.forEach.call(stack.querySelectorAll(".btn-copy-alert"), function (b) {
        b.addEventListener("click", function () { copyTicker(b.getAttribute("data-val")); });
      });
      Array.prototype.forEach.call(stack.querySelectorAll(".btn-radar-lab"), function (b) {
        b.addEventListener("click", function () { state.labSym = b.getAttribute("data-sym"); state.labStratId = null; switchView("view-lab"); });
      });
    } else {
      toast("Search in Kite: " + txt);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        tradeMode: state.tradeMode,
        tierMode: state.tierMode,
        capital: state.capital,
        riskPct: state.riskPct,
        minWinRate: state.minWinRate,
        minRR: state.minRR,
        maxDrawdown: state.maxDrawdown,
        killSwitch: state.killSwitch,
        openPositions: state.openPositions,
        closedTrades: state.closedTrades
      }));
    } catch (e) {}
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d.tradeMode === "BUY_ONLY" || d.tradeMode === "SELL_ONLY" || d.tradeMode === "BOTH") state.tradeMode = d.tradeMode;
      if (d.tierMode === "SMALL_ACCT" || d.tierMode === "ALL") state.tierMode = d.tierMode;
      if (typeof d.capital === "number") state.capital = d.capital;
      if (typeof d.riskPct === "number") state.riskPct = d.riskPct;
      if (typeof d.minWinRate === "number") state.minWinRate = d.minWinRate;
      if (typeof d.minRR === "number") state.minRR = d.minRR;
      if (typeof d.maxDrawdown === "number") state.maxDrawdown = d.maxDrawdown;
      if (typeof d.killSwitch === "boolean") state.killSwitch = d.killSwitch;
      if (Array.isArray(d.openPositions)) state.openPositions = d.openPositions;
      if (Array.isArray(d.closedTrades)) state.closedTrades = d.closedTrades;
    } catch (e) {}
  }

  function getContract(sym) {
    return state.dataset.contracts.find(function (c) { return c.symbol === sym; }) || state.dataset.contracts[0];
  }

  function getLatestBar(sym) {
    var arr = state.dataset.series[sym];
    return arr[arr.length - 1];
  }

  function getVisibleSymbols() {
    var list = state.tierMode === "SMALL_ACCT"
      ? state.dataset.contracts.filter(function (c) { return c.beginnerFriendly; })
      : state.dataset.contracts;
    return (list.length ? list : state.dataset.contracts).map(function (c) { return c.symbol; });
  }

  function ensureValidSymbols() {
    var first = state.dataset.contracts[0].symbol;
    ["inspectSym", "labSym", "dsSym", "dataSym", "costSym"].forEach(function (k) {
      if (!state.dataset.series[state[k]]) state[k] = first;
    });
  }

  function recomputeIntelligentSystem() {
    ensureValidSymbols();
    state.system = MCXIntelligent.runIntelligentSystem(state.dataset, {
      tradeMode: state.tradeMode,
      capital: state.capital,
      riskPct: state.riskPct,
      brokeragePerOrder: state.brokeragePerOrder,
      minWinRate: state.minWinRate,
      minRR: state.minRR,
      maxDrawdown: state.maxDrawdown,
      includeCosts: state.includeCosts
    });
  }

  function getPortfolioStats() {
    var unrealized = 0;
    state.openPositions.forEach(function (p) {
      var c = getContract(p.symbol);
      if (!state.dataset.series[p.symbol]) return;
      var ltp = getLatestBar(p.symbol).close;
      var diff = p.dir === "BUY" ? (ltp - p.entry) : (p.entry - ltp);
      var cost = MCXIntelligent.calcMcxCosts(c, p.entry, ltp, p.lots, state.brokeragePerOrder).total;
      unrealized += diff * c.multiplier * p.lots - cost;
    });
    var realized = state.closedTrades.reduce(function (a, t) { return a + t.netPnl; }, 0);
    var equity = state.capital + realized + unrealized;
    var maxDailyLoss = state.capital * (state.dailyLossLimitPct / 100);
    var locked = state.killSwitch || (realized + unrealized <= -maxDailyLoss);
    return { unrealized: unrealized, realized: realized, equity: equity, maxDailyLoss: maxDailyLoss, locked: locked };
  }

  function switchView(viewId) {
    state.activeView = viewId;
    Array.prototype.forEach.call(document.querySelectorAll(".nav-item"), function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-view") === viewId);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".view-panel"), function (p) {
      p.classList.toggle("active", p.id === viewId);
    });
    setTimeout(renderAll, 15);
  }

  function renderSymbolSlicer(containerId, activeSym, onPick) {
    var el = $(containerId);
    if (!el) return;
    el.innerHTML = state.dataset.contracts.map(function (c) {
      return '<button type="button" class="pill-btn' + (c.symbol === activeSym ? " active" : "") + '" data-sym="' + c.symbol + '">' + c.symbol + '</button>';
    }).join("");
    Array.prototype.forEach.call(el.querySelectorAll("button"), function (btn) {
      btn.addEventListener("click", function () { onPick(btn.getAttribute("data-sym")); });
    });
  }

  // ==================== SHARED CHROME ====================

  function renderChrome() {
    var pf = getPortfolioStats();
    var meta = state.dataset.meta;
    var visSet = {};
    getVisibleSymbols().forEach(function (s) { visSet[s] = true; });

    var visShortlist = state.system.shortlist.filter(function (x) { return !!visSet[x.symbol]; });
    var verifiedCount = state.system.watchlist.filter(function (x) { return x.hasVerifiedStrategy; }).length;

    $("nav-shortlist-count").textContent = String(visShortlist.length);
    $("nav-open-count").textContent = String(state.openPositions.length);

    $("rail-end-date").textContent = meta.endDate;
    $("rail-days").textContent = meta.tradingDays + " days";
    $("rail-verified").textContent = verifiedCount + " / " + state.system.watchlist.length;

    $("top-date").textContent = meta.endDate;
    $("top-balance").textContent = fmtINR(pf.equity);

    var dmBar = $("data-mode-bar");
    var dmText = $("data-mode-text");
    if (meta.isRealData) {
      dmBar.className = "data-mode-bar is-real";
      dmText.innerHTML = "<strong>100% REAL OFFICIAL ZERODHA KITE MCX DATA LOADED</strong> (" + meta.startDate + " → " + meta.endDate + " • " + meta.tradingDays + " days) — Tournament &amp; Shortlist running on real Kite/MCX history!";
    } else {
      dmBar.className = "data-mode-bar";
      dmText.innerHTML = "<strong>PREVIEW DATA MODE</strong> (Calibrated to Kite Close) — Click <strong>⬆ Upload Official MCX CSV(s)</strong> anytime to run this Intelligent Engine on 100% real MCX Bhavcopy history.";
    }

    var kb = $("btn-kill-switch");
    var lockBanner = $("lock-alert");
    if (pf.locked) {
      kb.classList.add("active");
      kb.textContent = state.killSwitch ? "STOPPED (UNLOCK)" : "DAILY LOSS LIMIT HIT";
      lockBanner.classList.add("show");
      $("lock-alert-text").textContent = state.killSwitch
        ? "EMERGENCY STOP ACTIVE — All new paper trades paused."
        : "DAILY LOSS LIMIT HIT — Auto-locked to protect your capital.";
    } else {
      kb.classList.remove("active");
      kb.textContent = "Emergency Stop";
      lockBanner.classList.remove("show");
    }

    // Global Slicer Highlights
    $("sl-dir-buy").className = "pill-btn" + (state.tradeMode === "BUY_ONLY" ? " active-buy" : "");
    $("sl-dir-sell").className = "pill-btn" + (state.tradeMode === "SELL_ONLY" ? " active-sell" : "");
    $("sl-dir-both").className = "pill-btn" + (state.tradeMode === "BOTH" ? " active" : "");

    $("sl-tier-small").className = "pill-btn" + (state.tierMode === "SMALL_ACCT" ? " active" : "");
    $("sl-tier-all").className = "pill-btn" + (state.tierMode === "ALL" ? " active" : "");

    [100000, 250000, 500000].forEach(function (v) {
      var b = $("sl-cap-" + v);
      if (b) b.className = "pill-btn" + (state.capital === v ? " active" : "");
    });
    if (document.activeElement !== $("input-cap-custom")) $("input-cap-custom").value = state.capital;

    [1.0, 1.5, 2.0, 2.5].forEach(function (r) {
      var b = $("sl-risk-" + String(r).replace(".", "_"));
      if (b) b.className = "pill-btn" + (state.riskPct === r ? " active" : "");
    });

    // Criteria Slicer Highlights
    [45, 50, 55, 60].forEach(function (w) {
      var b = $("cr-wr-" + w);
      if (b) b.className = "pill-btn" + (state.minWinRate === w ? " active" : "");
    });
    [1.2, 1.4, 1.7, 2.0].forEach(function (rr) {
      var b = $("cr-rr-" + String(rr).replace(".", "_"));
      if (b) b.className = "pill-btn" + (state.minRR === rr ? " active" : "");
    });
    [5, 8, 10, 15].forEach(function (dd) {
      var b = $("cr-dd-" + dd);
      if (b) b.className = "pill-btn" + (state.maxDrawdown === dd ? " active" : "");
    });
  }

  // ==================== VIEW 1: SMART SHORTLIST (MASTER PAGE) ====================

  function renderShortlistView() {
    var visSyms = getVisibleSymbols();
    var visSet = {};
    visSyms.forEach(function (s) { visSet[s] = true; });

    var visibleBoard = state.system.watchlist.filter(function (x) { return !!visSet[x.symbol]; });
    var rawShortlist = state.system.shortlist.filter(function (x) { return !!visSet[x.symbol]; });

    // Hide oversized twin (e.g., GOLDM) if smallerAlt (GOLDTEN) fits capital cleanly and twin doesn't
    var shortlist = rawShortlist.filter(function (item) {
      if (item.contract.smallerAlt && item.sizing.recLots === 0) return false;
      return true;
    });
    if (shortlist.length === 0 && rawShortlist.length > 0) shortlist = rawShortlist;

    var pf = getPortfolioStats();
    var verifiedInView = visibleBoard.filter(function (x) { return x.hasVerifiedStrategy; });

    // Human Partner Daily Briefing
    var brief = $("mentor-brief");
    if (pf.locked) {
      brief.className = "mentor-brief calm-wait";
      $("brief-kicker").textContent = "PARTNER SAFETY LOCK";
      $("brief-title").textContent = "Step Back — Capital Protection Lock Is Active";
      $("brief-body").textContent = "We protect your ₹" + state.capital.toLocaleString("en-IN") + " first. Review your open paper risk before taking another setup.";
    } else if (shortlist.length > 0) {
      var top = shortlist[0];
      brief.className = "mentor-brief";
      $("brief-kicker").textContent = "PARTNER DAILY BRIEFING • " + modeLabel(state.tradeMode).toUpperCase() + " • CRITERIA: WR ≥ " + state.minWinRate + "% | R:R ≥ " + state.minRR + " | DD ≤ " + state.maxDrawdown + "%";
      $("brief-title").textContent = shortlist.length + " High-Probability Trade" + (shortlist.length > 1 ? "s" : "") + " Shortlisted — Top Pick: " + top.status + " " + top.symbol + " (" + top.activeMatch.evalC.grade + ")";
      $("brief-body").innerHTML = "Instead of forcing one rule on every commodity, our tournament matched <strong>" + top.symbol +
        "</strong> to its winning strategy (<strong>" + top.activeMatch.bt.strategy.name + "</strong> — " + top.activeMatch.evalC.effWR.toFixed(0) +
        "% Win Prob, 1:" + top.activeMatch.evalC.effRR.toFixed(2) + " R:R, " + top.activeMatch.evalC.effDD.toFixed(1) +
        "% Max DD). " + (verifiedInView.length - shortlist.length > 0 ? ("Another " + (verifiedInView.length - shortlist.length) + " verified commodity(s) are patiently waiting for their entry trigger.") : "");
    } else {
      brief.className = "mentor-brief calm-wait";
      $("brief-kicker").textContent = "PARTNER DAILY BRIEFING • " + modeLabel(state.tradeMode).toUpperCase();
      $("brief-title").textContent = "No Trade Shortlisted Right Now — Patience Pays";
      var hint = verifiedInView.length > 0
        ? "Good news: " + verifiedInView.map(function (v) { return v.symbol + " (" + v.winner.bt.strategy.shortTag + ")"; }).join(", ") + " passed all strategy tests — they simply haven't fired a fresh entry trigger today (or are filtered by your Buy/Sell slicer)."
        : "None of the watched contracts passed your current strict criteria (Win ≥ " + state.minWinRate + "%, R:R ≥ " + state.minRR + ", Max DD ≤ " + state.maxDrawdown + "%). Try testing 45%+ Win Rate or inspect the Behaviour Lab!";
      $("brief-body").textContent = hint;
    }

    // Shortlist Cards
    var stack = $("shortlist-stack");
    if (shortlist.length === 0) {
      stack.innerHTML =
        '<div class="card">' +
          '<div class="card-title">Why Being Empty Is Good Discipline</div>' +
          '<p class="muted" style="margin-top:6px">Professional traders spend 80% of their time waiting. Click any commodity on the right to see its Behaviour DNA &amp; 4-Strategy Tournament results, or adjust your <strong>Min Win% / Max Drawdown</strong> slicers above to explore how criteria affect the shortlist.</p>' +
          '<div style="margin-top:12px"><button type="button" class="btn-primary" id="btn-empty-goto-lab">Inspect 4-Strategy Tournament Lab →</button></div>' +
        '</div>';
      var bLab = $("btn-empty-goto-lab");
      if (bLab) bLab.addEventListener("click", function () { switchView("view-lab"); });
    } else {
      stack.innerHTML = shortlist.map(function (item, idx) {
        var c = item.contract;
        var m = item.activeMatch;
        var bt = m.bt;
        var evC = m.evalC;
        var lv = bt.levels;
        var sz = item.sizing;
        var isBuy = item.status === "BUY";
        var canLog = !pf.locked && sz.recLots >= 1;

        var corrHtml = item.corrWarnings && item.corrWarnings.length
          ? '<div class="corr-warn-box"><strong>Portfolio Correlation Warning:</strong> Highly correlated with ' + item.corrWarnings.join(", ") + '. Avoid taking both at the same time to prevent hidden double risk.</div>'
          : '';

        var sizeHtml = sz.recLots >= 1
          ? '<div class="sizing-strip"><div><strong>Safe Size for ' + fmtINR(state.capital) + ':</strong> ' + sz.recLots + ' Lot(s) (' + c.lotSizeDesc + '/lot)</div><div class="muted">Margin: ~' + fmtINR(sz.estMargin) + ' • MCX Taxes: ₹' + Math.round(sz.costs.total) + '</div></div>'
          : '<div class="sizing-strip warn"><div><strong>1 Lot Risk (' + fmtINR(lv.riskPerLot) + ') Exceeds ' + state.riskPct + '% Cap (' + fmtINR(sz.maxRiskRs) + '):</strong> ' + (c.smallerAlt ? 'Switch to <strong>' + c.smallerAlt + '</strong>!' : 'Adjust Risk % slicer for paper practice, or skip in live trading.') + '</div></div>';

        return '<article class="rec-card ' + (isBuy ? "is-buy" : "is-sell") + '">' +
          '<div class="rec-top">' +
            '<div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px">' +
                '<span class="rec-rank" style="margin:0">#' + (idx + 1) + ' SHORTLISTED</span>' +
                '<span class="score-pill">GRADE ' + evC.grade + ' • ' + evC.score + '/100</span>' +
                '<span class="badge ' + item.dna.badgeClass + '">' + item.dna.personality + '</span>' +
              '</div>' +
              '<div class="rec-title">' + item.status + ' ' + c.symbol + ' <span class="muted" style="font-size:13.5px;font-weight:600">via ' + bt.strategy.name + '</span></div>' +
            '</div>' +
            '<span class="action-badge ' + (isBuy ? "buy" : "sell") + '">' + item.status + ' NOW</span>' +
          '</div>' +

          '<div class="broker-strip">' +
            '<div class="broker-cell ticker-cell">' +
              '<div><div class="cell-k">Exact Kite Search Name (Futures Only)</div><div class="cell-v">' + c.brokerTicker + '</div></div>' +
              '<button type="button" class="btn-ghost btn-copy-t" data-ticker="' + c.brokerTicker + '" style="padding:5px 10px;font-size:12px">Copy</button>' +
            '</div>' +
            '<div class="broker-cell">' +
              '<div><div class="cell-k">Simple Exit Rule</div><div class="cell-v exit-v">Exit by ' + c.lastSafeExit + ' (' + c.exitDaysBefore + 'd early)</div></div>' +
            '</div>' +
          '</div>' +

          '<div class="price-trio">' +
            '<div class="pbox"><div class="plbl">' + (isBuy ? "Buy Around" : "Sell Around") + '</div><div class="pval">₹' + fmtPrice(lv.entry, c.tick) + '</div><div class="psub">Hold max ' + bt.strategy.maxHold + ' days</div></div>' +
            '<div class="pbox"><div class="plbl">Stop-Loss</div><div class="pval neg">₹' + fmtPrice(lv.stopLoss, c.tick) + '</div><div class="psub">Max Risk: ' + fmtINR(sz.totalRiskRs) + '</div></div>' +
            '<div class="pbox"><div class="plbl">Profit Target</div><div class="pval pos">₹' + fmtPrice(lv.target, c.tick) + '</div><div class="psub">Est. Net: +' + fmtINR(sz.totalRewardNetRs) + '</div></div>' +
          '</div>' +

          '<div class="strat-metrics-strip">' +
            '<div class="sm-tile"><div class="k">Win Prob</div><div class="v pos">' + evC.effWR.toFixed(0) + '%</div></div>' +
            '<div class="sm-tile"><div class="k">Realized R:R</div><div class="v">1 : ' + evC.effRR.toFixed(2) + '</div></div>' +
            '<div class="sm-tile"><div class="k">Max Drawdown</div><div class="v warn-txt">' + evC.effDD.toFixed(1) + '%</div></div>' +
            '<div class="sm-tile"><div class="k">Profit Factor</div><div class="v pos">' + evC.effPF.toFixed(2) + '</div></div>' +
            '<div class="sm-tile"><div class="k">Worst Streak</div><div class="v">' + bt.allM.maxLoseStreak + ' losses</div></div>' +
          '</div>' +

          '<div class="why-box"><strong>Why This Opportunity Made the Shortlist:</strong> ' + bt.liveTrigger.reason +
            ' This matches ' + c.symbol + '\'s statistical DNA (' + item.dna.personality + ') and averaged <strong>+' + fmtINR(evC.effExp) + '/trade net after MCX taxes</strong> across ' + bt.allM.trades + ' historical trades.</div>' +
          corrHtml +
          sizeHtml +

          '<div class="rec-footer">' +
            '<button type="button" class="cta-go ' + (isBuy ? "btn-buy" : "btn-sell") + ' btn-take-paper" data-sym="' + c.symbol + '" ' + (canLog ? "" : "disabled") + '>' +
              (canLog ? ("Log Paper " + item.status + " (" + sz.recLots + " Lot)") : (pf.locked ? "Paused by Safety Lock" : "Exceeds Risk Cap Above")) +
            '</button>' +
            '<button type="button" class="link-btn btn-goto-lab" data-sym="' + c.symbol + '">Inspect Tournament Proof →</button>' +
          '</div>' +
        '</article>';
      }).join("");

      Array.prototype.forEach.call(stack.querySelectorAll(".btn-copy-t"), function (b) {
        b.addEventListener("click", function () { copyTicker(b.getAttribute("data-ticker")); });
      });
      Array.prototype.forEach.call(stack.querySelectorAll(".btn-take-paper"), function (b) {
        b.addEventListener("click", function () { openModal(state.system.bySymbol[b.getAttribute("data-sym")]); });
      });
      Array.prototype.forEach.call(stack.querySelectorAll(".btn-goto-lab"), function (b) {
        b.addEventListener("click", function () {
          state.labSym = b.getAttribute("data-sym");
          state.labStratId = null;
          switchView("view-lab");
        });
      });
    }

    // Right Column: Commodity Behaviour & Match Board
    var pulse = $("pulse-list");
    pulse.innerHTML = visibleBoard.map(function (item) {
      var c = item.contract;
      var chgCls = item.dayChgPct >= 0 ? "pos" : "neg";
      return '<div class="pulse-row' + (c.symbol === state.inspectSym ? " selected" : "") + '" data-sym="' + c.symbol + '">' +
        '<div><strong>' + c.symbol + '</strong><div class="muted" style="font-size:11px">' + item.shortNote + '</div></div>' +
        '<div class="num"><strong>₹' + fmtPrice(item.bar.close, c.tick) + '</strong><div class="' + chgCls + '" style="font-size:11px">' + (item.dayChgPct >= 0 ? "+" : "") + item.dayChgPct.toFixed(2) + '%</div></div>' +
        '<div class="num"><span style="font-size:12px">' + item.winner.evalC.effWR.toFixed(0) + '%</span><div class="muted" style="font-size:10.5px">DD ' + item.winner.evalC.effDD.toFixed(0) + '%</div></div>' +
        '<div><span class="badge ' + item.statusClass + '">' + item.status + '</span></div>' +
      '</div>';
    }).join("");

    Array.prototype.forEach.call(pulse.querySelectorAll(".pulse-row"), function (row) {
      row.addEventListener("click", function () {
        state.inspectSym = row.getAttribute("data-sym");
        renderShortlistView();
      });
    });

    renderShortlistInspector();
  }

  function renderShortlistInspector() {
    var item = state.system.bySymbol[state.inspectSym] || state.system.watchlist[0];
    if (!item) return;
    var c = item.contract;
    var best = item.activeMatch || item.winner;
    $("insp-title").textContent = c.brokerTicker + " — " + item.dna.personality;
    $("insp-sub").textContent = "Best Strategy: " + best.bt.strategy.name + " (Score " + best.evalC.score + "/100) • Exit by " + c.lastSafeExit;

    if (item.activeMatch) {
      $("insp-why").innerHTML = "<strong>Active Trigger Today (" + item.status + "):</strong> " + best.bt.liveTrigger.reason;
    } else if (item.hasVerifiedStrategy) {
      $("insp-why").innerHTML = "<strong>Verified Strategy Ready — Waiting for Trigger:</strong> " + best.bt.strategy.name +
        " passed all 5 criteria (" + best.evalC.effWR.toFixed(0) + "% Win, " + best.evalC.effDD.toFixed(1) + "% Max DD), but today's bar has no entry signal yet. Patience!";
    } else {
      $("insp-why").innerHTML = "<strong>Why Rejected:</strong> Even the best strategy (" + best.bt.strategy.name + ") failed criteria due to: " +
        best.evalC.failedReasons.join("; ") + ".";
    }

    $("insp-checks").innerHTML = best.evalC.checks.map(function (ch) {
      return '<div class="check-row ' + (ch.pass ? "pass" : "fail") + '">' +
        '<div><strong>' + ch.name + '</strong><div class="muted" style="font-size:11.5px">Observed: ' + ch.val + '</div></div>' +
        '<span class="badge ' + (ch.pass ? "badge-buy" : "badge-sell") + '">' + (ch.pass ? "PASS" : "FAIL") + '</span>' +
        '</div>';
    }).join("");

    if (state.activeView === "view-shortlist") {
      var chartEv = {
        signal: item.activeMatch ? item.status : "NO TRADE",
        stopLoss: best.bt.levels.stopLoss,
        target: best.bt.levels.target,
        basisStd: 0.9
      };
      MCXCharts.drawFairValueChart($("chart-shortlist-fair"), state.dataset.series[c.symbol], chartEv);
    }
  }

  // ==================== VIEW 2: BEHAVIOUR DNA & 4-STRATEGY TOURNAMENT LAB ====================

  function renderLabView() {
    renderSymbolSlicer("lab-sym-slicers", state.labSym, function (sym) {
      state.labSym = sym;
      state.labStratId = null;
      renderLabView();
    });

    $("lab-tax-on").className = "pill-btn" + (state.includeCosts ? " active" : "");
    $("lab-tax-off").className = "pill-btn" + (!state.includeCosts ? " active" : "");

    var item = state.system.bySymbol[state.labSym] || state.system.watchlist[0];
    if (!item) return;
    var c = item.contract;
    var dna = item.dna;

    $("dna-title").textContent = c.symbol + " — " + c.name + " (" + c.lotSizeDesc + ")";
    $("dna-badge").textContent = dna.personality;
    $("dna-badge").className = "badge " + dna.badgeClass;
    $("dna-desc").textContent = dna.explanation;
    $("dna-fit").textContent = dna.naturalStyle;
    $("dna-vr").textContent = dna.varianceRatio5.toFixed(2) + " (AC1 " + (dna.ac1 >= 0 ? "+" : "") + dna.ac1.toFixed(2) + ")";
    $("dna-vol").textContent = dna.annVolPct.toFixed(1) + "% / yr";
    $("dna-swing").textContent = fmtINR(dna.medSwingRs) + " (" + dna.swingPctOfCap.toFixed(1) + "%)";
    $("dna-kurt").textContent = dna.exKurt.toFixed(2) + (dna.exKurt > 1.5 ? " (Fat)" : " (Calm)");

    // Selected strategy inside tournament (default: #1 winner)
    if (!state.labStratId) state.labStratId = item.tournament[0].bt.strategy.id;
    var selectedEntry = item.tournament.find(function (x) { return x.bt.strategy.id === state.labStratId; }) || item.tournament[0];

    // Leaderboard Table
    var tbody = $("lab-tournament-tbody");
    tbody.innerHTML = "";
    item.tournament.forEach(function (entry, idx) {
      var bt = entry.bt, evC = entry.evalC;
      var tr = document.createElement("tr");
      tr.className = "clickable" + (bt.strategy.id === selectedEntry.bt.strategy.id ? " selected-row" : "");
      var vBadge = evC.qualified ? '<span class="badge badge-buy">PASS (' + evC.grade + ')</span>' : '<span class="badge badge-sell">REJECT</span>';
      var star = (idx === 0 && evC.qualified) ? '<span class="winner-star">★</span>' : '';
      tr.innerHTML =
        '<td>' + star + '<strong>' + bt.strategy.name + '</strong><div class="muted" style="font-size:11px;white-space:normal;max-width:280px">' + bt.strategy.plainRule + '</div></td>' +
        '<td class="num"><strong>' + evC.score + '/100</strong></td>' +
        '<td class="num ' + (evC.effWR >= state.minWinRate ? "pos" : "neg") + '">' + evC.effWR.toFixed(1) + '%</td>' +
        '<td class="num">1 : ' + evC.effRR.toFixed(2) + '</td>' +
        '<td class="num ' + (evC.effPF >= 1.2 ? "pos" : "neg") + '">' + evC.effPF.toFixed(2) + '</td>' +
        '<td class="num ' + (evC.effDD <= state.maxDrawdown ? "pos" : "neg") + '">' + evC.effDD.toFixed(1) + '%</td>' +
        '<td class="num">' + bt.allM.maxLoseStreak + '</td>' +
        '<td class="num ' + (bt.oosM.totalNet >= 0 ? "pos" : "neg") + '"><strong>' + (bt.oosM.totalNet >= 0 ? "+" : "") + fmtINR(bt.oosM.totalNet) + '</strong></td>' +
        '<td>' + vBadge + '</td>';
      tr.addEventListener("click", function () {
        state.labStratId = bt.strategy.id;
        renderLabView();
      });
      tbody.appendChild(tr);
    });

    // Selected Strategy Equity Curve + Train vs Unseen Comparison + Trade Log
    var sBt = selectedEntry.bt;
    var isM = sBt.isM, oosM = sBt.oosM;
    $("lab-eq-title").textContent = c.symbol + " • " + sBt.strategy.name + " — Equity Growth Curve";
    $("lab-eq-sub").textContent = "1 Lot fixed • Unseen Test starts " + sBt.splitDate + " • Mode: " + modeLabel(state.tradeMode);

    function trRow(lbl, a, b, ca, cb) {
      return '<tr><td>' + lbl + '</td><td class="num ' + (ca || "") + '">' + a + '</td><td class="num ' + (cb || "") + '"><strong>' + b + '</strong></td></tr>';
    }
    $("lab-compare-tbody").innerHTML =
      trRow("Total Trades", isM.trades, oosM.trades) +
      trRow("Win Probability", isM.winRate.toFixed(1) + "%", oosM.winRate.toFixed(1) + "%", isM.winRate >= 50 ? "pos" : "warn-txt", oosM.winRate >= 50 ? "pos" : "neg") +
      trRow("Realized R:R", "1 : " + isM.realizedRR.toFixed(2), "1 : " + oosM.realizedRR.toFixed(2)) +
      trRow("Profit Factor", isM.profitFactor.toFixed(2), oosM.profitFactor.toFixed(2), isM.profitFactor >= 1.2 ? "pos" : "neg", oosM.profitFactor >= 1.2 ? "pos" : "neg") +
      trRow("Max Drawdown", isM.maxDdPct.toFixed(2) + "%", oosM.maxDdPct.toFixed(2) + "%", "warn-txt", oosM.maxDdPct <= state.maxDrawdown ? "pos" : "neg") +
      trRow("Worst Losing Streak", isM.maxLoseStreak + " in a row", oosM.maxLoseStreak + " in a row") +
      trRow("Avg Net Expectancy", fmtINR(isM.avgNet), fmtINR(oosM.avgNet), isM.avgNet >= 0 ? "pos" : "neg", oosM.avgNet >= 0 ? "pos" : "neg") +
      trRow("Total Net Profit (1 Lot)", fmtINR(isM.totalNet), fmtINR(oosM.totalNet), isM.totalNet >= 0 ? "pos" : "neg", oosM.totalNet >= 0 ? "pos" : "neg") +
      trRow("MCX Taxes + Slippage", fmtINR(isM.totalCosts), fmtINR(oosM.totalCosts), "muted", "muted");

    $("lab-trades-title").textContent = "Trade Log — " + c.symbol + " (" + sBt.strategy.name + ")";
    $("lab-trades-tbody").innerHTML = sBt.trades.slice().reverse().map(function (tr) {
      return '<tr>' +
        '<td>' + tr.entryDate + ' → ' + tr.exitDate + '</td>' +
        '<td><span class="badge ' + (tr.isOOS ? "badge-warn" : "badge-info") + '">' + (tr.isOOS ? "UNSEEN TEST" : "PAST TRAIN") + '</span></td>' +
        '<td><span class="badge ' + (tr.dir === "BUY" ? "badge-buy" : "badge-sell") + '">' + tr.dir + '</span></td>' +
        '<td class="num">₹' + fmtPrice(tr.entry, c.tick) + '</td>' +
        '<td class="num">₹' + fmtPrice(tr.exit, c.tick) + '</td>' +
        '<td>' + tr.reason + '</td>' +
        '<td class="num muted">₹' + Math.round(tr.costsAndSlip) + '</td>' +
        '<td class="num ' + (tr.netPnl >= 0 ? "pos" : "neg") + '"><strong>' + (tr.netPnl >= 0 ? "+" : "") + fmtINR(tr.netPnl) + '</strong></td>' +
        '</tr>';
    }).join("") || '<tr><td colspan="8" class="muted">No trades triggered for this strategy.</td></tr>';

    if (state.activeView === "view-lab") {
      MCXCharts.drawEquityCurve($("chart-lab-equity"), sBt.equityCurve, sBt.splitDate);
    }
  }

  // ==================== VIEW 3: DESCRIPTIVE STATISTICS STUDIO ====================

  function fmtDsVal(v, metricKey, tick) {
    if (metricKey === "return_pct") return (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
    if (metricKey === "volume") return Math.round(v).toLocaleString("en-IN");
    return "₹" + fmtPrice(v, tick || 1);
  }

  function renderDescriptiveView() {
    if (!window.MCXDescriptive) return;
    renderSymbolSlicer("ds-sym-slicers", state.dsSym, function (sym) { state.dsSym = sym; renderDescriptiveView(); });

    ["return_pct", "daily_range", "close_price", "volume"].forEach(function (m) {
      var b = $("ds-m-" + m);
      if (b) b.className = "pill-btn" + (state.dsMetric === m ? " active" : "");
    });
    [30, 90, 252, 0].forEach(function (w) {
      var b = $("ds-w-" + w);
      if (b) b.className = "pill-btn" + (state.dsWindow === w ? " active" : "");
    });

    var rep = MCXDescriptive.computeDescriptiveReport(state.dataset, state.dsSym, state.dsMetric, state.dsWindow, state.capital);
    var st = rep.stats, c = rep.contract, mk = state.dsMetric;

    $("ds-fit-badge").textContent = rep.fitLabel;
    $("ds-fit-badge").className = "badge " + rep.fitClass;
    $("ds-insights").innerHTML = rep.insights.map(function (ins) {
      return '<div class="insight-card ' + ins.tone + '">' + ins.text + '</div>';
    }).join("");

    $("ds-mean").textContent = fmtDsVal(st.mean, mk, c.tick);
    $("ds-mean-sub").textContent = "Across " + st.n + " sessions";
    $("ds-median").textContent = fmtDsVal(st.median, mk, c.tick);
    $("ds-std").textContent = mk === "return_pct" ? st.std.toFixed(2) + "%" : fmtDsVal(st.std, mk, c.tick);
    $("ds-std-sub").textContent = mk === "return_pct" ? ("~" + (st.std * Math.sqrt(252)).toFixed(1) + "% annualized") : "Typical 1σ spread";
    $("ds-range").textContent = mk === "return_pct" ? st.range.toFixed(2) + "%" : fmtDsVal(st.range, mk, c.tick);
    $("ds-min").textContent = fmtDsVal(st.min, mk, c.tick);
    $("ds-min-date").textContent = "On " + st.minDate;
    $("ds-max").textContent = fmtDsVal(st.max, mk, c.tick);
    $("ds-max-date").textContent = "On " + st.maxDate;
    $("ds-iqr").textContent = mk === "return_pct" ? st.iqr.toFixed(2) + "%" : fmtDsVal(st.iqr, mk, c.tick);
    $("ds-iqr-sub").textContent = fmtDsVal(st.q1, mk, c.tick) + " to " + fmtDsVal(st.q3, mk, c.tick);
    $("ds-outliers-cnt").textContent = String(st.outliers.length) + " days";
    $("ds-outliers-sub").textContent = (st.n > 0 ? ((st.outliers.length / st.n) * 100).toFixed(1) : "0") + "% of sessions";

    var mNames = { return_pct: "Daily Returns (%)", daily_range: "Daily Swing (High-Low ₹)", close_price: "Closing Price (₹)", volume: "Volume (Lots)" };
    $("ds-hist-title").textContent = c.symbol + " — " + mNames[mk] + " Distribution vs. Bell Curve";
    $("ds-time-title").textContent = c.symbol + " — " + mNames[mk] + " Shock Timeline";
    $("ds-box-title").textContent = c.symbol + " — " + mNames[mk] + " Box-and-Whisker Plot";

    var rows = [
      ["Sample Size (N)", String(st.n) + " trading days", "MCX sessions analyzed"],
      ["Mean (Average)", fmtDsVal(st.mean, mk, c.tick), "Arithmetic average"],
      ["Median (50th Pct)", fmtDsVal(st.median, mk, c.tick), "Typical middle session"],
      ["Std Deviation (σ)", mk === "return_pct" ? st.std.toFixed(3) + "%" : fmtDsVal(st.std, mk, c.tick), "Average spread around Mean"],
      ["Min / Max", fmtDsVal(st.min, mk, c.tick) + " / " + fmtDsVal(st.max, mk, c.tick), st.minDate + " to " + st.maxDate],
      ["IQR (Q1 to Q3)", fmtDsVal(st.q1, mk, c.tick) + " to " + fmtDsVal(st.q3, mk, c.tick), "Central 50% normal zone"],
      ["Skewness / Kurtosis", st.skew.toFixed(2) + " / " + st.exKurt.toFixed(2), st.exKurt > 1.0 ? "Fat tails — hard stop-loss required" : "Near-normal tails"],
      ["Min Safe Stop-Loss", "₹" + fmtPrice(rep.slMinPts, c.tick) + " pts (" + fmtINR(rep.slMinRs) + "/lot)", "1.1× median daily swing"]
    ];
    $("ds-summary-tbody").innerHTML = rows.map(function (r) {
      return '<tr><td><strong>' + r[0] + '</strong></td><td class="num">' + r[1] + '</td><td class="muted" style="white-space:normal">' + r[2] + '</td></tr>';
    }).join("");

    $("ds-outliers-tbody").innerHTML = st.outliers.slice(0, 25).map(function (o) {
      return '<tr><td class="mono">' + o.date + '</td><td class="num"><strong>' + fmtDsVal(o.val, mk, c.tick) + '</strong></td><td class="num ' + (o.zScore >= 0 ? "pos" : "neg") + '">' + (o.zScore >= 0 ? "+" : "") + o.zScore.toFixed(2) + 'σ</td><td class="num">₹' + fmtPrice(o.close, c.tick) + '</td><td><span class="badge badge-sell">' + o.method + '</span></td></tr>';
    }).join("") || '<tr><td colspan="5" class="muted">No outliers detected in this window.</td></tr>';

    var comp = MCXDescriptive.computeAllContractsComparison(state.dataset, state.dsWindow, state.capital);
    var compBody = $("ds-compare-tbody");
    compBody.innerHTML = "";
    comp.forEach(function (row) {
      var tr = document.createElement("tr");
      tr.className = "clickable" + (row.symbol === state.dsSym ? " selected-row" : "");
      tr.innerHTML =
        '<td><strong>' + row.symbol + '</strong><div class="muted" style="font-size:11px">' + row.name + '</div></td>' +
        '<td class="num">₹' + fmtPrice(row.medianClose, row.tick) + '</td>' +
        '<td class="num ' + (row.meanRet >= 0 ? "pos" : "neg") + '">' + (row.meanRet >= 0 ? "+" : "") + row.meanRet.toFixed(3) + '%</td>' +
        '<td class="num warn-txt">' + row.stdRet.toFixed(2) + '%</td>' +
        '<td class="num"><strong>' + fmtINR(row.medSwingRs) + '</strong></td>' +
        '<td class="num neg">' + fmtINR(row.p95SwingRs) + '</td>' +
        '<td class="num">' + row.outlierCount + '</td>' +
        '<td><span class="badge ' + row.fitClass + '">' + row.fitLabel + '</span></td>';
      tr.addEventListener("click", function () { state.dsSym = row.symbol; renderDescriptiveView(); });
      compBody.appendChild(tr);
    });

    if (state.activeView === "view-descriptive") {
      MCXCharts.drawDescriptiveHistogram($("chart-ds-hist"), st, mk);
      MCXCharts.drawBoxWhiskerPlot($("chart-ds-box"), st, mk);
      MCXCharts.drawOutlierTimeline($("chart-ds-timeline"), st, mk);
    }
  }

  // ==================== VIEW 4: PAPER TRADES & SIMPLE RULES ====================

  function renderPortfolioView() {
    var pf = getPortfolioStats();
    $("pf-equity").textContent = fmtINR(pf.equity);
    $("pf-realized").textContent = (pf.realized >= 0 ? "+" : "") + fmtINR(pf.realized);
    $("pf-realized").className = "kpi-val " + (pf.realized >= 0 ? "pos" : "neg");
    $("pf-unrealized").textContent = (pf.unrealized >= 0 ? "+" : "") + fmtINR(pf.unrealized);
    $("pf-unrealized").className = "kpi-val " + (pf.unrealized >= 0 ? "+" : "neg");

    var disc = 100;
    if (state.closedTrades.length > 0) {
      disc = Math.round((state.closedTrades.filter(function (t) { return t.tag === "Followed Plan"; }).length / state.closedTrades.length) * 100);
    }
    $("pf-discipline").textContent = disc + " / 100";
    $("pf-discipline").className = "kpi-val " + (disc >= 85 ? "pos" : "warn-txt");

    var totalLoss = pf.realized + pf.unrealized;
    var pctUsed = totalLoss < 0 ? Math.min(100, (Math.abs(totalLoss) / pf.maxDailyLoss) * 100) : 0;
    $("pf-loss-lbl").textContent = "Net P&L: " + fmtINR(totalLoss) + "  |  Stop-Trading Limit (" + state.dailyLossLimitPct + "%): -" + fmtINR(pf.maxDailyLoss);
    $("pf-loss-fill").style.width = pctUsed.toFixed(1) + "%";
    $("pf-loss-fill").style.background = pctUsed >= 85 ? "var(--red)" : (pctUsed >= 50 ? "var(--amber)" : "var(--green)");

    var openBody = $("pf-open-tbody");
    if (state.openPositions.length === 0) {
      openBody.innerHTML = '<tr><td colspan="6" class="muted">No active paper trades yet. Log a shortlisted trade from <strong>✨ Smart Shortlist</strong>.</td></tr>';
    } else {
      openBody.innerHTML = state.openPositions.map(function (pos) {
        var c = getContract(pos.symbol);
        return '<tr>' +
          '<td><strong>' + pos.brokerTicker + '</strong><div class="muted" style="font-size:11px">' + (pos.strategyName || "Verified") + ' • Exit by ' + c.lastSafeExit + '</div></td>' +
          '<td><span class="badge ' + (pos.dir === "BUY" ? "badge-buy" : "badge-sell") + '">' + pos.dir + ' × ' + pos.lots + '</span></td>' +
          '<td class="num">₹' + fmtPrice(pos.entry, c.tick) + '</td>' +
          '<td class="num neg">₹' + fmtPrice(pos.stopLoss, c.tick) + '</td>' +
          '<td class="num pos">₹' + fmtPrice(pos.target, c.tick) + '</td>' +
          '<td><button type="button" class="btn-buy btn-close-tgt" data-id="' + pos.id + '" style="padding:4px 8px;font-size:11.5px">Hit Target</button> ' +
              '<button type="button" class="btn-sell btn-close-sl" data-id="' + pos.id + '" style="padding:4px 8px;font-size:11.5px">Hit Stop</button> ' +
              '<button type="button" class="btn-ghost btn-close-custom" data-id="' + pos.id + '" style="padding:4px 8px;font-size:11.5px">Kite Exit ₹</button></td>' +
          '</tr>';
      }).join("");

      var closePos = function (id, exitPrice, reason) {
        var idx = state.openPositions.findIndex(function (p) { return p.id === id; });
        if (idx === -1) return;
        var pos = state.openPositions[idx];
        var c = getContract(pos.symbol);
        var rawPts = pos.dir === "BUY" ? (exitPrice - pos.entry) : (pos.entry - exitPrice);
        var gross = rawPts * c.multiplier * pos.lots;
        var cost = MCXIntelligent.calcMcxCosts(c, pos.entry, exitPrice, pos.lots, state.brokeragePerOrder).total;
        state.closedTrades.unshift({
          id: "T-" + Date.now(), date: state.dataset.meta.endDate,
          brokerTicker: pos.brokerTicker, symbol: pos.symbol, strategyName: pos.strategyName || "Verified",
          dir: pos.dir, lots: pos.lots, entry: pos.entry, exit: exitPrice, reason: reason,
          costs: cost, netPnl: gross - cost, tag: "Followed Plan"
        });
        state.openPositions.splice(idx, 1);
        saveState(); renderAll();
        toast("Recorded exit for " + pos.brokerTicker);
      };

      Array.prototype.forEach.call(openBody.querySelectorAll(".btn-close-tgt"), function (b) {
        b.addEventListener("click", function () {
          var p = state.openPositions.find(function (x) { return x.id === b.getAttribute("data-id"); });
          if (p) closePos(p.id, p.target, "Target Hit");
        });
      });
      Array.prototype.forEach.call(openBody.querySelectorAll(".btn-close-sl"), function (b) {
        b.addEventListener("click", function () {
          var p = state.openPositions.find(function (x) { return x.id === b.getAttribute("data-id"); });
          if (p) closePos(p.id, p.stopLoss, "Stop-Loss Hit");
        });
      });
      Array.prototype.forEach.call(openBody.querySelectorAll(".btn-close-custom"), function (b) {
        b.addEventListener("click", function () {
          var p = state.openPositions.find(function (x) { return x.id === b.getAttribute("data-id"); });
          if (!p) return;
          var val = prompt("Enter actual Kite/MCX exit price for " + p.brokerTicker + ":", String(p.entry));
          var num = parseFloat(val);
          if (!isNaN(num) && num > 0) closePos(p.id, num, "Manual Close");
        });
      });
    }

    var closedBody = $("pf-closed-tbody");
    if (state.closedTrades.length === 0) {
      closedBody.innerHTML = '<tr><td colspan="7" class="muted">No completed paper trades yet.</td></tr>';
    } else {
      closedBody.innerHTML = state.closedTrades.map(function (tr) {
        var c = getContract(tr.symbol);
        var ok = tr.tag === "Followed Plan";
        return '<tr>' +
          '<td class="mono">' + tr.date + '</td>' +
          '<td><strong>' + tr.brokerTicker + '</strong> (' + tr.dir + ' × ' + tr.lots + ')<div class="muted" style="font-size:11px">' + (tr.strategyName || "") + '</div></td>' +
          '<td class="num">₹' + fmtPrice(tr.entry, c.tick) + ' → ₹' + fmtPrice(tr.exit, c.tick) + '</td>' +
          '<td>' + tr.reason + '</td>' +
          '<td class="num muted">₹' + Math.round(tr.costs) + '</td>' +
          '<td class="num ' + (tr.netPnl >= 0 ? "pos" : "neg") + '"><strong>' + (tr.netPnl >= 0 ? "+" : "") + fmtINR(tr.netPnl) + '</strong></td>' +
          '<td><div class="tag-pills">' +
            '<button type="button" class="tag-btn ' + (ok ? "ok" : "") + '" data-id="' + tr.id + '" data-tag="Followed Plan">Followed Plan</button>' +
            '<button type="button" class="tag-btn ' + (!ok ? "err" : "") + '" data-id="' + tr.id + '" data-tag="Mistake">Mistake</button>' +
          '</div></td>' +
          '</tr>';
      }).join("");
      Array.prototype.forEach.call(closedBody.querySelectorAll(".tag-btn"), function (b) {
        b.addEventListener("click", function () {
          var tr = state.closedTrades.find(function (x) { return x.id === b.getAttribute("data-id"); });
          if (tr) { tr.tag = b.getAttribute("data-tag"); saveState(); renderPortfolioView(); }
        });
      });
    }

    $("exit-rules-tbody").innerHTML = state.dataset.contracts.map(function (c) {
      return '<tr><td><strong>' + c.brokerTicker + '</strong></td><td>' + c.lotSizeDesc + ' (₹' + c.multiplier + '/pt)</td><td class="mono">' + c.expiryDate + '</td><td><strong class="warn-txt">' + c.exitDaysBefore + ' days early</strong></td><td class="mono pos"><strong>' + c.lastSafeExit + '</strong></td></tr>';
    }).join("");

    renderSymbolSlicer("cost-sym-slicers", state.costSym, function (sym) { state.costSym = sym; renderPortfolioView(); });
    var cc = getContract(state.costSym);
    var ltp = getLatestBar(cc.symbol).close;
    var ct = MCXIntelligent.calcMcxCosts(cc, ltp, ltp, 1, state.brokeragePerOrder);
    $("cost-tbody").innerHTML =
      '<tr><td>Brokerage (₹' + state.brokeragePerOrder + ' × 2)</td><td class="num">₹' + ct.brokerage.toFixed(2) + '</td></tr>' +
      '<tr><td>CTT (0.01% Sell Side)</td><td class="num">₹' + ct.ctt.toFixed(2) + '</td></tr>' +
      '<tr><td>MCX Exchange + SEBI + Stamp Duty</td><td class="num">₹' + (ct.mcxTxn + ct.sebi + ct.stamp).toFixed(2) + '</td></tr>' +
      '<tr><td>GST (18% on Brok + Fees)</td><td class="num">₹' + ct.gst.toFixed(2) + '</td></tr>' +
      '<tr><td><strong>Total Round-Trip Cost (1 Lot ' + cc.symbol + ')</strong></td><td class="num warn-txt"><strong>₹' + ct.total.toFixed(2) + ' (' + ct.breakevenPts.toFixed(2) + ' pts)</strong></td></tr>';
  }

  // ==================== VIEW 5: HISTORICAL DATA VAULT ====================

  function renderDataView() {
    var meta = state.dataset.meta;
    $("vault-source").textContent = meta.source;
    $("vault-range").textContent = meta.startDate + " to " + meta.endDate + " (" + meta.tradingDays + " trading days • " + meta.totalRows.toLocaleString("en-IN") + " rows)";
    $("vault-files").innerHTML = (meta.files || []).map(function (f) { return '<span class="file-chip">' + f + '</span>'; }).join("");

    renderSymbolSlicer("data-sym-slicers", state.dataSym, function (sym) { state.dataSym = sym; renderDataView(); });
    var c = getContract(state.dataSym);
    var bars = state.dataset.series[state.dataSym] || [];
    $("raw-data-title").textContent = "Stored MCX Records — " + c.symbol + " (Latest 25 Trading Days)";
    $("raw-data-tbody").innerHTML = bars.slice(-25).reverse().map(function (b) {
      return '<tr><td class="mono">' + b.date + '</td><td class="mono muted">' + (b.expiry || c.expiryDate) + '</td><td class="num">₹' + fmtPrice(b.open, c.tick) + '</td><td class="num">₹' + fmtPrice(b.high, c.tick) + '</td><td class="num">₹' + fmtPrice(b.low, c.tick) + '</td><td class="num"><strong>₹' + fmtPrice(b.close, c.tick) + '</strong></td><td class="num">' + (b.volume || 0).toLocaleString("en-IN") + '</td><td class="num">' + (b.oi || 0).toLocaleString("en-IN") + '</td></tr>';
    }).join("");
  }

  function renderAll() {
    renderChrome();
    renderShortlistView();
    renderLabView();
    renderDescriptiveView();
    renderPortfolioView();
    renderDataView();
  }

  // ==================== MODAL & CSV HELPERS ====================

  function openModal(item) {
    if (!item || !item.activeMatch) return;
    var c = item.contract, bt = item.activeMatch.bt, lv = bt.levels, sz = item.sizing;
    state.pendingOrder = { item: item };
    $("modal-title").textContent = "Log Paper " + item.status + " — " + c.brokerTicker;
    $("modal-s1").innerHTML =
      '<div class="stag">1. Exact MCX Contract &amp; Matched Strategy</div>' +
      '<strong>' + item.status + ' ' + sz.recLots + ' Lot(s) of ' + c.brokerTicker + '</strong> via <strong>' + bt.strategy.name + '</strong><br>' +
      'Entry: <strong>₹' + fmtPrice(lv.entry, c.tick) + '</strong> | Stop-Loss: <strong class="neg">₹' + fmtPrice(lv.stopLoss, c.tick) + '</strong> | Target: <strong class="pos">₹' + fmtPrice(lv.target, c.tick) + '</strong><br>' +
      'Exit Rule: <strong class="warn-txt">Exit by ' + c.lastSafeExit + ' (' + c.exitDaysBefore + 'd early)</strong>';

    $("modal-s2").innerHTML =
      '<div class="stag">2. Exact Paper Risk vs Reward (After MCX Taxes)</div>' +
      'Max Loss at Stop: <strong class="neg">' + fmtINR(sz.totalRiskRs) + '</strong> (' + sz.totalRiskPct.toFixed(2) + '% of capital)<br>' +
      'Est. Net Profit at Target: <strong class="pos">+' + fmtINR(sz.totalRewardNetRs) + '</strong> (MCX taxes: ₹' + Math.round(sz.costs.total) + ')';

    $("modal-chk").checked = false;
    $("btn-modal-go").disabled = true;
    $("btn-modal-go").className = item.status === "BUY" ? "btn-buy" : "btn-sell";
    $("btn-modal-go").textContent = "Confirm Paper " + item.status + " (" + sz.recLots + " Lot)";
    $("trade-modal").classList.add("show");
  }

  function closeModal() {
    $("trade-modal").classList.remove("show");
    state.pendingOrder = null;
  }

  function handleCSVUploadFiles(fileList) {
    if (!fileList || !fileList.length) return;
    var readers = Array.prototype.map.call(fileList, function (file) {
      return new Promise(function (resolve) {
        var r = new FileReader();
        r.onload = function () { resolve(String(r.result || "")); };
        r.onerror = function () { resolve(""); };
        r.readAsText(file);
      });
    });
    Promise.all(readers).then(function (texts) {
      try {
        state.dataset = MCXBhavcopyParser.parseOfficialMCXCSVs(texts, window.MCX_STORED_DATA);
        recomputeIntelligentSystem();
        renderAll();
        toast("Loaded Official MCX Bhavcopy CSV(s) & re-ran 4-Strategy Tournament!");
      } catch (err) {
        toast("CSV Notice: " + err.message);
      }
    });
  }

  function downloadCSV(filename, text) {
    var blob = new Blob([text], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function init() {
    if (!window.MCX_STORED_DATA) {
      alert("Missing ./data/data_bundle.js — please extract the full ZIP folder first.");
      return;
    }
    loadState();
    state.dataset = window.MCX_STORED_DATA;
    recomputeIntelligentSystem();

    Array.prototype.forEach.call(document.querySelectorAll(".nav-item"), function (btn) {
      btn.addEventListener("click", function () { switchView(btn.getAttribute("data-view")); });
    });

    // Global Slicers
    $("sl-dir-buy").addEventListener("click", function () { state.tradeMode = "BUY_ONLY"; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Direction: Buy Only"); });
    $("sl-dir-sell").addEventListener("click", function () { state.tradeMode = "SELL_ONLY"; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Direction: Sell Only"); });
    $("sl-dir-both").addEventListener("click", function () { state.tradeMode = "BOTH"; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Direction: Buy & Sell"); });

    $("sl-tier-small").addEventListener("click", function () { state.tierMode = "SMALL_ACCT"; saveState(); renderAll(); });
    $("sl-tier-all").addEventListener("click", function () { state.tierMode = "ALL"; saveState(); renderAll(); });

    [100000, 250000, 500000].forEach(function (v) {
      $("sl-cap-" + v).addEventListener("click", function () { state.capital = v; saveState(); recomputeIntelligentSystem(); renderAll(); });
    });
    $("input-cap-custom").addEventListener("input", function (e) {
      var val = parseFloat(e.target.value);
      if (val >= 25000) { state.capital = val; saveState(); recomputeIntelligentSystem(); renderAll(); }
    });
    [1.0, 1.5, 2.0, 2.5].forEach(function (r) {
      $("sl-risk-" + String(r).replace(".", "_")).addEventListener("click", function () { state.riskPct = r; saveState(); recomputeIntelligentSystem(); renderAll(); });
    });

    // Criteria Slicers (Dynamic Re-Ranking!)
    [45, 50, 55, 60].forEach(function (w) {
      $("cr-wr-" + w).addEventListener("click", function () { state.minWinRate = w; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Min Win Rate set to " + w + "%"); });
    });
    [1.2, 1.4, 1.7, 2.0].forEach(function (rr) {
      $("cr-rr-" + String(rr).replace(".", "_")).addEventListener("click", function () { state.minRR = rr; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Min R:R set to 1 : " + rr); });
    });
    [5, 8, 10, 15].forEach(function (dd) {
      $("cr-dd-" + dd).addEventListener("click", function () { state.maxDrawdown = dd; saveState(); recomputeIntelligentSystem(); renderAll(); toast("Max Drawdown cap set to " + dd + "%"); });
    });

    // Inspector -> Lab jump
    $("btn-insp-open-lab").addEventListener("click", function () {
      state.labSym = state.inspectSym;
      state.labStratId = null;
      switchView("view-lab");
    });

    // Lab Tax Toggle
    $("lab-tax-on").addEventListener("click", function () { state.includeCosts = true; recomputeIntelligentSystem(); renderAll(); });
    $("lab-tax-off").addEventListener("click", function () { state.includeCosts = false; recomputeIntelligentSystem(); renderAll(); });

    // Descriptive Stats Slicers
    ["return_pct", "daily_range", "close_price", "volume"].forEach(function (m) {
      $("ds-m-" + m).addEventListener("click", function () { state.dsMetric = m; renderDescriptiveView(); });
    });
    [30, 90, 252, 0].forEach(function (w) {
      $("ds-w-" + w).addEventListener("click", function () { state.dsWindow = w; renderDescriptiveView(); });
    });

    // Emergency Stop
    $("btn-kill-switch").addEventListener("click", function () {
      state.killSwitch = !state.killSwitch; saveState(); renderAll();
      toast(state.killSwitch ? "Emergency Stop ACTIVATED" : "Emergency Stop Disarmed");
    });

    // Upload & Downloads
    $("btn-top-upload").addEventListener("click", function () { $("csv-file-input").click(); });
    $("btn-upload-trigger").addEventListener("click", function () { $("csv-file-input").click(); });
    $("csv-file-input").addEventListener("change", function (e) { handleCSVUploadFiles(e.target.files); });

    $("btn-dl-data").addEventListener("click", function () {
      var rows = ["date,symbol,broker_ticker,expiry,open,high,low,close,volume,oi"];
      state.dataset.contracts.forEach(function (c) {
        (state.dataset.series[c.symbol] || []).forEach(function (b) {
          rows.push([b.date, c.symbol, c.brokerTicker, b.expiry || c.expiryDate, b.open, b.high, b.low, b.close, b.volume || 0, b.oi || 0].join(","));
        });
      });
      downloadCSV("mcx_stored_history.csv", rows.join("\n"));
    });

    $("btn-export-journal").addEventListener("click", function () {
      if (!state.closedTrades.length) { toast("No completed paper trades yet."); return; }
      var rows = ["Date,Contract,Strategy,Direction,Lots,Entry,Exit,Reason,Taxes,NetPnL,Review"];
      state.closedTrades.forEach(function (t) {
        rows.push([t.date, t.brokerTicker, '"' + (t.strategyName || "") + '"', t.dir, t.lots, t.entry, t.exit, '"' + t.reason + '"', t.costs.toFixed(2), t.netPnl.toFixed(2), '"' + t.tag + '"'].join(","));
      });
      downloadCSV("mcx_paper_journal.csv", rows.join("\n"));
    });

    $("btn-reset-paper").addEventListener("click", function () {
      if (!confirm("Reset all paper trades and journal history?")) return;
      state.openPositions = []; state.closedTrades = []; state.killSwitch = false;
      saveState(); renderAll(); toast("Paper account reset.");
    });

    // Modal
    $("modal-chk").addEventListener("change", function (e) { $("btn-modal-go").disabled = !e.target.checked; });
    $("btn-modal-x").addEventListener("click", closeModal);
    $("trade-modal").addEventListener("click", function (e) { if (e.target === $("trade-modal")) closeModal(); });
    $("btn-modal-go").addEventListener("click", function () {
      if (!state.pendingOrder) return;
      var item = state.pendingOrder.item, c = item.contract, bt = item.activeMatch.bt, lv = bt.levels, sz = item.sizing;
      state.openPositions.unshift({
        id: "P-" + Date.now(), symbol: c.symbol, brokerTicker: c.brokerTicker,
        strategyName: bt.strategy.name, dir: item.status, lots: sz.recLots,
        entry: lv.entry, stopLoss: lv.stopLoss, target: lv.target
      });
      saveState(); closeModal(); renderAll();
      toast("Paper " + item.status + " logged: " + c.brokerTicker);
    });

    // Optional local Python server sync if opened via RUN_MCX_DASHBOARD.bat
    var pullServer = function (endpoint, manual) {
      if (window.location.protocol === "file:") {
        if (manual) toast("Click '⬆ Upload Official MCX CSV(s)' directly, or run RUN_MCX_DASHBOARD.bat!");
        return;
      }
      fetch(endpoint, { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && d.series && d.contracts) {
            state.dataset = d; recomputeIntelligentSystem(); renderAll();
            if (manual) toast("Synced MCX Bhavcopy vault & re-ran tournament!");
          }
        })
        .catch(function () { if (manual) toast("Local server not running."); });
    };
    $("btn-rescan-mcx").addEventListener("click", function () { pullServer("/api/rescan", true); });
    if (window.location.protocol !== "file:") pullServer("/api/data", false);

    window.addEventListener("resize", renderAll);
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
