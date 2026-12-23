import dotenv from 'dotenv';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../.env') });
dotenv.config();
import { createApp } from './app.js';
import { getConfig } from './config/env.js';
import { closeDb } from './db/client.js';
import { closeRedis } from './shared/redis.js';
import { JourneyWsGateway } from './modules/journey-monitoring/ws.js';
import { createLogger } from './shared/logger.js';

const cfg = getConfig();
const logger = createLogger();

let wsGateway: JourneyWsGateway | null = null;
const app = createApp({ getWsGateway: () => wsGateway });
const server = createServer(app);
wsGateway = new JourneyWsGateway(server, logger);

server.listen(cfg.API_PORT, () => {
  logger.info({ port: cfg.API_PORT, env: cfg.NODE_ENV }, 'ChargePilot API listening');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Shutting down gracefully');
  wsGateway?.close();
  server.close(async () => {
    await Promise.all([closeDb(), closeRedis()]);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
