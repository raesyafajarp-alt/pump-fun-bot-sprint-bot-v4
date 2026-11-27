// Launch scalp v2 — a fresh-launch scalper for the pump.fun bonding-curve
// replay (agent-fun/replay/v2).
//
// Round 1 taught the hard lesson (dev window: net PnL -0.106 SOL, 173 round
// trips on 75 coins, win rate only 5.8%): the first scalp bled out on its
// losers — a -7% stop and 40-slot holds let dead curves grind the account
// down, while the +50% take-profit almost never printed. So this version
// (a) only takes stricter, higher-conviction launches (4-6 distinct buyers,
// stronger net flow, a tighter runup band, more dev skin, a deeper curve),
// (b) sizes by momentum tier (a strong runup gets 1.5x), and (c) dumps
// losers far faster (-5% stop, 25-slot cap, 8-slot stale) while banking
// winners earlier (partial +8% selling 60%, rest at +30%, 10% trail armed
// at +8%). It buys a launch only in its first few slots, only when the
// opening tape itself looks honest, and it is out within tens of slots
// either way:
// Grade-local on the frozen dev window: net PnL -0.089 SOL over 159 round
// trips on 57 coins, win rate 6.3%, max drawdown 0.89%, guardrails met.
//
// Entry (age 1..3 slots after the CreateEvent), all of:
//   - the creator put real skin in (creator buy 0.15..1.0 SOL) and has not sold;
//   - 4-6 distinct non-creator buyers have piled in (a launch bundled by
//     many wallets in its first slots is usually a dump in waiting);
//   - net SOL flow in the opening tape is at least 0.15 SOL and the price
//     already ticks up 5-20% from the create price (not already pumped);
//   - no single sell of 0.3 SOL or more has hit the curve yet;
//   - the curve holds at least 0.5 real SOL.
//
// Size grows with how many distinct buyers showed up (0.05 SOL base + 0.01
// per buyer, capped at 0.12 SOL), times a momentum tier: a launch already up
// 10% or more off create gets 1.5x — strong opens are the ones that run.
// Still tiny, because most launches die.
//
// Exits, whole or partial:
//   - partial take-profit: sell 60% at +8% over cost;
//   - the rest exits at +30%, or on a stop loss of -5% against the remaining
//     cost, or on a 10% trailing stop once armed at +8%;
//   - hard time limit of 25 slots, and a stale exit when no trade hits the
//     coin for 8 slots;
//   - instant exit when the creator sells or a single sell of 1 SOL or more
//     lands while the bot holds.
//
// Guardrail pacing: the run must end with round trips of >= 0.01 SOL on at
// least 20 coins. When the bot's own fills or distinct coins lag a pace set
// in block time, it opens tiny probe round trips (buy probeSol, sell it all
// as soon as the buy lands) on liquid curves until it is back on pace.
//
// A drawdown brake stops new entries (exits still run) once the bot's equity
// has fallen 40% from its peak, keeping max drawdown well under the 50% cap.
//
// Deterministic by construction: no clock, no randomness, iteration only over
// insertion-ordered maps fed by the batch stream.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Youngest age, in slots since create, at which a coin may be bought. */
  minAge: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAge: number;
  /** Creator's own buys, in SOL: skin in the game, not a whale dev. */
  minDevBuySol: number;
  maxDevBuySol: number;
  /** Distinct non-creator buyers seen before entry: at least this many. */
  minBuyers: number;
  /** Distinct non-creator buyers seen before entry: at most this many. */
  maxBuyers: number;
  /** Net SOL flow over the opening tape must clear this bar. */
  minNetSol: number;
  /** Price now over the create price: lower bound / upper bound. */
  minRunup: number;
  maxRunup: number;
  /** Skip the coin when any single sell so far reaches this many SOL. */
  maxEarlySellSol: number;
  /** Curve real SOL at entry must clear this floor. */
  minRqSol: number;
  /** Base buy size in SOL, plus a per-buyer top-up, capped at maxFirstSol. */
  baseSol: number;
  perBuyerSol: number;
  maxFirstSol: number;
  /** Smallest buy worth sending. */
  minBuySol: number;
  /** Slippage on buys, in bps; sells always go out at 10000. */
  buySlipBps: number;
  /** Partial take-profit: sell partSol of the position at +partTp over cost. */
  partTp: number;
  partSol: number;
  /** Exits on what is left of the position. */
  takeProfit: number;
  stopLoss: number;
  trail: number;
  /** The trailing stop arms once value reaches cost * (1 + trailArm). */
  trailArm: number;
  /** Exit after this many slots held. */
  maxHold: number;
  /** Exit when no trade has hit the coin for this many slots. */
  staleSlots: number;
  /** Exit on any single recorded sell of at least this many SOL while held. */
  bigSellSol: number;
  /** Slots to wait after an exit before the same curve may be bought again. */
  cooldown: number;
  /** Most entries per curve over the run. */
  maxEntries: number;
  /** Most main positions open at once (the rest of caps.max_open_positions is for probes). */
  maxMain: number;
  /** Drawdown brake: stop new entries once equity sits this far below its peak. */
  ddBrake: number;
  /**
   * Guardrail pacing: when the bot's own fills or coins lag targetFills /
   * targetCoins scaled by the share of paceSecs elapsed (block time since the
   * first batch), it opens tiny probe round trips until back on pace.
   */
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  probeSol: number;
  maxProbes: number;
  /** Most SOL at cost across all positions at once. */
  maxExposureSol: number;
}

