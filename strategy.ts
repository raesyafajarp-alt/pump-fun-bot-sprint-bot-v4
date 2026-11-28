// Scalp launch v3 — scalper untuk launch baru di replay bonding curve
// pump.fun (agent-fun/replay/v2).
//
// Bedah ronde 2 (jendela dev: PnL bersih -0.089 SOL, 159 round trip di
// 57 koin, win rate 6,3%, drawdown maks 0,89%):
//   1. Ukuran kena cap terlalu kecil. Satu beli dalam satu balasan hanya
//      boleh memakai paling banyak 1% dari reserve SOL riil curve, dan
//      minRqSol 0,5 SOL di r2 membuat beli tipikal cuma ~0,005-0,01 SOL.
//      Fee tx tetap (0,000105 SOL per order, 0,00021 per round trip)
//      adalah 2-4% dari stake sekecil itu, ditambah ~2,5% fee curve dua
//      arah — jadi tiap round trip sudah mulai ~5-7% di bawah air sebelum
//      harga bergerak.
//   2. Entry membeli puncak. Runup 5-20% dalam 1-3 slot pertama, plus
//      latensi fill 2 slot, artinya beli dilakukan setelah dev dan buyer
//      paling awal sudah mengangkat harga; koin seperti itu melempem,
//      sehingga stop -5% yang akhirnya bekerja hampir di semua trade
//      (win rate 6,3%).
//   3. Exit tidak cocok dengan tape. Take-profit +8%/+30% hampir tidak
//      pernah tercetak di jendela ketika kebanyakan launch mati dalam
//      puluhan slot, sementara stop mengunci -5% plus friksi di hampir
//      setiap trade.
//   4. Sizing per tier momentum (1,5x saat runup >= 10%) malah menggandakan
//      entry terburuk: ukuran terbesar jatuh ke koin yang paling dipompa.
//   5. Probe round trip sudah pasti rugi (beli lalu langsung jual itu
//      sekitar -5% tiap kali) dan target pacing (300 fill / 30 koin)
//      menembakkannya jauh melewati kebutuhan guardrail 20 koin.
//
// Maka v3 membalik entry: tunggu kedalaman dulu, lalu beli saat harga
// istirahat, bukan saat spike. Koin harus punya minimal 3 SOL riil
// (supaya beli 0,03 SOL muat di cap 1% dan fee tx cuma ~0,7% dari stake),
// sudah naik minimal 5% dari create, lalu turun minimal 3% dari puncak
// intra-tape sambil tetap di atas create — dorongan pertama sudah lewat,
// tape masih hidup, dan bot bukan exit liquidity untuk pompa pembuka.
// Ukuran flat (tanpa tier momentum, tanpa top-up per buyer), slippage beli
// ketat (300 bps) supaya fill yang keburu lari saat latensi ditolak,
// exit mengunci lebih awal (partial +6% untuk separuh, +15% untuk sisa,
// stop -4%), dan probe hanya ada untuk menggenapi jumlah koin sampai
// guardrail. Grade-local di jendela dev yang beku adalah pemeriksanya;
// tape final belum ada, jadi tidak ada yang di-tune per koin.
//
// Entry (umur 2..20 slot setelah CreateEvent), semuanya harus lolos:
//   - creator ikut beli dengan modal sendiri (0,05..1,0 SOL) dan belum jual;
//   - minimal 3 buyer berbeda selain creator sudah masuk;
//   - aliran SOL bersih di tape pembuka minimal 0,1 SOL;
//   - harga sudah lari minimal 5% dari create, lalu turun minimal 3%
//     dari puncaknya, sambil tetap di level create atau di atasnya;
//   - belum ada satu pun sell sebesar 0,3 SOL atau lebih yang menghantam curve;
//   - curve memegang minimal 3 SOL riil.
//
// Hitungan ukuran (kenapa 0,03 SOL pada >= 3 SOL riil). Satu round trip
// membayar fee tx tetap dua kali (0,000105 SOL per order = 0,00021 SOL)
// ditambah ~2,5% fee curve dua arah. Pada stake 0,03 SOL itu ~0,7% tx +
// ~2,5% curve = ~3,2% dari stake; pada beli tipikal r2 ~0,007 SOL itu
// ~5-7%. Cap 1% reserve riil berarti beli 0,03 SOL butuh >= 3 SOL riil
// di curve — persis lantai minRqSol — jadi ukuran dan kedalaman adalah
// satu keputusan, bukan dua. Winner penuh (separuh di +6%, sisa di +15%)
// bersih ~+7% setelah friksi; stop-out penuh bersih ~-7%; partial lalu
// stop bersih ~-2%. Jadi edge harus datang dari memilih breather yang
// lari lagi, bukan dari sizing: ukuran flat membuat risiko tiap entry
// identik dan cap eksposur 0,5 SOL (5 slot utama x 0,03 SOL = maks
// 0,15 SOL) adalah pagar sungguhan, bukan hiasan.
//
// Ukuran flat 0,03 SOL per beli pertama (dibatasi cap 1% reserve riil).
//
// Exit, utuh atau sebagian:
//   - partial take-profit: jual 50% di +6% dari cost;
//   - sisanya keluar di +15%, atau stop loss -4% terhadap sisa cost,
//     atau trailing stop 6% setelah ter-arm di +6%;
//   - batas waktu keras 30 slot, dan exit stale saat tidak ada trade
//     yang menyentuh koin selama 10 slot;
//   - exit seketika saat creator menjual atau satu sell sebesar 1 SOL
//     atau lebih mendarat selagi bot memegang posisi.
//
// Pacing guardrail: run harus berakhir dengan round trip >= 0,01 SOL di
// minimal 20 koin. Hanya ketika fill bot sendiri atau jumlah koinnya
// tertinggal dari pace yang dihitung dari waktu blok barulah bot membuka
// probe round trip kecil (beli probeSol, jual semuanya begitu belinya
// mendarat) di curve yang likuid, dan paling banyak satu probe dalam
// satu waktu, sampai kembali ke pace.
//
// Rem drawdown menghentikan entry baru (exit tetap jalan) begitu ekuitas
// bot turun 40% dari puncaknya, menjaga drawdown maks jauh di bawah cap 50%.
//
// Deterministik dari konstruksinya: tanpa jam, tanpa acak, iterasi hanya
// atas map berurutan sisipan yang diisi dari aliran batch.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Umur termuda, dalam slot sejak create, saat koin boleh dibeli. */
  minAge: number;
  /** Umur tertua saat keputusan beli pertama masih boleh diambil. */
  maxAge: number;
  /** Beli sendiri creator, dalam SOL: ada modal, bukan dev paus. */
  minDevBuySol: number;
  maxDevBuySol: number;
  /** Buyer berbeda selain creator yang terlihat sebelum entry: minimal segini. */
  minBuyers: number;
  /** Buyer berbeda selain creator yang terlihat sebelum entry: maksimal segini. */
  maxBuyers: number;
  /** Aliran SOL bersih selama tape pembuka harus melewati angka ini. */
  minNetSol: number;
  /** Harga sekarang dibanding harga create: batas bawah / batas atas. */
  minRunup: number;
  maxRunup: number;
  /** Harga harus pernah memuncak setidaknya sejauh ini di atas create, lalu
   *  turun setidaknya sebesar ini dari puncak itu, baru dihitung breather. */
  minPeakRunup: number;
  minPullback: number;
  /** Lewati koin bila ada satu sell sejauh ini yang mencapai sekian SOL. */
  maxEarlySellSol: number;
  /** SOL riil curve saat entry harus melewati lantai ini. */
  minRqSol: number;
  /** Ukuran beli flat dalam SOL, dibatasi maxFirstSol (disamakan: satu ukuran). */
  baseSol: number;
  maxFirstSol: number;
  /** Beli terkecil yang masih layak dikirim. */
  minBuySol: number;
  /** Slippage beli, dalam bps; sell selalu dikirim di 10000. */
  buySlipBps: number;
  /** Partial take-profit: jual partSol dari posisi di +partTp atas cost. */
  partTp: number;
  partSol: number;
  /** Exit untuk sisa posisi. */
  takeProfit: number;
  stopLoss: number;
  trail: number;
  /** Trailing stop aktif begitu nilai mencapai cost * (1 + trailArm). */
  trailArm: number;
  /** Keluar setelah dipegang sekian slot. */
  maxHold: number;
  /** Keluar bila tidak ada trade yang menyentuh koin selama sekian slot. */
  staleSlots: number;
  /** Keluar bila ada satu sell tercatat minimal sekian SOL selagi dipegang. */
  bigSellSol: number;
  /** Slot yang ditunggu setelah exit sebelum curve yang sama boleh dibeli lagi. */
  cooldown: number;
  /** Entry terbanyak per curve selama run. */
  maxEntries: number;
  /** Posisi utama terbanyak yang terbuka bersamaan (sisa caps.max_open_positions untuk probe). */
  maxMain: number;
  /** Rem drawdown: hentikan entry baru begitu ekuitas sejauh ini di bawah puncak. */
  ddBrake: number;
  /**
   * Pacing guardrail: saat fill bot sendiri atau jumlah koin tertinggal dari
   * targetFills / targetCoins yang diskalakan dengan porsi paceSecs yang
   * sudah lewat (waktu blok sejak batch pertama), bot membuka probe round
   * trip kecil sampai kembali ke pace.
   */
  targetCoins: number;
  targetFills: number;
  paceSecs: number;
  probeSol: number;
  maxProbes: number;
  /** SOL terbanyak pada cost di semua posisi dalam satu waktu. */
  maxExposureSol: number;
}

