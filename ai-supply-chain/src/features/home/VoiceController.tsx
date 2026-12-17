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
        onTranscript(e.results[0][0].transcript)
      }
      recognition.onerror = () => {
        setListening(false)
        setError('语音识别失败，请改用文字输入')
      }
      recognition.onend = () => setListening(false)
      recognitionRef.current = recognition
    }
    return () => recognitionRef.current?.stop()
  }, [onTranscript])

  useEffect(() => {
    if (!speakText || !('speechSynthesis' in window)) return
    const utterance = new SpeechSynthesisUtterance(speakText)
    utterance.lang = 'zh-CN'
    utterance.rate = 1
    window.speechSynthesis.speak(utterance)
    return () => window.speechSynthesis.cancel()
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
    <button
      className={`voice-btn ${listening ? 'listening' : ''}`}
      aria-pressed={listening}
      title={error || (listening ? '点击停止语音识别' : '点击开始语音识别')}
      onClick={() => {
        setError('')
        if (listening) recognitionRef.current?.stop()
        else {
          recognitionRef.current?.start()
          setListening(true)
        }
      }}
    >
      {listening ? <MicOff size={14} /> : <Mic size={14} />}
      <span>{listening ? '停止识别' : '语音输入'}</span>
    </button>
  )
}
