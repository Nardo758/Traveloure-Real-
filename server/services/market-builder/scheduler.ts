/** 30-second in-process builder runner (defense-in-depth; the internal endpoint is authoritative). */
import { logger } from "../../infrastructure/logger";
import { runOneStep } from "./runner";

let timer: NodeJS.Timeout | null = null;
let running = false;

export const marketBuilderScheduler = {
  start() {
    if (process.env.NODE_ENV === "test" || timer) return;
    timer = setInterval(async () => {
      if (running) return;
      running = true;
      try { await runOneStep(); } catch (err: any) { logger.error({ err: err?.message }, "[market-builder] timer tick failed"); }
      finally { running = false; }
    }, 30_000);
    timer.unref?.();
  },
  stop() { if (timer) clearInterval(timer); timer = null; },
};
