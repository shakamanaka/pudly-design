import { CodingAgentError } from '../src/domain/agent-error';
import { LocalProviderConnectionService } from '../src/adapters/providers';
import type { ProviderConnectionService } from '../src/domain/providers';
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GENERATION_TIMEOUT_MS } from "../src/adapters/codex/index";
import { NativeExporter } from "../src/adapters/export/native";
import { FigmaExporter } from "../src/adapters/export/figma";
import { VueExporter } from '../src/adapters/export/vue';
import { BundledExporter } from '../src/adapters/export/bundle';
import { LocalDesignPersistence } from "../src/adapters/persistence/local-files";
import { LocalAgentRunStore } from "../src/adapters/persistence/local-run-store";
import { LocalRunArtifactStore } from "../src/adapters/persistence/local-run-artifacts";
import { LocalImageBank } from "../src/adapters/image-bank/local-image-bank";
import { ProjectService } from "../src/application/project-service";
import { createLocalApiHandler, DEFAULT_LOCAL_PORT } from "./router";
import { ProviderSelectionRequiredAgent } from "../src/adapters/providers/selection-required-agent";

export type LocalServerOptions = { dataDirectory?: string; staticDirectory?: string; providers?: ProviderConnectionService; port?: number; imageBankDirectory?: string };

/** Resolve the listen port: explicit option, then PUDLY_PORT, then 5174. */
export function resolvePort(option?: number, env: string | undefined = process.env.PUDLY_PORT): number {
  const raw: unknown = option ?? (env === undefined || env.trim() === "" ? DEFAULT_LOCAL_PORT : /^[0-9]+$/.test(env.trim()) ? Number(env.trim()) : Number.NaN);
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 65535) throw new RangeError("Pudly port must be an integer from 1 through 65535 (set PUDLY_PORT or the port option).");
  return raw;
}
const MIN_GENERATION_TIMEOUT_MS = 30_000;
const MAX_GENERATION_TIMEOUT_MS = 600_000;

export function generationTimeoutFromEnvironment(value = process.env.CODEX_DESIGN_GENERATION_TIMEOUT_MS): number {
  if (value === undefined || value.trim() === "") return DEFAULT_GENERATION_TIMEOUT_MS;
  if (!/^[0-9]+$/.test(value)) throw new RangeError("CODEX_DESIGN_GENERATION_TIMEOUT_MS must be an integer from 30000 through 600000.");
  const timeout = Number(value);
  if (!Number.isSafeInteger(timeout) || timeout < MIN_GENERATION_TIMEOUT_MS || timeout > MAX_GENERATION_TIMEOUT_MS) {
    throw new RangeError("CODEX_DESIGN_GENERATION_TIMEOUT_MS must be an integer from 30000 through 600000.");
  }
  return timeout;
}

/** Preserve editor access when connection metadata cannot be recovered; never route to a fallback account. */
export async function openProviderRegistry(dataDirectory: string): Promise<ProviderConnectionService> {
  try { return await LocalProviderConnectionService.open(dataDirectory); }
  catch {
    const unavailable = () => Promise.reject(new CodingAgentError('provider.recovery', 'Saved provider connections could not be recovered. Their files were preserved. Design editing remains available; provider generation is disabled until the connection data is repaired.'));
    return { list: unavailable, create: unavailable, update: unavailable, delete: unavailable, verify: unavailable, catalog: unavailable, resolve: unavailable, cleanupStatus: unavailable };
  }
}

export async function startServer(options: LocalServerOptions = {}): Promise<ReturnType<typeof createServer>> {
  const port = resolvePort(options.port);
  const root = process.cwd();
  // PUDLY_DATA_DIR selects a separate library (for example a clean demo library) without touching the default one.
  const dataDirectory = options.dataDirectory ?? (process.env.PUDLY_DATA_DIR?.trim() ? resolve(process.env.PUDLY_DATA_DIR.trim()) : join(root, ".codex-design", "projects"));
  const persistence = new LocalDesignPersistence(dataDirectory);
  const providers = options.providers ?? await openProviderRegistry(join(dataDirectory, "provider-connections"));
  const agent = new ProviderSelectionRequiredAgent();
  const runsDirectory = join(dataDirectory, "runs");
  const service = await ProjectService.open(persistence, agent, new LocalAgentRunStore(runsDirectory), providers, new LocalRunArtifactStore(runsDirectory));
  const imageBank = new LocalImageBank(options.imageBankDirectory ?? join(fileURLToPath(new URL("..", import.meta.url)), "image-bank"));
  service.setImageBank(imageBank);
  service.registerExporter("native", new NativeExporter(imageBank));
  service.registerExporter("figma", new FigmaExporter());
  service.registerExporter('vue', new BundledExporter(new VueExporter(imageBank), 'pudly-vue.zip'));
  const dist = options.staticDirectory ?? join(root, "dist");
  const server = createServer(createLocalApiHandler(service, { ...(existsSync(dist) ? { staticDirectory: dist } : {}), providers, port, imageBank }));
  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolveListen();
    });
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void startServer().then((server) => {
    server.on("error", (error) => {
      process.stderr.write("Local server failed: " + error.message + "\n");
      process.exitCode = 1;
    });
    const address = server.address();
    process.stdout.write(`Pudly server listening on http://127.0.0.1:${typeof address === "object" && address ? address.port : resolvePort()}\n`);
  }).catch((error: unknown) => {
    process.stderr.write("Could not start Pudly server: " + (error instanceof Error ? error.message : "unknown error") + "\n");
    process.exitCode = 1;
  });
}
