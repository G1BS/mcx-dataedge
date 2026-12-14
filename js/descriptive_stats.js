/* =========================================================================
   MCX DataEdge — Descriptive Statistics Module (Step 1 of Data-Driven Framework)
   Computes exact Central Tendency, Variability, Percentiles, Distribution Shape,
   IQR & Z-Score Outliers, and ₹1,00,000 Beginner Trading Risk Translations.
   ========================================================================= */

(function (global) {
  "use strict";

  function mean(arr) {
    if (!arr.length) return 0;
    var s = 0;
    for (var i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function quantile(sorted, p) {
    if (!sorted.length) return 0;
    var pos = (sorted.length - 1) * p;
    var base = Math.floor(pos);
    var rest = pos - base;
    if (sorted[base + 1] !== undefined) {
      return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
    }
    return sorted[base];
  }

  function summarizeSeries(points) {
    // points: [{ date, val, close, high, low, volume, oi }]
    var n = points.length;
    if (n === 0) {
      return {
        n: 0, mean: 0, median: 0, std: 0, variance: 0,
        min: 0, max: 0, minDate: "-", maxDate: "-", range: 0,
        p05: 0, q1: 0, q3: 0, p95: 0, iqr: 0,
        lowerFence: 0, upperFence: 0, skew: 0, exKurt: 0,
        cv: 0, outliers: [], values: [], points: []
      };
    }

    var values = points.map(function (pt) { return pt.val; });
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mu = mean(values);

    var sumSq = 0;
    for (var i = 0; i < n; i++) {
      var d = values[i] - mu;
      sumSq += d * d;
    }
    var variance = n > 1 ? sumSq / (n - 1) : 0;
    var sd = Math.sqrt(variance);

    var m3 = 0, m4 = 0;
    if (sd > 1e-9) {
      for (var j = 0; j < n; j++) {
        var z = (values[j] - mu) / sd;
        m3 += z * z * z;
        m4 += z * z * z * z;
      }
    }
    var skew = n > 2 ? m3 / n : 0;
    var exKurt = n > 3 ? (m4 / n) - 3 : 0;

    var minPt = points[0], maxPt = points[0];
    for (var k = 1; k < n; k++) {
      if (points[k].val < minPt.val) minPt = points[k];
      if (points[k].val > maxPt.val) maxPt = points[k];
    }

    var p05 = quantile(sorted, 0.05);
    var q1 = quantile(sorted, 0.25);
    var med = quantile(sorted, 0.50);
    var q3 = quantile(sorted, 0.75);
    var p95 = quantile(sorted, 0.95);
    var iqr = q3 - q1;
    var lowerFence = q1 - 1.5 * iqr;
    var upperFence = q3 + 1.5 * iqr;

    // Detect Outliers: either outside 1.5*IQR fence OR |Z| >= 2.5
    var outliers = [];
    for (var m = 0; m < n; m++) {
      var pt = points[m];
      var zScore = sd > 1e-9 ? (pt.val - mu) / sd : 0;
      var iqrOut = (pt.val < lowerFence || pt.val > upperFence);
      var zOut = Math.abs(zScore) >= 2.5;
      if (iqrOut || zOut) {
        outliers.push({
          date: pt.date,
          val: pt.val,
          zScore: zScore,
          close: pt.close,
          volume: pt.volume,
          oi: pt.oi,
          method: (zOut && iqrOut) ? "Extreme (IQR + Z)" : (zOut ? "Z-Score (|Z|>=2.5)" : "IQR Fence")
        });
      }
    }
    outliers.sort(function (a, b) { return Math.abs(b.zScore) - Math.abs(a.zScore); });

    return {
      n: n,
      mean: mu,
      median: med,
      std: sd,
      variance: variance,
      min: minPt.val,
      max: maxPt.val,
      minDate: minPt.date,
      maxDate: maxPt.date,
      range: maxPt.val - minPt.val,
      p05: p05,
      q1: q1,
      q3: q3,
      p95: p95,
      iqr: iqr,
      lowerFence: lowerFence,
      upperFence: upperFence,
      skew: skew,
      exKurt: exKurt,
      cv: Math.abs(mu) > 1e-6 ? (sd / Math.abs(mu)) * 100 : 0,
      outliers: outliers,
      values: values,
      points: points
    };
  }

  function extractMetricPoints(bars, metricKey, windowDays) {
    var slice = (windowDays && windowDays > 0 && bars.length > windowDays)
      ? bars.slice(-windowDays)
      : bars.slice();

    var pts = [];
    for (var i = 0; i < slice.length; i++) {
      var b = slice[i];
      var val = null;
      if (metricKey === "return_pct") {
        if (i === 0 || slice[i - 1].close <= 0) continue;
        val = ((b.close - slice[i - 1].close) / slice[i - 1].close) * 100;
      } else if (metricKey === "daily_range") {
        val = Math.max(0, b.high - b.low);
      } else if (metricKey === "close_price") {
        val = b.close;
      } else if (metricKey === "volume") {
        val = b.volume || 0;
      }
      if (val !== null && !isNaN(val)) {
        pts.push({
          date: b.date,
          val: val,
          close: b.close,
          high: b.high,
          low: b.low,
          volume: b.volume || 0,
          oi: b.oi || 0
        });
      }
    }
    return pts;
  }

  function computeDescriptiveReport(dataset, symbol, metricKey, windowDays, capital) {
    var contract = dataset.contracts.find(function (c) { return c.symbol === symbol; }) || dataset.contracts[0];
    var bars = dataset.series[contract.symbol] || [];
    var cap = capital || 100000;

    var metricPts = extractMetricPoints(bars, metricKey, windowDays);
    var stats = summarizeSeries(metricPts);

    // Always also compute Daily Returns & Daily Range stats for trading-mentor translation
    var retStats = summarizeSeries(extractMetricPoints(bars, "return_pct", windowDays));
    var rngStats = summarizeSeries(extractMetricPoints(bars, "daily_range", windowDays));
    var priceStats = summarizeSeries(extractMetricPoints(bars, "close_price", windowDays));

    var medianSwingRs = rngStats.median * contract.multiplier;
    var p95SwingRs = rngStats.p95 * contract.multiplier;
    var swingPctOfCap = (medianSwingRs / cap) * 100;
    var slMinPts = Math.max(contract.tick * 3, Math.round(rngStats.median * 1.1 / contract.tick) * contract.tick);
    var slMinRs = slMinPts * contract.multiplier;

    var fitLabel, fitClass;
    if (swingPctOfCap <= 1.8) { fitLabel = "BEGINNER SAFE"; fitClass = "badge-buy"; }
    else if (swingPctOfCap <= 3.5) { fitLabel = "MODERATE RISK"; fitClass = "badge-warn"; }
    else { fitLabel = "TOO LARGE FOR ₹" + Math.round(cap / 1000) + "K"; fitClass = "badge-sell"; }

    // Plain-English Insights connecting statistics to real MCX trading decisions
    var meanMedGap = Math.abs(stats.mean - stats.median);
    var centralInsight;
    if (metricKey === "return_pct") {
      centralInsight = "<strong>Central Tendency (Mean vs Median):</strong> Average daily move is <strong>" +
        (stats.mean >= 0 ? "+" : "") + stats.mean.toFixed(3) + "%</strong> while the typical middle day (Median) is <strong>" +
        (stats.median >= 0 ? "+" : "") + stats.median.toFixed(3) + "%</strong>. " +
        (Math.abs(stats.mean - stats.median) > 0.08 ? "Notice the gap — a few big outlier days are pulling the average." : "Mean and Median are very close, meaning daily returns are fairly balanced.");
    } else if (metricKey === "daily_range") {
      centralInsight = "<strong>Stop-Loss Reality Check:</strong> A normal day moves <strong>₹" + Math.round(stats.median).toLocaleString("en-IN") +
        " pts</strong> from Low to High (= <strong>₹" + Math.round(medianSwingRs).toLocaleString("en-IN") +
        " per 1 lot</strong>). Never place a Stop-Loss tighter than ~₹" + Math.round(slMinPts).toLocaleString("en-IN") + " pts or normal daily noise will knock you out.";
    } else if (metricKey === "close_price") {
      centralInsight = "<strong>Price Zone (Central 50% Box):</strong> Half of all trading days closed between <strong>₹" +
        Math.round(stats.q1).toLocaleString("en-IN") + "</strong> and <strong>₹" + Math.round(stats.q3).toLocaleString("en-IN") +
        "</strong> (Median: ₹" + Math.round(stats.median).toLocaleString("en-IN") + "). Full range spans ₹" + Math.round(stats.range).toLocaleString("en-IN") + ".";
    } else {
      centralInsight = "<strong>Liquidity Check (Volume):</strong> Typical daily volume is <strong>" +
        Math.round(stats.median).toLocaleString("en-IN") + " lots</strong> (Mean: " + Math.round(stats.mean).toLocaleString("en-IN") +
        "). Spikes above " + Math.round(stats.p95).toLocaleString("en-IN") + " lots mark institutional activity.";
    }

    var spreadInsight = "<strong>Variability &amp; Spread (Std Dev):</strong> Daily return volatility (1σ) is <strong>" +
      retStats.std.toFixed(2) + "%</strong> (~" + (retStats.std * Math.sqrt(252)).toFixed(1) + "% annualized). " +
      "On a rough 1-in-20 shock day (95th pct), 1 lot swings <strong>₹" + Math.round(p95SwingRs).toLocaleString("en-IN") +
      "</strong> (" + ((p95SwingRs / cap) * 100).toFixed(1) + "% of your ₹" + Math.round(cap).toLocaleString("en-IN") + " capital).";

    var outlierPct = stats.n > 0 ? (stats.outliers.length / stats.n) * 100 : 0;
    var outlierInsight = "<strong>Outliers &amp; Tail Risk:</strong> Detected <strong>" + stats.outliers.length + " outlier day(s)</strong> (" +
      outlierPct.toFixed(1) + "% of sessions). Excess Kurtosis is <strong>" + retStats.exKurt.toFixed(2) + "</strong> " +
      (retStats.exKurt > 1.0 ? "(fat tails — sudden surprise gaps happen more often than a normal bell curve predicts; always use hard stop-losses!)." : "(well-behaved tails — shocks are relatively rare).");

    return {
      contract: contract,
      metricKey: metricKey,
      stats: stats,
      retStats: retStats,
      rngStats: rngStats,
      priceStats: priceStats,
      medianSwingRs: medianSwingRs,
      p95SwingRs: p95SwingRs,
      swingPctOfCap: swingPctOfCap,
      slMinPts: slMinPts,
      slMinRs: slMinRs,
      fitLabel: fitLabel,
      fitClass: fitClass,
      insights: [
        { text: centralInsight, tone: "good" },
        { text: spreadInsight, tone: swingPctOfCap > 2.5 ? "bad" : "warn" },
        { text: outlierInsight, tone: retStats.exKurt > 1.5 ? "warn" : "good" }
      ]
    };
  }

  // Compare all contracts side-by-side so beginner immediately spots calm vs dangerous MCX contracts
  function computeAllContractsComparison(dataset, windowDays, capital) {
    var cap = capital || 100000;
    return dataset.contracts.map(function (c) {
      var bars = dataset.series[c.symbol] || [];
      var retS = summarizeSeries(extractMetricPoints(bars, "return_pct", windowDays));
      var rngS = summarizeSeries(extractMetricPoints(bars, "daily_range", windowDays));
      var prcS = summarizeSeries(extractMetricPoints(bars, "close_price", windowDays));
      var medSwingRs = rngS.median * c.multiplier;
      var p95SwingRs = rngS.p95 * c.multiplier;
      var pctCap = (medSwingRs / cap) * 100;
      var fitLabel = pctCap <= 1.8 ? "SAFE FOR ₹1L" : (pctCap <= 3.5 ? "MODERATE" : "HIGH RISK");
      var fitClass = pctCap <= 1.8 ? "badge-buy" : (pctCap <= 3.5 ? "badge-warn" : "badge-sell");

      return {
        symbol: c.symbol,
        name: c.name,
        lotSizeDesc: c.lotSizeDesc,
        tick: c.tick,
        multiplier: c.multiplier,
        medianClose: prcS.median,
        minClose: prcS.min,
        maxClose: prcS.max,
        meanRet: retS.mean,
        medianRet: retS.median,
        stdRet: retS.std,
        medRangePts: rngS.median,
        medSwingRs: medSwingRs,
        p95SwingRs: p95SwingRs,
        outlierCount: retS.outliers.length,
        fitLabel: fitLabel,
        fitClass: fitClass
      };
    });
  }

  global.MCXDescriptive = {
    computeDescriptiveReport: computeDescriptiveReport,
    computeAllContractsComparison: computeAllContractsComparison
  };
})(window);
