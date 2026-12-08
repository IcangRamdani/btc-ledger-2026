# btc-ledger-2026

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/IcangRamdani/btc-ledger-2026/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/IcangRamdani/btc-ledger-2026/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A slow EMA trend rider for the make.fun BTC Ledger bounty: it trades ETH,
SOL and RAY against BTC on 15-minute candles, starting from 1 BTC of paper
money, and is scored on final BTC times (1 − worst drawdown).

## The rule

Per asset: EMA(12) vs EMA(16) of the closes. Buy 34% of total holdings
when the fast EMA sits 0.2% above the slow EMA; sell everything when it
falls 0.2% below. If no trade has filled by step 48 (12 hours in), buy 20%
of the asset with the strongest fast/slow ratio — a probe that keeps the
entry prize-eligible even in a window where no trend ever forms. See
[STRATEGY.md](STRATEGY.md) for the reasoning, the variants that were tested
and rejected, and the stress tests.

## Practice-window result

Local grade on the practice window (1–4 Dec 2026), `--driver process`:

- **Score 1.044371243831 BTC** (final 1.063405405356 BTC, worst drawdown 1.79%)
- 3 trades (ETH 1, SOL 1, RAY 1), 0 rejected, fees 0.0055 BTC
- House momentum baseline on the same window: 0.621

Stress tests (same strategy): 0.987 on the window with returns inverted,
~1.00–1.02 on shuffled returns. The final window is recorded after entries
close, so these are guides, not promises.

## Run it

Requires Node 22. The bot reads candle lines on stdin and writes one
decision per line on stdout, per the `agent-fun/btc-ledger/v1` protocol:

```sh
node main.ts
```

It is a single file with no imports and no network access. The entry point
is `main.ts` at the repository root.
