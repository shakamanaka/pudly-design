import { isAbsolute } from 'node:path';
import { finished } from 'node:stream/promises';
import { NativeExporter } from '../src/adapters/export/native';
import { LocalDesignPersistence, PersistenceError } from '../src/adapters/persistence/local-files';
import { ApplicationError, ProjectService } from '../src/application/project-service';
import { CodingAgentError } from '../src/domain/agent-error';
import type { CodingAgent } from '../src/domain/types';

const VERSION = 1;
const MAX_FRAME = 8 * 1024 * 1024;
const MAX_BODY = 1024 * 1024;
const REQUEST_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const offlineAgent: CodingAgent = {
  execute() { throw new CodingAgentError('provider.unavailable', 'Generation is unavailable in the desktop prototype.'); },
  async cancel() {},
  async getStatus(runId) { return { runId, state: 'FAILED' }; },
};

type RecordValue = Record<string, unknown>;
type Reply = { status: number; body: unknown };
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const failure = (status: number, code: string, message: string): Reply => ({ status, body: { error: { code, message } } });

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function fields(value: unknown, keys: string[]): RecordValue {
  if (!isRecord(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new ApplicationError('request.invalid_shape', 'Request fields are invalid.');
  }
  return value;
}
function revision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApplicationError('revision.invalid', 'Expected revision must be a non-negative safe integer.');
  }
  return value;
}

async function dispatch(service: ProjectService, method: string, path: string, input: unknown): Promise<Reply> {
  switch (method + ' ' + path) {
    case 'GET /capabilities': return ok(service.getCapabilities());
    case 'GET /project': return ok({ project: service.getProject() });
    case 'GET /projects': return ok({ projects: await service.listProjects() });
    case 'POST /project/new': {
      const { name } = fields(input, ['name']);
      if (typeof name !== 'string') throw new ApplicationError('project.name', 'Enter a project name.');
      return ok({ project: await service.createProject(name) }, 201);
    }
    case 'POST /operations': {
      const { batch } = fields(input, ['batch']);
      const result = await service.apply(batch);
      if (result.result.status !== 'rejected') return ok(result);
      return ok(result, result.result.diagnostics.some(item => item.code === 'revision.conflict') ? 409 : 422);
    }
    case 'POST /history/undo':
    case 'POST /history/redo': {
      const expected = revision(fields(input, ['expectedRevision']).expectedRevision);
      return ok({ project: path.endsWith('/undo') ? await service.undo(expected) : await service.redo(expected) });
    }
    case 'POST /snapshots': {
      const { label, expectedRevision } = fields(input, ['label', 'expectedRevision']);
      if (typeof label !== 'string') throw new ApplicationError('request.invalid_shape', 'Snapshot label must be a string.');
      return ok({ project: await service.snapshot(label, revision(expectedRevision)) });
    }
    case 'POST /export': {
      if (fields(input, ['target']).target !== 'native') return failure(422, 'export.unavailable', 'The desktop prototype supports native JSON export.');
      return ok(await service.export('native'));
    }
  }
  const project = /^\/projects\/([A-Za-z0-9_-]{1,128})(?:\/(preview|open))?$/.exec(path);
  if (project?.[1]) {
    const id = project[1];
    const action = project[2];
    if (method === 'GET' && action === 'preview') return ok({ document: await service.previewProject(id) });
    if (method === 'POST' && action === 'open') {
      fields(input, []);
      return ok({ project: await service.openProject(id) });
    }
    if (method === 'DELETE' && !action) return ok({ deleted: true, project: await service.removeProject(id) });
  }
  const snapshot = /^\/snapshots\/([A-Za-z0-9_-]{1,128})\/restore$/.exec(path);
  if (snapshot?.[1] && method === 'POST') {
    return ok({ project: await service.restore(snapshot[1], revision(fields(input, ['expectedRevision']).expectedRevision)) });
  }
  return failure(404, 'route.not_found', 'This action is unavailable in the desktop prototype.');
}

function mapError(error: unknown): Reply {
  if (error instanceof ApplicationError || error instanceof PersistenceError) {
    const status = error.code === 'revision.conflict' || error.code === 'project.lock' ? 409 :
      error.code === 'project.missing' || error.code === 'snapshot.missing' ? 404 :
      error.code === 'request.invalid_shape' || error.code === 'revision.invalid' ? 400 : 422;
    const message = error instanceof PersistenceError ? 'The operation could not be completed in desktop storage.' : error.message;
    return failure(status, error.code, message);
  }
  return failure(500, 'desktop.request_failed', 'The desktop engine could not complete the operation.');
}

async function send(value: unknown): Promise<void> {
  const line = JSON.stringify(value) + '\n';
  await new Promise<void>((resolve, reject) => {
    process.stdout.write(line, error => error ? reject(error) : resolve());
  });
}

async function handle(service: ProjectService, frame: Buffer): Promise<void> {
  const request: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(frame));
  if (!isRecord(request) || typeof request.id !== 'string' || !REQUEST_ID.test(request.id)) throw new Error('Invalid frame.');
  const { id, version, method, path, body } = request;
  let reply: Reply;
  if (version !== VERSION || typeof method !== 'string' || !['GET', 'POST', 'DELETE'].includes(method) ||
      typeof path !== 'string' || path.length > 256 ||
      Object.keys(request).some(key => !['id', 'version', 'method', 'path', 'body'].includes(key)) ||
      (method === 'POST') !== Object.hasOwn(request, 'body')) {
    reply = failure(400, 'request.invalid_shape', 'Invalid desktop request.');
  } else if (body !== undefined && Buffer.byteLength(JSON.stringify(body)) > MAX_BODY) {
    reply = failure(413, 'request.too_large', 'The desktop request exceeds the size limit.');
  } else {
    try { reply = await dispatch(service, method, path, body); }
    catch (error) { reply = mapError(error); }
  }
  const response = { version: VERSION, id, ...reply };
  if (Buffer.byteLength(JSON.stringify(response)) >= MAX_FRAME) {
    await send({ version: VERSION, id, ...failure(413, 'desktop.response_too_large', 'This result exceeds the prototype transfer limit. Changes may already be saved. Projects with large histories require the full desktop transport.') });
  } else {
    await send(response);
  }
}

async function run(dataDirectory: string | undefined): Promise<void> {
  if (!dataDirectory || !isAbsolute(dataDirectory)) throw new Error('An absolute data directory is required.');
  const service = await ProjectService.open(new LocalDesignPersistence(dataDirectory), offlineAgent);
  service.registerExporter('native', new NativeExporter());
  await send({ version: VERSION, ready: true });

  let pieces: Buffer[] = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk as Uint8Array);
    let start = 0;
    while (start < bytes.length) {
      const newline = bytes.indexOf(10, start);
      const end = newline === -1 ? bytes.length : newline;
      length += end - start;
      if (length >= MAX_FRAME) throw new Error('Frame exceeds the limit.');
      pieces.push(bytes.subarray(start, end));
      if (newline === -1) break;
      await handle(service, Buffer.concat(pieces, length));
      pieces = [];
      length = 0;
      start = end + 1;
    }
  }
  if (length !== 0) throw new Error('Incomplete frame.');
}

void run(process.argv[2]).catch(async () => {
  process.exitCode = 1;
  process.stdin.destroy();
  process.stderr.end('Pudly desktop prototype engine stopped.\n');
  await finished(process.stderr).catch(() => {});
});
