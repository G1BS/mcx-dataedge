"""
MCX DataEdge — Step 1: Descriptive Statistics Analyzer (Python)
===============================================================
Run this on your local PC anytime to compute exact descriptive statistics
(Mean, Median, Std Dev, Range, Q1/Q3/IQR, Skewness, Kurtosis, Outliers)
on `./data/mcx_historical_data.csv` using pandas & numpy.

Outputs:
  - Clean terminal summary table for all MCX commodities
  - Saves `./data/descriptive_stats_summary.csv` (Excel-ready)
"""

import os
import numpy as np
import pandas as pd

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(ROOT_DIR, "data")
CSV_IN = os.path.join(DATA_DIR, "mcx_historical_data.csv")
CSV_OUT = os.path.join(DATA_DIR, "descriptive_stats_summary.csv")

LOT_MULTIPLIERS = {
    "GOLDTEN": 1,
    "GOLDM": 10,
    "CRUDEOILM": 10,
    "SILVERMIC": 1,
    "SILVERM": 5,
    "NATGASMINI": 250,
    "COPPER": 2500,
}


def analyze_mcx_descriptive_stats(csv_path: str = CSV_IN) -> pd.DataFrame:
    df = pd.read_csv(csv_path)
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values(["symbol", "date"]).reset_index(drop=True)

    summary_rows = []
    for sym, grp in df.groupby("symbol", sort=False):
        g = grp.sort_values("date").copy()
        g["ret_pct"] = g["close"].pct_change() * 100.0
        g["daily_range"] = g["high"] - g["low"]
        rets = g["ret_pct"].dropna()
        rng = g["daily_range"].dropna()
        cls = g["close"].dropna()

        q1, med_r, q3 = np.percentile(rets, [25, 50, 75])
        iqr = q3 - q1
        low_f, high_f = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        z = (rets - rets.mean()) / (rets.std(ddof=1) or 1.0)
        outlier_cnt = int(((rets < low_f) | (rets > high_f) | (z.abs() >= 2.5)).sum())

        mult = LOT_MULTIPLIERS.get(sym, 1)
        med_swing_rs = float(rng.median()) * mult
        p95_swing_rs = float(np.percentile(rng, 95)) * mult

        summary_rows.append({
            "Symbol": sym,
            "Days": len(g),
            "Mean_Close": round(float(cls.mean()), 2),
            "Median_Close": round(float(cls.median()), 2),
            "Min_Close": round(float(cls.min()), 2),
            "Max_Close": round(float(cls.max()), 2),
            "Price_Range": round(float(cls.max() - cls.min()), 2),
            "Mean_Ret_%": round(float(rets.mean()), 4),
            "Median_Ret_%": round(float(rets.median()), 4),
            "Std_Ret_%": round(float(rets.std(ddof=1)), 3),
            "IQR_Ret_%": round(float(iqr), 3),
            "Skewness": round(float(rets.skew()), 3),
            "Kurtosis": round(float(rets.kurt()), 3),
            "Median_Range_Pts": round(float(rng.median()), 2),
            "Median_1Lot_Swing_INR": round(med_swing_rs, 0),
            "P95_1Lot_Shock_INR": round(p95_swing_rs, 0),
            "Outlier_Days": outlier_cnt,
        })

    out = pd.DataFrame(summary_rows)
    out.to_csv(CSV_OUT, index=False)
    return out


if __name__ == "__main__":
    res = analyze_mcx_descriptive_stats()
    print("=" * 95)
    print(" MCX DataEdge — Step 1 Descriptive Statistics Report")
    print("=" * 95)
    cols = ["Symbol", "Days", "Median_Close", "Mean_Ret_%", "Std_Ret_%", "Median_1Lot_Swing_INR", "P95_1Lot_Shock_INR", "Outlier_Days"]
    print(res[cols].to_string(index=False))
    print(f"\nSaved full Excel-ready report to: {CSV_OUT}")
