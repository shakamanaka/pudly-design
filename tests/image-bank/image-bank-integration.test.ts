import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mount } from '@vue/test-utils';
import { unzipSync, strFromU8 } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalImageBank } from '../../src/adapters/image-bank/local-image-bank';
import { buildResponseSchema } from '../../src/adapters/codex/protocol';
import { BundledExporter } from '../../src/adapters/export/bundle';
import { NativeExporter } from '../../src/adapters/export/native';
import { VueExporter } from '../../src/adapters/export/vue';
import { ProjectService } from '../../src/application/project-service';
import { createDocument, createNodeBase, validateDocument } from '../../src/domain';
import type { ImageNode, Operation } from '../../src/domain/types';
import { createLocalApiHandler, type LocalApiService } from '../../server/router';
import BankImage from '../../src/ui/components/BankImage.vue';
import { primeImageBank, resetImageBank } from '../../src/ui/image-bank';
import { MemoryPersistence, StepAgent } from '../application/run-observability-fixtures';

const roots: string[] = [];
const servers: Array<ReturnType<typeof createServer>> = [];
afterEach(async () => {
  resetImageBank();
  await Promise.all(servers.splice(0).map(server => new Promise(done => server.close(done))));
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const GOOD = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const entryFor = (id: string, bytes: Uint8Array, extra: Record<string, unknown> = {}) => ({
  id, file: `${id}.jpg`, theme: 'niebla', width: 960, height: 640, orientation: 'landscape', alt: `Alt ${id}`, tags: ['niebla', 'montana'], dominant: '#334455',
  license: 'CC0 1.0', creator: 'Ana Pérez', sourceUrl: `https://stocksnap.io/photo/${id}`, openverseId: 'x', downloadUrl: `https://cdn.stocksnap.io/${id}.jpg`, sha256: sha(bytes), ...extra,
});

/** good (verified), tampered (sha mismatch), gone (file missing). */
async function fixtureBank(): Promise<{ root: string; bank: LocalImageBank }> {
  const root = await mkdtemp(join(tmpdir(), 'pudly-bank-'));
  roots.push(root);
  await mkdir(join(root, 'files'));
  await writeFile(join(root, 'files', 'good.jpg'), GOOD);
  await writeFile(join(root, 'files', 'tampered.jpg'), new Uint8Array([9, 9, 9]));
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ version: 1, images: [entryFor('good', GOOD), entryFor('tampered', GOOD), entryFor('gone', GOOD)] }));
  return { root, bank: new LocalImageBank(root) };
}

describe('LocalImageBank', () => {
  it('verifies sha256 once and exposes only verified entries', async () => {
    const { bank } = await fixtureBank();
    expect(bank.entries().map(entry => entry.id)).toEqual(['good']);
    expect(bank.catalog().map(entry => [entry.id, entry.available])).toEqual([['good', true], ['tampered', false], ['gone', false]]);
    expect(JSON.stringify(bank.catalog())).not.toMatch(/downloadUrl|cdn\.stocksnap|sha256/);
    expect(bank.read('bank:good')?.bytes).toEqual(GOOD);
    expect(bank.read('bank:tampered')).toBeUndefined();
    expect(bank.read('bank:gone')).toBeUndefined();
    expect(bank.readFile('good.jpg')).toEqual(GOOD);
    expect(bank.readFile('tampered.jpg')).toBeUndefined();
  });
  it('treats a missing or corrupt manifest as an empty bank', async () => {
    const root = await mkdtemp(join(tmpdir(), 'pudly-bank-'));
    roots.push(root);
    expect(new LocalImageBank(join(root, 'nope')).entries()).toEqual([]);
    await writeFile(join(root, 'manifest.json'), '{not json');
    expect(new LocalImageBank(root).catalog()).toEqual([]);
  });
});

