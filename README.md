# MCX DataEdge — Intelligent Adaptive Commodity Trading Partner (v5)

Instead of forcing one rigid trading rule onto every commodity, **MCX DataEdge v5** acts as an intelligent, human-friendly trading partner:

1. **Profiles Each Commodity's Statistical DNA** (Mean, Median, Std Dev, IQR, Outliers, 5-Day Variance Ratio, Lag-1 Autocorrelation, Fat-Tail Kurtosis, 1-Lot Rupee Swing vs. your ₹1,00,000 capital).
2. **Runs a 4-Strategy Zero-Indicator Tournament** on Past Train (65%) & Unseen Test (35%) after real Indian MCX statutory costs (CTT, GST, Stamp Duty, Exchange/SEBI fees, Brokerage) and 2-tick slippage:
   - *Smart Trend Pullback*
   - *Rubber-Band Reversion*
   - *Calm-Before-Storm Breakout*
   - *Institutional OI Momentum*
3. **Filters Strictly Against 6 Professional Criteria** (1-click adjustable slicers — zero dropdowns!):
   - Min Win Probability (`45%`–`60%`)
   - Min Realized Reward : Risk (`1:1.2`–`1:2.0`)
   - Max Drawdown Cap (`≤5%`–`≤15%`)
   - Profit Factor `≥ 1.20` & Positive Net Expectancy after MCX taxes
   - Anti-Luck Sample Size + Worst Consecutive Losing Streak visibility
   - Portfolio Correlation Warning (`>0.70`) & ₹1L Capital Risk Fit
4. **Shortlists Only Verified High-Probability Opportunities** on the **`✨ Smart Shortlist`** master screen with a plain-English Partner Briefing, exact Kite search ticker, and simple Exit Date (`7d` metals / `3d` energy).

## How to Run on Your PC
1. Unzip **`MCX_DataEdge_Intelligent_v5.zip`**.
2. Double-click **`index.html`** for instant 100% offline launch (or run **`RUN_MCX_DASHBOARD.bat`** to sync local MCX Bhavcopy CSVs).
3. Optional Python CLI reports:
   - `python python_backend/descriptive_stats_report.py`
   - `python python_backend/strategy_tournament.py`
