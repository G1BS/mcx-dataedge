"""
MCX DataEdge — Official MCX India Bhavcopy Extractor & Local Server
===================================================================
100% REAL Indian MCX Exchange Data ONLY (Zero US price conversions!).

How it works when you double-click `RUN_MCX_DASHBOARD.bat`:
  1. Reads any official MCX Bhavcopy `.csv` / `.xls` / `.xlsx` files already
     cached or dropped into `./data/mcx_bhavcopies/` (supports BOTH `Date Wise`
     and `Commodity Wise` downloads from https://www.mcxindia.com/market-data/bhavcopy).
  2. Automatically attempts to download missing weekday official MCX Bhavcopies
     directly from `mcxindia.com/backpage.aspx/GetDateWiseBhavCopy` using a
     browser-like session with polite 0.6s pacing and incremental local caching.
  3. Builds 100% real Indian MCX OHLCV + Open Interest + Expiry Date files in
     `./data/` and opens your dashboard at http://127.0.0.1:8765/index.html.
"""

import glob
import http.server
import json
import os
import socketserver
import threading
import time
import webbrowser
from datetime import date, datetime, timedelta
import pandas as pd
import requests

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(ROOT_DIR, "data")
BHAV_DIR = os.path.join(DATA_DIR, "mcx_bhavcopies")
JSON_PATH = os.path.join(DATA_DIR, "mcx_historical_data.json")
CSV_PATH = os.path.join(DATA_DIR, "mcx_historical_data.csv")
JS_PATH = os.path.join(DATA_DIR, "data_bundle.js")

PORT = 8765
LOCK = threading.Lock()
CURRENT_BUNDLE = None

# Core Indian MCX Contracts (Beginner Micro/Mini + Major Liquid Futures)
CONTRACT_SPECS = [
    {
        "symbol": "GOLDTEN",
        "name": "Gold Ten (10g Micro)",
        "category": "Bullion",
        "lotSizeDesc": "10 g",
        "multiplier": 1,
        "tick": 1,
        "marginPct": 0.09,
        "exitDaysBefore": 7,
        "beginnerFriendly": True,
        "smallerAlt": None,
    },
    {
        "symbol": "GOLDM",
        "name": "Gold Mini (100g)",
        "category": "Bullion",
        "lotSizeDesc": "100 g",
        "multiplier": 10,
        "tick": 1,
        "marginPct": 0.09,
        "exitDaysBefore": 7,
        "beginnerFriendly": True,
        "smallerAlt": "GOLDTEN",
    },
    {
        "symbol": "CRUDEOILM",
        "name": "Crude Oil Mini (10 bbl)",
        "category": "Energy",
        "lotSizeDesc": "10 bbl",
        "multiplier": 10,
        "tick": 1,
        "marginPct": 0.14,
        "exitDaysBefore": 3,
        "beginnerFriendly": True,
        "smallerAlt": None,
    },
    {
        "symbol": "SILVERMIC",
        "name": "Silver Micro (1 kg)",
        "category": "Bullion",
        "lotSizeDesc": "1 kg",
        "multiplier": 1,
        "tick": 1,
        "marginPct": 0.11,
        "exitDaysBefore": 7,
        "beginnerFriendly": True,
        "smallerAlt": None,
    },
    {
        "symbol": "SILVERM",
        "name": "Silver Mini (5 kg)",
        "category": "Bullion",
        "lotSizeDesc": "5 kg",
        "multiplier": 5,
        "tick": 1,
        "marginPct": 0.11,
        "exitDaysBefore": 7,
        "beginnerFriendly": False,
        "smallerAlt": "SILVERMIC",
    },
    {
        "symbol": "NATGASMINI",
        "name": "Natural Gas Mini (250 mmBtu)",
        "category": "Energy",
        "lotSizeDesc": "250 mmBtu",
        "multiplier": 250,
        "tick": 0.1,
        "marginPct": 0.18,
        "exitDaysBefore": 3,
        "beginnerFriendly": False,
        "smallerAlt": None,
    },
    {
        "symbol": "COPPER",
        "name": "Copper (2,500 kg)",
        "category": "Base Metals",
        "lotSizeDesc": "2,500 kg",
        "multiplier": 2500,
        "tick": 0.05,
        "marginPct": 0.11,
        "exitDaysBefore": 7,
        "beginnerFriendly": False,
        "smallerAlt": None,
    },
]

