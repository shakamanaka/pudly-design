// Live check of the app-server transport isolation (uses the local Codex login; tiny prompts).
// Run: npx tsx tooling/codex-app-server-isolation-check.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  appServerIsolationArgs, createAppServerTransport, prepareIsolatedCodexHome, verifyIsolation,
} from '../src/adapters/codex/app-server-transport.ts';

const model = process.env.MODEL ?? 'gpt-6-luna';
const dir = await mkdtemp(join(tmpdir(), 'pudly-appserver-'));
const home = await prepareIsolatedCodexHome(join(dir, 'codex-home'));
const schema = {
  type: 'object', additionalProperties: false, required: ['operations'],
  properties: { operations: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'label'], properties: { id: { type: 'string' }, label: { type: 'string' } } } } },
};

try {
  console.log('isolation args:', JSON.stringify(appServerIsolationArgs()));
  const baseline = await verifyIsolation({ args: [], model, cwd: dir });
  console.log('baseline (no isolation):', baseline.startupNotifications, 'notifications;', baseline.mcpServersStarted.join(',') || '(none)');
  const argsOnly = await verifyIsolation({ model, cwd: dir });
  console.log('isolation args, user CODEX_HOME:', argsOnly.startupNotifications, 'notifications;', argsOnly.mcpServersStarted.join(',') || '(none)');
  const full = await verifyIsolation({ model, cwd: dir, codexHome: home });
  console.log('isolation args + isolated CODEX_HOME:', full.startupNotifications, 'notifications;', full.mcpServersStarted.join(',') || '(none)');

  async function turn(prompt, label) {
    const itemTypes = {};
    const transport = createAppServerTransport({
      codexHome: home,
      observe: (method, params) => {
        if (method === 'item/started' && params.item && typeof params.item === 'object') itemTypes[params.item.type] = (itemTypes[params.item.type] ?? 0) + 1;
      },
    });
    let deltas = 0; let text = ''; let usage; const t0 = Date.now(); let firstDelta;
    for await (const event of transport.runTurn({ prompt, schema, model, effort: 'low', cwd: dir, timeoutMs: 120_000 })) {
      if (event.type === 'delta') { deltas += 1; firstDelta ??= Date.now() - t0; }
      if (event.type === 'usage') usage = event.usage.total;
      if (event.type === 'final') text = event.text;
    }
    console.log(`[${label}] deltas=${deltas} firstDeltaMs=${firstDelta} totalMs=${Date.now() - t0} items=${JSON.stringify(itemTypes)} usage=${JSON.stringify(usage)}`);
    console.log(`[${label}] final=${text.slice(0, 160)}`);
    try { console.log(`[${label}] valid JSON, operations:`, JSON.parse(text).operations.length); } catch { console.log(`[${label}] final is not valid JSON`); }
    return { deltas, itemTypes };
  }
  await turn('Return 4 operations with ids op1..op4 and short labels for building a landing page. Do not run commands.', 'tiny');
  await turn('First run the shell command `expr 48211 \* 977` and report its numeric output as the label of operation op1. Then return that single operation.', 'shell-probe');
} finally {
  await rm(dir, { recursive: true, force: true });
}
