import { serve } from '@hono/node-server';
import { readdirSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from './app';
import { openLocalCatalog } from './providers/local/catalog';
import { createProviderRegistry } from './providers/registry';
import { createSecrets, readEnvFile } from './providers/secrets';
import type { ProviderRegistry } from './providers/types';
import type { ServerConfig } from './config';
import { SceneStore } from './store';
import { attachWebSocket } from './ws';

export interface RunningServer {
  store: SceneStore;
  server: Server;
  port: number;
  url: string;
  close(): Promise<void>;
}

/** The personal models folder exists and holds at least one model folder (an empty folder adds no provider chip). */
function hasPersonalModels(dir: string): boolean {
  try {
    return readdirSync(dir, { withFileTypes: true }).some((e) => e.isDirectory());
  } catch {
    return false;
  }
}

export async function startServer(config: ServerConfig, options: { providers?: ProviderRegistry } = {}): Promise<RunningServer> {
  const secrets = createSecrets(process.env, readEnvFile(config.envLocalFile));
  const store = await SceneStore.open(config);
  // FLAT_PROVIDERS empty (default): no provider module is imported.
  // The local catalogue (if you built one) is searched first; it is data on disk, not provider code, so nothing is imported or fetched for it.
  const local = options.providers || !config.localCatalogDir ? undefined : await openLocalCatalog(config.localCatalogDir, { log: config.log });
  // The personal provider reads local files only (no network): enabled when the folder exists. It is a folder you made, not provider code from a shop.
  const personal = config.personalModelsDir && hasPersonalModels(config.personalModelsDir) ? config.personalModelsDir : undefined;
  const enabled = personal && !config.providers.includes('personal') ? [...config.providers, 'personal'] : config.providers;
  const providers = options.providers ?? (await createProviderRegistry({ enabled, log: config.log, secrets, ...(local ? { local } : {}), ...(personal ? { personalDir: personal } : {}) }));
  const app = createApp(store, config, providers, { redact: secrets.redact });
  const server = await new Promise<Server>((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, () => resolve(s as Server));
    s.once('error', reject);
  });
  const ws = attachWebSocket(server, store, config);
  const port = (server.address() as AddressInfo).port;
  return {
    store,
    server,
    port,
    url: `http://${config.host}:${port}`,
    async close() {
      ws.close();
      server.closeAllConnections?.();
      await new Promise<void>((r) => server.close(() => r()));
      await store.close();
    },
  };
}
