import { config } from './config.js';
import { createApp } from './app.js';
import { outbox } from './outbox.js';

const { gameServer } = createApp();
await outbox.start();
await gameServer.listen(config.port);
console.log(`Last Card server on :${config.port}${config.devAuth ? ' (DEV_AUTH on: unsigned dev tokens accepted)' : ''}`);

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, async () => {
    outbox.stop();
    await gameServer.gracefullyShutdown(false).catch(() => {});
    process.exit(0);
  });
}
