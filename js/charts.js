/* =========================================================================
   MCX DataEdge — India (v4)
   High-DPI Offline Canvas Charts (Zero CDN Dependencies)
   ========================================================================= */

(function (global) {
  "use strict";

  function prep(canvas) {
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(280, Math.floor(rect.width || 560));
    var h = Math.max(180, Math.floor(rect.height || 260));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  function fmt(v) {
    return Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(2);
  }

  function drawFairValueChart(canvas, bars, ev) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    var slice = bars.slice(-85);
    if (slice.length < 5) return;

    var pad = { top: 28, right: 72, bottom: 26, left: 12 };
    var priceH = (h - pad.top - pad.bottom) * 0.78;
    var volTop = pad.top + priceH + 8;
    var volH = (h - pad.top - pad.bottom) * 0.22 - 8;
    var plotW = w - pad.left - pad.right;

    var bandPct = Math.max(0.008, (ev.basisStd || 0.6) * 1.75 / 100);
    var minP = Infinity, maxP = -Infinity, maxV = 1;
    slice.forEach(function (b) {
      minP = Math.min(minP, b.low, b.parity * (1 - bandPct));
      maxP = Math.max(maxP, b.high, b.parity * (1 + bandPct));
      if (b.volume > maxV) maxV = b.volume;
    });
    if (ev.signal === "BUY" || ev.signal === "SELL") {
      minP = Math.min(minP, ev.stopLoss, ev.target);
      maxP = Math.max(maxP, ev.stopLoss, ev.target);
    }
    var padP = (maxP - minP) * 0.08 || 1;
    minP -= padP; maxP += padP;

    function xOf(i) { return pad.left + (i / (slice.length - 1)) * plotW; }
    function yOf(v) { return pad.top + (1 - (v - minP) / (maxP - minP)) * priceH; }

    ctx.strokeStyle = "#192438"; ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.fillStyle = "#7e90ae";
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (g / 4) * priceH;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(w - pad.right, gy); ctx.stroke();
      ctx.fillText(fmt(maxP - (g / 4) * (maxP - minP)), w - pad.right + 6, gy + 4);
    }

    ctx.fillStyle = "rgba(56, 189, 248, 0.09)";
    ctx.beginPath();
    for (var i = 0; i < slice.length; i++) {
      var x = xOf(i), yu = yOf(slice[i].parity * (1 + bandPct));
      if (i === 0) ctx.moveTo(x, yu); else ctx.lineTo(x, yu);
    }
    for (var j = slice.length - 1; j >= 0; j--) ctx.lineTo(xOf(j), yOf(slice[j].parity * (1 - bandPct)));
    ctx.closePath(); ctx.fill();

    ctx.save(); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
    ctx.beginPath();
    for (var k = 0; k < slice.length; k++) { if (k === 0) ctx.moveTo(xOf(k), yOf(slice[k].parity)); else ctx.lineTo(xOf(k), yOf(slice[k].parity)); }
    ctx.stroke(); ctx.restore();

    ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (var m = 0; m < slice.length; m++) { if (m === 0) ctx.moveTo(xOf(m), yOf(slice[m].close)); else ctx.lineTo(xOf(m), yOf(slice[m].close)); }
    ctx.stroke();

    if (ev.signal === "BUY" || ev.signal === "SELL") {
      var lvl = function (price, color, lbl) {
        var ly = yOf(price);
        ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(pad.left, ly); ctx.lineTo(w - pad.right, ly); ctx.stroke(); ctx.restore();
        ctx.fillStyle = color; ctx.fillText(lbl + " ₹" + fmt(price), pad.left + 8, ly - 4);
      };
      lvl(ev.target, "#10b981", "TARGET");
      lvl(ev.stopLoss, "#f43f5e", "STOP-LOSS");
    }

    ctx.fillStyle = ev.signal === "BUY" ? "#10b981" : (ev.signal === "SELL" ? "#f43f5e" : "#f59e0b");
    ctx.beginPath(); ctx.arc(xOf(slice.length - 1), yOf(slice[slice.length - 1].close), 4.8, 0, Math.PI * 2); ctx.fill();

    var bw = Math.max(2, plotW / slice.length - 1.5);
    for (var v = 0; v < slice.length; v++) {
      var bh = (slice[v].volume / maxV) * volH;
      ctx.fillStyle = (v === 0 || slice[v].close >= slice[v - 1].close) ? "rgba(16,185,129,0.34)" : "rgba(244,63,94,0.34)";
      ctx.fillRect(xOf(v) - bw / 2, volTop + volH - bh, bw, bh);
    }

    ctx.fillStyle = "#7e90ae";
    [0, Math.floor(slice.length * 0.33), Math.floor(slice.length * 0.66), slice.length - 1].forEach(function (di) {
      ctx.fillText(slice[di].date.slice(5), Math.min(w - pad.right - 36, Math.max(pad.left, xOf(di) - 16)), h - 6);
    });
    ctx.fillStyle = "#f8fafc"; ctx.fillText("— MCX Close", pad.left + 4, 16);
    ctx.fillStyle = "#38bdf8"; ctx.fillText("--- 20-Day MCX Average Band", pad.left + 98, 16);
  }

  function drawEquityCurve(canvas, eqCurve, splitDate) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    if (!eqCurve || eqCurve.length < 2) return;

    var pad = { top: 26, right: 82, bottom: 26, left: 14 };
    var plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;

    var minE = Infinity, maxE = -Infinity, splitIdx = -1;
    eqCurve.forEach(function (pt, idx) {
      minE = Math.min(minE, pt.gross, pt.net);
      maxE = Math.max(maxE, pt.gross, pt.net);
      if (splitIdx === -1 && pt.isOOS) splitIdx = idx;
    });
    var padE = (maxE - minE) * 0.08 || 2500;
    minE -= padE; maxE += padE;

    function xOf(i) { return pad.left + (i / (eqCurve.length - 1)) * plotW; }
    function yOf(v) { return pad.top + (1 - (v - minE) / (maxE - minE)) * plotH; }

    if (splitIdx > 0) {
      ctx.fillStyle = "rgba(245, 158, 11, 0.07)";
      ctx.fillRect(xOf(splitIdx), pad.top, w - pad.right - xOf(splitIdx), plotH);
    }

    ctx.strokeStyle = "#192438"; ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.fillStyle = "#7e90ae";
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (g / 4) * plotH;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(w - pad.right, gy); ctx.stroke();
      ctx.fillText("₹" + Math.round(maxE - (g / 4) * (maxE - minE)).toLocaleString("en-IN"), w - pad.right + 5, gy + 4);
    }

    if (splitIdx > 0) {
      var sx = xOf(splitIdx);
      ctx.save(); ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(sx, pad.top); ctx.lineTo(sx, pad.top + plotH); ctx.stroke(); ctx.restore();
      ctx.fillStyle = "#fbbf24";
      ctx.fillText("UNSEEN TEST (" + splitDate + ")", Math.min(w - pad.right - 148, sx + 6), pad.top + 14);
    }

    ctx.save(); ctx.strokeStyle = "rgba(56, 189, 248, 0.72)"; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
    ctx.beginPath();
    eqCurve.forEach(function (pt, idx) { if (idx === 0) ctx.moveTo(xOf(idx), yOf(pt.gross)); else ctx.lineTo(xOf(idx), yOf(pt.gross)); });
    ctx.stroke(); ctx.restore();

    var up = eqCurve[eqCurve.length - 1].net >= eqCurve[0].net;
    ctx.strokeStyle = up ? "#10b981" : "#f43f5e"; ctx.lineWidth = 2.4;
    ctx.beginPath();
    eqCurve.forEach(function (pt, idx) { if (idx === 0) ctx.moveTo(xOf(idx), yOf(pt.net)); else ctx.lineTo(xOf(idx), yOf(pt.net)); });
    ctx.stroke();

    ctx.fillStyle = "#7e90ae";
    ctx.fillText(eqCurve[0].date, pad.left, h - 7);
    ctx.fillText(eqCurve[eqCurve.length - 1].date, w - pad.right - 72, h - 7);
    ctx.fillStyle = up ? "#34d399" : "#fb7185"; ctx.fillText("— Net Equity (After Real MCX Taxes)", pad.left + 4, 15);
    ctx.fillStyle = "#38bdf8"; ctx.fillText("--- Before Taxes", pad.left + 250, 15);
  }

  function drawHistogram(canvas, rets, stats) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    if (!rets || rets.length < 10) return;

    var pad = { top: 24, right: 16, bottom: 26, left: 36 };
    var plotW = w - pad.left - pad.right, plotH = h - pad.top - pad.bottom;
    var bound = Math.max(Math.abs(Math.min.apply(null, rets)), Math.abs(Math.max.apply(null, rets)), 2.5);
    var bins = 24, step = (2 * bound) / bins, counts = new Array(bins).fill(0);
    rets.forEach(function (r) { counts[Math.max(0, Math.min(bins - 1, Math.floor((r + bound) / step)))]++; });
    var maxC = Math.max.apply(null, counts) || 1;
    function xVal(v) { return pad.left + ((v + bound) / (2 * bound)) * plotW; }

    ctx.strokeStyle = "#192438"; ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.fillStyle = "#7e90ae";
    for (var g = 0; g <= 3; g++) {
      var gy = pad.top + (g / 3) * plotH;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(w - pad.right, gy); ctx.stroke();
      ctx.fillText(String(Math.round(maxC * (1 - g / 3))), 6, gy + 4);
    }

    var bw = plotW / bins;
    for (var b = 0; b < bins; b++) {
      var center = -bound + (b + 0.5) * step;
      var bh = (counts[b] / maxC) * plotH;
      ctx.fillStyle = center < stats.var95 ? "rgba(244,63,94,0.72)" : (center >= 0 ? "rgba(16,185,129,0.58)" : "rgba(56,189,248,0.45)");
      ctx.fillRect(pad.left + b * bw + 1, pad.top + plotH - bh, Math.max(2, bw - 2), bh);
    }

    var vx = xVal(stats.var95);
    ctx.save(); ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(vx, pad.top); ctx.lineTo(vx, pad.top + plotH); ctx.stroke(); ctx.restore();
    ctx.fillStyle = "#fda4af"; ctx.fillText("Worst 5% Day: " + stats.var95.toFixed(2) + "%", Math.max(pad.left + 4, vx - 55), 14);
    ctx.fillStyle = "#7e90ae";
    ctx.fillText((-bound).toFixed(1) + "%", pad.left, h - 7);
    ctx.fillText("0.0%", xVal(0) - 12, h - 7);
    ctx.fillText("+" + bound.toFixed(1) + "%", w - pad.right - 36, h - 7);
  }


  // ==================== DESCRIPTIVE STATISTICS CHARTS ====================

  function fmtMetricVal(v, metricKey) {
    if (metricKey === "return_pct") return (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
    if (metricKey === "volume") return Math.round(v).toLocaleString("en-IN");
    return "₹" + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(1));
  }

  // Chart A: Histogram + Normal Bell Curve Overlay + Mean / Median / ±1σ / ±2σ
  function drawDescriptiveHistogram(canvas, stats, metricKey) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    if (!stats || stats.n < 5) return;

    var pad = { top: 30, right: 20, bottom: 32, left: 40 };
    var plotW = w - pad.left - pad.right;
    var plotH = h - pad.top - pad.bottom;

    var minV = stats.min, maxV = stats.max;
    if (maxV <= minV) { minV -= 1; maxV += 1; }
    var span = maxV - minV;
    minV -= span * 0.04;
    maxV += span * 0.04;

    var bins = Math.min(28, Math.max(12, Math.round(Math.sqrt(stats.n))));
    var step = (maxV - minV) / bins;
    var counts = new Array(bins).fill(0);
    stats.values.forEach(function (v) {
      var bi = Math.max(0, Math.min(bins - 1, Math.floor((v - minV) / step)));
      counts[bi]++;
    });
    var maxC = Math.max.apply(null, counts) || 1;

    function xOf(val) { return pad.left + ((val - minV) / (maxV - minV)) * plotW; }
    function yOf(cnt) { return pad.top + (1 - cnt / maxC) * plotH; }

    // Shade ±1σ region softly
    if (stats.std > 0) {
      var xL1 = Math.max(pad.left, xOf(stats.mean - stats.std));
      var xR1 = Math.min(w - pad.right, xOf(stats.mean + stats.std));
      ctx.fillStyle = "rgba(56, 189, 248, 0.06)";
      ctx.fillRect(xL1, pad.top, Math.max(0, xR1 - xL1), plotH);
    }

    // Horizontal grid
    ctx.strokeStyle = "#192438"; ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.fillStyle = "#7e90ae";
    for (var g = 0; g <= 3; g++) {
      var gy = pad.top + (g / 3) * plotH;
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(w - pad.right, gy); ctx.stroke();
      ctx.fillText(String(Math.round(maxC * (1 - g / 3))), 6, gy + 4);
    }

    // Bars (highlight outlier bins beyond IQR fences in crimson)
    var bw = plotW / bins;
    for (var b = 0; b < bins; b++) {
      var center = minV + (b + 0.5) * step;
      var bh = (counts[b] / maxC) * plotH;
      var isOut = center < stats.lowerFence || center > stats.upperFence;
      ctx.fillStyle = isOut
        ? "rgba(244, 63, 94, 0.78)"
        : (metricKey === "return_pct"
          ? (center >= 0 ? "rgba(16, 185, 129, 0.58)" : "rgba(56, 189, 248, 0.45)")
          : "rgba(56, 189, 248, 0.55)");
      ctx.fillRect(pad.left + b * bw + 1, pad.top + plotH - bh, Math.max(2, bw - 2), bh);
    }

    // Theoretical Normal Bell Curve Overlay (scaled to histogram)
    if (stats.std > 1e-6) {
      ctx.save();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      var stepsCurve = 80;
      for (var s = 0; s <= stepsCurve; s++) {
        var xv = minV + (s / stepsCurve) * (maxV - minV);
        var z = (xv - stats.mean) / stats.std;
        var pdf = (1 / (stats.std * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * z * z);
        var expectedCount = pdf * stats.n * step;
        var cx = xOf(xv);
        var cy = Math.max(pad.top, yOf(expectedCount));
        if (s === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Vertical Mean (cyan) and Median (emerald dashed) markers
    var xm = xOf(stats.mean);
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(xm, pad.top); ctx.lineTo(xm, pad.top + plotH); ctx.stroke();

    var xmed = xOf(stats.median);
    ctx.save(); ctx.strokeStyle = "#10b981"; ctx.lineWidth = 1.8; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(xmed, pad.top); ctx.lineTo(xmed, pad.top + plotH); ctx.stroke(); ctx.restore();

    // X-axis ticks (Min, Median, Max)
    ctx.fillStyle = "#7e90ae";
    ctx.fillText(fmtMetricVal(stats.min, metricKey), pad.left, h - 8);
    var medLbl = fmtMetricVal(stats.median, metricKey);
    ctx.fillText(medLbl, Math.max(pad.left + 60, Math.min(w - pad.right - 80, xmed - 22)), h - 8);
    var maxLbl = fmtMetricVal(stats.max, metricKey);
    ctx.fillText(maxLbl, w - pad.right - Math.min(72, maxLbl.length * 7), h - 8);

    // Legend
    ctx.fillStyle = "#38bdf8"; ctx.fillText("│ Mean", pad.left + 2, 16);
    ctx.fillStyle = "#34d399"; ctx.fillText("┆ Median", pad.left + 64, 16);
    ctx.fillStyle = "#f59e0b"; ctx.fillText("— Normal Bell", pad.left + 138, 16);
    ctx.fillStyle = "#fb7185"; ctx.fillText("■ Outliers", pad.left + 242, 16);
  }

  // Chart B: Horizontal Box-and-Whisker Plot with Individual Outliers
  function drawBoxWhiskerPlot(canvas, stats, metricKey) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    if (!stats || stats.n < 5) return;

    var pad = { top: 24, right: 26, bottom: 34, left: 26 };
    var plotW = w - pad.left - pad.right;
    var midY = pad.top + (h - pad.top - pad.bottom) * 0.5;
    var boxH = 42;

    var minV = stats.min, maxV = stats.max;
    if (maxV <= minV) { minV -= 1; maxV += 1; }
    var span = maxV - minV;
    minV -= span * 0.04; maxV += span * 0.04;
    function xOf(v) { return pad.left + ((v - minV) / (maxV - minV)) * plotW; }

    // Whisker endpoints (actual min/max inside 1.5*IQR fences)
    var inliers = stats.values.filter(function (v) { return v >= stats.lowerFence && v <= stats.upperFence; });
    var wLow = inliers.length ? Math.min.apply(null, inliers) : stats.min;
    var wHigh = inliers.length ? Math.max.apply(null, inliers) : stats.max;

    // Axis line
    ctx.strokeStyle = "#1e2c45"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.left, h - 24); ctx.lineTo(w - pad.right, h - 24); ctx.stroke();

    // Whisker horizontal stems
    ctx.strokeStyle = "#7e90ae"; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xOf(wLow), midY); ctx.lineTo(xOf(stats.q1), midY);
    ctx.moveTo(xOf(stats.q3), midY); ctx.lineTo(xOf(wHigh), midY);
    ctx.stroke();

    // Whisker end caps
    ctx.beginPath();
    ctx.moveTo(xOf(wLow), midY - 12); ctx.lineTo(xOf(wLow), midY + 12);
    ctx.moveTo(xOf(wHigh), midY - 12); ctx.lineTo(xOf(wHigh), midY + 12);
    ctx.stroke();

    // IQR Box (Q1 to Q3)
    var xQ1 = xOf(stats.q1), xQ3 = xOf(stats.q3);
    ctx.fillStyle = "rgba(56, 189, 248, 0.20)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.fillRect(xQ1, midY - boxH / 2, Math.max(4, xQ3 - xQ1), boxH);
    ctx.strokeRect(xQ1, midY - boxH / 2, Math.max(4, xQ3 - xQ1), boxH);

    // Median vertical line inside box
    var xMed = xOf(stats.median);
    ctx.strokeStyle = "#10b981"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(xMed, midY - boxH / 2); ctx.lineTo(xMed, midY + boxH / 2); ctx.stroke();

    // Mean diamond marker
    var xMean = xOf(stats.mean);
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(xMean, midY - 6); ctx.lineTo(xMean + 6, midY);
    ctx.lineTo(xMean, midY + 6); ctx.lineTo(xMean - 6, midY);
    ctx.closePath(); ctx.fill();

    // Plot every IQR outlier as glowing crimson dot
    stats.outliers.forEach(function (o) {
      var ox = xOf(o.val);
      ctx.fillStyle = "rgba(244, 63, 94, 0.85)";
      ctx.beginPath(); ctx.arc(ox, midY, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#fecdd3"; ctx.lineWidth = 1; ctx.stroke();
    });

    // Clean labels
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace";
    ctx.fillStyle = "#34d399";
    ctx.fillText("Median: " + fmtMetricVal(stats.median, metricKey), Math.max(pad.left, Math.min(w - 150, xMed - 40)), 14);
    ctx.fillStyle = "#7e90ae";
    ctx.fillText("Q1 " + fmtMetricVal(stats.q1, metricKey), Math.max(pad.left, xQ1 - 28), h - 8);
    ctx.fillText("Q3 " + fmtMetricVal(stats.q3, metricKey), Math.min(w - 110, Math.max(xQ1 + 78, xQ3 - 22)), h - 8);
    ctx.fillStyle = "#f59e0b";
    ctx.fillText("◆ Mean", w - 150, 14);
    ctx.fillStyle = "#fb7185";
    ctx.fillText("● Outlier (" + stats.outliers.length + ")", w - 95, 14);
  }

  // Chart C: Time Series with Mean ± 2σ Band & Highlighted Outlier Shock Dots
  function drawOutlierTimeline(canvas, stats, metricKey) {
    var p = prep(canvas);
    var ctx = p.ctx, w = p.w, h = p.h;
    if (!stats || stats.n < 5) return;

    var pts = stats.points;
    var pad = { top: 28, right: 74, bottom: 26, left: 12 };
    var plotW = w - pad.left - pad.right;
    var plotH = h - pad.top - pad.bottom;

    var upper2 = stats.mean + 2 * stats.std;
    var lower2 = stats.mean - 2 * stats.std;
    var minV = Math.min(stats.min, lower2);
    var maxV = Math.max(stats.max, upper2);
    var span = (maxV - minV) || 1;
    minV -= span * 0.08; maxV += span * 0.08;

    function xOf(i) { return pad.left + (i / Math.max(1, pts.length - 1)) * plotW; }
    function yOf(v) { return pad.top + (1 - (v - minV) / (maxV - minV)) * plotH; }

    // Normal Mean ± 2σ band
    var yTop = Math.max(pad.top, yOf(upper2));
    var yBot = Math.min(pad.top + plotH, yOf(lower2));
    ctx.fillStyle = "rgba(16, 185, 129, 0.07)";
    ctx.fillRect(pad.left, yTop, plotW, Math.max(0, yBot - yTop));

    // Grid
    ctx.strokeStyle = "#192438"; ctx.lineWidth = 1;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.fillStyle = "#7e90ae";
    for (var g = 0; g <= 4; g++) {
      var gy = pad.top + (g / 4) * plotH;
      var gv = maxV - (g / 4) * (maxV - minV);
      ctx.beginPath(); ctx.moveTo(pad.left, gy); ctx.lineTo(w - pad.right, gy); ctx.stroke();
      ctx.fillText(fmtMetricVal(gv, metricKey), w - pad.right + 5, gy + 4);
    }

    // Mean line
    ctx.save(); ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.2; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(pad.left, yOf(stats.mean)); ctx.lineTo(w - pad.right, yOf(stats.mean)); ctx.stroke(); ctx.restore();

    // Series line or stems
    if (metricKey === "return_pct") {
      var y0 = yOf(0);
      var barW = Math.max(1.5, plotW / pts.length - 0.8);
      for (var i = 0; i < pts.length; i++) {
        var x = xOf(i), y = yOf(pts[i].val);
        var isOut = pts[i].val < stats.lowerFence || pts[i].val > stats.upperFence || Math.abs((pts[i].val - stats.mean) / (stats.std || 1)) >= 2.5;
        ctx.fillStyle = isOut ? "#f43f5e" : (pts[i].val >= 0 ? "rgba(16,185,129,0.65)" : "rgba(56,189,248,0.55)");
        ctx.fillRect(x - barW / 2, Math.min(y, y0), barW, Math.max(1.5, Math.abs(y - y0)));
      }
    } else {
      ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var j = 0; j < pts.length; j++) {
        if (j === 0) ctx.moveTo(xOf(j), yOf(pts[j].val)); else ctx.lineTo(xOf(j), yOf(pts[j].val));
      }
      ctx.stroke();
    }

    // Highlight outlier dots on top
    for (var k = 0; k < pts.length; k++) {
      var v = pts[k].val;
      var z = stats.std > 1e-9 ? Math.abs((v - stats.mean) / stats.std) : 0;
      if (v < stats.lowerFence || v > stats.upperFence || z >= 2.5) {
        ctx.fillStyle = "#f43f5e";
        ctx.beginPath(); ctx.arc(xOf(k), yOf(v), 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    ctx.fillStyle = "#7e90ae";
    ctx.fillText(pts[0].date, pad.left, h - 7);
    ctx.fillText(pts[pts.length - 1].date, w - pad.right - 72, h - 7);
    ctx.fillStyle = "#38bdf8"; ctx.fillText("--- Mean", pad.left + 4, 16);
    ctx.fillStyle = "#34d399"; ctx.fillText("■ Normal ±2σ Band", pad.left + 84, 16);
    ctx.fillStyle = "#fb7185"; ctx.fillText("● Outlier Shocks (" + stats.outliers.length + ")", pad.left + 216, 16);
  }

  global.MCXCharts = {
    drawDescriptiveHistogram: drawDescriptiveHistogram,
    drawBoxWhiskerPlot: drawBoxWhiskerPlot,
    drawOutlierTimeline: drawOutlierTimeline,
    drawFairValueChart: drawFairValueChart,
    drawEquityCurve: drawEquityCurve,
    drawHistogram: drawHistogram
  };
})(window);
