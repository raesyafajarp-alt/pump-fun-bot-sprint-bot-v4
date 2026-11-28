// Scalp launch v3 — scalper untuk launch
// baru di replay bonding curve pump.fun
// (agent-fun/replay/v2).
//
// Catatan ronde 2 — jendela dev: PnL
// bersih -0.089 SOL, 159 round trip
// di 57 koin, win rate 6,3%,
// drawdown maks 0,89%:
//   1. Ukuran kena cap terlalu kecil.
//      Satu beli dalam satu balasan
//      hanya boleh memakai paling
//      banyak 1% dari reserve SOL
//      riil curve, dan minRqSol
//      0,5 SOL di r2 membuat beli
//      tipikal cuma ~0,005-0,01 SOL.
//      Fee tx tetap (0,000105 SOL
//      per order, 0,00021 per round
//      trip) adalah 2-4% dari stake
//      sekecil itu, ditambah ~2,5%
//      fee curve dua arah — jadi
//      tiap round trip sudah mulai
//      ~5-7% di bawah air sebelum
//      harga bergerak.
//   2. Entry membeli puncak. Runup
//      5-20% dalam 1-3 slot pertama,
//      plus latensi fill 2 slot,
//      artinya beli dilakukan setelah
//      dev dan buyer paling awal
//      sudah mengangkat harga; koin
//      seperti itu melempem, sehingga
//      stop -5% yang akhirnya bekerja
//      hampir di semua trade
//      (win rate 6,3%).
//   3. Exit tidak cocok dengan tape.
//      Take-profit +8%/+30% hampir
//      tidak pernah tercetak di
//      jendela ketika kebanyakan
//      launch mati dalam puluhan slot,
//      sementara stop mengunci -5%
//      plus friksi di hampir setiap
//      trade.
//   4. Sizing per tier momentum
//      (1,5x saat runup >= 10%)
//      malah menggandakan entry
//      terburuk: ukuran terbesar
//      jatuh ke koin yang paling
//      dipompa.
//   5. Probe round trip sudah pasti
//      rugi (beli lalu langsung jual
//      itu sekitar -5% tiap kali)
//      dan target pacing (300 fill /
//      30 koin) menembakkannya jauh
//      melewati kebutuhan guardrail
//      20 koin.
//
// Maka v3 membalik entry: tunggu
// kedalaman dulu, lalu beli saat
// harga istirahat, bukan saat spike.
// Koin harus punya minimal 3 SOL
// riil (supaya beli 0,03 SOL muat
// di cap 1% dan fee tx cuma ~0,7%
// dari stake), sudah naik minimal
// 5% dari create, lalu turun
// minimal 3% dari puncak intra-tape
// sambil tetap di atas create —
// dorongan pertama sudah lewat,
// tape masih hidup, dan bot bukan
// exit liquidity untuk pompa
// pembuka. Ukuran flat (tanpa tier
// momentum, tanpa top-up per buyer),
// slippage beli ketat (300 bps)
// supaya fill yang keburu lari saat
// latensi ditolak, exit mengunci
// lebih awal (partial +6% untuk
// separuh, +15% untuk sisa,
// stop -4%), dan probe hanya ada
// untuk menggenapi jumlah koin
// sampai guardrail. Grade-local di
// jendela dev yang beku adalah
// pemeriksanya; tape final belum
// ada, jadi tidak ada yang di-tune
// per koin.
//
// Entry (umur 2..20 slot setelah
// CreateEvent), semuanya harus
// lolos:
//   - creator ikut beli dengan
//     modal sendiri (0,05..1,0 SOL)
//     dan belum jual;
//   - minimal 3 buyer berbeda
//     selain creator sudah masuk;
//   - aliran SOL bersih di tape
//     pembuka minimal 0,1 SOL;
//   - harga sudah lari minimal 5%
//     dari create, lalu turun
//     minimal 3% dari puncaknya,
//     sambil tetap di level create
//     atau di atasnya;
//   - belum ada satu pun sell
//     sebesar 0,3 SOL atau lebih
//     yang menghantam curve;
//   - curve memegang minimal
//     3 SOL riil.
//
// Hitungan ukuran (kenapa 0,03 SOL
// pada >= 3 SOL riil). Satu round
// trip membayar fee tx tetap dua
// kali (0,000105 SOL per order =
// 0,00021 SOL) ditambah ~2,5% fee
// curve dua arah. Pada stake 0,03
// SOL itu ~0,7% tx + ~2,5% curve
// = ~3,2% dari stake; pada beli
// tipikal r2 ~0,007 SOL itu ~5-7%.
// Cap 1% reserve riil berarti beli
// 0,03 SOL butuh >= 3 SOL riil di
// curve — persis lantai minRqSol —
// jadi ukuran dan kedalaman adalah
// satu keputusan, bukan dua. Winner
// penuh (separuh di +6%, sisa di
// +15%) bersih ~+7% setelah friksi;
// stop-out penuh bersih ~-7%;
// partial lalu stop bersih ~-2%.
// Jadi edge harus datang dari
// memilih breather yang lari lagi,
// bukan dari sizing: ukuran flat
// membuat risiko tiap entry identik
// dan cap eksposur 0,5 SOL (5 slot
// utama x 0,03 SOL = maks 0,15 SOL)
// adalah pagar sungguhan, bukan
// hiasan.
//
// Ukuran flat 0,03 SOL per beli
// pertama (dibatasi cap 1%
// reserve riil).
//
// Exit — utuh atau sebagian:
//   - partial take-profit: jual
//     50% di +6% dari cost;
//   - sisanya keluar di +15%, atau
//     stop loss -4% terhadap sisa
//     cost, atau trailing stop 6%
//     setelah ter-arm di +6%;
//   - batas waktu keras 30 slot,
//     dan exit stale saat tidak ada
//     trade yang menyentuh koin
//     selama 10 slot;
//   - exit seketika saat creator
//     menjual atau satu sell
//     sebesar 1 SOL atau lebih
//     mendarat selagi bot memegang
//     posisi.
//
// Pacing guardrail: run harus
// berakhir dengan round trip
// >= 0,01 SOL di minimal 20 koin.
// Hanya ketika fill bot sendiri
// atau jumlah koinnya tertinggal
// dari pace yang dihitung dari
// waktu blok barulah bot membuka
// probe round trip kecil (beli
// probeSol, jual semuanya begitu
// belinya mendarat) di curve yang
// likuid, dan paling banyak satu
// probe dalam satu waktu, sampai
// kembali ke pace.
//
// Rem drawdown menghentikan entry
// baru (exit tetap jalan) begitu
// ekuitas bot turun 40% dari
// puncaknya, menjaga drawdown maks
// jauh di bawah cap 50%.
//
// Deterministik dari konstruksinya:
// tanpa jam, tanpa acak, iterasi
// hanya atas map berurutan sisipan
// yang diisi dari aliran batch.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Slot termuda sejak create saat beli dibolehkan. */
  minAge : number;
  /** Slot tertua saat beli pertama masih boleh diputuskan. */
  maxAge : number;
  /** Beli dev sendiri, SOL: bermodal, bukan paus. */
  minDevBuySol : number;
  maxDevBuySol : number;
  /** Buyer lain selain creator sebelum entry, batas bawah. */
  minBuyers : number;
  /** Buyer lain selain creator sebelum entry, batas atas. */
  maxBuyers : number;
  /** Aliran SOL bersih tape pembuka wajib lewati angka ini. */
  minNetSol : number;
  /** Harga kini vs harga create: bawah / atas. */
  minRunup : number;
  maxRunup : number;
  /** Puncak wajib setidaknya sejauh ini di atas create, lalu
   *  turun setidaknya sebesar ini dari puncak, baru breather. */
  minPeakRunup : number;
  minPullback : number;
  /** Lewati koin bila satu sell sejauh ini capai sekian SOL. */
  maxEarlySellSol : number;
  /** SOL riil curve saat entry wajib lewati lantai ini. */
  minRqSol : number;
  /** Beli flat SOL, dibatasi maxFirstSol (satu ukuran saja). */
  baseSol : number;
  maxFirstSol : number;
  /** Beli paling kecil yang masih layak dikirim. */
  minBuySol : number;
  /** Slippage beli bps; sell selalu dikirim di 10000. */
  buySlipBps : number;
  /** Partial take-profit: jual partSol di +partTp atas cost. */
  partTp : number;
  partSol : number;
  /** Exit buat sisa posisi. */
  takeProfit : number;
  stopLoss : number;
  trail : number;
  /** Trailing aktif begitu nilai capai cost * (1 + trailArm). */
  trailArm : number;
  /** Keluar sesudah dipegang sekian slot. */
  maxHold : number;
  /** Keluar bila tak ada trade menyentuh koin sekian slot. */
  staleSlots : number;
  /** Keluar bila satu sell minimal sekian SOL selagi dipegang. */
  bigSellSol : number;
  /** Slot tunggu setelah exit sebelum curve sama boleh dibeli lagi. */
  cooldown : number;
  /** Entry terbanyak tiap curve selama run. */
  maxEntries : number;
  /** Posisi utama terbanyak terbuka bersamaan (sisa caps.max_open_positions buat probe). */
  maxMain : number;
  /** Rem drawdown: stop entry baru begitu ekuitas di bawah puncak. */
  ddBrake : number;
  /**
   * Pacing guardrail: saat fill bot sendiri atau jumlah koin tertinggal
   * dari targetFills / targetCoins yang diskalakan porsi paceSecs yang
   * sudah lewat (waktu blok sejak batch pertama), bot buka probe round
   * trip kecil sampai kembali ke pace.
   */
  targetCoins : number;
  targetFills : number;
  paceSecs : number;
  probeSol : number;
  maxProbes : number;
  /** SOL terbanyak pada cost di semua posisi sekaligus. */
  maxExposureSol : number;
} // tutup Params