function get(port: number, path: string): Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method: 'GET', path, headers: { host: '127.0.0.1:5174' } }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function startRouter(bank?: LocalImageBank): Promise<number> {
  const service = { getProject: () => null } as unknown as LocalApiService;
  const server = createServer(createLocalApiHandler(service, { ...(bank ? { imageBank: bank } : {}) }));
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

describe('image bank routes', () => {
  it('lists the catalog without download URLs and marks availability', async () => {
    const { bank } = await fixtureBank();
    const port = await startRouter(bank);
    const response = await get(port, '/api/image-bank');
    expect(response.status).toBe(200);
    const text = response.body.toString('utf8');
    expect(text).not.toMatch(/downloadUrl|cdn\.stocksnap|sha256/);
    const { images } = JSON.parse(text) as { images: Array<{ id: string; available: boolean }> };
    expect(images.map(image => [image.id, image.available])).toEqual([['good', true], ['tampered', false], ['gone', false]]);
  });
  it('returns an empty list when no bank is configured', async () => {
    const response = await get(await startRouter(), '/api/image-bank');
    expect(JSON.parse(response.body.toString('utf8'))).toEqual({ images: [] });
  });
  it('serves verified files read-only with immutable caching', async () => {
    const { bank } = await fixtureBank();
    const response = await get(await startRouter(bank), '/image-bank/files/good.jpg');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('image/jpeg');
    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(response.body)).toEqual(GOOD);
  });
  it('answers 404 for unverified, missing, malformed, traversal and listing requests', async () => {
    const { bank } = await fixtureBank();
    const port = await startRouter(bank);
    for (const path of [
      '/image-bank/files/tampered.jpg', '/image-bank/files/gone.jpg', '/image-bank/files/', '/image-bank/files', '/image-bank/', '/image-bank/manifest.json',
      '/image-bank/files/GOOD.jpg', '/image-bank/files/good.png', '/image-bank/files/../manifest.json', '/image-bank/files/%2e%2e/manifest.json',
      '/image-bank/files/..%2fmanifest.json', '/image-bank/files/good.jpg/extra', `/image-bank/files/${'a'.repeat(41)}.jpg`,
    ]) expect((await get(port, path)).status, path).toBe(404);
  });
});

describe('response schema and offered ids', () => {
  const kinds = (schema: unknown) => JSON.stringify(schema).includes('"image"');
  it('advertises image nodes only when ids are offered, constrained to those ids', () => {
    expect(kinds(buildResponseSchema(['node.create']))).toBe(false);
    const schema = JSON.stringify(buildResponseSchema(['node.create'], { imageAssetIds: ['bank:good'] }));
    expect(schema).toContain('"image"');
    expect(schema).toContain('bank:good');
  });
  it('rejects a created image whose bank id was not offered', async () => {
    const bank = (await fixtureBank()).bank;
    const image: ImageNode = { ...createNodeBase('photo', 'Photo'), kind: 'image', assetId: 'bank:made-up', fit: 'cover' };
    const agent = new StepAgent([request => ({ operations: [{ type: 'node.create', node: image, pageId: request.documentFragment.page!.id, index: 0 } as Operation] })]);
    const service = await ProjectService.open(new MemoryPersistence(), agent);
    service.setImageBank(bank);
    await service.createProject('Bank');
    const { runId } = await service.startRun('niebla montana', [], 0);
    for (let tick = 0; tick < 2000 && !['FAILED', 'COMMITTED', 'RENDERING'].includes(service.getRun(runId).run.state); tick += 1) await new Promise(resolve => setTimeout(resolve, 1));
    const { run } = service.getRun(runId);
    expect(run.state).toBe('FAILED');
    expect(JSON.stringify(run.validationResults)).toContain('agent.image-asset');
    expect(agent.requests[0]!.imageBank?.offered.map(offer => offer.id)).toEqual(['good']);
  });
});

function imageDocument(assetId: string) {
  const document = createDocument('Bank export');
  const photo: ImageNode = { ...createNodeBase('photo', 'Niebla al amanecer'), kind: 'image', assetId, fit: 'cover' };
  document.nodes.photo = photo;
  document.pages.page_1!.rootNodeIds.push('photo');
  return document;
}

