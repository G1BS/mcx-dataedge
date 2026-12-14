"""
MCX DataEdge v6.1 — Rollover-Clean 4-Strategy Tournament (Python)
Matches index.html's upgraded Intelligent Engine 1-for-1:
  1. Range Thrust Continuation (Rollover-Clean)
  2. Clean OI Momentum (Zero Rollover Spikes)
  3. 20-Day Commodity Breakout (Rollover-Clean)
  4. Smart Trend Pullback (Rollover-Clean)
Requires profitability in BOTH Past Train (65%) AND Unseen Test (35%).
"""

import math, os
import numpy as np
import pandas as pd

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(ROOT_DIR, "data")
CSV_IN = os.path.join(DATA_DIR, "mcx_historical_data.csv")
CSV_OUT = os.path.join(DATA_DIR, "intelligent_shortlist_report.csv")

LOT_MULT = {"GOLDTEN": 1, "GOLDM": 10, "CRUDEOILM": 10, "SILVERMIC": 1, "SILVERM": 5, "NATGASMINI": 250, "COPPER": 2500}
TICKS = {"GOLDTEN": 1, "GOLDM": 1, "CRUDEOILM": 1, "SILVERMIC": 1, "SILVERM": 1, "NATGASMINI": 0.1, "COPPER": 0.05}


def mcx_cost(mult, entry, exit_p, brok=20.0):
    bv, sv = entry * mult, exit_p * mult
    turn = bv + sv
    b = brok * 2.0
    ctt = sv * 0.0001
    txn = turn * 0.000021
    sebi = turn * 0.000001
    stamp = bv * 0.00002
    gst = (b + txn + sebi) * 0.18
    return b + ctt + txn + sebi + stamp + gst


