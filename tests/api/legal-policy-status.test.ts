import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import calculationFixture from '../../../tracevault-contracts/http/fixtures/legal-tax-calculation.json';
import runFixture from '../../../tracevault-contracts/http/fixtures/legal-tax-run.json';
import reportsFixture from '../../../tracevault-contracts/http/fixtures/legal-tax-reports.json';
import snapshotFixture from '../../../tracevault-contracts/http/fixtures/taxpayer-input-snapshot.json';
import withdrawnFixture from '../../../tracevault-contracts/http/fixtures/legal-tax-policy-catalog-withdrawn.json';
import type { AccountingRun, CreateTaxpayerInputSnapshotRequest, LegalTaxPolicyCatalog, LegalTaxRun, TaxpayerInputPayload, TaxpayerInputSnapshot } from '@/types/tax';

const state = vi.hoisted(() => ({
  catalog: {} as Record<string, unknown>,
  latest: {} as Record<string, unknown>,
  runs: [] as unknown[],
  sent: [] as unknown[],
  onElement: undefined as ((type: unknown, props: Record<string, unknown>) => void) | undefined,
}));
// Rendering to text keeps no handlers, so a test can look at every element while it is created.
vi.mock('react/jsx-runtime', async original => {
  const runtime = await original<typeof import('react/jsx-runtime')>();
  const watched = (create: typeof runtime.jsx): typeof runtime.jsx => (type, props, key) => {
    state.onElement?.(type, props as Record<string, unknown>);
    return create(type, props, key);
  };
  return { ...runtime, jsx: watched(runtime.jsx), jsxs: watched(runtime.jsxs) };
});
vi.mock('react/jsx-dev-runtime', async original => {
  const runtime = await original<{ jsxDEV: (...args: unknown[]) => unknown }>();
  return {
    ...runtime,
    jsxDEV: (...args: unknown[]) => {
      state.onElement?.(args[0], args[1] as Record<string, unknown>);
      return runtime.jsxDEV(...args);
    },
  };
});
const idle = { mutate: () => undefined, isPending: false, error: null, data: undefined };
vi.mock('@/hooks/useTax', () => ({
  useLegalTaxPolicyCatalog: () => state.catalog,
  useLatestTaxpayerInputSnapshot: () => state.latest,
  useLegalTaxRuns: () => ({ data: { runs: state.runs, has_more: false }, error: null }),
  useCreateLegalTaxRun: () => idle,
  useCheckLegalTaxRun: () => idle,
  useCreateTaxpayerInputSnapshot: () => ({ ...idle, mutate: (request: unknown) => { state.sent.push(request); } }),
}));
vi.mock('@/hooks/useLegalTaxReports', () => ({
  useCreateLegalTaxReport: () => idle,
  useLegalTaxReports: () => ({ data: reportsFixture.list.data, error: null, isLoading: false, refetch: () => undefined }),
  downloadLegalTaxReport: () => undefined,
}));

import { LegalTaxPreview } from '@/components/tax/legal-tax-preview';
import { keepStoredPrices, TaxpayerInputs } from '@/components/tax/taxpayer-inputs';
import { deemedValuesRequired, isWithdrawn, legalPolicyNotice } from '@/lib/legal-policy-status';
import { ApiRequestError } from '@/types';

const withdrawn = withdrawnFixture.data as LegalTaxPolicyCatalog;
const storedRun = runFixture.data as unknown as LegalTaxRun;
const snapshot = snapshotFixture.data as unknown as TaxpayerInputSnapshot;
const runPolicy = calculationFixture.data.policy.policy_id;

function unavailable(reason: string): LegalTaxPolicyCatalog {
  return { ...withdrawn, policies: [], unavailable_reason: reason as LegalTaxPolicyCatalog['unavailable_reason'] };
}
/** The shared manifest as an active release, with the ID of the stored run. */
function available(inputs = withdrawn.policies[0].required_taxpayer_inputs): LegalTaxPolicyCatalog {
  return {
    ...withdrawn,
    calculation_available: true,
    unavailable_reason: '',
    policies: [{ ...withdrawn.policies[0], policy_id: runPolicy, release_state: 'ACTIVE', calculation_available: true, required_taxpayer_inputs: inputs }],
  };
}
const withdrawnRunPolicy: LegalTaxPolicyCatalog = { ...withdrawn, policies: [{ ...withdrawn.policies[0], policy_id: runPolicy }] };

