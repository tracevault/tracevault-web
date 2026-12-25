'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { LegalTaxReports, type RunPolicyState } from '@/components/tax/legal-tax-reports';
import { useCheckLegalTaxRun, useCreateLegalTaxRun, useLatestTaxpayerInputSnapshot, useLegalTaxPolicyCatalog, useLegalTaxRuns } from '@/hooks/useTax';
import { formatAmount } from '@/lib/amount';
import { isWithdrawn, legalPolicyNotice } from '@/lib/legal-policy-status';
import { ApiRequestError } from '@/types';
import type { AccountingRun, LegalTaxCalculation, LegalTaxPolicy, LegalTaxPolicyCatalog, LegalTaxRun, TaxpayerInputSnapshot } from '@/types/tax';

const fieldClass = 'rounded-md border border-input bg-background px-3 py-2 text-sm';
const warningClass = 'rounded-md bg-amber-50 p-3 text-sm text-amber-900';

function ErrorNotice({ error }: { error: unknown }) {
  return <p role="alert" className="text-sm text-red-600 break-words">{error instanceof Error ? error.message : '법정 세액을 계산하지 못했습니다.'}</p>;
}

const freshnessLabel: Record<LegalTaxRun['freshness'], string> = {
  NOT_CHECKED: '현재 상태를 아직 확인하지 않음',
  CURRENT: '현재 정책·회계·납세자 입력과 일치',
  STALE_ACCOUNTING_PROFILE: '회계 설정이 변경됨',
  STALE_ACCOUNTING_SOURCE: '원장 입력이 변경됨',
  STALE_ACCOUNTING_FX: '가격 또는 환율 근거가 변경됨',
  STALE_ACCOUNTING_PROJECTION: '회계 계산 버전이 변경됨',
  STALE_TAXPAYER_INPUT: '납세자 확인 입력이 변경됨',
  STALE_POLICY: '법률 정책이 변경되거나 철회됨',
};

