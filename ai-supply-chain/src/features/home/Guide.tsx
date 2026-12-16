import { useEffect, useState } from 'react'
import { guideSteps } from '../../mock/issues'

export default function Guide({ show, onClose }: { show: boolean; onClose: () => void }) {
  const [idx, setIdx] = useState(0)

  useEffect(() => { if (show) setIdx(0) }, [show])

  if (!show) return null
  const step = guideSteps[idx]

  const next = () => idx < guideSteps.length - 1 ? setIdx(idx + 1) : onClose()

  return (
    <div className="guide active">
      <div className="guide-card">
        <div className="gi">{step.i}</div>
        <h3>{step.t}</h3>
        <p>{step.d}</p>
        <div className="dots">{guideSteps.map((_, i) => <i key={i} className={i === idx ? 'on' : ''} />)}</div>
        <div className="gbtns">
          <button className="skip" onClick={onClose}>跳过</button>
          <button className="next" id="gNext" onClick={next}>{idx === guideSteps.length - 1 ? '开始使用' : '下一步'}</button>
        </div>
      </div>
    </div>
  )
}