SPEC_BY_SYM = {c["symbol"]: c for c in CONTRACT_SPECS}
TARGET_SYMBOLS = set(SPEC_BY_SYM.keys())


def _format_broker_ticker(symbol: str, expiry_str: str) -> tuple[str, str, str]:
    """Convert MCX Expiry Date (e.g. '31DEC2026' or '2026-12-31') -> exact Kite search ticker + safe exit date."""
    spec = SPEC_BY_SYM.get(symbol, {"exitDaysBefore": 7})
    exit_days = spec["exitDaysBefore"]
    dt = pd.to_datetime(expiry_str, errors="coerce")
    if pd.isna(dt):
        return f"{symbol} FUT", "Check Broker", "7d before expiry"
    d = dt.date()
    today = date.today()
    mon = d.strftime("%b").upper()
    if d.year == today.year:
        ticker = f"{symbol} {mon} FUT"
    else:
        ticker = f"{symbol} {d.strftime('%y')}{mon} FUT"
    safe_exit = (d - timedelta(days=exit_days)).isoformat()
    return ticker, d.isoformat(), safe_exit


def normalize_mcx_bhavcopy_df(df: pd.DataFrame) -> pd.DataFrame:
    """
    Normalizes official MCX India Bhavcopy tables (BOTH Date Wise & Commodity Wise
    exports from mcxindia.com/market-data/bhavcopy AND GetDateWiseBhavCopy JSON).
    """
    if df is None or df.empty:
        return pd.DataFrame()

    col_map = {}
    for col in df.columns:
        low = str(col).strip().lower().replace(" ", "").replace("_", "").replace(".", "")
        if low in ("date", "tradedate", "timestamp"):
            col_map[col] = "date"
        elif "instrument" in low:
            col_map[col] = "instrument"
        elif low in ("commodity", "symbol", "commoditysymbol"):
            col_map[col] = "symbol"
        elif "expiry" in low:
            col_map[col] = "expiry"
        elif "optiontype" in low:
            col_map[col] = "option_type"
        elif low in ("open", "openprice"):
            col_map[col] = "open"
        elif low in ("high", "highprice"):
            col_map[col] = "high"
        elif low in ("low", "lowprice"):
            col_map[col] = "low"
        elif low in ("close", "closeprice", "ltp"):
            col_map[col] = "close"
        elif low in ("vol(lots)", "vollots", "volume(lots)", "volumelots", "volume"):
            if "volume" not in col_map.values():
                col_map[col] = "volume"
        elif low in ("oi(lots)", "oilots", "openinterest(lots)", "openinterest", "oi"):
            if "oi" not in col_map.values():
                col_map[col] = "oi"

    out = df.rename(columns=col_map).copy()
    if not {"date", "symbol", "close"}.issubset(set(out.columns)):
        return pd.DataFrame()

    # Keep ONLY Commodity Futures (FUTCOM) — exclude CE/PE options
    if "instrument" in out.columns:
        out = out[out["instrument"].astype(str).str.upper().str.contains("FUT", na=False)]
    if "option_type" in out.columns:
        opt = out["option_type"].astype(str).str.strip().str.upper()
        out = out[~opt.isin(["CE", "PE", "CA", "PA"])]

    out["symbol"] = out["symbol"].astype(str).str.strip().str.upper()
    out = out[out["symbol"].isin(TARGET_SYMBOLS)]
    if out.empty:
        return pd.DataFrame()

    out["date"] = pd.to_datetime(out["date"], errors="coerce").dt.strftime("%Y-%m-%d")
    if "expiry" not in out.columns:
        out["expiry"] = ""
    out["expiry"] = out["expiry"].astype(str).str.strip()

    for nc in ("open", "high", "low", "close", "volume", "oi"):
        if nc not in out.columns:
            out[nc] = out["close"] if nc in ("open", "high", "low") else 0
        out[nc] = pd.to_numeric(out[nc].astype(str).str.replace(",", "").str.replace("-", ""), errors="coerce")

    out = out.dropna(subset=["date", "close"])
    out = out[out["close"] > 0]
    for nc in ("open", "high", "low"):
        out[nc] = out[nc].fillna(out["close"])
    out["volume"] = out["volume"].fillna(0).astype(int)
    out["oi"] = out["oi"].fillna(0).astype(int)

    # For each (date, symbol), pick the MOST LIQUID Futures contract (highest Vol Lots, then OI Lots)
    out = out.sort_values(["date", "symbol", "volume", "oi"], ascending=[True, True, False, False])
    out = out.drop_duplicates(subset=["date", "symbol"], keep="first")
    return out[["date", "symbol", "expiry", "open", "high", "low", "close", "volume", "oi"]]


