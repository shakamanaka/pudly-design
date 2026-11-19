import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDocument } from '../../src/domain';

type PrototypeCommand = { request: { id: string; method: string; path: string; version: number; body?: unknown } };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_PUDLY_DESKTOP_PROTOTYPE', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('a desktop mutation sends a versioned message with its body and accepts a correlated reply', async () => {
  const invoke = vi.fn(async (_command: string, { request }: PrototypeCommand) => ({
    version: 1, id: request.id, status: 201, body: { project: { document: { name: 'Prototype fixture' } } },
  }));
  vi.stubGlobal('__TAURI__', { core: { invoke } });
  const { localApi } = await import('../../src/ui/services/local-api');

  await expect(localApi.createProject('Prototype fixture')).resolves.toMatchObject({ project: { document: { name: 'Prototype fixture' } } });
  expect(invoke).toHaveBeenCalledExactlyOnceWith('prototype_request', {
    request: { version: 1, id: expect.stringMatching(/^[a-f0-9-]{36}$/), method: 'POST', path: '/project/new', body: { name: 'Prototype fixture' } },
  });
});

test('a mismatched desktop response fails closed without retrying over HTTP', async () => {
  const invoke = vi.fn().mockResolvedValue({ version: 1, id: 'other request', status: 200, body: { project: null } });
  const fetch = vi.fn();
  vi.stubGlobal('__TAURI__', { core: { invoke } });
  vi.stubGlobal('fetch', fetch);
  const { localApi } = await import('../../src/ui/services/local-api');

  await expect(localApi.getProject()).rejects.toMatchObject({ code: 'network.unavailable', message: 'The desktop service returned an invalid response.' });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

test('cancelling the native save reports cancellation and makes no success claim', async () => {
  const project = {
    formatVersion: 1,
    document: createDocument('Prototype fixture'),
    history: { undoableEntries: [], cursor: 0, auditTransitions: [], snapshots: [] },
    appliedBatchIds: [],
    integrityHash: 'ui-fixture',
  };
  const artifact = { name: 'design.codex.json', mimeType: 'application/json', encoding: 'utf8', contents: '{}' };
  const invoke = vi.fn(async (command: string, args: PrototypeCommand | Record<string, unknown>) => {
    if (command === 'prototype_save') return false;
    const { request } = args as PrototypeCommand;
    const respond = (body: unknown) => ({ version: 1, id: request.id, status: 200, body });
    if (request.path === '/capabilities') return respond({ operationTypes: [], nodeKinds: [], exportTargets: ['native'] });
    if (request.path === '/project') return respond({ project });
    if (request.path === '/export') return respond({ target: 'native', status: 'succeeded', artifacts: [artifact], fidelity: [], diagnostics: [] });
    throw new Error(`Unexpected request ${request.path}`);
  });
  vi.stubGlobal('__TAURI__', { core: { invoke } });
  const { default: App } = await import('../../src/App.vue');
  const wrapper = mount(App);
  try {
    await flushPromises();
    expect(wrapper.find('#design-prompt').exists()).toBe(false);
    await wrapper.get('.export-menu button').trigger('click');
    await flushPromises();
    expect(invoke).toHaveBeenCalledTimes(4);
    expect(invoke).toHaveBeenLastCalledWith('prototype_save', { name: artifact.name, encoding: artifact.encoding, contents: artifact.contents });
    expect(wrapper.text()).toContain('Export cancelled.');
    expect(wrapper.text()).not.toContain('Native export saved.');
  } finally { wrapper.unmount(); }
});
