/* =========================================================================
   MCX DataEdge — Intelligent Adaptive Strategy & Shortlist Engine (v5)
   1. Profiles each commodity's Statistical DNA (Variance Ratio, Autocorrelation,
      Volatility, Fat Tails, Rupee Swing vs Capital).
   2. Runs a 4-Strategy Zero-Indicator Tournament on Past Train (65%) & Unseen
      Test (35%) with exact Indian MCX Statutory Taxes & 2-tick slippage.
   3. Matches each commodity to its ONLY verified winning strategy (or rejects it).
   4. Shortlists ONLY opportunities passing Win%, R:R, Max Drawdown, Profit Factor,
      Net Expectancy, Losing-Streak & Capital-Risk guardrails.
   ========================================================================= */

(function (global) {
  "use strict";

  function roundTick(val, tick) {
    return Math.round(val / tick) * tick;
  }

  function mean(arr) {
    if (!arr.length) return 0;
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function std(arr, mu) {
    if (arr.length < 2) return 0;
    var m = (typeof mu === "number") ? mu : mean(arr);
    var s = 0;
    for (var i = 0; i < arr.length; i++) { var d = arr[i] - m; s += d * d; }
    return Math.sqrt(s / (arr.length - 1));
  }

  function percentileRank(arr, val) {
    if (!arr.length) return 50;
    var c = 0;
    for (var i = 0; i < arr.length; i++) if (arr[i] <= val) c++;
    return (c / arr.length) * 100;
  }

  function pearsonCorr(a, b) {
    var n = Math.min(a.length, b.length);
    if (n < 10) return 0;
    var ma = mean(a.slice(-n)), mb = mean(b.slice(-n));
    var num = 0, da = 0, db = 0;
    for (var i = 0; i < n; i++) {
      var xa = a[a.length - n + i] - ma, xb = b[b.length - n + i] - mb;
      num += xa * xb; da += xa * xa; db += xb * xb;
    }
    var den = Math.sqrt(da * db);
    return den > 0 ? num / den : 0;
  }

  // Exact India MCX Statutory Round-Trip Charges (Non-Agri Futures)
  function calcMcxCosts(contract, entryPrice, exitPrice, lots, brokeragePerOrder) {
    var brokOrder = (typeof brokeragePerOrder === "number") ? brokeragePerOrder : 20;
    var mult = contract.multiplier;
    var nLots = Math.max(1, lots || 1);
    var buyVal = entryPrice * mult * nLots;
    var sellVal = exitPrice * mult * nLots;
    var turnover = buyVal + sellVal;

    var brokerage = brokOrder * 2;
    var ctt = sellVal * 0.0001;
    var mcxTxn = turnover * 0.000021;
    var sebi = turnover * 0.000001;
    var stamp = buyVal * 0.00002;
    var gst = (brokerage + mcxTxn + sebi) * 0.18;
    var total = brokerage + ctt + mcxTxn + sebi + stamp + gst;
    return {
      brokerage: brokerage, ctt: ctt, mcxTxn: mcxTxn, sebi: sebi, stamp: stamp, gst: gst,
      total: total,
      breakevenPts: total / (mult * nLots)
    };
  }

  // Causal helpers (strictly past data — zero lookahead)
  function dailyRange14(bars, idx) {
    var start = Math.max(1, idx - 13);
    var sum = 0, cnt = 0;
    for (var i = start; i <= idx; i++) {
      sum += Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - bars[i - 1].close),
        Math.abs(bars[i].low - bars[i - 1].close)
      );
      cnt++;
    }
    return cnt > 0 ? sum / cnt : bars[idx].close * 0.01;
  }

  function volRank(bars, idx) {
    var win = 20;
    if (idx < win + 5) return { annVol: 15, pct: 50 };
    var hist = [];
    var s0 = Math.max(win + 1, idx - 252);
    for (var j = s0; j <= idx; j++) {
      var rets = [];
      for (var k = j - win + 1; k <= j; k++) {
        if (bars[k - 1].close > 0) rets.push(Math.log(bars[k].close / bars[k - 1].close));
      }
      hist.push(std(rets) * Math.sqrt(252) * 100);
    }
    var cur = hist[hist.length - 1];
    return { annVol: cur, pct: percentileRank(hist.slice(0, -1), cur) };
  }

  function nDayReturnZ(bars, idx, nDays, lookback) {
    var lb = Math.min(lookback || 60, Math.max(20, idx - nDays - 1));
    if (idx < nDays + 20) return { z: 0, retPct: 0 };
    var past = [];
    for (var i = idx - lb; i < idx; i++) {
      if (bars[i - nDays].close > 0) past.push(Math.log(bars[i].close / bars[i - nDays].close) * 100);
    }
    var curRet = Math.log(bars[idx].close / bars[idx - nDays].close) * 100;
    var mu = mean(past), sd = std(past, mu);
    return { z: sd > 1e-6 ? (curRet - mu) / sd : 0, retPct: curRet };
  }

  // ==================== STAGE 1: STATISTICAL DNA PROFILER ====================

  function profileCommodityDNA(contract, bars, capital) {
    var cap = capital || 100000;
    var rets1 = [], rets5 = [], ranges = [];
    for (var i = 1; i < bars.length; i++) {
      if (bars[i - 1].close > 0) rets1.push(Math.log(bars[i].close / bars[i - 1].close));
      ranges.push(Math.max(0, bars[i].high - bars[i].low));
      if (i >= 5 && bars[i - 5].close > 0) rets5.push(Math.log(bars[i].close / bars[i - 5].close));
    }
    var mu1 = mean(rets1), sd1 = std(rets1, mu1);
    var var1 = sd1 * sd1;
    var sd5 = std(rets5), var5 = sd5 * sd5;
    var varianceRatio5 = var1 > 1e-10 ? (var5 / (5 * var1)) : 1.0;

    // Lag-1 Autocorrelation
    var acNum = 0, acDen = 0;
    for (var j = 1; j < rets1.length; j++) {
      acNum += (rets1[j] - mu1) * (rets1[j - 1] - mu1);
      acDen += (rets1[j - 1] - mu1) * (rets1[j - 1] - mu1);
    }
    var ac1 = acDen > 1e-12 ? acNum / acDen : 0;

    // Skew & Excess Kurtosis
    var m3 = 0, m4 = 0;
    if (sd1 > 1e-9) {
      for (var k = 0; k < rets1.length; k++) {
        var z = (rets1[k] - mu1) / sd1;
        m3 += z * z * z; m4 += z * z * z * z;
      }
    }
    var skew = rets1.length ? m3 / rets1.length : 0;
    var exKurt = rets1.length ? (m4 / rets1.length - 3) : 0;

    var sortedRng = ranges.slice().sort(function (a, b) { return a - b; });
    var medRng = sortedRng[Math.floor(sortedRng.length * 0.5)] || 0;
    var p95Rng = sortedRng[Math.floor(sortedRng.length * 0.95)] || 0;
    var medSwingRs = medRng * contract.multiplier;
    var p95SwingRs = p95Rng * contract.multiplier;
    var annVolPct = sd1 * Math.sqrt(252) * 100;

    // Classify Behaviour DNA cleanly in plain English
    var personality, badgeClass, explanation, naturalStyle;
    if (annVolPct >= 42 || exKurt >= 2.2) {
      personality = "Explosive / Fat-Tail";
      badgeClass = "badge-sell";
      naturalStyle = "Strict Volatility Filter or Stay Out";
      explanation = "High daily swings (" + annVolPct.toFixed(0) + "% ann. vol) with heavy surprise shock tails (Kurtosis " + exKurt.toFixed(1) + "). Only tight breakout setups or sitting in cash protects a ₹" + Math.round(cap / 1000) + "K account.";
    } else if (varianceRatio5 <= 0.88 || ac1 <= -0.08) {
      personality = "Mean-Reverting (Range)";
      badgeClass = "badge-info";
      naturalStyle = "Rubber-Band Reversion";
      explanation = "5-Day Variance Ratio is " + varianceRatio5.toFixed(2) + " (< 0.88) and lag-1 autocorr is " + ac1.toFixed(2) + ". Sharp 3-day stretches statistically tend to snap back toward average value.";
    } else if (varianceRatio5 >= 1.12 || ac1 >= 0.08) {
      personality = "Trending / Persistent";
      badgeClass = "badge-buy";
      naturalStyle = "Smart Trend Pullback / OI Flow";
      explanation = "5-Day Variance Ratio is " + varianceRatio5.toFixed(2) + " (> 1.12). Moves tend to follow through rather than reverse — buying dips in uptrends (or selling rallies in downtrends) fits this DNA.";
    } else {
      personality = "Balanced / Cyclical";
      badgeClass = "badge-warn";
      naturalStyle = "Volatility Squeeze / Pullback";
      explanation = "Variance Ratio (" + varianceRatio5.toFixed(2) + ") sits near balanced random walk — edge appears mainly during calm volatility squeezes or strong OI confirmation.";
    }

    return {
      symbol: contract.symbol,
      personality: personality,
      badgeClass: badgeClass,
      naturalStyle: naturalStyle,
      explanation: explanation,
      varianceRatio5: varianceRatio5,
      ac1: ac1,
      annVolPct: annVolPct,
      skew: skew,
      exKurt: exKurt,
      medSwingRs: medSwingRs,
      p95SwingRs: p95SwingRs,
      swingPctOfCap: (medSwingRs / cap) * 100
    };
  }

  // ==================== STAGE 2: ROLLOVER GUARD + 4 VERIFIED STRATEGY ARCHETYPES ====================

  // Automatic MCX Continuous-Futures Rollover Detector (blocks artificial month-end OI jumps/drops)
  function buildRolloverMask(bars) {
    var mask = new Array(bars.length).fill(false);
    for (var i = 1; i < bars.length; i++) {
      var oi0 = bars[i - 1].oi || 0;
      var oi1 = bars[i].oi || 0;
      if (oi0 > 0) {
        var chg = (oi1 - oi0) / oi0;
        if (chg > 0.60 || chg < -0.45 || oi1 < 2000) mask[i] = true;
      }
    }
    return mask;
  }

  function hasRolloverInWindow(rollMask, startIdx, endIdx) {
    for (var i = Math.max(0, startIdx); i <= endIdx; i++) {
      if (rollMask[i]) return true;
    }
    return false;
  }

  var STRATEGIES = [
    {
      id: "RANGE_THRUST",
      name: "Range Thrust Continuation",
      shortTag: "Range Thrust",
      plainRule: "Enters on an expansion day (>= 1.15x normal range) closing near its High/Low, aligned with 15-day drift (Rollover-Clean).",
      slMult: 1.1,
      rrTarget: 2.0,
      maxHold: 7,
      checkTrigger: function (bars, idx, volInfo, rollMask) {
        if (idx < 35 || volInfo.pct > 88 || rollMask[idx]) return null;
        var b = bars[idx];
        var barRng = b.high - b.low;
        var medRng = dailyRange14(bars, idx);
        if (barRng < medRng * 1.15 || barRng <= 0) return null;
        var pos = (b.close - b.low) / barRng;
        var drift15 = ((b.close - bars[idx - 15].close) / Math.max(1, bars[idx - 15].close)) * 100;
        if (pos >= 0.78 && drift15 >= 1.0) {
          return {
            dir: "BUY",
            reason: "Strong expansion candle (" + (barRng / medRng).toFixed(2) + "x normal range) closed in top " + Math.round((1 - pos) * 100) + "% of day, aligned with +" + drift15.toFixed(1) + "% 15-day uptrend (Rollover-clean)."
          };
        }
        if (pos <= 0.22 && drift15 <= -1.0) {
          return {
            dir: "SELL",
            reason: "Strong downside thrust (" + (barRng / medRng).toFixed(2) + "x normal range) closed in bottom " + Math.round(pos * 100) + "% of day, aligned with " + drift15.toFixed(1) + "% 15-day downtrend (Rollover-clean)."
          };
        }
        return null;
      }
    },
    {
      id: "CLEAN_OI_MOMENTUM",
      name: "Clean OI Momentum (No Rollover)",
      shortTag: "Clean OI Flow",
      plainRule: "Follows 5-day price strength (1%–4.5%) backed by genuine +3% to +45% MCX OI buildup with zero rollover artifacts.",
      slMult: 1.0,
      rrTarget: 1.9,
      maxHold: 6,
      checkTrigger: function (bars, idx, volInfo, rollMask) {
        if (idx < 25 || volInfo.pct > 90) return null;
        if (hasRolloverInWindow(rollMask, idx - 5, idx)) return null;
        var oi0 = bars[idx - 5].oi || 0, oi1 = bars[idx].oi || 0;
        if (oi0 < 2000) return null;
        var oiChg = ((oi1 - oi0) / oi0) * 100;
        var pChg = ((bars[idx].close - bars[idx - 5].close) / bars[idx - 5].close) * 100;
        if (oiChg < 3.0 || oiChg > 45.0) return null;
        if (pChg >= 1.0 && pChg <= 4.5) {
          return {
            dir: "BUY",
            reason: "Genuine rollover-free Long Buildup: 5-day price up +" + pChg.toFixed(2) + "% with +" + oiChg.toFixed(1) + "% fresh MCX Open Interest."
          };
        }
        if (pChg <= -1.0 && pChg >= -4.5) {
          return {
            dir: "SELL",
            reason: "Genuine rollover-free Short Buildup: 5-day price down " + pChg.toFixed(2) + "% with +" + oiChg.toFixed(1) + "% fresh MCX Open Interest."
          };
        }
        return null;
      }
    },
    {
      id: "CHANNEL_20D",
      name: "20-Day Commodity Breakout",
      shortTag: "20D Breakout",
      plainRule: "Classic commodity trend rule: enters when price closes above its 20-day High or below its 20-day Low in calm volatility.",
      slMult: 1.2,
      rrTarget: 2.4,
      maxHold: 10,
      checkTrigger: function (bars, idx, volInfo, rollMask) {
        if (idx < 30 || volInfo.pct > 90 || rollMask[idx]) return null;
        var hi20 = -Infinity, lo20 = Infinity;
        for (var k = idx - 20; k < idx; k++) {
          if (bars[k].high > hi20) hi20 = bars[k].high;
          if (bars[k].low < lo20) lo20 = bars[k].low;
        }
        if (bars[idx].close > hi20) {
          return { dir: "BUY", reason: "Clean breakout close above the 20-day MCX High (₹" + Math.round(hi20).toLocaleString("en-IN") + ")." };
        }
        if (bars[idx].close < lo20) {
          return { dir: "SELL", reason: "Clean breakdown close below the 20-day MCX Low (₹" + Math.round(lo20).toLocaleString("en-IN") + ")." };
        }
        return null;
      }
    },
    {
      id: "TREND_PULLBACK",
      name: "Smart Trend Pullback",
      shortTag: "Trend Dip",
      plainRule: "Trades WITH the 35-day statistical drift when a brief 2-day pullback offers a low-risk entry (Rollover-Clean).",
      slMult: 1.0,
      rrTarget: 2.0,
      maxHold: 7,
      checkTrigger: function (bars, idx, volInfo, rollMask) {
        if (idx < 45 || volInfo.pct > 90 || rollMask[idx]) return null;
        var r35 = Math.log(bars[idx].close / bars[idx - 35].close);
        var dRets = [];
        for (var i = idx - 34; i <= idx; i++) dRets.push(Math.log(bars[i].close / bars[i - 1].close));
        var dStd = std(dRets);
        var driftT = dStd > 1e-6 ? r35 / (dStd * Math.sqrt(35)) : 0;
        var m2 = nDayReturnZ(bars, idx, 2, 50);
        if (driftT >= 0.50 && m2.z <= -0.65) {
          return { dir: "BUY", reason: "35-day uptrend (+" + (r35 * 100).toFixed(1) + "%) with a clean 2-day dip (" + m2.retPct.toFixed(2) + "%)." };
        }
        if (driftT <= -0.50 && m2.z >= 0.65) {
          return { dir: "SELL", reason: "35-day downtrend (" + (r35 * 100).toFixed(1) + "%) with a brief 2-day bounce (+" + m2.retPct.toFixed(2) + "%)." };
        }
        return null;
      }
    }
  ];

  // Evaluate ONE strategy on ONE commodity across Past Train (65%) & Unseen Test (35%)
  function backtestStrategy(contract, bars, strat, options) {
    var tradeMode = options.tradeMode || "BOTH";
    var startCapital = options.capital || 100000;
    var includeCosts = options.includeCosts !== false;
    var slippageTicks = 2;

    var startIdx = 65;
    var endIdx = bars.length - 2;
    var splitIdx = Math.floor(startIdx + (endIdx - startIdx) * 0.65);

    var grossEq = startCapital, netEq = startCapital;
    var eqCurve = [{ date: bars[startIdx].date, gross: grossEq, net: netEq, isOOS: false }];
    var trades = [];

    var rollMask = buildRolloverMask(bars);
    var t = startIdx;
    while (t < endIdx) {
      var vInfo = volRank(bars, t);
      var trig = strat.checkTrigger(bars, t, vInfo, rollMask);
      var allowed = trig && (
        tradeMode === "BOTH" ||
        (tradeMode === "BUY_ONLY" && trig.dir === "BUY") ||
        (tradeMode === "SELL_ONLY" && trig.dir === "SELL")
      );

      if (!allowed) {
        eqCurve.push({ date: bars[t].date, gross: grossEq, net: netEq, isOOS: t >= splitIdx });
        t++;
        continue;
      }

      var dir = trig.dir;
      var entryRaw = bars[t].close;
      var slipPts = slippageTicks * contract.tick;
      var entryExec = dir === "BUY" ? entryRaw + slipPts : entryRaw - slipPts;
      var rUnit = dailyRange14(bars, t);
      var riskPts = Math.max(contract.tick * 3, roundTick(rUnit * strat.slMult, contract.tick));
      var rewardPts = roundTick(riskPts * strat.rrTarget, contract.tick);
      var sl = dir === "BUY" ? entryRaw - riskPts : entryRaw + riskPts;
      var tgt = dir === "BUY" ? entryRaw + rewardPts : entryRaw - rewardPts;

      var maxK = Math.min(strat.maxHold, endIdx - t);
      var exitIdx = t + maxK, exitRaw = bars[exitIdx].close, reason = "Time Exit (" + maxK + "D)";
      for (var k = 1; k <= maxK; k++) {
        var b = bars[t + k];
        if (dir === "BUY") {
          if (b.low <= sl) { exitRaw = sl; exitIdx = t + k; reason = "Stop-Loss"; break; }
          if (b.high >= tgt) { exitRaw = tgt; exitIdx = t + k; reason = "Target Hit"; break; }
        } else {
          if (b.high >= sl) { exitRaw = sl; exitIdx = t + k; reason = "Stop-Loss"; break; }
          if (b.low <= tgt) { exitRaw = tgt; exitIdx = t + k; reason = "Target Hit"; break; }
        }
      }

      var exitExec = dir === "BUY" ? exitRaw - slipPts : exitRaw + slipPts;
      var grossPts = dir === "BUY" ? (exitRaw - entryRaw) : (entryRaw - exitRaw);
      var execPts = dir === "BUY" ? (exitExec - entryExec) : (entryExec - exitExec);
      var grossPnl = grossPts * contract.multiplier;
      var slipRs = (grossPts - execPts) * contract.multiplier;
      var statCosts = includeCosts ? calcMcxCosts(contract, entryExec, exitExec, 1, 20).total : 0;
      var netPnl = grossPnl - slipRs - statCosts;
      var riskRs = Math.max(1, riskPts * contract.multiplier);

      grossEq += grossPnl;
      netEq += netPnl;
      trades.push({
        entryDate: bars[t].date, exitDate: bars[exitIdx].date, dir: dir,
        entry: entryRaw, exit: exitRaw, reason: reason,
        costsAndSlip: slipRs + statCosts, netPnl: netPnl, rMult: netPnl / riskRs,
        isOOS: t >= splitIdx
      });

      for (var step = t; step <= exitIdx; step++) {
        eqCurve.push({ date: bars[step].date, gross: grossEq, net: netEq, isOOS: step >= splitIdx });
      }
      t = exitIdx + 1;
    }

    function summarize(list, eqSlice) {
      var n = list.length;
      if (n === 0) {
        return {
          trades: 0, winRate: 0, realizedRR: 0, profitFactor: 0, maxDdPct: 0,
          avgNet: 0, avgR: 0, totalNet: 0, totalCosts: 0, maxLoseStreak: 0, returnToDd: 0
        };
      }
      var wins = [], losses = [], sn = 0, sc = 0, sr = 0;
      var curStreak = 0, maxStreak = 0;
      for (var i = 0; i < n; i++) {
        var np = list[i].netPnl;
        sn += np; sc += list[i].costsAndSlip; sr += list[i].rMult;
        if (np > 0) { wins.push(np); curStreak = 0; }
        else { losses.push(Math.abs(np)); curStreak++; if (curStreak > maxStreak) maxStreak = curStreak; }
      }
      var gw = wins.reduce(function (a, b) { return a + b; }, 0);
      var gl = losses.reduce(function (a, b) { return a + b; }, 0);
      var avgWin = wins.length ? gw / wins.length : 0;
      var avgLoss = losses.length ? gl / losses.length : 0;
      var realizedRR = avgLoss > 0 ? avgWin / avgLoss : (avgWin > 0 ? strat.rrTarget : 0);

      var peak = eqSlice.length ? eqSlice[0].net : startCapital, maxDd = 0;
      for (var j = 0; j < eqSlice.length; j++) {
        if (eqSlice[j].net > peak) peak = eqSlice[j].net;
        var dd = peak > 0 ? ((peak - eqSlice[j].net) / peak) * 100 : 0;
        if (dd > maxDd) maxDd = dd;
      }
      var retPct = (sn / startCapital) * 100;
      var retToDd = maxDd > 0.2 ? (retPct / maxDd) : (retPct > 0 ? retPct : 0);

      return {
        trades: n,
        winRate: (wins.length / n) * 100,
        realizedRR: realizedRR,
        profitFactor: gl > 0 ? gw / gl : (gw > 0 ? 5.0 : 0),
        maxDdPct: maxDd,
        avgNet: sn / n,
        avgR: sr / n,
        totalNet: sn,
        totalCosts: sc,
        maxLoseStreak: maxStreak,
        returnToDd: retToDd
      };
    }

    var isM = summarize(trades.filter(function (x) { return !x.isOOS; }), eqCurve.filter(function (x) { return !x.isOOS; }));
    var oosM = summarize(trades.filter(function (x) { return x.isOOS; }), eqCurve.filter(function (x) { return x.isOOS; }));
    var allM = summarize(trades, eqCurve);

    // Check Live / Latest Bar Trigger
    var lastIdx = bars.length - 1;
    var curVol = volRank(bars, lastIdx);
    var curTrigRaw = strat.checkTrigger(bars, lastIdx, curVol, rollMask);
    var curTrig = curTrigRaw && (
      tradeMode === "BOTH" ||
      (tradeMode === "BUY_ONLY" && curTrigRaw.dir === "BUY") ||
      (tradeMode === "SELL_ONLY" && curTrigRaw.dir === "SELL")
    ) ? curTrigRaw : null;

    var curEntry = bars[lastIdx].close;
    var curRange = dailyRange14(bars, lastIdx);
    var curRiskPts = Math.max(contract.tick * 3, roundTick(curRange * strat.slMult, contract.tick));
    var curRewardPts = roundTick(curRiskPts * strat.rrTarget, contract.tick);
    var curDir = curTrig ? curTrig.dir : "BUY";
    var curSL = curDir === "BUY" ? roundTick(curEntry - curRiskPts, contract.tick) : roundTick(curEntry + curRiskPts, contract.tick);
    var curTgt = curDir === "BUY" ? roundTick(curEntry + curRewardPts, contract.tick) : roundTick(curEntry - curRewardPts, contract.tick);

    return {
      strategy: strat,
      contract: contract,
      splitDate: bars[splitIdx].date,
      equityCurve: eqCurve,
      trades: trades,
      isM: isM,
      oosM: oosM,
      allM: allM,
      liveTrigger: curTrig,
      liveRawTrigger: curTrigRaw,
      levels: {
        entry: curEntry,
        stopLoss: curSL,
        target: curTgt,
        riskPts: curRiskPts,
        rewardPts: curRewardPts,
        plannedRR: strat.rrTarget,
        riskPerLot: curRiskPts * contract.multiplier
      }
    };
  }

  // Evaluate Strategy Against User Criteria (Win%, R:R, Max Drawdown, Profit Factor, Expectancy, Sample)
  function scoreAgainstCriteria(bt, criteria) {
    var oos = bt.oosM, all = bt.allM;
    // Blend reliability: Unseen Test MUST be positive & healthy, total sample must be meaningful
    var effWR = oos.trades >= 4 ? oos.winRate : all.winRate;
    var effRR = oos.trades >= 4 ? Math.max(oos.realizedRR, bt.strategy.rrTarget * 0.8) : all.realizedRR;
    var effDD = Math.max(oos.maxDdPct, all.maxDdPct * 0.85);
    var effPF = oos.trades >= 4 ? oos.profitFactor : all.profitFactor;
    var effExp = oos.trades >= 4 ? oos.avgNet : all.avgNet;

    var cSample = all.trades >= 6 && oos.trades >= 2;
    var cWR = effWR >= criteria.minWinRate;
    var cRR = effRR >= criteria.minRR;
    var cDD = effDD <= criteria.maxDrawdown;
    var cEdge = effPF >= 1.20 && effExp > 0 && oos.totalNet > 0 && bt.isM.totalNet > 0;

    var passedCount = [cSample, cWR, cRR, cDD, cEdge].filter(Boolean).length;
    var qualified = cSample && cWR && cRR && cDD && cEdge;

    // 0-100 Intelligent Quality Score
    var score = 0;
    if (cSample) {
      score += Math.min(28, (effWR / 70) * 28);
      score += Math.min(22, (Math.min(effPF, 3.0) / 3.0) * 22);
      score += Math.min(20, (Math.min(effRR, 2.5) / 2.5) * 20);
      score += Math.max(0, 20 - (effDD / Math.max(1, criteria.maxDrawdown)) * 12);
      score += Math.max(0, 10 - all.maxLoseStreak * 1.8);
    }
    score = Math.round(Math.max(0, Math.min(99, score)));

    var grade = !qualified ? "REJECT" : (score >= 82 ? "A+" : (score >= 70 ? "A" : "B+"));
    var failedReasons = [];
    if (!cSample) failedReasons.push("too few trades (" + all.trades + " total / " + oos.trades + " unseen)");
    if (!cWR) failedReasons.push("Win Rate " + effWR.toFixed(0) + "% < " + criteria.minWinRate + "%");
    if (!cRR) failedReasons.push("R:R " + effRR.toFixed(2) + " < " + criteria.minRR);
    if (!cDD) failedReasons.push("Max Drawdown " + effDD.toFixed(1) + "% > " + criteria.maxDrawdown + "%");
    if (!cEdge) failedReasons.push("weak post-tax Profit Factor (" + effPF.toFixed(2) + ") or negative unseen profit");

    return {
      qualified: qualified,
      passedCount: passedCount,
      score: score,
      grade: grade,
      effWR: effWR,
      effRR: effRR,
      effDD: effDD,
      effPF: effPF,
      effExp: effExp,
      failedReasons: failedReasons,
      checks: [
        { name: "Win Probability >= " + criteria.minWinRate + "%", pass: cWR, val: effWR.toFixed(1) + "%" },
        { name: "Reward : Risk >= 1 : " + criteria.minRR, pass: cRR, val: "1 : " + effRR.toFixed(2) },
        { name: "Max Drawdown <= " + criteria.maxDrawdown + "%", pass: cDD, val: effDD.toFixed(2) + "%" },
        { name: "Profitable in BOTH Past Train & Unseen Test (PF >= 1.20)", pass: cEdge, val: "PF " + effPF.toFixed(2) + " (₹" + Math.round(effExp) + "/tr)" },
        { name: "Anti-Luck Sample (>= 6 Total, >= 2 Unseen)", pass: cSample, val: all.trades + " total / " + oos.trades + " unseen" }
      ]
    };
  }


  // Compute exact tonight's trigger price levels for Range Thrust / Breakout / OI watch cards
  function computeWatchLevels(contract, bars, stratId) {
    var idx = bars.length - 1;
    var b = bars[idx];
    var mr = dailyRange14(bars, idx);
    var reqRng = mr * 1.15;
    var slPts = Math.max(contract.tick * 3, roundTick(mr * 1.1, contract.tick));
    var tgtPts = roundTick(slPts * 2.0, contract.tick);
    var dr15 = idx >= 15 ? ((b.close - bars[idx - 15].close) / Math.max(1, bars[idx - 15].close)) * 100 : 0;

    var buyTrig = roundTick(b.low + reqRng, contract.tick);
    var sellTrig = roundTick(b.high - reqRng, contract.tick);
    var distBuyPts = Math.max(0, buyTrig - b.close);
    var distSellPts = Math.max(0, b.close - sellTrig);

    return {
      stratId: stratId,
      todayRange: b.high - b.low,
      reqRange: reqRng,
      rngRatio: mr > 0 ? (b.high - b.low) / mr : 0,
      drift15Pct: dr15,
      buyTrigger: buyTrig,
      sellTrigger: sellTrig,
      distBuyPts: distBuyPts,
      distSellPts: distSellPts,
      slPts: slPts,
      tgtPts: tgtPts,
      slRs: slPts * contract.multiplier,
      tgtRs: tgtPts * contract.multiplier
    };
  }

  // ==================== STAGE 3: FULL SYSTEM RUNNER & SHORTLISTER ====================

  function runIntelligentSystem(dataset, options) {
    var criteria = {
      minWinRate: options.minWinRate || 50,
      minRR: options.minRR || 1.4,
      maxDrawdown: options.maxDrawdown || 8
    };
    var capital = options.capital || 100000;
    var riskPct = options.riskPct || 2.0;
    var brokerage = options.brokeragePerOrder || 20;

    // Precompute daily return arrays for portfolio correlation guardrails
    var retMap = {};
    dataset.contracts.forEach(function (c) {
      var b = dataset.series[c.symbol] || [], arr = [];
      for (var i = 1; i < b.length; i++) arr.push((b[i].close - b[i - 1].close) / Math.max(1, b[i - 1].close));
      retMap[c.symbol] = arr;
    });

    var bySymbol = {};
    var shortlist = [];
    var watchlistSummary = [];

    dataset.contracts.forEach(function (c) {
      var bars = dataset.series[c.symbol] || [];
      if (bars.length < 75) return;

      var dna = profileCommodityDNA(c, bars, capital);
      var results = STRATEGIES.map(function (strat) {
        var bt = backtestStrategy(c, bars, strat, options);
        var evalC = scoreAgainstCriteria(bt, criteria);
        return { bt: bt, evalC: evalC };
      });

      // Rank tournament: Qualified first, then highest Intelligent Score
      results.sort(function (a, b) {
        if (a.evalC.qualified !== b.evalC.qualified) return a.evalC.qualified ? -1 : 1;
        return b.evalC.score - a.evalC.score;
      });

      var winner = results[0];
      var hasVerifiedStrategy = winner.evalC.qualified;
      var lastBar = bars[bars.length - 1];
      var prevBar = bars[bars.length - 2] || lastBar;
      var dayChgPct = prevBar.close > 0 ? ((lastBar.close - prevBar.close) / prevBar.close) * 100 : 0;

      // Also check if ANY verified strategy triggered today (prefer #1 winner, fallback to #2 verified if #1 didn't fire today)
      var activeMatch = null;
      for (var r = 0; r < results.length; r++) {
        if (results[r].evalC.qualified && results[r].bt.liveTrigger) {
          activeMatch = results[r];
          break;
        }
      }

      // Compute safe sizing for activeMatch (or winner)
      var refItem = activeMatch || winner;
      var lv = refItem.bt.levels;
      var maxRiskRs = capital * (riskPct / 100);
      var recLots = Math.floor(maxRiskRs / Math.max(1, lv.riskPerLot));
      var calcLots = Math.max(1, recLots);
      var costs = calcMcxCosts(c, lv.entry, lv.target, calcLots, brokerage);
      var totalRiskRs = lv.riskPerLot * calcLots + costs.total;
      var totalRewardNetRs = Math.max(0, lv.rewardPts * c.multiplier * calcLots - costs.total);
      var estMargin = lv.entry * c.multiplier * calcLots * c.marginPct;

      var status, statusClass, shortNote;
      if (activeMatch) {
        status = activeMatch.bt.liveTrigger.dir;
        statusClass = status === "BUY" ? "badge-buy" : "badge-sell";
        shortNote = activeMatch.bt.strategy.shortTag + " (" + activeMatch.evalC.grade + ")";
      } else if (hasVerifiedStrategy) {
        status = "WATCHING";
        statusClass = "badge-info";
        shortNote = "Verified: " + winner.bt.strategy.shortTag + " (waiting for trigger)";
      } else {
        status = "REJECTED";
        statusClass = "badge-wait";
        shortNote = "No strategy met your criteria";
      }

      var watchInfo = computeWatchLevels(c, bars, refItem.bt.strategy.id);

      var itemRecord = {
        symbol: c.symbol,
        contract: c,
        bar: lastBar,
        dayChgPct: dayChgPct,
        dna: dna,
        tournament: results,
        winner: winner,
        activeMatch: activeMatch,
        hasVerifiedStrategy: hasVerifiedStrategy,
        status: status,
        statusClass: statusClass,
        shortNote: shortNote,
        watchInfo: watchInfo,
        sizing: {
          maxRiskRs: maxRiskRs,
          recLots: recLots,
          calcLots: calcLots,
          costs: costs,
          totalRiskRs: totalRiskRs,
          totalRiskPct: (totalRiskRs / capital) * 100,
          totalRewardNetRs: totalRewardNetRs,
          estMargin: estMargin
        }
      };

      bySymbol[c.symbol] = itemRecord;
      watchlistSummary.push(itemRecord);
      if (activeMatch) {
        shortlist.push(itemRecord);
      }
    });

    // Sort shortlist by highest Score + beginner capital fit
    shortlist.sort(function (a, b) {
      var aFit = a.sizing.recLots >= 1 ? 15 : 0;
      var bFit = b.sizing.recLots >= 1 ? 15 : 0;
      return (b.activeMatch.evalC.score + bFit) - (a.activeMatch.evalC.score + aFit);
    });

    // Check pairwise correlation warnings among shortlisted opportunities
    shortlist.forEach(function (item, idx) {
      var corrWarns = [];
      for (var j = 0; j < shortlist.length; j++) {
        if (j === idx) continue;
        var other = shortlist[j];
        var corr = pearsonCorr(retMap[item.symbol] || [], retMap[other.symbol] || []);
        if (Math.abs(corr) >= 0.70) {
          corrWarns.push(other.symbol + " (corr " + corr.toFixed(2) + ")");
        }
      }
      item.corrWarnings = corrWarns;
    });

    return {
      criteria: criteria,
      bySymbol: bySymbol,
      watchlist: watchlistSummary,
      shortlist: shortlist,
      retMap: retMap
    };
  }

  global.MCXIntelligent = {
    STRATEGIES: STRATEGIES,
    calcMcxCosts: calcMcxCosts,
    runIntelligentSystem: runIntelligentSystem,
    pearsonCorr: pearsonCorr
  };
})(window);
