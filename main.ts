// pump-fun-bot-sprint-bot-v4: a momentum-tier launch scalper for the
// agent.fun pump.fun replay (agent-fun/replay/v2). Buys strict,
// higher-conviction launches in their first few slots, sizes strong opens
// up, banks winners early and cuts losers fast, never holds long.
// Round 2 entry: retuned from the round-1 scalp (-0.106 SOL dev) after its
// losers bled out on a -7% stop and 40-slot holds.
// The grader runs `node /bot/main.ts`; the strategy lives in strategy.ts and
// the SDK shim is the kit's sdk/ts/makefun-bot.ts, vendored byte for byte.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const bot = createStrategy(DEFAULT_PARAMS);
const onDone = bot.onDone;
bot.onDone = (state, done) => {
  // Diagnostics go to stderr only; stdout carries replies, never logs.
  console.error(
    `scalp-v2 done: reason=${done.reason} cash=${state.cash} positions=${state.positions.size} curves=${state.curves.size}`,
  );
  return onDone?.(state, done);
};

await runBot(bot);
