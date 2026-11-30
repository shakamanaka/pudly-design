// Probe: does `codex app-server` stream the schema-constrained final message as deltas?
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const schema = JSON.parse(readFileSync(new URL('../probe/schema.json', import.meta.url)));
const child = spawn('codex', ['app-server'], { stdio: ['pipe', 'pipe', 'pipe'] });
let buf = ''; let id = 0; const pending = new Map();
const counts = {}; const deltas = []; const t0 = Date.now(); const deltaTimes = [];
const send = (method, params) => new Promise((resolve, reject) => {
  const msg = { jsonrpc: '2.0', id: ++id, method, params };
  pending.set(msg.id, { resolve, reject });
  child.stdin.write(JSON.stringify(msg) + '\n');
});
const notify = (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
let finish;
const done = new Promise(r => { finish = r; });
child.stdout.on('data', chunk => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    let m; try { m = JSON.parse(line); } catch { console.log('non-json', line.slice(0, 120)); continue; }
    if (m.id !== undefined && pending.has(m.id) && (m.result !== undefined || m.error !== undefined)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      continue;
    }
    if (m.method) {
      counts[m.method] = (counts[m.method] ?? 0) + 1;
      if (m.method === 'item/agentMessage/delta') { deltas.push(m.params.delta); deltaTimes.push(Date.now() - t0); }
      if (m.method === 'turn/completed') finish(m.params);
      if (m.id !== undefined) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { decision: 'denied' } }) + '\n');
    }
  }
});
child.stderr.on('data', d => process.stderr.write(String(d).slice(0, 300)));
const timer = setTimeout(() => { console.log('TIMEOUT', counts); child.kill(); process.exit(1); }, 120000);

const init = await send('initialize', { clientInfo: { name: 'pudly-probe', title: 'Pudly probe', version: '0.0.0' }, capabilities: null });
console.log('initialized', Object.keys(init ?? {}));
notify('initialized');
const thread = await send('thread/start', { model: process.env.MODEL ?? 'gpt-6-luna', sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true, cwd: process.cwd() });
const threadId = thread?.thread?.id ?? thread?.threadId ?? thread?.id;
console.log('thread', threadId);
await send('turn/start', { threadId, input: [{ type: 'text', text: 'Return 6 operations with ids op1..op6 and short Spanish labels describing building a landing page step by step. Do not run commands.', text_elements: [] }], outputSchema: schema, effort: 'low' });
const completed = await done;
clearTimeout(timer);
const text = deltas.join('');
console.log('counts', counts);
console.log('delta count', deltas.length, 'first/last delta ms', deltaTimes[0], deltaTimes.at(-1), 'total ms', Date.now() - t0);
console.log('joined', JSON.stringify(text).slice(0, 300));
try { console.log('parses as JSON:', Array.isArray(JSON.parse(text).operations)); } catch (e) { console.log('parse failed', e.message); }
console.log('turn/completed keys', Object.keys(completed ?? {}), JSON.stringify(completed).slice(0, 300));
child.kill();
process.exit(0);
