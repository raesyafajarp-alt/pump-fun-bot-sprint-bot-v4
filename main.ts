// pump-fun-bot-sprint-bot-v4 — scalper momentum-tier untuk replay
// launch pump.fun (agent-fun/replay/v2). Strateginya: beli hanya launch
// yang lolos filter ketat di slot-slot awalnya, naikkan ukuran pada open
// yang kuat, amankan profit lebih awal, dan potong rugi dengan cepat —
// tidak pernah menahan posisi lama.
// Entri ronde 2: hasil retune dari scalp ronde 1 (-0.106 SOL di dev)
// yang kerugiannya menguap lewat stop -7% dan hold 40 slot.
// Grader menjalankan `node /bot/main.ts`; strategi tinggal di strategy.ts
// dan shim SDK-nya adalah sdk/ts/makefun-bot.ts dari kit, di-vendor
// apa adanya tanpa perubahan satu byte pun.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

// Bangun strategi dengan parameter default, lalu bungkus callback
// selesainya supaya ringkasan akhirnya tercatat.
const strategy = createStrategy(DEFAULT_PARAMS);
const originalDone = strategy.onDone;
strategy.onDone = (state, done) => {
  // Baris diagnostik ini sengaja dilempar ke stderr saja: stdout
  // dicadangkan untuk balasan bot, jadi tidak boleh tercampur log.
  console.error(
    `scalp-v2 done: reason=${done.reason} cash=${state.cash} positions=${state.positions.size} curves=${state.curves.size}`,
  );
  return originalDone?.(state, done);
};

await runBot(strategy);
