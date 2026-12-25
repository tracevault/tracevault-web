'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { downloadLegalTaxReport, useCreateLegalTaxReport, useLegalTaxReports } from '@/hooks/useLegalTaxReports';
import { ApiRequestError } from '@/types';
import type { AccountingReportFormat, LegalTaxReport, LegalTaxRun } from '@/types/tax';

function date(value: string) {
  return new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
}

function errorText(error: unknown) {
  if (error instanceof ApiRequestError) {
    const messages: Record<string, string> = {
      FAILED_PRECONDITION: '정책이나 입력이 변경되었습니다. 현재 상태를 확인하고 새 법정 세액 실행을 만들어 주세요.',
      CONFLICT: '보고서 생성 중 입력이 변경되었습니다. 새 실행을 선택해 다시 시도해 주세요.',
      SERVICE_UNAVAILABLE: '보고서 처리 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      DEADLINE_EXCEEDED: '보고서 처리 시간이 초과되었습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.',
      NOT_FOUND: '이 계정에서 해당 법정 세액 실행이나 보고서를 찾을 수 없습니다.',
    };
    if (messages[error.code]) return messages[error.code];
  }
  return error instanceof Error ? error.message : '법정 세액 보고서 요청을 처리하지 못했습니다.';
}

/** UNKNOWN: the policy catalog could not be read, so nothing is said about the policy of the run. */
export type RunPolicyState = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';

const reportNotes: Record<RunPolicyState, string> = {
  AVAILABLE: '이 실행에 묶인 정책·회계·납세자 입력을 다시 확인한 뒤 파일을 보존합니다.',
  UNAVAILABLE: '이 실행의 정책을 더 이상 사용할 수 없어 새 보고서를 만들 수 없습니다. 이미 저장된 파일은 내려받을 수 있습니다.',
  UNKNOWN: '이 실행의 정책 상태를 확인하지 못해 지금은 새 보고서를 만들 수 없습니다. 이미 저장된 파일은 내려받을 수 있습니다.',
};

export function LegalTaxReports({ run, policyState }: { run: LegalTaxRun; policyState: RunPolicyState }) {
  const [format, setFormat] = useState<AccountingReportFormat>('PDF');
  const [cursors, setCursors] = useState<string[]>([]);
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const [saved, setSaved] = useState('');
  const active = useRef<AbortController | null>(null);
  const reports = useLegalTaxReports(run.id, cursors.at(-1));
  const create = useCreateLegalTaxReport();
  useEffect(() => () => { active.current?.abort(); }, []);

  async function download(report: LegalTaxReport) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setDownloading(report.id);
    setDownloadError(null);
    setSaved('');
    try {
      const blob = await downloadLegalTaxReport(report, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = report.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSaved(`${report.format} 법정 세액 파일을 검증하여 브라우저에 전달했습니다.`);
    } catch (error) {
      if (!controller.signal.aborted) setDownloadError(error);
    } finally {
      if (!controller.signal.aborted) setDownloading('');
    }
  }

  return <section className="space-y-4 border-t border-border pt-5" aria-label="법정 세액 보고서">
    <h4 className="font-medium">법정 세액 보고서</h4>
    <p className="text-sm text-muted-foreground">{reportNotes[policyState]} 저장된 파일은 재현 가능한 계산 기록이며 신고 접수증이나 납부 영수증이 아닙니다.</p>
    <div className="flex flex-wrap items-end gap-3">
      {policyState === 'AVAILABLE' && <><label className="flex flex-col gap-2 text-sm">보고서 형식<select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={format} onChange={event => setFormat(event.target.value as AccountingReportFormat)}><option value="PDF">PDF · 세액 요약 (영문)</option><option value="CSV">CSV · 세액과 연도별 자산 근거</option><option value="JSON">JSON · 전체 정책·계산 근거</option></select></label>
      <Button disabled={create.isPending} onClick={() => create.mutate({ legal_tax_run_id: run.id, expected_calculation_digest: run.calculation.calculation_digest, format }, { onSuccess: () => setCursors([]) })}>{create.isPending ? '현재성을 확인하고 생성 중…' : '법정 세액 보고서 생성'}</Button></>}
      <Button variant="outline" disabled={reports.isFetching} onClick={() => reports.refetch()}>보고서 목록 새로고침</Button>
    </div>
    {create.error && <p role="alert" className="text-sm text-red-600 break-words">{errorText(create.error)}</p>}
    {create.data && !create.isPending && !create.error && <p role="status" className="text-sm">{create.data.format} 보고서가 보존되었습니다. 같은 실행·형식이면 기존 파일을 반환합니다.</p>}
    {reports.isLoading && <p role="status" className="text-sm">저장된 법정 세액 보고서를 불러오는 중…</p>}
    {reports.error && <p role="alert" className="text-sm text-red-600 break-words">{errorText(reports.error)}</p>}
    {reports.data && <>
      {reports.data.reports.length === 0 ? <p className="text-sm text-muted-foreground">이 법정 세액 실행의 저장된 보고서가 없습니다.</p> : <ul className="space-y-3">{reports.data.reports.map(report => <li key={report.id} className="rounded-lg border border-border p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-medium">{report.format} · {date(report.created_at)} 저장</p><Button variant="outline" disabled={!!downloading} onClick={() => download(report)}>{downloading === report.id ? '파일 확인 중…' : `${report.format} 다운로드`}</Button></div>
        <p className="text-xs text-muted-foreground">생성 전 입력 확인: {date(report.checked_at)} · 이후 변경은 과거 파일에 반영되지 않습니다.</p>
        <p className="text-xs text-muted-foreground break-all">{report.filename} · {report.size_bytes} bytes</p>
        <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">파일·정책 검증 정보</summary><p className="mt-2 break-all">파일 {report.sha256}</p><p className="mt-1 break-all">정책 {report.policy_id} · {report.policy_digest}</p><p className="mt-1">{report.report_version} · 법정 세액 계산 기록</p></details>
      </li>)}</ul>}
      <div className="flex gap-2"><Button variant="outline" disabled={!cursors.length || reports.isFetching} onClick={() => setCursors(value => value.slice(0, -1))}>더 최근 보고서</Button><Button variant="outline" disabled={!reports.data.has_more || reports.isFetching} onClick={() => { if (reports.data?.next_before_report_id) setCursors(value => [...value, reports.data.next_before_report_id!]); }}>더 오래된 보고서</Button></div>
    </>}
    {downloadError != null && <p role="alert" className="text-sm text-red-600 break-words">{errorText(downloadError)}</p>}
    {saved && <p role="status" className="text-sm">{saved}</p>}
    <p className="text-xs text-muted-foreground">CSV와 JSON은 정확한 소수 문자열과 정책·연도별 계산 근거를 보존합니다. 스프레드시트의 자동 숫자 변환 결과보다 파일의 payload_json을 기준으로 확인하세요.</p>
  </section>;
}