describe('exports', () => {
  it('Vue export bundles used files, references them by relative path and writes ATTRIBUTION.md', async () => {
    const { bank } = await fixtureBank();
    const result = await new VueExporter(bank).export(imageDocument('bank:good'));
    expect(result.status).toBe('succeeded');
    const names = result.artifacts.map(artifact => artifact.name);
    expect(names).toContain('src/assets/image-bank/good.jpg');
    expect(names).toContain('ATTRIBUTION.md');
    const file = result.artifacts.find(artifact => artifact.name === 'src/assets/image-bank/good.jpg')!;
    expect(file.encoding).toBe('base64');
    expect(Buffer.from(file.contents, 'base64')).toEqual(Buffer.from(GOOD));
    const attribution = result.artifacts.find(artifact => artifact.name === 'ATTRIBUTION.md')!.contents;
    expect(attribution).toContain('bank:good');
    expect(attribution).toContain('CC0 1.0');
    expect(attribution).toContain('Ana Pérez');
    expect(attribution).toContain('https://stocksnap.io/photo/good');
    expect(result.artifacts.find(artifact => artifact.name === 'src/image-assets.ts')!.contents).toContain("'./assets/image-bank/good.jpg'");
    expect(result.artifacts.find(artifact => artifact.name === 'src/DesignNode.vue')!.contents).toContain('<img');
    const zip = unzipSync(Uint8Array.from(Buffer.from((await new BundledExporter(new VueExporter(bank), 'x.zip').export(imageDocument('bank:good'))).artifacts[0]!.contents, 'base64')));
    expect(Object.keys(zip)).toContain('src/assets/image-bank/good.jpg');
    expect(strFromU8(zip['ATTRIBUTION.md']!)).toContain('bank:good');
    // Deterministic.
    expect(await new VueExporter(bank).export(imageDocument('bank:good'))).toEqual(result);
  });
  it('Vue export keeps a degraded placeholder when the file is not verified', async () => {
    const { bank } = await fixtureBank();
    const result = await new VueExporter(bank).export(imageDocument('bank:tampered'));
    expect(result.status).toBe('partial');
    expect(result.artifacts.map(artifact => artifact.name)).not.toContain('ATTRIBUTION.md');
  });
  it('native export keeps a pure document and adds a sibling image-bank.json provenance manifest', async () => {
    const { bank } = await fixtureBank();
    const result = await new NativeExporter(bank).export(imageDocument('bank:good'));
    const document = JSON.parse(result.artifacts.find(a => a.name === 'design.codex.json')!.contents) as Record<string, unknown> & { nodes: Record<string, { assetId: string }> };
    expect(document.nodes.photo!.assetId).toBe('bank:good');
    expect(document).not.toHaveProperty('imageBank');
    expect(validateDocument(document).ok).toBe(true);
    const provenance = JSON.parse(result.artifacts.find(a => a.name === 'image-bank.json')!.contents) as { imageBank: unknown };
    expect(provenance.imageBank).toEqual([{ id: 'bank:good', license: 'CC0 1.0', creator: 'Ana Pérez', sourceUrl: 'https://stocksnap.io/photo/good', sha256: sha(GOOD) }]);
    const plain = await new NativeExporter().export(imageDocument('bank:good'));
    expect(plain.artifacts.map(a => a.name)).toEqual(['design.codex.json']);
  });

  it('Vue export uses the reviewed catalog alt text and a Map lookup', async () => {
    const { bank } = await fixtureBank();
    const result = await new VueExporter(bank).export(imageDocument('bank:good'));
    const assets = result.artifacts.find(a => a.name === 'src/image-assets.ts')!.contents;
    expect(assets).toContain('new Map');
    expect(assets).toContain('"Alt good"');
  });
});

describe('BankImage', () => {
  it('shows a labeled placeholder when the image is unavailable and an img when it is', () => {
    primeImageBank([{ id: 'good', file: 'good.jpg', width: 1, height: 1, orientation: 'landscape', alt: 'Niebla', tags: [], dominant: '#000', license: 'CC0', creator: 'a', sourceUrl: 'u', available: true },
      { id: 'off', file: 'off.jpg', width: 1, height: 1, orientation: 'landscape', alt: 'Off', tags: [], dominant: '#000', license: 'CC0', creator: 'a', sourceUrl: 'u', available: false }]);
    const ok = mount(BankImage, { props: { assetId: 'bank:good', name: 'Hero', fit: 'cover' } });
    expect(ok.find('img').attributes('src')).toBe('/image-bank/files/good.jpg');
    expect(ok.find('img').attributes('alt')).toBe('Niebla');
    for (const assetId of ['bank:off', 'bank:unknown']) {
      const missing = mount(BankImage, { props: { assetId, name: 'Hero', fit: 'cover' } });
      expect(missing.find('img').exists()).toBe(false);
      expect(missing.get('[data-testid="image-placeholder"]').text()).toContain('image unavailable');
    }
  });
});