function CalculationResult({ run, calculation, withdrawn, policyState, onCheck, checking }: { run: LegalTaxRun; calculation: LegalTaxCalculation; withdrawn: boolean; policyState: RunPolicyState; onCheck: () => void; checking: boolean }) {
  return <div className="space-y-4" aria-live="polite">
    <div className={warningClass}>{withdrawn && <p className="mb-2 font-semibold">철회된 법률 정책으로 계산한 결과입니다. 아래 금액을 낼 세금으로 보지 마세요.</p>}<p>이 결과는 선택한 정책과 불변 입력으로 보존한 재현 가능한 세액 계산입니다. 세무 신고 접수나 과세관청의 확정을 의미하지 않습니다.</p><p className="mt-2 text-xs">실행 번호 {run.id} · {new Date(run.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p><p className="mt-1 text-xs">{freshnessLabel[run.freshness]}</p></div>
    <Button variant="outline" disabled={checking} onClick={onCheck}>{checking ? '현재 자료와 비교 중…' : '현재 정책·자료와 비교'}</Button>
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[
        ['가상자산 총수입', calculation.gross_receipts],
        ['인정 취득가액', calculation.allowable_acquisition_cost],
        ['인정 부대비용', calculation.allowable_incidental_expenses],
        ['공제 전 소득', calculation.income_before_deduction],
        ['기본공제 적용', calculation.deduction_applied],
        ['과세표준', calculation.taxable_base],
        [`국세 (${calculation.national_tax_rate})`, calculation.national_tax],
        [`지방소득세 (${calculation.local_tax_rate})`, calculation.local_tax],
        ['합계 세액', calculation.total_tax],
      ].map(([label, amount]) => <div key={label as string} className="rounded-lg bg-muted/50 p-4"><dt className="text-sm text-muted-foreground">{label as string}</dt><dd className="mt-2 break-all font-semibold">{formatAmount(amount as typeof calculation.total_tax, calculation.currency)}</dd></div>)}
    </dl>
    {calculation.annual_assets.length > 0 && <details><summary className="cursor-pointer text-sm font-medium">연평균·간주취득가액 계산 근거</summary><ul className="mt-3 space-y-3">{calculation.annual_assets.map(item => <li key={`${item.year}:${item.asset_id.symbol}:${item.asset_id.chain_id ?? ''}:${item.asset_id.contract ?? ''}`} className="rounded-md border border-border p-3 text-xs"><p className="font-medium">{item.year}년 · {item.asset_id.symbol}</p><p className="mt-1">실제 기초원가 {formatAmount(item.actual_opening_cost_basis, calculation.currency)} · 선택 기초원가 {formatAmount(item.selected_opening_cost_basis, calculation.currency)}</p>{item.deemed_unit_market_value && <p className="mt-1">간주 1개당 시가 {formatAmount(item.deemed_unit_market_value, calculation.currency)}</p>}<p className="mt-1">처분 수량 {formatAmount(item.disposed_quantity)} · 인정 처분원가 {formatAmount(item.allowable_disposed_cost_basis, calculation.currency)}</p></li>)}</ul></details>}
    <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">재현·검증 정보</summary><dl className="mt-2 grid gap-2 break-all sm:grid-cols-[10rem_1fr]"><dt>계산 버전</dt><dd>{calculation.calculation_version}</dd><dt>계산 검증값</dt><dd>{calculation.calculation_digest}</dd><dt>회계 실행 검증값</dt><dd>{calculation.accounting_run_digest}</dd><dt>납세자 입력 검증값</dt><dd>{calculation.taxpayer_input_digest}</dd><dt>절사 규칙</dt><dd>{calculation.rounding_rule}</dd></dl></details>
    <LegalTaxReports run={run} policyState={policyState} />
  </div>;
}

function CreateRun({ run, snapshot, policies, create, onCreated }: { run: AccountingRun; snapshot: TaxpayerInputSnapshot; policies: LegalTaxPolicy[]; create: ReturnType<typeof useCreateLegalTaxRun>; onCreated: (id: string) => void }) {
  const [selected, setSelected] = useState(policies[0]?.policy_id ?? '');
  const policy = policies.find(item => item.policy_id === selected);

  return <div className="space-y-4">
    <label className="flex flex-col gap-2 text-sm">적용 법률 정책<select className={fieldClass} value={selected} onChange={event => setSelected(event.target.value)}>{policies.map(item => <option key={item.policy_id} value={item.policy_id}>{item.policy_id} · v{item.semantic_version}</option>)}</select></label>
    {policy && <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground"><p>적용 기간: {policy.effective_from_year}년부터{policy.effective_to_year ? ` ${policy.effective_to_year}년까지` : ''}</p><p className="mt-1">정책 검증값: <span className="break-all">{policy.content_sha256}</span></p>{policy.limitations.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{policy.limitations.map(item => <li key={item}>{item}</li>)}</ul>}</div>}
    <Button disabled={!policy || create.isPending} onClick={() => create.mutate({
      policy_id: selected,
      accounting_run_id: run.id,
      expected_accounting_run_digest: run.content_digest,
      taxpayer_input_snapshot_id: snapshot.id,
      expected_taxpayer_input_digest: snapshot.content_digest,
    }, { onSuccess: created => onCreated(created.id) })}>{create.isPending ? '불변 자료를 검증하고 저장 중…' : '법정 세액 실행 생성'}</Button>
    {create.error && <ErrorNotice error={create.error} />}
  </div>;
}

/** Stored runs stay visible without an active policy; a withdrawn policy is named above every amount. */
function StoredRuns({ runs, created, catalog, policies, selectedRunID, onSelect }: { runs: LegalTaxRun[]; created?: LegalTaxRun; catalog?: LegalTaxPolicyCatalog; policies: LegalTaxPolicy[]; selectedRunID: string; onSelect: (id: string) => void }) {
  const check = useCheckLegalTaxRun();
  const retained = check.data?.id === selectedRunID
    ? check.data
    : created?.id === selectedRunID || (!selectedRunID && created)
      ? created
      : runs.find(item => item.id === selectedRunID) ?? (!selectedRunID ? runs[0] : undefined);
  const withdrawn = (item: LegalTaxRun) => !!catalog && isWithdrawn(item, catalog);
  const policyState = (item: LegalTaxRun): RunPolicyState => {
    if (!catalog) return 'UNKNOWN';
    return policies.some(policy => policy.policy_id === item.calculation.policy.policy_id) ? 'AVAILABLE' : 'UNAVAILABLE';
  };
  if (runs.length === 0 && !retained) return null;

  return <div className="space-y-4">
    {!catalog && <p className={warningClass}>법률 정책의 현재 상태를 확인하지 못했습니다. 아래 금액은 저장 당시의 계산이며, 지금 유효한 정책인지 알 수 없습니다.</p>}
    {[...runs, ...retained ? [retained] : []].some(withdrawn) && <p className={warningClass}>철회된 법률 정책으로 계산한 저장 결과가 있습니다. 기록과 보고서는 그대로 보존하지만, 이 정책으로 새 결과를 만들 수 없습니다.</p>}
    {check.error && <ErrorNotice error={check.error} />}
    {runs.length > 0 && <div><p className="text-sm font-medium">보존된 세액 실행</p><div className="mt-2 flex flex-wrap gap-2">{runs.map(item => <Button key={item.id} className="h-auto max-w-full whitespace-normal text-left" variant={retained?.id === item.id ? 'default' : 'outline'} onClick={() => onSelect(item.id)}>{withdrawn(item) && '철회된 정책 · '}{new Date(item.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} · {formatAmount(item.calculation.total_tax, item.calculation.currency)}</Button>)}</div></div>}
    {retained && <CalculationResult run={retained} calculation={retained.calculation} withdrawn={withdrawn(retained)} policyState={policyState(retained)} checking={check.isPending} onCheck={() => check.mutate(retained.id, { onSuccess: checked => onSelect(checked.id) })} />}
  </div>;
}

export function LegalTaxPreview({ run }: { run: AccountingRun }) {
  const catalog = useLegalTaxPolicyCatalog(run.profile.jurisdiction, run.profile.tax_year);
  const latest = useLatestTaxpayerInputSnapshot(run.profile.jurisdiction, run.profile.tax_year);
  const history = useLegalTaxRuns(run.id);
  const create = useCreateLegalTaxRun();
  const [selectedRunID, setSelectedRunID] = useState('');
  const policies = catalog.data?.policies.filter(policy => policy.release_state === 'ACTIVE' && policy.calculation_available) ?? [];
  const available = policies.length > 0;
  const inputMissing = latest.error instanceof ApiRequestError && latest.error.code === 'NOT_FOUND';
  const notice = catalog.data && legalPolicyNotice(catalog.data);

  return <section className="rounded-lg border border-border p-4 space-y-3"><h3 className="font-medium">법정 세액 실행</h3>
    {(catalog.isLoading || latest.isLoading) && <p role="status" className="text-sm">정책과 납세자 입력을 확인하는 중…</p>}
    {catalog.error && <ErrorNotice error={catalog.error} />}
    {notice && <p className={warningClass}>{notice}</p>}
    {available && <>
      <p className="text-sm text-muted-foreground">선택한 불변 회계 결과와 최신 납세자 입력의 검증값을 묶어 계산하고 보존합니다. 이후 정책·원장·환율·납세자 입력의 변경 여부를 별도로 확인할 수 있습니다.</p>
      {latest.error && !inputMissing && <ErrorNotice error={latest.error} />}
      {inputMissing && <p className="text-sm text-muted-foreground">먼저 위의 납세자 확인 입력을 저장하세요.</p>}
      {latest.data && <CreateRun key={latest.data.id} run={run} snapshot={latest.data} policies={policies} create={create} onCreated={setSelectedRunID} />}
    </>}
    {history.error && <ErrorNotice error={history.error} />}
    {!catalog.isLoading && history.data && <StoredRuns runs={history.data.runs} created={create.data} catalog={catalog.data} policies={policies} selectedRunID={selectedRunID} onSelect={setSelectedRunID} />}
  </section>;
}