// Setting dagang. Dipilih dari penalaran atas jendela dev lalu
// dicek grade-local; tanpa tuning per koin atas tape final
// (tape itu belum ada).
export const DEFAULT_PARAMS : Params = {
  minAge : 2,
  maxAge : 20,
  minDevBuySol : 0.05,
  maxDevBuySol : 1.0,
  minBuyers : 3,
  maxBuyers : 12,
  minNetSol : 0.1,
  minRunup : 1.0,
  maxRunup : 1.3,
  minPeakRunup : 1.05,
  minPullback : 0.03,
  maxEarlySellSol : 0.3,
  minRqSol : 3.0,
  baseSol : 0.03,
  maxFirstSol : 0.03,
  minBuySol : 0.02,
  buySlipBps : 300,
  partTp : 0.06,
  partSol : 0.5,
  takeProfit : 0.15,
  stopLoss : 0.04,
  trail : 0.06,
  trailArm : 0.06,
  maxHold : 30,
  staleSlots : 10,
  bigSellSol : 1,
  cooldown : 120,
  maxEntries : 1,
  maxMain : 5,
  ddBrake : 0.4,
  targetCoins : 22,
  targetFills : 44,
  paceSecs : 14400,
  probeSol : 0.011,
  maxProbes : 1,
  maxExposureSol : 0.5,
}; // tutup DEFAULT_PARAMS