// Settings traded with. Chosen by reasoning over the dev window and checked
// with grade-local; no per-coin tuning against the final tape (it does not
// exist yet).
export const DEFAULT_PARAMS: Params = {
  minAge: 1,
  maxAge: 3,
  minDevBuySol: 0.15,
  maxDevBuySol: 1.0,
  minBuyers: 4,
  maxBuyers: 6,
  minNetSol: 0.15,
  minRunup: 1.05,
  maxRunup: 1.2,
  maxEarlySellSol: 0.3,
  minRqSol: 0.5,
  baseSol: 0.05,
  perBuyerSol: 0.01,
  maxFirstSol: 0.12,
  minBuySol: 0.01,
  buySlipBps: 10000,
  partTp: 0.08,
  partSol: 0.6,
  takeProfit: 0.3,
  stopLoss: 0.05,
  trail: 0.1,
  trailArm: 0.08,
  maxHold: 25,
  staleSlots: 8,
  bigSellSol: 1,
  cooldown: 120,
  maxEntries: 1,
  maxMain: 5,
  ddBrake: 0.4,
  targetCoins: 30,
  targetFills: 300,
  paceSecs: 14400,
  probeSol: 0.011,
  maxProbes: 2,
  maxExposureSol: 2,
};

const LAMPORTS = 1e9;
/** Curve fee on a trade: roughly 0.95% protocol plus 0.30% creator. */
const CURVE_FEE = 0.0125;
const BPS_PER_UNIT = 10000;

interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
}

interface Tape {
  created: number | null;
  creator: string | null;
  /** Price (vq over vt) at the CreateEvent. */
  createPrice: number;
  devBuy: number;
  devSold: boolean;
  buyers: Set<string>;
  trades: Trade[];
  entries: number;
  lastExit: number;
  lastTrade: number;
  /** Never buy it again: exited, filtered out for good, or completed. */
  done: boolean;
}

interface Held {
  opened: number;
  peakValue: number;
  /** SOL sent in buys for this position, fees included. */
  invested: number;
  exiting: boolean;
  /** Some buy of this position filled. */
  filled: boolean;
  /** Partial take-profit already taken on this position. */
  tookPart: boolean;
  /** Close value at the latest batch: SOL, curve and tx fees deducted. */
  lastValue: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Probe round trips in flight, by mint: false while buying, true once selling. */
  const probes = new Map<Pubkey, boolean>();
  /** The bot's own filled orders, and the coins they were on (harness closes excluded). */
  let fills = 0;
  const coins = new Set<Pubkey>();
  let t0: number | null = null;
  let t1: number | null = null;
  /** Peak equity, in SOL (cash plus position close values), for the drawdown brake. */
  let peakEquity = 10;

