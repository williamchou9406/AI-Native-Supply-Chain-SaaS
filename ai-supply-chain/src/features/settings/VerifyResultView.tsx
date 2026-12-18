import type { VerifyIssue, VerifyResult } from '../../api/connectors'

const STEP_ICON: Record<string, string> = { pass: '✓', warn: '!', fail: '✕' }
const STEP_LABEL: Record<string, string> = { pass: '通过', warn: '提醒', fail: '未通过' }

export default function VerifyResultView({
  result, busy, onFix, onRetry,
}: {
  result: VerifyResult | null
  busy?: boolean
  onFix?: (issue: VerifyIssue) => void
  onRetry?: () => void
}) {
  if (!result) {
    return <div className="verify-empty">{busy ? '正在执行验收检查…' : '尚未验收，点击「开始验收」检查对接是否成功。'}</div>
  }
  return (
    <div className="verify-result" data-passed={result.passed ? 'true' : 'false'}>
      <div className={`verify-banner ${result.passed ? 'pass' : 'fail'}`}>
        <span className="verify-banner-icon">{result.passed ? '✓' : '✕'}</span>
        <div>
          <b>{result.passed ? '对接验收通过' : '对接验收未通过'}</b>
          <small>
            {result.connectorName} · 标准对象 {result.objectType} · 检查时间 {new Date(result.checkedAt).toLocaleString('zh-CN', { hour12: false })}
          </small>
        </div>
        {onRetry && <button type="button" className="btn ghost verify-retry" onClick={onRetry} disabled={busy}>{busy ? '检查中…' : '重新验收'}</button>}
      </div>
      <div className="verify-steps">
        {result.steps.map((step) => (
          <div key={step.key} className={`verify-step ${step.status}`}>
            <span className="verify-step-dot" aria-hidden="true">{STEP_ICON[step.status]}</span>
            <div className="verify-step-body">
              <div className="verify-step-head">
                <b>{step.title}</b>
                <span className={`verify-tag ${step.status}`}>{STEP_LABEL[step.status]}</span>
              </div>
              <p>{step.summary}</p>
              {step.details.length > 0 && (
                <ul>
                  {step.details.map((detail, index) => <li key={index}>{detail}</li>)}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>
      {result.issues.length > 0 && (
        <div className="verify-issues">
          <h4>错误与修复指导（{result.issues.length}）</h4>
          {result.issues.map((issue, index) => (
            <div key={`${issue.code}-${issue.recordId || issue.field || index}`} className={`verify-issue ${issue.severity}`}>
              <div className="verify-issue-head">
                <span className={`verify-sev ${issue.severity}`}>{issue.severity === 'error' ? '需修复' : '提醒'}</span>
                <b>{issue.title}</b>
              </div>
              <p>{issue.message}</p>
              <div className="verify-guidance"><b>修复指导：</b>{issue.guidance}</div>
              {issue.fixAction && onFix && (
                <button type="button" className="btn ghost verify-fix-btn" onClick={() => onFix(issue)}>
                  {issue.fixAction.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
