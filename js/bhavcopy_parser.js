(function (global) {
  "use strict";

  function splitCSVLine(line) {
    var out = [], cur = "", inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') { inQ = !inQ; }
      else if (ch === ',' && !inQ) { out.push(cur.trim()); cur = ""; }
      else { cur += ch; }
    }
    out.push(cur.trim());
    return out;
  }

  function parseMCXDate(s) {
    if (!s) return null;
    var txt = s.replace(/\x22/g, "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) return txt;
    // Handle "11 Dec 2026" or "11-Dec-2026" or "11/12/2026"
    var months = { jan:"01", feb:"02", mar:"03", apr:"04", may:"05", jun:"06", jul:"07", aug:"08", sep:"09", oct:"10", nov:"11", dec:"12" };
    var m1 = txt.match(/^(\d{1,2})[\s\-]+([A-Za-z]{3})[\s\-]+(\d{4})$/);
    if (m1 && months[m1[2].toLowerCase()]) {
      return m1[3] + "-" + months[m1[2].toLowerCase()] + "-" + String(m1[1]).padStart(2, "0");
    }
    var m2 = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m2) return m2[3] + "-" + String(m2[2]).padStart(2, "0") + "-" + String(m2[1]).padStart(2, "0");
    var d = new Date(txt);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
    return null;
  }

  function formatExpiryTicker(symbol, expRaw, exitDaysBefore) {
    if (!expRaw) return { ticker: symbol + " FUT", expIso: "Check Kite", safeExit: exitDaysBefore + "d early" };
    var months = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11 };
    var m = expRaw.replace(/[^A-Za-z0-9]/g, "").match(/^(\d{1,2})([A-Za-z]{3})(\d{4})$/);
    var d = m ? new Date(Number(m[3]), months[m[2].toLowerCase()], Number(m[1])) : new Date(expRaw);
    if (isNaN(d.getTime())) return { ticker: symbol + " FUT", expIso: expRaw, safeExit: exitDaysBefore + "d early" };
    var monNames = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
    var mon = monNames[d.getMonth()];
    var yr = d.getFullYear();
    var ticker = yr === (new Date()).getFullYear() ? (symbol + " " + mon + " FUT") : (symbol + " " + String(yr).slice(2) + mon + " FUT");
    var expIso = yr + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    var safeD = new Date(d.getTime() - exitDaysBefore * 86400000);
    var safeExit = safeD.getFullYear() + "-" + String(safeD.getMonth() + 1).padStart(2, "0") + "-" + String(safeD.getDate()).padStart(2, "0");
    return { ticker: ticker, expIso: expIso, safeExit: safeExit };
  }

  function parseOfficialMCXCSVs(csvTexts, baseDataset) {
    var knownSyms = {};
    baseDataset.contracts.forEach(function (c) { knownSyms[c.symbol] = c; });

    // Map: sym -> date -> bestBar (highest volume/OI futures)
    var bestBySymDate = {};
    var totalMatched = 0;

    csvTexts.forEach(function (csvText) {
      var lines = csvText.trim().split(/\r?\n/);
      if (lines.length < 2) return;
      var rawHdr = splitCSVLine(lines[0]).map(function (s) { return s.toLowerCase().replace(/[\s_.()\x27]/g, ""); });

      var findCol = function (names) {
        for (var k = 0; k < names.length; k++) {
          var idx = rawHdr.indexOf(names[k]);
          if (idx >= 0) return idx;
        }
        return -1;
      };

      var iDate = findCol(["date", "tradedate", "timestamp"]);
      var iInst = findCol(["instrument", "instrumentname"]);
      var iSym = findCol(["commodity", "symbol", "commoditysymbol"]);
      var iExp = findCol(["expirydate", "expiry"]);
      var iOpt = findCol(["optiontype"]);
      var iOpen = findCol(["open", "openprice"]);
      var iHigh = findCol(["high", "highprice"]);
      var iLow = findCol(["low", "lowprice"]);
      var iClose = findCol(["close", "closeprice", "ltp"]);
      var iVol = findCol(["vollots", "volumelots", "volume"]);
      var iOi = findCol(["oilots", "openinterestlots", "openinterest", "oi"]);

      if (iDate < 0 || iSym < 0 || iClose < 0) return;

      for (var r = 1; r < lines.length; r++) {
        if (!lines[r].trim()) continue;
        var cols = splitCSVLine(lines[r]);
        if (iInst >= 0 && cols[iInst] && cols[iInst].toUpperCase().indexOf("FUT") === -1) continue;
        if (iOpt >= 0 && cols[iOpt] && (cols[iOpt].toUpperCase() === "CE" || cols[iOpt].toUpperCase() === "PE")) continue;

        var sym = (cols[iSym] || "").toUpperCase().trim();
        if (!knownSyms[sym]) continue;

        var dt = parseMCXDate(cols[iDate]);
        var closeP = parseFloat((cols[iClose] || "").replace(/,/g, ""));
        if (!dt || isNaN(closeP) || closeP <= 0) continue;

        var num = function (idx, fallback) {
          if (idx < 0 || !cols[idx]) return fallback;
          var v = parseFloat(cols[idx].replace(/,/g, ""));
          return isNaN(v) ? fallback : v;
        };
        var o = num(iOpen, closeP), h = num(iHigh, closeP), l = num(iLow, closeP);
        var vol = Math.round(num(iVol, 0)), oi = Math.round(num(iOi, 0));
        var exp = iExp >= 0 ? (cols[iExp] || "").trim() : "";

        if (!bestBySymDate[sym]) bestBySymDate[sym] = {};
        var prev = bestBySymDate[sym][dt];
        if (!prev || vol > prev.volume || (vol === prev.volume && oi > prev.oi)) {
          bestBySymDate[sym][dt] = {
            date: dt, month: parseInt(dt.split("-")[1], 10) - 1,
            open: o, high: h, low: l, close: closeP, volume: vol, oi: oi, expiry: exp
          };
          totalMatched++;
        }
      }
    });

    var loadedSyms = Object.keys(bestBySymDate);
    if (!loadedSyms.length) {
      throw new Error("No matching MCX Futures rows (GOLDTEN, GOLDM, CRUDEOILM, SILVERMIC, SILVERM, NATGASMINI, COPPER) found in CSV.");
    }

    var newContracts = [];
    var newSeries = {};
    var minDate = "9999-99-99", maxDate = "0000-00-00", totalRows = 0;

    baseDataset.contracts.forEach(function (c) {
      if (!bestBySymDate[c.symbol]) return;
      var dates = Object.keys(bestBySymDate[c.symbol]).sort();
      var bars = [];
      for (var i = 0; i < dates.length; i++) {
        var b = bestBySymDate[c.symbol][dates[i]];
        // Causal 20-day baseline
        var wStart = Math.max(0, i - 20);
        var sumC = 0, cntC = 0;
        for (var j = wStart; j < i; j++) { sumC += bars[j].close; cntC++; }
        var ref20 = cntC > 0 ? sumC / cntC : b.close;
        b.parity = Number(ref20.toFixed(2));
        b.basisPct = ref20 > 0 ? Number(((b.close - ref20) / ref20 * 100).toFixed(4)) : 0;
        bars.push(b);
        if (b.date < minDate) minDate = b.date;
        if (b.date > maxDate) maxDate = b.date;
        totalRows++;
      }
      var cCopy = Object.assign({}, c);
      var lastExp = bars[bars.length - 1].expiry;
      if (lastExp) {
        var fmtE = formatExpiryTicker(c.symbol, lastExp, c.exitDaysBefore || 7);
        cCopy.brokerTicker = fmtE.ticker;
        cCopy.expiryDate = fmtE.expIso;
        cCopy.lastSafeExit = fmtE.safeExit;
      }
      newContracts.push(cCopy);
      newSeries[c.symbol] = bars;
    });

    return {
      meta: {
        isRealData: true,
        lastUpdated: new Date().toLocaleString("en-IN"),
        source: "100% REAL OFFICIAL MCX INDIA BHAVCOPY CSV (" + loadedSyms.join(", ") + " — Exact Kite Close, Volume & OI)",
        startDate: minDate,
        endDate: maxDate,
        tradingDays: Math.max.apply(null, Object.keys(newSeries).map(function (k) { return newSeries[k].length; })),
        totalRows: totalRows,
        files: ["Official MCX Bhavcopy CSV(s) Loaded (" + totalRows + " rows)"]
      },
      contracts: newContracts,
      series: newSeries
    };
  }

  
  global.MCXBhavcopyParser = { parseOfficialMCXCSVs: parseOfficialMCXCSVs };
})(window);