def run_tournament(csv_path=CSV_IN, capital=100000.0):
    df = pd.read_csv(csv_path)
    df["date"] = pd.to_datetime(df["date"])
    rows_out = []

    for sym, grp in df.groupby("symbol", sort=False):
        g = grp.sort_values("date").reset_index(drop=True)
        mult, tick = LOT_MULT.get(sym, 1), TICKS.get(sym, 1)
        c, h, l = g["close"].values, g["high"].values, g["low"].values
        oi = g["oi"].values if "oi" in g.columns else np.zeros(len(g))
        n = len(g)
        if n < 80: continue

        roll = np.zeros(n, dtype=bool)
        for i in range(1, n):
            if oi[i-1] > 0:
                chg = (oi[i] - oi[i-1]) / oi[i-1]
                if chg > 0.60 or chg < -0.45 or oi[i] < 2000:
                    roll[i] = True

        def daily_rng14(idx):
            s = max(1, idx - 13)
            return float(np.mean([max(h[i]-l[i], abs(h[i]-c[i-1]), abs(l[i]-c[i-1])) for i in range(s, idx+1)]))

        def vol_pct(idx):
            if idx < 26: return 50.0
            s0 = max(21, idx - 252)
            vh = [np.std(np.diff(np.log(c[j-20:j+1])), ddof=1) for j in range(s0, idx+1)]
            return float(np.mean(np.array(vh[:-1]) <= vh[-1]) * 100.0)

        def ret_z(idx, nd, lb):
            lb = min(lb, max(20, idx - nd - 1))
            past = [math.log(c[i]/c[i-nd])*100.0 for i in range(idx-lb, idx)]
            cur = math.log(c[idx]/c[idx-nd])*100.0
            sd = float(np.std(past, ddof=1))
            return ((cur - float(np.mean(past))) / sd) if sd > 1e-6 else 0.0

        def t_thrust(idx):
            if idx < 35 or vol_pct(idx) > 88 or roll[idx]: return None
            br = h[idx] - l[idx]; mr = daily_rng14(idx)
            if br < mr * 1.15 or br <= 0: return None
            pos = (c[idx] - l[idx]) / br
            dr15 = (c[idx] - c[idx-15]) / c[idx-15] * 100.0
            if pos >= 0.78 and dr15 >= 1.0: return "BUY"
            if pos <= 0.22 and dr15 <= -1.0: return "SELL"
            return None

        def t_clean_oi(idx):
            if idx < 25 or vol_pct(idx) > 90 or np.any(roll[idx-5:idx+1]) or oi[idx-5] < 2000: return None
            oi_c = (oi[idx] - oi[idx-5]) / oi[idx-5] * 100.0
            p_c = (c[idx] - c[idx-5]) / c[idx-5] * 100.0
            if not (3.0 <= oi_c <= 45.0): return None
            if 1.0 <= p_c <= 4.5: return "BUY"
            if -4.5 <= p_c <= -1.0: return "SELL"
            return None

        def t_20d(idx):
            if idx < 30 or vol_pct(idx) > 90 or roll[idx]: return None
            if c[idx] > np.max(h[idx-20:idx]): return "BUY"
            if c[idx] < np.min(l[idx-20:idx]): return "SELL"
            return None

        def t_pullback(idx):
            if idx < 45 or vol_pct(idx) > 90 or roll[idx]: return None
            r35 = math.log(c[idx]/c[idx-35])
            dsd = float(np.std(np.diff(np.log(c[idx-35:idx+1])), ddof=1))
            dt = r35 / (dsd * math.sqrt(35)) if dsd > 1e-6 else 0.0
            z2 = ret_z(idx, 2, 50)
            if dt >= 0.50 and z2 <= -0.65: return "BUY"
            if dt <= -0.50 and z2 >= 0.65: return "SELL"
            return None

        strats = [
            ("Range Thrust Continuation", t_thrust, 1.1, 2.0, 7),
            ("Clean OI Momentum (No Rollover)", t_clean_oi, 1.0, 1.9, 6),
            ("20-Day Commodity Breakout", t_20d, 1.2, 2.4, 10),
            ("Smart Trend Pullback", t_pullback, 1.0, 2.0, 7),
        ]

        start_i, end_i = 65, n - 2
        split_i = int(start_i + (end_i - start_i) * 0.65)
        best = None
        for sname, sfn, slm, rrt, mh in strats:
            t, eq, pk, mdd, trades = start_i, capital, capital, 0.0, []
            while t < end_i:
                d = sfn(t)
                if not d: t += 1; continue
                en = c[t]; slp = 2 * tick
                en_ex = en + slp if d == "BUY" else en - slp
                rp = max(tick*3, round(daily_rng14(t)*slm/tick)*tick)
                rw = round(rp*rrt/tick)*tick
                sl = en - rp if d == "BUY" else en + rp
                tg = en + rw if d == "BUY" else en - rw
                mk = min(mh, end_i - t)
                ei, ex = t + mk, c[t + mk]
                for k in range(1, mk+1):
                    if d == "BUY":
                        if l[t+k] <= sl: ex, ei = sl, t+k; break
                        if h[t+k] >= tg: ex, ei = tg, t+k; break
                    else:
                        if h[t+k] >= sl: ex, ei = sl, t+k; break
                        if l[t+k] <= tg: ex, ei = tg, t+k; break
                ex_ex = ex - slp if d == "BUY" else ex + slp
                pts = (ex_ex - en_ex) if d == "BUY" else (en_ex - ex_ex)
                pnl = pts * mult - mcx_cost(mult, en_ex, ex_ex)
                eq += pnl
                if eq > pk: pk = eq
                mdd = max(mdd, (pk - eq) / pk * 100.0)
                trades.append((pnl, t >= split_i))
                t = ei + 1

            is_p = [x[0] for x in trades if not x[1]]
            oos_p = [x[0] for x in trades if x[1]]
            all_p = [x[0] for x in trades]
            ev = oos_p if len(oos_p) >= 4 else all_p
            w = [x for x in ev if x > 0]; lo = [abs(x) for x in ev if x <= 0]
            wr = (len(w)/len(ev)*100.0) if ev else 0.0
            pf = (sum(w)/sum(lo)) if lo else (5.0 if w else 0.0)
            rr_r = ((sum(w)/len(w))/(sum(lo)/len(lo))) if (w and lo) else (rrt if w else 0.0)
            qual = (len(all_p) >= 6 and len(oos_p) >= 2 and wr >= 50.0 and max(rr_r, rrt*0.8) >= 1.4 and mdd <= 11.0 and pf >= 1.20 and sum(is_p) > 0 and sum(oos_p) > 0)
            live_now = sfn(n - 1) or "WAIT"
            cand = {
                "Symbol": sym, "Strategy": sname, "Total": len(all_p), "OOS": len(oos_p),
                "Win%": round(wr, 1), "PF": round(pf, 2), "MaxDD%": round(mdd, 2),
                "IS_Net": round(sum(is_p), 0), "OOS_Net": round(sum(oos_p), 0),
                "Qualified": qual, "LiveDec14": live_now if qual else "WAIT"
            }
            if best is None or (cand["Qualified"] and not best["Qualified"]) or (cand["Qualified"] == best["Qualified"] and cand["PF"] > best["PF"]):
                best = cand
        if best:
            rows_out.append(best)

    out_df = pd.DataFrame(rows_out)
    out_df.to_csv(CSV_OUT, index=False)
    return out_df


if __name__ == "__main__":
    print(run_tournament().to_string(index=False))
