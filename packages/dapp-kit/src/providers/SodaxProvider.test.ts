// `config.apiKey` given to the provider must reach the backend as `x-api-key`.
// `useMemo` is patched to run its factory so the component can be called without a renderer.

import type { Sodax } from '@sodax/sdk';
import { chains, features } from '@sodax/sdk/all';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react', async importOriginal => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(factory: () => T): T => factory(),
}));

const { SodaxProvider } = await import('./SodaxProvider.js');

const fetchMock = vi.fn<typeof globalThis.fetch>(
  async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
);
vi.stubGlobal('fetch', fetchMock);

describe('SodaxProvider — config.apiKey on the wire', () => {
  it('provides a Sodax whose backend requests carry x-api-key from the provider config', async () => {
    const element = SodaxProvider({
      config: { chains, features, apiKey: 'provider-key', logger: 'silent' },
      children: null,
    });

    const { sodax } = (element as ReactElement<{ value: { sodax: Sodax } }>).props.value;
    const result = await sodax.api.getAllConfig();

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe('/v1/be/config/all');
    expect(init?.method).toBe('GET');
    expect(new Headers(init?.headers).get('x-api-key')).toBe('provider-key');
  });
});