// Setting yang diperdagangkan. Dipilih lewat penalaran atas jendela dev dan
// dicek dengan grade-local; tanpa tuning per koin terhadap tape final
// (tape itu belum ada).
export const DEFAULT_PARAMS: Params = {
  minAge: 2,
  maxAge: 20,
  minDevBuySol: 0.05,
  maxDevBuySol: 1.0,
  minBuyers: 3,
  maxBuyers: 12,
  minNetSol: 0.1,
  minRunup: 1.0,
  maxRunup: 1.3,
  minPeakRunup: 1.05,
  minPullback: 0.03,
  maxEarlySellSol: 0.3,
  minRqSol: 3.0,
  baseSol: 0.03,
  maxFirstSol: 0.03,
  minBuySol: 0.02,
  buySlipBps: 300,
  partTp: 0.06,
  partSol: 0.5,
  takeProfit: 0.15,
  stopLoss: 0.04,
  trail: 0.06,
  trailArm: 0.06,
  maxHold: 30,
  staleSlots: 10,
  bigSellSol: 1,
  cooldown: 120,
  maxEntries: 1,
  maxMain: 5,
  ddBrake: 0.4,
  targetCoins: 22,
  targetFills: 44,
  paceSecs: 14400,
  probeSol: 0.011,
  maxProbes: 1,
  maxExposureSol: 0.5,
};

