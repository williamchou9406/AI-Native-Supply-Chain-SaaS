import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff } from 'lucide-react'

interface VoiceControllerProps {
  onTranscript: (text: string) => void
  speakText?: string
}

interface RecognitionLike {
  lang: string
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
  onend: (() => void) | null
}

export default function VoiceController({ onTranscript, speakText }: VoiceControllerProps) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const recognitionRef = useRef<RecognitionLike | null>(null)
  const onTranscriptRef = useRef(onTranscript)
  onTranscriptRef.current = onTranscript

  // 识别实例只创建一次；回调通过 ref 取最新值，避免父组件渲染导致 stop 后不重新 start。
  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => never }
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (Ctor) {
      setSupported(true)
      const recognition = new Ctor()
      recognition.lang = 'zh-CN'
      recognition.interimResults = false
      recognition.onresult = (event: unknown) => {
        const e = event as { results: { 0: { 0: { transcript: string } } } }
        onTranscriptRef.current(e.results[0][0].transcript)
      }
      recognition.onerror = () => {
        setListening(false)
        setError('语音识别失败，请改用文字输入')
      }
      recognition.onend = () => setListening(false)
      recognitionRef.current = recognition
    }
    return () => {
      const recognition = recognitionRef.current
      recognitionRef.current = null
      try { recognition?.stop() } catch { /* 已停止 */ }
    }
  }, [])

  useEffect(() => {
    if (!speakText || !('speechSynthesis' in window)) return
    const utterance = new SpeechSynthesisUtterance(speakText)
    utterance.lang = 'zh-CN'
    utterance.rate = 1
    window.speechSynthesis.speak(utterance)
    return () => {
      // 仅取消本次 utterance，避免影响页面其他朗读；浏览器未提供可靠队列查询时以队列非空为准。
      if (window.speechSynthesis.speaking) window.speechSynthesis.cancel()
    }
  }, [speakText])

  if (!supported) {
    return (
      <button className="voice-btn voice-unsupported" disabled title="当前浏览器不支持语音识别，请使用文字输入">
        <MicOff size={14} aria-hidden="true" />
        <span>语音不可用</span>
      </button>
    )
  }

  return (
    <>
      <button
        className={`voice-btn ${listening ? 'listening' : ''}`}
        aria-pressed={listening}
        title={error || (listening ? '点击停止语音识别' : '点击开始语音识别')}
        onClick={() => {
          setError('')
          if (listening) {
            try { recognitionRef.current?.stop() } catch { /* 已停止 */ }
            setListening(false)
          } else {
            try {
              recognitionRef.current?.start()
              setListening(true)
            } catch {
              setError('无法开始语音识别，请改用文字输入')
            }
          }
        }}
      >
        {listening ? <MicOff size={14} /> : <Mic size={14} />}
        <span>{listening ? '停止识别' : '语音输入'}</span>
      </button>
      {error && <span role="status" className="voice-error">{error}</span>}
    </>
  )
}
