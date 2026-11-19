type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

export const desktopPrototype = import.meta.env.VITE_PUDLY_DESKTOP_PROTOTYPE === '1';

async function invoke(command: string, args: Record<string, unknown>): Promise<unknown> {
  const host = window as Window & { __TAURI__?: { core?: { invoke?: Invoke } } };
  const core = host.__TAURI__?.core;
  if (!core?.invoke) throw new Error('The desktop prototype must be opened from the Pudly macOS app.');
  return core.invoke(command, args);
}

export async function requestDesktop(path: string, init?: RequestInit): Promise<{ status: number; body: unknown }> {
  const id = crypto.randomUUID();
  const method = init?.method ?? 'GET';
  const response = await invoke('prototype_request', {
    request: {
      version: 1,
      id,
      method,
      path,
      ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
    },
  });
  if (typeof response !== 'object' || response === null || !('version' in response) || response.version !== 1 ||
    !('id' in response) || response.id !== id || !('body' in response) || !('status' in response) ||
    typeof response.status !== 'number' || !Number.isInteger(response.status) || response.status < 200 || response.status > 599) {
    throw new Error('The desktop service returned an invalid response.');
  }
  return { status: response.status, body: response.body };
}

export async function saveDesktopArtifact(artifact: { name: string; encoding: 'utf8' | 'base64'; contents: string }): Promise<boolean> {
  const { name, encoding, contents } = artifact;
  const saved = await invoke('prototype_save', { name, encoding, contents });
  if (typeof saved !== 'boolean') throw new Error('The desktop app returned an invalid save result.');
  return saved;
}
