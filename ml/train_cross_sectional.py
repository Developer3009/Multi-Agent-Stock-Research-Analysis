#!/usr/bin/env python3
"""
Offline Cross-Sectional Quantile LightGBM Trainer for Lucid Trade AI.

Trains multi-stock quantile gradient-boosted trees (alpha=0.10, 0.50, 0.90)
predicting volatility-normalized 7D & 30D forward excess returns relative to
benchmark indices (^NSEI for NSE/BSE, ^GSPC for US) using purged walk-forward
validation (gap >= horizon_days) to eliminate overlapping-window lookahead leakage.

Usage:
    pip install -r ml/requirements.txt
    python ml/train_cross_sectional.py --horizon 30 --out ml/artifacts/latest_predictions.json
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Tuple

import lightgbm as lgb
import numpy as np
import pandas as pd
import yfinance as yf
from scipy.stats import spearmanr

UNIVERSE = {
    "US": ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "COST", "AVGO"],
    "IN": [
        "RELIANCE.NS",
        "TCS.NS",
        "HDFCBANK.NS",
        "INFY.NS",
        "ICICIBANK.NS",
        "SBIN.NS",
    ],
}

FEATURE_COLS = [
    "ret_5d",
    "ret_20d",
    "ret_60d",
    "excess_20d",
    "dist_sma20",
    "dist_sma50",
    "rsi14",
    "vol_20d",
    "vol_surge",
]


def compute_rsi(close: pd.Series, period: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / period, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / period, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    return 100 - (100 / (1 + rs))


def build_ticker_features(
    df: pd.DataFrame, bench_close: pd.Series, symbol: str, horizon_days: int
) -> pd.DataFrame:
    out = pd.DataFrame(index=df.index)
    close = df["Close"].astype(float)
    volume = df["Volume"].astype(float).replace(0, np.nan)

    bench = bench_close.reindex(df.index).ffill()
    bench_ret20 = np.log(bench / bench.shift(20))

    log_ret = np.log(close / close.shift(1))
    out["symbol"] = symbol
    out["close"] = close
    out["ret_5d"] = np.log(close / close.shift(5))
    out["ret_20d"] = np.log(close / close.shift(20))
    out["ret_60d"] = np.log(close / close.shift(60))
    out["excess_20d"] = out["ret_20d"] - bench_ret20
    out["dist_sma20"] = close / close.rolling(20).mean() - 1.0
    out["dist_sma50"] = close / close.rolling(50).mean() - 1.0
    out["rsi14"] = (compute_rsi(close, 14) - 50.0) / 50.0
    out["vol_20d"] = log_ret.rolling(20).std().clip(lower=0.004)
    out["vol_surge"] = np.log(volume / volume.rolling(20).mean()).clip(-2.0, 2.0)

    fwd_stock = np.log(close.shift(-horizon_days) / close)
    fwd_bench = np.log(bench.shift(-horizon_days) / bench)
    horizon_sigma = out["vol_20d"] * np.sqrt(horizon_days)
    out["target_norm_excess"] = ((fwd_stock - fwd_bench) / horizon_sigma).clip(-4.0, 4.0)
    out["horizon_sigma"] = horizon_sigma
    return out


def purged_walk_forward_eval(
    panel: pd.DataFrame, horizon_days: int
) -> Tuple[float, float, float]:
    dates = np.sort(panel.index.unique())
    split_points = [int(len(dates) * r) for r in (0.6, 0.72, 0.84)]
    ics: List[float] = []
    hits: List[float] = []
    coverages: List[float] = []

    labeled = panel.dropna(subset=FEATURE_COLS + ["target_norm_excess"])
    for cut in split_points:
        cutoff_date = dates[cut]
        embargo_idx = min(len(dates) - 1, cut + horizon_days)
        test_start = dates[embargo_idx]

        train_df = labeled[labeled.index <= cutoff_date]
        test_df = labeled[labeled.index >= test_start]
        if len(train_df) < 300 or len(test_df) < 50:
            continue

        models: Dict[float, lgb.LGBMRegressor] = {}
        for alpha in (0.10, 0.50, 0.90):
            m = lgb.LGBMRegressor(
                objective="quantile",
                alpha=alpha,
                n_estimators=180,
                learning_rate=0.04,
                num_leaves=23,
                min_child_samples=40,
                subsample=0.8,
                colsample_bytree=0.8,
                random_state=42,
                verbose=-1,
            )
            m.fit(train_df[FEATURE_COLS], train_df["target_norm_excess"])
            models[alpha] = m

        q10 = models[0.10].predict(test_df[FEATURE_COLS])
        q50 = models[0.50].predict(test_df[FEATURE_COLS])
        q90 = models[0.90].predict(test_df[FEATURE_COLS])
        y_true = test_df["target_norm_excess"].to_numpy()

        ic = spearmanr(q50, y_true).statistic
        if np.isfinite(ic):
            ics.append(float(ic))
        hits.append(float(np.mean(np.sign(q50) == np.sign(y_true))))
        coverages.append(float(np.mean((y_true >= q10) & (y_true <= q90))))

    return (
        float(np.mean(ics)) if ics else 0.0,
        float(np.mean(hits) * 100) if hits else 50.0,
        float(np.mean(coverages) * 100) if coverages else 80.0,
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--horizon", type=int, default=30)
    parser.add_argument("--period", type=str, default="5y")
    parser.add_argument(
        "--out", type=str, default="ml/artifacts/latest_predictions.json"
    )
    args = parser.parse_args()

    bench_us = yf.download("^GSPC", period=args.period, auto_adjust=True, progress=False)["Close"].squeeze()
    bench_in = yf.download("^NSEI", period=args.period, auto_adjust=True, progress=False)["Close"].squeeze()

    frames: List[pd.DataFrame] = []
    for market, symbols in UNIVERSE.items():
        bench = bench_in if market == "IN" else bench_us
        for sym in symbols:
            hist = yf.download(sym, period=args.period, auto_adjust=True, progress=False)
            if hist is None or len(hist) < 120:
                continue
            frames.append(build_ticker_features(hist, bench, sym, args.horizon))

    panel = pd.concat(frames).sort_index()
    mean_ic, hit_rate_pct, coverage_pct = purged_walk_forward_eval(panel, args.horizon)

    labeled = panel.dropna(subset=FEATURE_COLS + ["target_norm_excess"])
    final_models: Dict[float, lgb.LGBMRegressor] = {}
    for alpha in (0.10, 0.50, 0.90):
        m = lgb.LGBMRegressor(
            objective="quantile",
            alpha=alpha,
            n_estimators=220,
            learning_rate=0.04,
            num_leaves=23,
            min_child_samples=40,
            subsample=0.8,
            colsample_bytree=0.8,
            random_state=42,
            verbose=-1,
        )
        m.fit(labeled[FEATURE_COLS], labeled["target_norm_excess"])
        final_models[alpha] = m

    latest_rows = (
        panel.dropna(subset=FEATURE_COLS)
        .groupby("symbol")
        .tail(1)
        .copy()
    )

    predictions = {}
    for _, row in latest_rows.iterrows():
        x_row = pd.DataFrame([row[FEATURE_COLS].to_dict()])
        sigma = float(row["horizon_sigma"])
        price = float(row["close"])
        q10 = float(final_models[0.10].predict(x_row)[0]) * sigma
        q50 = float(final_models[0.50].predict(x_row)[0]) * sigma
        q90 = float(final_models[0.90].predict(x_row)[0]) * sigma
        predictions[row["symbol"]] = {
            "horizonDays": args.horizon,
            "currentPrice": round(price, 2),
            "bearPrice": round(price * np.exp(min(q10, q50)), 2),
            "basePrice": round(price * np.exp(q50), 2),
            "bullPrice": round(price * np.exp(max(q90, q50)), 2),
            "rankIc": round(mean_ic, 4),
            "hitRatePct": round(hit_rate_pct, 2),
            "intervalCoveragePct": round(coverage_pct, 2),
        }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "model": "Cross-Sectional LightGBM Quantile (Excess Return vs ^NSEI/^GSPC)",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "horizonDays": args.horizon,
        "trainedRows": int(len(labeled)),
        "validation": {
            "purgedEmbargoDays": args.horizon,
            "meanRankIC": round(mean_ic, 4),
            "directionalHitRatePct": round(hit_rate_pct, 2),
            "intervalCoverage80Pct": round(coverage_pct, 2),
        },
        "predictions": predictions,
    }
    out_path.write_text(json.dumps(payload, indent=2))
    print(f"Saved {len(predictions)} predictions to {out_path} (IC={mean_ic:.4f}, Hit={hit_rate_pct:.1f}%, Cov={coverage_pct:.1f}%)")


if __name__ == "__main__":
    main()
