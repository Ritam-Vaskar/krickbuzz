'use client'

import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff } from 'lucide-react'

function getRecognitionConstructor() {
  if (typeof window === 'undefined') return null
  return window.SpeechRecognition || window.webkitSpeechRecognition || null
}

export default function VoiceQuestionInput({
  value,
  onChange,
  onStatusChange,
  onSupportChange,
  disabled = false,
}) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef(null)
  const baseTextRef = useRef('')

  useEffect(() => {
    const available = Boolean(getRecognitionConstructor())
    setSupported(available)
    onSupportChange?.(available)
  }, [onSupportChange])

  useEffect(
    () => () => {
      const recognition = recognitionRef.current
      if (!recognition) return
      recognition.onresult = null
      recognition.onerror = null
      recognition.onend = null
      recognition.abort()
    },
    [],
  )

  useEffect(() => {
    if (disabled && listening) recognitionRef.current?.stop()
  }, [disabled, listening])

  function startListening() {
    const Recognition = getRecognitionConstructor()
    if (!Recognition || disabled || listening) return
    const recognition = new Recognition()
    recognition.lang = navigator.language || 'en-US'
    recognition.interimResults = true
    recognition.continuous = false
    baseTextRef.current = value.trim()
    onStatusChange?.('')
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript || '')
        .join('')
        .trim()
      onChange([baseTextRef.current, transcript].filter(Boolean).join(' ').slice(0, 300))
    }
    recognition.onerror = (event) => {
      const errorMessage =
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Microphone access is blocked. You can type your question instead.'
          : event.error === 'no-speech'
            ? 'No speech detected. Try again or type your question.'
            : 'Voice input stopped. You can type your question instead.'
      onStatusChange?.(errorMessage)
      setListening(false)
    }
    recognition.onend = () => setListening(false)
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
      const errorMessage = 'Voice input could not start. You can type your question instead.'
      onStatusChange?.(errorMessage)
    }
  }

  function stopListening() {
    recognitionRef.current?.stop()
    setListening(false)
  }

  return (
    <button
      type="button"
      onClick={listening ? stopListening : startListening}
      disabled={!supported || disabled}
      aria-label={
        !supported
          ? 'Voice input is not supported in this browser'
          : listening
            ? 'Stop voice input'
            : 'Ask a question by voice'
      }
      aria-pressed={listening}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border-strong bg-background/50 text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {listening ? <MicOff size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
    </button>
  )
}