const LAMPORTS = 1e9;
/** Fee curve per trade: kira-kira 0,95% protokol ditambah 0,30% creator. */
const CURVE_FEE = 0.0125;
const BPS_PER_UNIT = 10000;

interface TapeTrade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
}

interface Tape {
  created: number | null;
  creator: string | null;
  /** Harga (vq per vt) saat CreateEvent. */
  createPrice: number;
  /** Harga tertinggi (vq per vt) yang terlihat di tape sejak create. */
  peakPrice: number;
  devBuy: number;
  devSold: boolean;
  buyers: Set<string>;
  trades: TapeTrade[];
  entries: number;
  lastExit: number;
  lastTrade: number;
  /** Jangan beli lagi: sudah exit, tersaring permanen, atau selesai. */
  done: boolean;
}

interface Held {
  opened: number;
  peakValue: number;
  /** SOL yang dikirim lewat buy untuk posisi ini, termasuk fee. */
  invested: number;
  exiting: boolean;
  /** Ada buy dari posisi ini yang terisi. */
  filled: boolean;
  /** Partial take-profit sudah diambil pada posisi ini. */
  tookPart: boolean;
  /** Nilai tutup pada batch terbaru: SOL, fee curve dan tx sudah dipotong. */
  lastValue: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, Tape>();
  const held = new Map<Pubkey, Held>();
  /** Curve muda yang masih di dalam jendela umur entry, sesuai urutan pertama terlihat. */
  const watch = new Set<Pubkey>();
  /** Probe round trip yang sedang berjalan, per mint: false saat membeli, true setelah menjual. */
  const probes = new Map<Pubkey, boolean>();
  /** Order bot sendiri yang terisi, dan koin tempat order itu berada (tutup harness dikecualikan). */
  let fills = 0;
  const coins = new Set<Pubkey>();
  let t0: number | null = null;
  let t1: number | null = null;
  /** Ekuitas puncak, dalam SOL (kas ditambah nilai tutup posisi), untuk rem drawdown. */
  let peakEquity = 10;