const LAMPORTS_PER_SOL = 1e9;
/** Fee curve tiap trade: kira-kira 0,95% protokol + 0,30% creator. */
const CURVE_FEE_FRAC = 0.0125;
const BPS_IN_ONE = 10000;

interface TapeTrade {
  atSlot : number;
  isBuy : boolean;
  solAmt : number;
  trader : string;
} // tutup TapeTrade

interface Tape {
  createdSlot : number | null;
  devAddr : string | null;
  /** Harga vq per vt ketika CreateEvent. */
  openPrice : number;
  /** Harga vq per vt tertinggi di tape sejak create. */
  highPrice : number;
  devSpentSol : number;
  devExited : boolean;
  backers : Set<string>;
  tape : TapeTrade[];
  entryCount : number;
  lastExitSlot : number;
  lastTouchSlot : number;
  /** Jangan beli lagi: sudah exit, tersaring permanen, atau tuntas. */
  finished : boolean;
} // tutup Tape

interface Held {
  openedSlot : number;
  peakClose : number;
  /** SOL dikirim lewat buy buat posisi ini, termasuk fee. */
  costSol : number;
  isExiting : boolean;
  /** Ada buy posisi ini yang terisi. */
  gotFill : boolean;
  /** Partial take-profit sudah diambil di posisi ini. */
  partDone : boolean;
  /** Nilai tutup batch terbaru: SOL, fee curve dan tx sudah dipotong. */
  latestClose : number;
} // tutup Held

