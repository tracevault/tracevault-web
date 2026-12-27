'use client';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api';
import { proofWithdrawn } from '@/lib/api/proof';
import type { FrozenProof } from '@/types/proof';

/** One worker makes all proofs of a batch, so the version of the first one is the version of all. */
export function BatchProofNotice({ owner, proofId, listInputsOf = [] }: { owner: string; proofId?: string; listInputsOf?: string[] }) {
  const proof = useQuery({ queryKey: ['frozen-proof', owner, proofId], queryFn: ({ signal }) => apiClient<FrozenProof>(`/api/v1/proofs/${encodeURIComponent(proofId!)}`, { signal }), enabled: !!proofId, retry: false });
  if (proof.error) return <p role="alert" className="text-red-600">이 배치의 증명을 만든 버전을 확인하지 못했습니다. 확인될 때까지 증명으로 쓰지 마세요. <button className="underline" onClick={() => proof.refetch()}>다시 확인</button></p>;
  if (!proof.data || !proofWithdrawn(proof.data)) return null;
  return <div className="space-y-2"><p role="alert" className="text-red-600">이 배치의 증명은 모두 위조 결함이 발견되어 사용을 중단한 버전으로 만들어졌습니다. 이제 검증할 수 없고 증명으로 쓸 수 없습니다. 위 작업 목록에서 필요한 입력을 선택해 배치를 다시 요청해 주세요. 이전 배치가 ‘완료’로 나오면 ‘별도 배치 새로 요청’을 누르면 됩니다.</p>{listInputsOf.length > 0 && <ul className="space-y-1 text-xs text-muted-foreground" aria-label="다시 요청할 입력">{listInputsOf.map(id => <ProofInput key={id} owner={owner} proofId={id} />)}</ul>}</div>;
}

/** The batch history has only proof numbers; users need the input numbers to request the batch again. */
function ProofInput({ owner, proofId }: { owner: string; proofId: string }) {
  const proof = useQuery({ queryKey: ['frozen-proof', owner, proofId], queryFn: ({ signal }) => apiClient<FrozenProof>(`/api/v1/proofs/${encodeURIComponent(proofId)}`, { signal }), retry: false });
  if (proof.error) return <li className="break-all">증명 {proofId}의 입력을 확인하지 못했습니다. <button className="underline" onClick={() => proof.refetch()}>다시 확인</button></li>;
  return <li className="break-all">{proof.data ? `입력 ${proof.data.input_binding.input_id}` : '입력 확인 중…'}</li>;
}