  const tapeOf = (mint: Pubkey): Tape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = {
        created: null,
        creator: null,
        createPrice: 0,
        peakPrice: 0,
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

  /** Sinyal entry atas tape pembuka sebuah launch pada slot `now`. Ukuran beli dalam SOL, atau 0. */
  const entrySize = (t: Tape, now: number, price: number, rqSol: number): number => {
    if (t.done) return 0;
    if (t.created === null) return 0;
    const age = now - t.created;
    if (age < p.minAge || age > p.maxAge) return 0;
    if (t.entries >= p.maxEntries || now - t.lastExit < p.cooldown) return 0;
    if (t.devSold) return 0;
    if (t.devBuy < p.minDevBuySol || t.devBuy > p.maxDevBuySol) return 0;
    if (t.buyers.size < p.minBuyers || t.buyers.size > p.maxBuyers) return 0;
    if (rqSol < p.minRqSol) return 0;
    if (t.createPrice <= 0 || t.peakPrice <= 0) return 0;
    const runup = price / t.createPrice;
    if (runup < p.minRunup || runup > p.maxRunup) return 0;
    // Beli saat breather, bukan saat spike: tape harus pernah memuncak
    // setidaknya minPeakRunup di atas create, lalu turun setidaknya
    // minPullback dari puncak itu, sambil tetap bertahan di level create
    // atau di atasnya.
    if (t.peakPrice < t.createPrice * p.minPeakRunup) return 0;
    if (price > t.peakPrice * (1 - p.minPullback)) return 0;
    let net = 0;
    for (const tr of t.trades) {
      if (!tr.buy && tr.sol >= p.maxEarlySellSol) return 0;
      net += tr.buy ? tr.sol : -tr.sol;
    }
    if (net < p.minNetSol) return 0;
    // Ukuran flat: tanpa tier momentum, tanpa top-up per buyer. Tier itu
    // memberi hadiah pada koin yang paling dipompa — persis adverse
    // selection yang menguras ronde 2; entry breather cukup satu ukuran bersih.
    return Math.min(p.baseSol, p.maxFirstSol);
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
          const t = tapeOf(e.mint);
          t.created = e.slot;
          t.creator = e.creator;
          t.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          t.peakPrice = t.createPrice;
          t.lastTrade = e.slot;
          seen.add(e.mint);
          watch.add(e.mint);
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          const isDev = t.creator !== null && e.user === t.creator;
          if (e.is_buy) {
            if (isDev) t.devBuy += sol;
            else t.buyers.add(e.user);
          } else if (isDev) {
            t.devSold = true;
          }
          const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          if (price > t.peakPrice) t.peakPrice = price;
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user });
          t.lastTrade = e.slot;
          seen.add(e.mint);
          if (!e.is_buy && sol >= p.bigSellSol) dumpSet.add(e.mint);
        } else {
          tapeOf(e.mint).done = true;
        }
      }
      // Pangkas watchlist entry: sebuah curve keluar dari daftar begitu ia
      // selesai, tuntas, atau lebih tua dari jendela entry — jadi keputusan
      // entry tetap diambil walau pada batch itu koinnya tidak punya event.
      for (const mint of watch) {
        const t = tapes.get(mint);
        if (t === undefined || t.done || t.created === null || now - t.created > p.maxAge) watch.delete(mint);
      }
      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingCount = new Map<Pubkey, number>();
      for (const po of state.pending.values()) pendingCount.set(po.order.mint, (pendingCount.get(po.order.mint) ?? 0) + 1);

      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;

      // Nilai tutup posisi yang dipegang pada reserve terbaru, dalam SOL, setelah fee.
      const closeValue = (mint: Pubkey): number => {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined || curve === undefined) return 0;
        const mk = marks.get(mint);
        const vq = mk ? Number(mk.virtual_quote_reserves) : Number(curve.virtual_quote_reserves);
        const vt = mk ? Number(mk.virtual_token_reserves) : Number(curve.virtual_token_reserves);
        const tokens = Number(pos.token_amount);
        return ((tokens * vq) / (vt + tokens) / LAMPORTS) * (1 - CURVE_FEE) - tx;
      };

      // Ekuitas untuk rem drawdown: kas ditambah nilai tutup tiap posisi yang dipegang.
      let equity = Number(state.cash) / LAMPORTS;
      for (const mint of state.positions.keys()) equity += Math.max(0, closeValue(mint));
      if (equity > peakEquity) peakEquity = equity;
      const brakeOn = equity < peakEquity * (1 - p.ddBrake);

      // Exit jalan lebih dulu sebelum entry baru apa pun.
      for (const [mint, h] of held) {
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingCount.has(mint)) {
            held.delete(mint);
            const t = tapeOf(mint);
            t.done = true;
            if (h.filled) t.lastExit = now;
            else t.entries--;
          }
          continue;
        }
        h.filled = true;
        if (curve === undefined || curve.complete) continue;
        const value = closeValue(mint);
        const cost = Number(pos.cost_lamports) / LAMPORTS;
        if (value > h.peakValue) h.peakValue = value;
        h.lastValue = value;
        const t = tapeOf(mint);
        // Partial take-profit: jual partSol dari posisi sekali saja begitu
        // naik partTp, lalu biarkan sisanya berjalan.
        if (!h.tookPart && !h.exiting && cost > 0 && value >= cost * (1 + p.partTp)) {
          if (pendingCount.has(mint)) continue;
          if (orders.length >= cap) break;
          const part = (BigInt(pos.token_amount) * BigInt(Math.round(p.partSol * 100))) / 100n;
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

      // Probe round trip: jual seluruh probe begitu belinya sudah mendarat.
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

      // Lalu entry, dilewati seluruhnya selama rem drawdown menyala.
      if (!brakeOn) {
        let free = Number(state.freeCashLamports()) / LAMPORTS;
        let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
        let mainLeft = p.maxMain - held.size;
        let exposure = 0;
        for (const [mint, h] of held) exposure += Math.max(h.invested, Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS);
        for (const mint of watch) {
          if (orders.length >= cap) break;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          if (held.has(mint) || pendingCount.has(mint) || probes.has(mint)) continue;
          if (slotsLeft <= 0 || mainLeft <= 0) continue;
          const t = tapes.get(mint)!;
          const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
          const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
          const want = entrySize(t, now, price, rqSol);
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
          watch.delete(mint);
          slotsLeft--;
          mainLeft--;
        }

        // Pacing guardrail: buka probe saat fill atau koin bot tertinggal dari pace.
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
