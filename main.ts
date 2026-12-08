// BTC Ledger bot: slow EMA trend rider with a probe trade.
//
// One rule per asset (ETH, SOL, RAY, each quoted in BTC): follow the trend of the
// 15-minute closes with an EMA(12) against an EMA(16). Buy 34% of total holdings
// when the fast EMA sits 0.2% above the slow EMA; sell everything when it falls
// 0.2% below. That is the whole trend rule: no stop-loss, no trailing stop, no
// scale-in — on the practice window (1–4 Dec 2026) every one of those additions
// either never fired or made the score worse, while the bare crossover already
// beat the house momentum baseline by a wide margin.
//
// Why this shape: the score is final BTC times (1 − worst drawdown), so a trade
// has to earn its 0.3% fee twice over (in and out) and must not drag the equity
// curve through a deep dip. The house momentum bot trades every 15-minute
// candle and pays 0.23 BTC in fees for the privilege. This bot trades a handful
// of times per window, only when a multi-hour trend is actually in place, so
// fees stay near 0.003 BTC and the worst drawdown near 2%.
//
// The probe: a trend can fail to appear at all, and an entry with no filled
// trade ranks below every entry that traded and takes no prize. So if no trade
// has filled by step 48 (12 hours in), the bot buys 20% of the asset whose
// fast/slow EMA ratio is highest — the least-bad trend — and then manages it
// with the same exit rule. In a falling market that probe costs about 1% and
// keeps the entry prize-eligible; in a rising market it simply gets in early.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC per whole unit. Each 15-minute
//     step sends one line per asset in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Any other answer counts as a hold.
//   - Read lines until end of input, then exit.
//
// State tracking: the bot mirrors the ledger exactly in integers (BigInt), so
// it always knows its BTC balance, its quantities, and its total holdings E.
// An order decided on an asset's line fills at the open of that asset's next
// candle, so when the next line arrives (t exactly one step later) the fill is
// applied at this candle's open; a later line means the order never filled.
// A buy is only sent when its spend fits the balance less the spend of buys
// still waiting to fill, so a sent order is never rejected for funds. Prices
// are compared as integers; the EMAs are plain doubles, seeded with the first
// close — deterministic, so two runs decide identically.

const STEP_MS = 15 * 60_000;
const FAST_LEN = 12;
const SLOW_LEN = 16;
const THR = 0.002; // fast EMA must clear slow EMA by 0.2% to enter / exit
const BUY_PCT = 34; // percent of total holdings per trend entry
const PROBE_STEP = 48; // 1-based step at which the probe may fire
const PROBE_PCT = 20; // percent of total holdings for the probe
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const SCALE = 1_000_000_000_000n; // pBTC per BTC, and 10^-12 units per asset unit
const HOLD = { action: 'hold' } as const;

const AF = 2 / (FAST_LEN + 1);
const AS = 2 / (SLOW_LEN + 1);

/** One asset's view: EMAs, whether it is held, and the order waiting to fill. */
interface AssetView {
  ef: number | null;
  es: number | null;
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number; spend: bigint; amount: bigint } | null;
}

const views = new Map<string, AssetView>();
function view(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { ef: null, es: null, held: false, pending: null }));
  return v;
}

// Ledger mirror: exact integer balances, as the replay computes them.
let balance = SCALE; // 1 BTC in pBTC
const qty = new Map<string, bigint>(); // asset -> quantity in 10^-12 units
const lastClose = new Map<string, bigint>();
let pendingSpend = 0n; // spend of buys waiting to fill
let tradesFilled = 0;
let stepCount = 0;
let lastT: number | null = null;

/** value(q, p) = floor(q * p / 10^12), the ledger's position valuation. */
function value(q: bigint, p: bigint): bigint {
  return (q * p) / SCALE;
}

