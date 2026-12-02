// One collector/forecast/score tick. Run every 30 minutes by a systemd timer (or by hand).
import { runTick } from '../core/cron';
import { db, requireEnv } from './env';

await runTick(
  { DB: db(), CG_API_KEY: requireEnv('CG_API_KEY'), AV_API_KEY: process.env.AV_API_KEY },
  Date.now(),
);