export function createStrategy(p : Params = DEFAULT_PARAMS) : Bot {
  const tapeBook = new Map<Pubkey, Tape>();
  const openPos = new Map<Pubkey, Held>();
  /** Curve muda masih dalam jendela umur entry, urut pertama terlihat. */
  const watchlist = new Set<Pubkey>();
  /** Probe round trip berjalan, per mint: false saat beli, true sesudah jual. */
  const probeState = new Map<Pubkey, boolean>();
  /** Order bot sendiri terisi, dan koin tempat order itu (tutup harness dikecualikan). */
  let fillCount = 0;
  const coinSet = new Set<Pubkey>();
  let firstTime : number | null = null;
  let lastTime : number | null = null;
  /** Ekuitas puncak SOL (kas + nilai tutup posisi), buat rem drawdown. */
  let topEquity = 10;

  const getTape = (mint : Pubkey) : Tape => {
    const existing = tapeBook.get(mint);
    if (existing !== undefined) return existing;
    const fresh : Tape = {
      createdSlot : null,
      devAddr : null,
      openPrice : 0,
      highPrice : 0,
      devSpentSol : 0,
      devExited : false,
      backers : new Set(),
      tape : [],
      entryCount : 0,
      lastExitSlot : -1e12,
      lastTouchSlot : -1e12,
      finished : false,
    }; // tutup fresh
    tapeBook.set(mint, fresh);
    return fresh;
  }; // tutup getTape

  /** Sinyal entry dari tape pembuka launch di slot `slotNow`. Ukuran beli SOL, atau 0. */
  const sizeEntry = (tapeRec : Tape, slotNow : number, curPrice : number, realSol : number) : number => {
    const closedOut = tapeRec.finished;
    if (closedOut) return 0;
    const neverCreated = tapeRec.createdSlot === null;
    if (neverCreated) return 0;
    const ageSlots = slotNow - (tapeRec.createdSlot as number);
    const tooYoung = ageSlots < p.minAge;
    const tooOld = ageSlots > p.maxAge;
    if (tooYoung || tooOld) return 0;
    const overEntries = tapeRec.entryCount >= p.maxEntries;
    const inCooldown = slotNow - tapeRec.lastExitSlot < p.cooldown;
    if (overEntries || inCooldown) return 0;
    if (tapeRec.devExited) return 0;
    const devTooSmall = tapeRec.devSpentSol < p.minDevBuySol;
    const devTooBig = tapeRec.devSpentSol > p.maxDevBuySol;
    if (devTooSmall || devTooBig) return 0;
    const buyersTooFew = tapeRec.backers.size < p.minBuyers;
    const buyersTooMany = tapeRec.backers.size > p.maxBuyers;
    if (buyersTooFew || buyersTooMany) return 0;
    if (realSol < p.minRqSol) return 0;
    const noBase = tapeRec.openPrice <= 0;
    const noPeak = tapeRec.highPrice <= 0;
    if (noBase || noPeak) return 0;
    const runupNow = curPrice / tapeRec.openPrice;
    const runupLow = runupNow < p.minRunup;
    const runupHigh = runupNow > p.maxRunup;
    if (runupLow || runupHigh) return 0;
    // Beli di breather, bukan di spike: tape wajib pernah memuncak
    // setidaknya minPeakRunup di atas create, lalu turun setidaknya
    // minPullback dari puncak itu, sambil tetap di level create
    // atau di atasnya.
    const peakTooLow = tapeRec.highPrice < tapeRec.openPrice * p.minPeakRunup;
    if (peakTooLow) return 0;
    const stillNearPeak = curPrice > tapeRec.highPrice * (1 - p.minPullback);
    if (stillNearPeak) return 0;
    let netSol = 0;
    for (const tr of tapeRec.tape) {
      const bigEarlySell = !tr.isBuy && tr.solAmt >= p.maxEarlySellSol;
      if (bigEarlySell) return 0;
      const signed = tr.isBuy ? tr.solAmt : -tr.solAmt;
      netSol += signed;
    } // tutup loop tape
    if (netSol < p.minNetSol) return 0;
    // Ukuran flat: tanpa tier momentum, tanpa top-up per buyer. Tier
    // memberi hadiah ke koin paling dipompa — persis adverse
    // selection penguras ronde 2; entry breather cukup satu ukuran bersih.
    const flatSize = Math.min(p.baseSol, p.maxFirstSol);
    return flatSize;
  }; // tutup sizeEntry

  return { // buka bot
    onBatch(state : BotState, batch : Batch) : OrderInput[] {
      const slotNow = batch.slot;
      const dumpCoins = new Set<Pubkey>();
      const seenCoins = new Set<Pubkey>();
      for (const f of batch.fills) {
        const ownFill = f.status === 'filled' && !f.client_id.startsWith('_');
        if (ownFill) {
          fillCount++;
          coinSet.add(f.mint);
        } // tutup ownFill
      } // tutup loop fills
      for (const e of batch.events) {
        const hasTime = e.block_time !== null;
        if (hasTime) {
          if (firstTime === null) firstTime = e.block_time;
          const laterTime = lastTime === null || e.block_time > lastTime;
          if (laterTime) lastTime = e.block_time;
        } // tutup hasTime
        if (e.event === 'CreateEvent') {
          const rec = getTape(e.mint);
          rec.createdSlot = e.slot;
          rec.devAddr = e.creator;
          const startPx = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          rec.openPrice = startPx;
          rec.highPrice = startPx;
          rec.lastTouchSlot = e.slot;
          seenCoins.add(e.mint);
          watchlist.add(e.mint);
        } else if (e.event === 'TradeEvent') {
          const rec = getTape(e.mint);
          const solAmt = Number(e.sol_amount) / LAMPORTS_PER_SOL;
          const fromDev = rec.devAddr !== null && e.user === rec.devAddr;
          if (e.is_buy) { // trade beli
            if (fromDev) rec.devSpentSol += solAmt;
            else rec.backers.add(e.user);
          } else if (fromDev) {
            rec.devExited = true;
          } // tutup is_buy
          const pxNow = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          const newHigh = pxNow > rec.highPrice;
          if (newHigh) rec.highPrice = pxNow;
          rec.tape.push({ atSlot : e.slot, isBuy : e.is_buy, solAmt, trader : e.user });
          rec.lastTouchSlot = e.slot;
          seenCoins.add(e.mint);
          const heavySell = !e.is_buy && solAmt >= p.bigSellSol;
          if (heavySell) dumpCoins.add(e.mint);
        } else { // event selain create/trade
          const rec = getTape(e.mint);
          rec.finished = true;
        } // tutup event
      } // tutup loop events
      // Pangkas watchlist entry: curve keluar dari daftar begitu ia
      // selesai, tuntas, atau lebih tua dari jendela entry — jadi putusan
      // entry tetap diambil walau batch itu koinnya tanpa event.
      for (const mint of watchlist) {
        const rec = tapeBook.get(mint);
        const gone = rec === undefined;
        const finishedNow = rec !== undefined && rec.finished;
        const unborn = rec !== undefined && rec.createdSlot === null;
        const agedOut = rec !== undefined && rec.createdSlot !== null && slotNow - rec.createdSlot > p.maxAge;
        const dropIt = gone || finishedNow || unborn || agedOut;
        if (dropIt) watchlist.delete(mint);
      } // tutup pangkas watchlist
      const markBook = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingPerMint = new Map<Pubkey, number>();
      for (const po of state.pending.values()) {
        const prev = pendingPerMint.get(po.order.mint) ?? 0;
        pendingPerMint.set(po.order.mint, prev + 1);
      } // tutup loop pending

      const outOrders : OrderInput[] = [];
      const batchCap = state.hello.caps.max_orders_per_batch;
      const txFeeSol = Number(state.txFeeLamports()) / LAMPORTS_PER_SOL;

      // Nilai tutup posisi dipegang di reserve terbaru, SOL, sesudah fee.
      const closeVal = (mint : Pubkey) : number => {
        const position = state.positions.get(mint);
        const curveRec = state.curves.get(mint);
        const missing = position === undefined || curveRec === undefined;
        if (missing) return 0;
        const mark = markBook.get(mint);
        const vqSrc = mark ? mark.virtual_quote_reserves : (curveRec as NonNullable<typeof curveRec>).virtual_quote_reserves;
        const vtSrc = mark ? mark.virtual_token_reserves : (curveRec as NonNullable<typeof curveRec>).virtual_token_reserves;
        const vqNum = Number(vqSrc);
        const vtNum = Number(vtSrc);
        const tokenNum = Number((position as NonNullable<typeof position>).token_amount);
        const gross = ((tokenNum * vqNum) / (vtNum + tokenNum) / LAMPORTS_PER_SOL) * (1 - CURVE_FEE_FRAC) - txFeeSol;
        return gross;
      }; // tutup closeVal

      // Ekuitas buat rem drawdown: kas + nilai tutup tiap posisi dipegang.
      let equitySol = Number(state.cash) / LAMPORTS_PER_SOL;
      for (const mint of state.positions.keys()) {
        const valNow = closeVal(mint);
        const floored = Math.max(0, valNow);
        equitySol += floored;
      } // tutup loop ekuitas
      const abovePeak = equitySol > topEquity;
      if (abovePeak) topEquity = equitySol;
      const brakeActive = equitySol < topEquity * (1 - p.ddBrake);

      // Exit jalan duluan sebelum entry baru apa pun.
      for (const [mint, hold] of openPos) {
        const position = state.positions.get(mint);
        const curveRec = state.curves.get(mint);
        if (position === undefined) {
          const noPending = !pendingPerMint.has(mint);
          if (noPending) {
            openPos.delete(mint);
            const rec = getTape(mint);
            rec.finished = true;
            if (hold.gotFill) rec.lastExitSlot = slotNow;
            else rec.entryCount--;
          } // tutup noPending
          continue; // lanjut ke posisi berikut
        } // tutup posisi hilang
        hold.gotFill = true;
        const noCurve = curveRec === undefined || curveRec.complete;
        if (noCurve) continue;
        const valueNow = closeVal(mint);
        const costNow = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
        if (valueNow > hold.peakClose) hold.peakClose = valueNow;
        hold.latestClose = valueNow;
        const rec = getTape(mint);
        // Partial take-profit: jual partSol sekali saja begitu
        // naik partTp, lalu biarkan sisanya berjalan.
        const partReady = !hold.partDone && !hold.isExiting && costNow > 0 && valueNow >= costNow * (1 + p.partTp);
        if (partReady) {
          if (pendingPerMint.has(mint)) continue;
          if (outOrders.length >= batchCap) break;
          const partAmt = (BigInt(position.token_amount) * BigInt(Math.round(p.partSol * 100))) / 100n;
          const partPositive = partAmt > 0n;
          if (partPositive) {
            outOrders.push({ side : 'sell', mint, token_amount : partAmt, max_slippage_bps : 10000 });
            hold.partDone = true;
            continue;
          } // tutup partPositive
        } // tutup partReady
        let shouldExit = hold.isExiting;
        const hitTp = !shouldExit && valueNow >= costNow * (1 + p.takeProfit);
        if (hitTp) shouldExit = true;
        const hitStop = !shouldExit && valueNow < costNow * (1 - p.stopLoss);
        if (hitStop) shouldExit = true;
        const trailArmed = hold.peakClose >= costNow * (1 + p.trailArm);
        const hitTrail = !shouldExit && trailArmed && valueNow < hold.peakClose * (1 - p.trail);
        if (hitTrail) shouldExit = true;
        const heldTooLong = !shouldExit && slotNow - hold.openedSlot > p.maxHold;
        if (heldTooLong) shouldExit = true;
        const goneStale = !shouldExit && slotNow - rec.lastTouchSlot > p.staleSlots;
        if (goneStale) shouldExit = true;
        const devDumped = !shouldExit && rec.devExited;
        if (devDumped) shouldExit = true;
        const bigDump = !shouldExit && dumpCoins.has(mint);
        if (bigDump) shouldExit = true;
        if (!shouldExit) continue;
        hold.isExiting = true;
        if (pendingPerMint.has(mint)) {
          let sellPending = false;
          for (const po of state.pending.values()) {
            const sameMintSell = po.order.mint === mint && po.order.side === 'sell';
            if (sameMintSell) sellPending = true;
          } // tutup loop pending sell
          if (sellPending) continue;
        } // tutup pending exit
        if (outOrders.length >= batchCap) break;
        outOrders.push({ side : 'sell', mint, token_amount : position.token_amount, max_slippage_bps : 10000 });
      } // tutup loop exit

      // Probe round trip: jual semua probe begitu belinya mendarat.
      for (const [mint, alreadySelling] of probeState) {
        const position = state.positions.get(mint);
        const curveRec = state.curves.get(mint);
        if (position === undefined) {
          const noPending = !pendingPerMint.has(mint);
          if (noPending) probeState.delete(mint);
          continue; // lanjut ke probe berikut
        } // tutup probe hilang
        const blocked = curveRec === undefined || curveRec.complete || pendingPerMint.has(mint);
        if (blocked) continue;
        if (outOrders.length >= batchCap) break;
        outOrders.push({ side : 'sell', mint, token_amount : position.token_amount, max_slippage_bps : 10000 });
        const justBought = !alreadySelling;
        if (justBought) probeState.set(mint, true);
      } // tutup loop probe

      // Lalu entry, dilewati seluruhnya selama rem drawdown menyala.
      if (!brakeActive) {
        let freeSol = Number(state.freeCashLamports()) / LAMPORTS_PER_SOL;
        let openSlotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
        let mainSlotsLeft = p.maxMain - openPos.size;
        let exposureSol = 0;
        for (const [mint, hold] of openPos) {
          const heldCost = Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS_PER_SOL;
          const bigger = Math.max(hold.costSol, heldCost);
          exposureSol += bigger;
        } // tutup loop exposure
        for (const mint of watchlist) {
          if (outOrders.length >= batchCap) break;
          const curveRec = state.curves.get(mint);
          const noCurve = curveRec === undefined || curveRec.complete;
          if (noCurve) continue;
          const busy = openPos.has(mint) || pendingPerMint.has(mint) || probeState.has(mint);
          if (busy) continue;
          const noSlot = openSlotsLeft <= 0 || mainSlotsLeft <= 0;
          if (noSlot) continue;
          const rec = tapeBook.get(mint) as Tape;
          const curPx = Number(curveRec.virtual_quote_reserves) / Number(curveRec.virtual_token_reserves);
          const realSol = Number(curveRec.real_quote_reserves) / LAMPORTS_PER_SOL;
          const wantSol = sizeEntry(rec, slotNow, curPx, realSol);
          if (wantSol <= 0) continue;
          const capLamports = Math.floor(Number(state.maxBuyLamports(mint)));
          const capSolAmt = capLamports / LAMPORTS_PER_SOL;
          const roomLeft = p.maxExposureSol - exposureSol;
          let buyAmt = Math.min(capSolAmt, wantSol, roomLeft);
          const overFree = buyAmt > freeSol - txFeeSol;
          if (overFree) buyAmt = freeSol - txFeeSol;
          if (buyAmt < p.minBuySol) continue;
          const lamportAmt = BigInt(Math.floor(buyAmt * LAMPORTS_PER_SOL));
          outOrders.push({ side : 'buy', mint, quote_lamports : lamportAmt, max_slippage_bps : p.buySlipBps });
          freeSol -= buyAmt + txFeeSol;
          exposureSol += buyAmt;
          const newHold : Held = { openedSlot : slotNow, peakClose : 0, costSol : buyAmt, isExiting : false, gotFill : false, partDone : false, latestClose : 0 };
          openPos.set(mint, newHold);
          rec.entryCount++;
          watchlist.delete(mint);
          openSlotsLeft--;
          mainSlotsLeft--;
        } // tutup loop entry

        // Pacing guardrail: buka probe saat fill atau koin bot tertinggal dari pace.
        const probeRoom = probeState.size < p.maxProbes && openSlotsLeft > 0 && firstTime !== null && lastTime !== null;
        if (probeRoom) {
          const elapsed = (lastTime as number) - (firstTime as number);
          const paceFrac = Math.min(1, elapsed / p.paceSecs);
          const coinsBehind = coinSet.size < Math.ceil(p.targetCoins * paceFrac);
          const fillsBehind = fillCount < Math.ceil(p.targetFills * paceFrac);
          const behindPace = coinsBehind || fillsBehind;
          if (behindPace) {
            const minRealSol = (p.probeSol * BPS_IN_ONE) / state.hello.caps.max_order_bps_of_real_reserve;
            for (const mint of seenCoins) {
              const full = outOrders.length >= batchCap || probeState.size >= p.maxProbes;
              if (full) break;
              const busy = openPos.has(mint) || probeState.has(mint) || pendingPerMint.has(mint) || state.positions.has(mint);
              if (busy) continue;
              const coinOnlyGap = coinsBehind && !fillsBehind && coinSet.has(mint);
              if (coinOnlyGap) continue;
              const curveRec = state.curves.get(mint);
              const noCurve = curveRec === undefined || curveRec.complete;
              if (noCurve) continue;
              const realSolNow = Number(curveRec.real_quote_reserves) / LAMPORTS_PER_SOL;
              const tooThin = realSolNow < minRealSol * 1.5;
              if (tooThin) continue;
              const probeCost = p.probeSol + 2 * txFeeSol;
              const cantAfford = freeSol < probeCost;
              if (cantAfford) break;
              const probeLamports = BigInt(Math.floor(p.probeSol * LAMPORTS_PER_SOL));
              outOrders.push({ side : 'buy', mint, quote_lamports : probeLamports, max_slippage_bps : p.buySlipBps });
              probeState.set(mint, false);
              freeSol -= p.probeSol + txFeeSol;
            } // tutup loop probe buy
          } // tutup behindPace
        } // tutup probeRoom
      } // tutup brakeActive
      return outOrders;
    }, // tutup onBatch
  }; // tutup bot
} // akhir createStrategy
