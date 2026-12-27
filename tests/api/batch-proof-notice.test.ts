import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import context from '../../../tracevault-contracts/http/fixtures/proof-verification-context.json';
import type { FrozenProof } from '@/types/proof';
vi.mock('@/lib/auth', () => ({ getSession: () => null, assertSession: vi.fn(), getAccessToken: () => null, getRefreshToken: () => null, setAccessToken: vi.fn(), setRefreshToken: vi.fn(), clearTokens: vi.fn() }));
import { BatchProofNotice } from '@/components/proof/batch-proof-notice';

const owner = 'owner', ids = ['proof-a', 'proof-b'];
/** Shows the notice for two proofs that the browser has already read. */
function show(sdk: string | null, listInputsOf?: string[]) {
  const client = new QueryClient();
  for (const id of ids) {
    const proof = { id, input_binding: { input_id: `input-of-${id}` }, verification_context: sdk && { ...context, sdk_version: sdk } };
    client.setQueryData(['frozen-proof', owner, id], proof as unknown as FrozenProof);
  }
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(BatchProofNotice, { owner, proofId: ids[0], listInputsOf })));
}

it('names the inputs of a withdrawn batch, so that users can request it again', () => {
  for (const sdk of ['3.0.6', null]) {
    const page = show(sdk, ids);
    expect(page).toContain('role="alert"');
    expect(page).toContain('입력 input-of-proof-a');
    expect(page).toContain('입력 input-of-proof-b');
  }
});
it('leaves out the inputs where the page already lists them', () => {
  expect(show('3.0.6')).toContain('role="alert"');
  expect(show('3.0.6')).not.toContain('input-of-');
});
it('shows nothing for a batch of the present version', () => {
  expect(show('3.2.0', ids)).toBe('');
});