/** Total holdings E: BTC balance plus every position at its latest close. */
function totalHoldings(): bigint {
  let e = balance;
  for (const [asset, q] of qty) {
    if (q !== 0n) e += value(q, lastClose.get(asset) as bigint);
  }
  return e;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const tN = t as number;
  const openB = BigInt(open);
  const closeB = BigInt(close);
  const closeN = Number(close);
  const v = view(asset);

  // The order decided on this asset's previous line filled at this candle's
  // open only when this is the very next step; a later line means it never
  // filled (no candle at the next step) and nothing changed.
  if (v.pending !== null) {
    if (tN === v.pending.t + STEP_MS) {
      if (v.pending.side === 'buy') {
        const q = ((v.pending.spend * FEE_NUM) / FEE_DEN) * SCALE / openB;
        if (q !== 0n && v.pending.spend <= balance) {
          balance -= v.pending.spend;
          qty.set(asset, (qty.get(asset) ?? 0n) + q);
          v.held = true;
          tradesFilled += 1;
        }
        pendingSpend -= v.pending.spend;
      } else {
        const held = qty.get(asset) ?? 0n;
        const q = v.pending.amount < held ? v.pending.amount : held;
        if (q !== 0n) {
          balance += (value(q, openB) * FEE_NUM) / FEE_DEN;
          qty.set(asset, held - q);
          tradesFilled += 1;
        }
        v.held = false;
      }
    } else if (v.pending.side === 'buy') {
      // No candle at the next step: the order never filled, so its spend
      // is free again instead of blocking later buys.
      pendingSpend -= v.pending.spend;
    }
    v.pending = null;
  }

  // Step counter: one step per distinct close time, lines arrive in order.
  if (lastT === null || tN > lastT) {
    stepCount += 1;
    lastT = tN;
  }

  // EMA update on this candle's close; the latest close is this line's.
  v.ef = v.ef === null ? closeN : AF * closeN + (1 - AF) * v.ef;
  v.es = v.es === null ? closeN : AS * closeN + (1 - AS) * v.es;
  lastClose.set(asset, closeB);

  const e = totalHoldings();
  if (!v.held) {
    if ((v.ef as number) > (v.es as number) * (1 + THR)) {
      const spend = (e * BigInt(BUY_PCT)) / 100n;
      if (spend > 0n && spend <= balance - pendingSpend) {
        v.pending = { side: 'buy', t: tN, spend, amount: 0n };
        pendingSpend += spend;
        return { action: 'buy', pct: BUY_PCT };
      }
      return HOLD;
    }
    // Probe: no filled trade yet by step 48 — buy 20% of the asset whose
    // fast/slow ratio is highest, so the entry stays prize-eligible even in
    // a window where no trend ever forms. Only one probe: it fires on the
    // best asset's line, and the no-held/no-pending guard stops a second.
    if (stepCount >= PROBE_STEP && tradesFilled === 0) {
      let anyHeldOrPending = false;
      let bestAsset: string | null = null;
      let bestRatio = -Infinity;
      for (const [a, w] of views) {
        if (w.held || w.pending !== null) anyHeldOrPending = true;
        if (w.ef !== null && w.es !== null) {
          const r = (w.ef as number) / (w.es as number);
          if (r > bestRatio) {
            bestRatio = r;
            bestAsset = a;
          }
        }
      }
      if (!anyHeldOrPending && bestAsset === asset) {
        const spend = (e * BigInt(PROBE_PCT)) / 100n;
        if (spend > 0n && spend <= balance - pendingSpend) {
          v.pending = { side: 'buy', t: tN, spend, amount: 0n };
          pendingSpend += spend;
          return { action: 'buy', pct: PROBE_PCT };
        }
      }
    }
    return HOLD;
  }

  // Held: exit on the trend turning down.
  if ((v.ef as number) < (v.es as number) * (1 - THR)) {
    const held = qty.get(asset) ?? 0n;
    if (held === 0n) {
      v.held = false;
      return HOLD;
    }
    const amount = (e * SCALE) / closeB; // sell 100% of total holdings' worth
    if (amount === 0n) return HOLD;
    v.pending = { side: 'sell', t: tN, spend: 0n, amount };
    return { action: 'sell', pct: 100 };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
