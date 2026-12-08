# BTC Ledger — Strategy

## The bot in one paragraph

A slow EMA trend rider, one rule per asset (ETH, SOL, RAY, each quoted in
BTC): keep an EMA(12) and an EMA(16) of the 15-minute closes. Buy 34% of
total holdings when the fast EMA sits 0.2% above the slow EMA; sell the whole
position when it falls 0.2% below. If no trade has filled by step 48
(12 hours in), buy 20% of the asset whose fast/slow EMA ratio is highest —
the least-bad trend — and manage it with the same exit rule. No stop-loss,
no trailing stop, no scale-in.

## Why this shape

The score is `final BTC × (1 − worst drawdown)`, so a trade must earn its
0.3% fee twice over (in and out) and must not drag the equity curve through
a deep dip. The house momentum baseline trades on every 15-minute candle:
440 trades, 0.232 BTC of fees, final 0.788 BTC, worst drawdown 21.2%, score
0.621. Fees and whipsaw eat it alive. This bot trades a handful of times per
window and only when a multi-hour trend is actually in place, so fees stay
near 0.005 BTC and the worst drawdown near 2%.

The probe exists because of the eligibility bar: an entry with no filled
trade ranks below every entry that traded and takes no prize, even if its
score is 1.0. A window where no trend ever forms would leave a pure
trend-follower with zero trades. The probe guarantees at least one filled
trade. In a falling market it costs about 1% (tested on the practice window
with its returns inverted: score 0.987, 2 trades); in a rising market it
simply gets in early.

## What was tested, and what was rejected

Everything below was measured with an exact integer replica of the house
ledger (verified by reproducing the house momentum baseline's score, final
BTC, drawdown, trade count and fees to the pBTC) on the practice window,
1–4 Dec 2026, plus stress tests: the window with returns inverted
(downtrend), returns shuffled (no trend), and each half separately.

| variant | practice | inverted | shuffled avg | shuffled min |
|---|---|---|---|---|
| momentum baseline | 0.621 | — | — | — |
| EMA(12,16) thr 0.2%, 34%, probe 48 | **1.044** | 0.987 | 1.018 | 1.000 |
| same, no probe | 1.035 | 1.000 (0 trades!) | 1.015 | 1.000 |
| thr 0.1% / 0.15% | 1.001 / 1.017 | 0.911 / 0.907 | 1.001 / 1.008 | 0.982 / 0.991 |
| EMA(12,24) or (8,16) | 1.029 / 1.023 | 0.873 / 0.885 | 0.975 / 0.980 | 0.964 / 0.938 |
| + 2% stop-loss / + 3% trailing stop | 1.024 / 1.022 | 0.988 / 0.991 | 1.008 / 1.012 | 0.990 / 0.990 |
| scale-in on stronger trend | 1.044 (never fired) | 0.983 | 1.015 | 1.000 |

Rejected: tighter thresholds (whipsaw in choppy and falling markets),
longer/slower EMA pairs (enter too late), stop-losses and trailing stops
(they cut winners more than they save losers at this horizon), scale-ins
(the add condition never triggered after entry in practice).

## Practice-window result (local grade, `--driver process`)

- Score **1.044371243831 BTC** (final 1.063405405356 BTC × (1 − 0.017899))
- Worst drawdown 1.79%, 3 trades (ETH 1, SOL 1, RAY 1), 0 rejected, fees
  0.0055 BTC
- Two local executions reproduce byte for byte (deterministic)

The practice window rose 7–10% for all three assets, so 1.044 is a
favourable-regime number, not a promise. The final window (11–14 Dec) is
recorded after entries close and could fall instead; the stress tests above
are the honest guide to the downside: about 0.98 in a steady downtrend,
about 1.00 with no trend at all. The bot is built to lose little when it is
wrong and to ride the trend when it is right.

## Implementation notes

- `main.ts` is a single file, no imports, erasable TypeScript (Node 22).
- It mirrors the ledger exactly in integers (BigInt): BTC balance,
  quantities, total holdings E. An order decided on a line fills at the
  open of that asset's next candle, so the fill is applied when the next
  line arrives (same `t + 15 min`); a later line means the order never
  filled. A buy is only sent when its spend fits the balance less the spend
  of buys still waiting to fill, so a sent order is never rejected for funds.
- EMAs are plain doubles seeded with the first close; the same inputs give
  the same decisions on every run.
