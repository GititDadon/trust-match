import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { logger } from './lib/logger.js';
import { startRouteListener, stopRouteListener } from './domain/routing.js';
import { startWorker, stopWorker } from './jobs/queue.js';
import { startScheduler, stopScheduler } from './jobs/automations.js';
import { flushEvents, recoverSpooledEvents } from './domain/events.js';
import { initProviders } from './providers/registry.js';

// Refuse to start with an unknown, unapproved or incomplete external provider configuration.
try {
  initProviders();
} catch (e) {
  logger.fatal((e as Error).message);
  process.exit(1);
}

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info({ port: config.port, url: config.publicBaseUrl }, `${config.brandName} API listening`);
});
void recoverSpooledEvents(); // events spooled to disk during an earlier database outage
await startRouteListener().catch((e) => logger.warn(e, 'route listener unavailable; using TTL cache only'));
if (config.runJobs) {
  startWorker();
  startScheduler();
}

async function shutdown(sig: string) {
  logger.info({ sig }, 'shutting down');
  stopScheduler();
  stopWorker();
  server.close();
  await stopRouteListener();
  await flushEvents().catch(() => undefined);
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