def _create_mcx_session() -> requests.Session:
    """Create a polite browser-like session and warm up cookies on mcxindia.com."""
    sess = requests.Session()
    sess.headers.update({
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/javascript, */*; q=0.01",
        "Accept-Language": "en-IN,en;q=0.9",
        "Origin": "https://www.mcxindia.com",
        "Referer": "https://www.mcxindia.com/market-data/bhavcopy",
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json; charset=utf-8",
    })
    try:
        sess.get("https://www.mcxindia.com/market-data/bhavcopy", timeout=15)
    except Exception:
        pass
    return sess


def fetch_missing_days_from_mcx(lookback_days: int = 180) -> int:
    """
    Politely downloads official MCX Bhavcopies via GetDateWiseBhavCopy and caches
    each day to ./data/mcx_bhavcopies/mcx_YYYY-MM-DD.csv so we never re-fetch old days.
    Stops gracefully if MCX WAF blocks automated requests so local CSVs still load cleanly.
    """
    os.makedirs(BHAV_DIR, exist_ok=True)
    sess = _create_mcx_session()
    endpoint = "https://www.mcxindia.com/backpage.aspx/GetDateWiseBhavCopy"

    today = date.today()
    weekdays = []
    cur = today
    while len(weekdays) < lookback_days:
        if cur.weekday() < 5:
            weekdays.append(cur)
        cur -= timedelta(days=1)

    fetched_count = 0
    consecutive_blocks = 0

    print(f"[MCX Official Bhavcopy] Checking last {len(weekdays)} weekdays (cached days are skipped)...")
    for d in weekdays:
        d_iso = d.isoformat()
        cache_file = os.path.join(BHAV_DIR, f"mcx_{d_iso}.csv")
        if os.path.exists(cache_file):
            continue

        payload = {"Date": d.strftime("%Y%m%d"), "InstrumentName": "FUTCOM"}
        try:
            resp = sess.post(endpoint, json=payload, timeout=12)
            if resp.status_code in (403, 429, 503):
                consecutive_blocks += 1
                if consecutive_blocks >= 3:
                    print("  [MCX Firewall Notice] mcxindia.com is bot-gating automated Python requests on this network.")
                    break
                time.sleep(1.2)
                continue

            if resp.status_code != 200:
                consecutive_blocks += 1
                if consecutive_blocks >= 5:
                    break
                continue

            data_json = resp.json()
            rows = (data_json.get("d") or {}).get("Data") if isinstance(data_json.get("d"), dict) else data_json.get("d")
            if isinstance(rows, list) and len(rows) > 0:
                df_raw = pd.DataFrame(rows)
                norm = normalize_mcx_bhavcopy_df(df_raw)
                if not norm.empty:
                    norm.to_csv(cache_file, index=False)
                    fetched_count += 1
                    consecutive_blocks = 0
                    if fetched_count <= 5 or fetched_count % 15 == 0:
                        print(f"  Saved official MCX Bhavcopy: {d_iso} ({len(norm)} tracked futures)")
            time.sleep(0.6)  # Polite pacing to respect MCX servers
        except Exception:
            consecutive_blocks += 1
            if consecutive_blocks >= 4:
                break
            time.sleep(0.8)

    return fetched_count


def load_all_mcx_bhavcopies() -> pd.DataFrame:
    """Loads ALL official MCX Bhavcopy CSV/XLS/XLSX files from ./data/mcx_bhavcopies/."""
    os.makedirs(BHAV_DIR, exist_ok=True)
    files = []
    for pat in ("*.csv", "*.xls", "*.xlsx"):
        files.extend(glob.glob(os.path.join(BHAV_DIR, pat)))

    frames = []
    for fp in sorted(files):
        try:
            df = pd.read_csv(fp) if fp.lower().endswith(".csv") else pd.read_excel(fp)
            # Already normalized cache file?
            if {"date", "symbol", "expiry", "open", "high", "low", "close", "volume", "oi"}.issubset(set(df.columns)):
                frames.append(df[["date", "symbol", "expiry", "open", "high", "low", "close", "volume", "oi"]])
            else:
                norm = normalize_mcx_bhavcopy_df(df)
                if not norm.empty:
                    frames.append(norm)
        except Exception as exc:
            print(f"  Skipped {os.path.basename(fp)}: {exc}")

    if not frames:
        return pd.DataFrame()

    combined = pd.concat(frames, ignore_index=True)
    combined["date"] = pd.to_datetime(combined["date"], errors="coerce").dt.strftime("%Y-%m-%d")
    combined = combined.dropna(subset=["date", "close"])
    combined = combined.sort_values(["symbol", "date", "volume", "oi"], ascending=[True, True, False, False])
    combined = combined.drop_duplicates(subset=["symbol", "date"], keep="first")
    return combined.sort_values(["symbol", "date"]).reset_index(drop=True)


def build_bundle_from_mcx_df(mcx_df: pd.DataFrame) -> dict:
    """Converts clean official MCX Bhavcopy rows into dashboard JSON + CSV + JS bundle."""
    series_map = {}
    active_contracts = []
    csv_rows = []

    for spec in CONTRACT_SPECS:
        sym = spec["symbol"]
        sub = mcx_df[mcx_df["symbol"] == sym].sort_values("date").copy()
        if sub.empty:
            continue

        # 20-day causal rolling average MCX close as clean visual reference line
        ref_20 = sub["close"].shift(1).rolling(20, min_periods=1).mean().bfill()

        last_exp_raw = str(sub["expiry"].iloc[-1])
        broker_ticker, exp_iso, safe_exit = _format_broker_ticker(sym, last_exp_raw)

        c_out = dict(spec)
        c_out["brokerTicker"] = broker_ticker
        c_out["expiryDate"] = exp_iso
        c_out["lastSafeExit"] = safe_exit
        active_contracts.append(c_out)

        bars = []
        for idx, row in sub.iterrows():
            dt = str(row["date"])
            c_p = float(row["close"])
            r20 = round(float(ref_20.loc[idx]), 2)
            dev = round(((c_p - r20) / r20) * 100.0, 4) if r20 > 0 else 0.0
            bar = {
                "date": dt,
                "month": int(dt.split("-")[1]) - 1,
                "open": float(row["open"]),
                "high": float(row["high"]),
                "low": float(row["low"]),
                "close": c_p,
                "volume": int(row["volume"]),
                "oi": int(row["oi"]),
                "expiry": str(row["expiry"]),
                "parity": r20,
                "basisPct": dev,
            }
            bars.append(bar)
            csv_rows.append({
                "date": dt, "symbol": sym, "broker_ticker": broker_ticker,
                "expiry": bar["expiry"], "open": bar["open"], "high": bar["high"],
                "low": bar["low"], "close": bar["close"], "volume": bar["volume"],
                "oi": bar["oi"], "ref_20d_inr": r20,
            })
        series_map[sym] = bars

    out_df = pd.DataFrame(csv_rows)
    out_df.to_csv(CSV_PATH, index=False)
    saved_files = ["./data/mcx_bhavcopies/ (Raw Official MCX Files)", "./data/mcx_historical_data.csv", "./data/data_bundle.js"]
    try:
        out_df.to_parquet(os.path.join(DATA_DIR, "mcx_historical_data.parquet"), index=False)
        saved_files.insert(2, "./data/mcx_historical_data.parquet")
    except Exception:
        pass

    bundle = {
        "meta": {
            "isRealData": True,
            "lastUpdated": datetime.now().strftime("%Y-%m-%d %H:%M:%S IST"),
            "source": "100% REAL OFFICIAL MCX INDIA BHAVCOPY (mcxindia.com — Exact Kite Close, Volume & Open Interest)",
            "startDate": str(out_df["date"].min()),
            "endDate": str(out_df["date"].max()),
            "tradingDays": int(out_df["date"].nunique()),
            "totalRows": int(len(out_df)),
            "files": saved_files,
        },
        "contracts": active_contracts,
        "series": series_map,
    }

    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(bundle, f, separators=(",", ":"))
    with open(JS_PATH, "w", encoding="utf-8") as f:
        f.write("window.MCX_STORED_DATA = ")
        json.dump(bundle, f, separators=(",", ":"))
        f.write(";\n")
    return bundle


def sync_mcx_data(try_online: bool = True) -> dict:
    global CURRENT_BUNDLE
    if try_online:
        fetch_missing_days_from_mcx(lookback_days=180)
    df = load_all_mcx_bhavcopies()
    if not df.empty:
        bundle = build_bundle_from_mcx_df(df)
        with LOCK:
            CURRENT_BUNDLE = bundle
        print(f"\n[READY] Loaded 100% REAL OFFICIAL MCX BHAVCOPY DATA: {bundle['meta']['startDate']} -> {bundle['meta']['endDate']} ({bundle['meta']['totalRows']:,} rows)")
        return bundle

    # Fallback: keep existing preview bundle on disk and show clear 10-second manual CSV instruction
    print("\n[INFO] No official MCX Bhavcopy files downloaded yet (mcxindia.com may be bot-gating Python).")
    print("SUPER-FAST 30-SECOND FIX (100% REAL MCX DATA FROM YOUR BROWSER):")
    print("  1. On https://www.mcxindia.com/market-data/bhavcopy click 'Commodity Wise' tab.")
    print("  2. Pick GOLDTEN (or GOLDM / CRUDEOILM / SILVERMIC), pick 1-Year From/To dates, click 'Show', then click the green 'CSV' button.")
    print(f"  3. Drop those CSV files into: {BHAV_DIR}")
    print("     (OR simply click 'Upload Official MCX CSV' right inside the dashboard!)")
    if os.path.exists(JSON_PATH):
        with open(JSON_PATH, "r", encoding="utf-8") as f:
            with LOCK:
                CURRENT_BUNDLE = json.load(f)
    return CURRENT_BUNDLE


class MCXHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def log_message(self, format, *args):
        pass

    def _send_json(self, obj, code=200):
        raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/api/data":
            with LOCK:
                self._send_json(CURRENT_BUNDLE or {"error": "No data"})
            return
        if self.path == "/api/rescan":
            bundle = sync_mcx_data(try_online=True)
            self._send_json(bundle or {"error": "No data"})
            return
        super().do_GET()


def main():
    print("=" * 66)
    print("  MCX DataEdge — Official MCX Bhavcopy Trading Terminal (India)")
    print("  100% Indian MCX Exchange Data | Rs 1,00,000 Paper Trading Mode")
    print("=" * 66)
    sync_mcx_data(try_online=True)

    url = f"http://127.0.0.1:{PORT}/index.html"
    print(f"\nOpening Dashboard: {url}")
    print("Keep this window open while using the terminal. Press Ctrl+C to stop.\n")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), MCXHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer stopped.")


if __name__ == "__main__":
    main()
