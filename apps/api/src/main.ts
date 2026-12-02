import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config);
// Bind to loopback only: the web app proxies /api, and production sits behind a reverse proxy.
await app.listen({ port: config.API_PORT, host: '127.0.0.1' });