describe('legal policy status', () => {
  it('explains every reason of the catalog in its own words', () => {
    const texts = ['LAW_CHANGE_UNCONFIRMED', 'NOT_TAXABLE_YEAR', 'NO_ACTIVE_REVIEWED_POLICY', 'A_LATER_REASON']
      .map(reason => legalPolicyNotice(unavailable(reason)));
    expect(new Set(texts).size).toBe(4);
    for (const text of texts) expect(text).toContain('2027년 한국');
    expect(texts[0]).toContain('법이 바뀌고 있어');
    expect(texts[0]).toContain('낼 세금이 있거나 없다는 뜻이 아닙니다');
    expect(texts[1]).toContain('과세 대상 연도가 아닙니다');
    expect(legalPolicyNotice(withdrawn)).toBe(texts[0]);
    expect(legalPolicyNotice({ ...unavailable('NO_ACTIVE_REVIEWED_POLICY'), jurisdiction: 'JAPAN' })).toContain('2027년 일본');
    expect(legalPolicyNotice(available())).toBeNull();
  });

  it('asks for the prices of 2026 only when an available policy lists them', () => {
    expect(deemedValuesRequired(available())).toBe(true);
    expect(deemedValuesRequired(available(['crypto_gross_receipts']))).toBe(false);
    expect(deemedValuesRequired(withdrawn)).toBe(false);
    expect(deemedValuesRequired({ ...withdrawn, calculation_available: true })).toBe(false);
    expect(deemedValuesRequired(unavailable('NO_ACTIVE_REVIEWED_POLICY'))).toBe(false);
    expect(deemedValuesRequired(undefined)).toBe(false);
  });

  it('marks a stored run only when the catalog lists its policy as withdrawn', () => {
    expect(isWithdrawn(storedRun, withdrawnRunPolicy)).toBe(true);
    expect(isWithdrawn(storedRun, available())).toBe(false);
    expect(isWithdrawn(storedRun, unavailable('LAW_CHANGE_UNCONFIRMED'))).toBe(false);
  });

  it('keeps stored prices and the source that they name', () => {
    const source = { ...snapshot.payload.sources[0], source_id: 'prices' };
    const price = { asset_id: { symbol: 'BTC' }, market_value: { value: '1', scale: 0 }, observed_at: '2026-12-31T15:00:00Z', source_id: 'prices' };
    const payload: TaxpayerInputPayload = { ...snapshot.payload, sources: [source], deemed_acquisition_values: [price] };
    expect(keepStoredPrices(undefined, 'prices', 'prices')).toEqual({ values: [], sources: [] });
    expect(keepStoredPrices(payload, 'prices', 'prices')).toEqual({ values: [price], sources: [] });
    expect(keepStoredPrices(payload, 'prices', 'other')).toEqual({ values: [price], sources: [source] });
    expect(keepStoredPrices({ ...payload, deemed_acquisition_values: [] }, 'prices', 'other')).toEqual({ values: [], sources: [] });
  });
});

