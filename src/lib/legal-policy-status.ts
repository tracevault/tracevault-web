import type { LegalTaxPolicy, LegalTaxPolicyCatalog, LegalTaxRun } from '@/types/tax';

const PRE_2027_VALUES = 'deemed_acquisition_values_for_pre_2027_inventory';
const ACCOUNTING_STAYS = '거래 손익 계산과 보고서는 그대로 사용할 수 있습니다.';

function isAvailable(policy: LegalTaxPolicy): boolean {
  return policy.release_state === 'ACTIVE' && policy.calculation_available;
}

/** Why the catalog offers no legal result, as text for the user; null when a policy is available. */
export function legalPolicyNotice(catalog: LegalTaxPolicyCatalog): string | null {
  if (catalog.calculation_available) return null;
  const scope = `${catalog.tax_year}년 ${catalog.jurisdiction === 'KOREA' ? '한국' : '일본'}`;
  switch (catalog.unavailable_reason) {
    case 'LAW_CHANGE_UNCONFIRMED':
      return `${scope}의 법정 세액 결과를 제공하지 않습니다. 이 연도에 적용할 법이 바뀌고 있어, 공포된 조문을 확인할 때까지 세액을 계산하지 않습니다. 낼 세금이 있거나 없다는 뜻이 아닙니다. ${ACCOUNTING_STAYS}`;
    case 'NOT_TAXABLE_YEAR':
      return `확인된 법에 따르면 ${scope}은 가상자산 소득의 과세 대상 연도가 아닙니다. 법정 세액을 계산하지 않습니다. ${ACCOUNTING_STAYS}`;
    case 'NO_ACTIVE_REVIEWED_POLICY':
      return `${scope}에 적용할 활성 법률 정책이 아직 등록되지 않았습니다. 거래 손익 보고서는 계산 근거를 보존하지만 신고 세액을 산출하지 않습니다.`;
    default:
      return `${scope}의 법정 세액 결과를 제공하지 않습니다. ${ACCOUNTING_STAYS}`;
  }
}

/** True only when an available policy asks for the prices of assets held before 2027. */
export function deemedValuesRequired(catalog: LegalTaxPolicyCatalog | undefined): boolean {
  return !!catalog?.calculation_available
    && catalog.policies.some(policy => isAvailable(policy) && policy.required_taxpayer_inputs.includes(PRE_2027_VALUES));
}

/** True when the catalog lists the policy of a stored run as withdrawn. */
export function isWithdrawn(run: LegalTaxRun, catalog: LegalTaxPolicyCatalog): boolean {
  const { policy_id } = run.calculation.policy;
  return catalog.policies.some(policy => policy.policy_id === policy_id && policy.release_state === 'WITHDRAWN');
}