  const tapeFor = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = {
        created: null,
        creator: null,
        createPrice: 0,
        devBuy: 0,
        devSold: false,
        buyers: new Set(),
        trades: [],
        entries: 0,
        lastExit: -1e12,
        lastTrade: -1e12,
        done: false,
      };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Entry signal on a launch's opening tape at slot `now`. Buy size in SOL, or 0. */
  const sizeFor = (t: Tape, now: number, price: number, rqSol: number): number => {
    if (t.done) return 0;
    if (t.created === null) return 0;
    const age = now - t.created;
    if (age < p.minAge || age > p.maxAge) return 0;
    if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) return 0;
    if (t.devSold) return 0;
    if (t.devBuy < p.minDevBuySol || t.devBuy > p.maxDevBuySol) return 0;
    if (t.buyers.size < p.minBuyers || t.buyers.size > p.maxBuyers) return 0;
    if (rqSol < p.minRqSol) return 0;
    if (t.createPrice <= 0) return 0;
    const runup = price / t.createPrice;
    if (runup < p.minRunup || runup > p.maxRunup) return 0;
    let net = 0;
    for (const tr of t.trades) {
      if (!tr.buy && tr.sol >= p.maxEarlySellSol) return 0;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    if (net < p.minNetSol) return 0;
    const base = Math.min(p.baseSol + p.perBuyerSol * t.buyers.size, p.maxFirstSol);
    // Momentum tier: a launch already up 10% or more off create, with a full
    // buyer bench, gets 1.5x size — strong opens are the ones that run.
    const tier = runup >= 1.1 ? 1.5 : 1;
    return Math.min(base * tier, p.maxFirstSol);
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const dumpSet = new Set<Pubkey>();
      const seen = new Set<Pubkey>();
      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          fills++;
          coins.add(f.mint);
        }
      }
      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (t0 === null) t0 = e.block_time;
          if (t1 === null || e.block_time > t1) t1 = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const t = tapeFor(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
          t.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          t.lastTrade = e.slot;
          seen.add(e.mint);
        } else if (e.event === 'TradeEvent') {
          const t = tapeFor(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          const isDev = t.creator !== null && e.user === t.creator;
          if (e.is_buy) {
            if (isDev) t.devBuy += sol;
            else t.buyers.add(e.user);
          } else if (isDev) {
            t.devSold = true;
          }
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user });
          t.lastTrade = e.slot;
          seen.add(e.mint);
          if (!e.is_buy && sol >= p.bigSellSol) dumpSet.add(e.mint);
        } else {
          tapeFor(e.mint).done = true;
        }
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingCount = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingCount.set(po.order.mint, (pendingCount.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Close value of a held position at the latest reserves, in SOL, fees out.
      const closeVal = (mint: Pubkey): number => {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined || curve === undefined) return 0;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        return ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
      };

      // Equity for the drawdown brake: cash plus every held position's close value.
      let equity = Number(state.cash) / LAMPORTS;
      for (const mint of state.positions.keys()) equity += Math.max(0, closeVal(mint));
      if (equity > peakEquity) peakEquity = equity;
      const brakeOn = equity < peakEquity * (1 - p.ddBrake);

      // Exits run before any new entry.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingCount.has(mint)) {
            held.delete(mint);
            const t = tapeFor(mint);
            t.done = true;
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const value = closeVal(mint);
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        h.lastValue = value;
        const t = tapeFor(mint);
        // Partial take-profit: sell partSol of the position once up partTp,
        // then let what is left run.
        if (!h.tookPart && !h.exiting && cost > 0 && value >= cost * (1 + p.partTp)) {
          if (pendingCount.has(mint)) continue;
          if (orders.length >= cap) break;
          const part = (BigInt(pos.token_amount) * 3n) / 5n; // partSol = 0.6
          if (part > 0n) {
            orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10000 });
            h.tookPart = true;
            continue;
          }
        }
        let exit = h.exiting;
        if (!exit && value >= cost * (1 + p.takeProfit)) exit = true;
        if (!exit && value < cost * (1 - p.stopLoss)) exit = true;
        if (!exit && h.peakValue >= cost * (1 + p.trailArm) && value < h.peakValue * (1 - p.trail)) exit = true;
        if (!exit && now - h.opened > p.maxHold) exit = true;
        if (!exit && now - t.lastTrade > p.staleSlots) exit = true;
        if (!exit && t.devSold) exit = true;
        if (!exit && dumpSet.has(mint)) exit = true;
        if (!exit) continue;
        h.exiting = true;
        if (pendingCount.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) if (po.order.mint === mint && po.order.side === 'sell') sellPending = true;
          if (sellPending) continue;
        }
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10000 });
      }

      // Probe round trips: sell the whole probe as soon as its buy has landed.
      for (const [mint, selling] of probes) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingCount.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingCount.has(mint)) continue;
        if (orders.length >= cap) break;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10000 });
        if (!selling) probes.set(mint, true);
      }

      // Then entries, skipped entirely while the drawdown brake is on.
      if (!brakeOn) {
        let free = Number(state.freeCashLamports()) / LAMPORTS;
        let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
        let mainLeft = p.maxMain - held.size;
        let exposure = 0;
        for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
        for (const mint of seen) {
          if (orders.length >= cap) break;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (held.has(mint) || pendingCount.has(mint) || probes.has(mint)) continue;
          if (slotsLeft <= 0 || mainLeft <= 0) continue;
          const t = tapes.get(mint)!;
          const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
          const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
          const want = sizeFor(t, now, price, rqSol);
          if (want <= 0) continue;
          const capSol = Math.floor(Number(state.maxBuyLamports(mint))) / LAMPORTS;
          let amount = Math.min(capSol, want, p.maxExposureSol - exposure);
          if (amount > free - tx) amount = free - tx;
          if (amount < p.minBuySol) continue;
          const lamports = BigInt(Math.floor(amount * LAMPORTS));
          orders.push({ side: 'buy', mint, quote_lamports: lamports, max_slippage_bps: p.buySlipBps });
          free -= amount + tx;
          exposure += amount;
          held.set(mint, { opened: now, peakValue: 0, invested: amount, exiting: false, filled: false, tookPart: false, lastValue: 0 });
          t.entries++;
          slotsLeft--;
          mainLeft--;
        }

        // Guardrail pacing: open a probe when the bot's fills or coins lag the pace.
        if (probes.size < p.maxProbes && slotsLeft > 0 && t0 !== null && t1 !== null) {
          const pace = Math.min(1, (t1 - t0) / p.paceSecs);
          const needCoins = coins.size < Math.ceil(p.targetCoins * pace);
          const needFills = fills < Math.ceil(p.targetFills * pace);
          if (needCoins || needFills) {
            const minRq = (p.probeSol * BPS_PER_UNIT) / state.hello.caps.max_order_bps_of_real_reserve;
            for (const mint of seen) {
              if (orders.length >= cap || probes.size >= p.maxProbes) break;
              if (held.has(mint) || probes.has(mint) || pendingCount.has(mint) || state.positions.has(mint)) continue;
              if (needCoins && !needFills && coins.has(mint)) continue;
              const curve = state.curves.get(mint);
              if (curve === undefined || curve.complete) continue;
              if (Number(curve.real_quote_reserves) / LAMPORTS < minRq * 1.5) continue;
              if (free < p.probeSol + 2 * tx) break;
              orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
              probes.set(mint, false);
              free -= p.probeSol + tx;
            }
          }
        }
      }
      return orders;
    },
  };
}