describe('tax components', () => {
  const accounting = { id: storedRun.calculation.accounting_run_id, content_digest: 'a'.repeat(64), profile: { jurisdiction: 'KOREA', tax_year: 2027 } } as unknown as AccountingRun;
  const html = <P extends object>(component: ComponentType<P>, props: P) => renderToStaticMarkup(createElement(component, props));
  const preview = () => html(LegalTaxPreview, { run: accounting });
  const inputs = () => html(TaxpayerInputs, { jurisdiction: 'KOREA' as const, year: 2027 });
  const loaded = (catalog: LegalTaxPolicyCatalog) => ({ data: catalog, error: null, isLoading: false });
  const CREATE = '법정 세액 실행 생성';
  const REPORT = '법정 세액 보고서 생성';
  const PRICES = '2027년 이전 보유분 기준가';
  const STORED = '보존된 세액 실행';
  const WITHDRAWN = '철회된 법률 정책으로 계산한';

  beforeEach(() => {
    state.catalog = loaded(withdrawnRunPolicy);
    state.latest = { data: snapshot, error: null, isLoading: false };
    state.runs = [storedRun];
  });

  it('marks stored runs of a withdrawn policy and offers no new result', () => {
    const page = preview();
    expect(page).toContain(legalPolicyNotice(withdrawn));
    expect(page).toContain(STORED);
    expect(page.indexOf(WITHDRAWN)).toBeGreaterThan(-1);
    expect(page.indexOf(WITHDRAWN)).toBeLessThan(page.indexOf(STORED));
    expect(page).not.toContain(CREATE);
    expect(page).not.toContain(REPORT);
    expect(inputs()).not.toContain(PRICES);
  });

  it('lists stored runs without a taxpayer input', () => {
    state.latest = { data: undefined, error: null, isLoading: false };
    expect(preview()).toContain(STORED);
  });

  it('shows no amount before the policy state is known, and says so when it cannot be read', () => {
    state.catalog = { data: undefined, error: null, isLoading: true };
    expect(preview()).not.toContain(STORED);
    state.catalog = { data: undefined, error: new Error('unavailable'), isLoading: false };
    const page = preview();
    expect(page).toContain('법률 정책의 현재 상태를 확인하지 못했습니다');
    expect(page).toContain(STORED);
    expect(page).not.toContain(CREATE);
    expect(page).not.toContain(REPORT);
    expect(inputs()).not.toContain(PRICES);
  });

  it('gives the reason why a stored run allows no new report', () => {
    const GONE = '이 실행의 정책을 더 이상 사용할 수 없어 새 보고서를 만들 수 없습니다';
    const UNKNOWN = '이 실행의 정책 상태를 확인하지 못해 지금은 새 보고서를 만들 수 없습니다';
    const KEPT = '이미 저장된 파일은 내려받을 수 있습니다';
    const cases = [
      { catalog: loaded(available()), shown: [REPORT], hidden: [GONE, UNKNOWN, KEPT] },
      { catalog: loaded(withdrawnRunPolicy), shown: [GONE, KEPT], hidden: [UNKNOWN, REPORT] },
      { catalog: { data: undefined, error: new Error('unavailable'), isLoading: false }, shown: [UNKNOWN, KEPT], hidden: [GONE, REPORT] },
    ];
    for (const { catalog, shown, hidden } of cases) {
      state.catalog = catalog;
      const page = preview();
      for (const text of shown) expect(page).toContain(text);
      for (const text of hidden) expect(page).not.toContain(text);
    }
  });

  describe('a new version of the taxpayer input', () => {
    const [source] = snapshot.payload.sources;
    const price = { asset_id: { symbol: 'BTC' }, market_value: { value: '123456789.5', scale: 1 }, observed_at: '2026-12-31T15:00:00Z', source_id: source.source_id };
    const exchange = { ...source, source_id: 'exchange-prices', title: 'Exchange prices' };
    const token = { asset_id: { symbol: 'USDC', chain_id: '1', contract: '0x' + 'c'.repeat(40) }, market_value: { value: '1400.25', scale: 2 }, observed_at: '2026-12-31T15:00:00Z', source_id: exchange.source_id };

    /** Submits the form that the page renders. `typed` replaces the value of a field, as a user would. */
    function submit(typed: Record<string, string> = {}): CreateTaxpayerInputSnapshotRequest {
      let onSubmit: ((event: { preventDefault: () => void }) => void) | undefined;
      state.sent = [];
      state.onElement = (type, props) => {
        if (type === 'form') onSubmit = props.onSubmit as typeof onSubmit;
        if (type === 'input' && typeof props.value === 'string' && props.value in typed) {
          (props.onChange as (event: unknown) => void)({ target: { value: typed[props.value] } });
        }
      };
      try { inputs(); } finally { state.onElement = undefined; }
      onSubmit!({ preventDefault: () => undefined });
      expect(state.sent).toHaveLength(1);
      return state.sent[0] as CreateTaxpayerInputSnapshotRequest;
    }

    beforeEach(() => {
      state.latest = { data: { ...snapshot, revision: 7, payload: { ...snapshot.payload, deemed_acquisition_values: [price, token], sources: [source, exchange] } }, error: null, isLoading: false };
    });

    it('names the year and the version that it follows', () => {
      expect(submit()).toMatchObject({ jurisdiction: 'KOREA', tax_year: 2027, expected_latest_revision: 7 });
      state.latest = { data: undefined, error: new ApiRequestError('NOT_FOUND', 'no input yet'), isLoading: false };
      expect(submit()).toMatchObject({ jurisdiction: 'KOREA', tax_year: 2027, expected_latest_revision: 0 });
    });

    it('sends stored prices and their sources back unchanged when no price is asked for', () => {
      const same = submit().payload;
      expect(same.deemed_acquisition_values).toEqual([price, token]);
      expect(same.sources).toEqual([exchange, source]);

      const renamed = submit({ [source.source_id]: 'second-declaration', [source.title]: 'Second declaration' }).payload;
      expect(renamed.deemed_acquisition_values).toEqual([price, token]);
      expect(renamed.sources).toEqual([exchange, source, { ...source, source_id: 'second-declaration', title: 'Second declaration' }]);
    });

    it('sends the prices of the form when an available policy asks for them', () => {
      state.catalog = loaded(available());
      const changed = submit({ [price.market_value.value]: '2' }).payload;
      expect(changed.deemed_acquisition_values).toHaveLength(2);
      expect(changed.deemed_acquisition_values[0]).toEqual({ ...price, market_value: { value: '2', scale: 0 } });
      // The form names the edited source for every price, also for an unchanged one, so the source is not compared.
      expect(changed.deemed_acquisition_values[1]).toMatchObject({ asset_id: token.asset_id, market_value: token.market_value, observed_at: token.observed_at });
      expect(changed.sources).toEqual([exchange, source]);
    });
  });

  it('offers the calculation and the prices for an available policy', () => {
    state.catalog = loaded(available());
    const page = preview();
    expect(page).toContain(CREATE);
    expect(page).toContain(REPORT);
    expect(page).not.toContain(WITHDRAWN);
    expect(inputs()).toContain(PRICES);
  });
});
