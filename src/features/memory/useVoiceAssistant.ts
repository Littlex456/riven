import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

const AUTO_SPEAK_KEY = 'riven.ai.voice.autoSpeak';
const SPEAK_RATE_KEY = 'riven.ai.voice.rate';

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' code block omitted ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function useVoiceAssistant({
  onFinalTranscript,
}: {
  onFinalTranscript?: (transcript: string, isHandsFree: boolean) => void;
}) {
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const finalBufferRef = useRef('');
  const cancelledRef = useRef(false);
  const handsFreeRef = useRef(false);

  const [sttSupported] = useState(() => Boolean(getRecognitionCtor()));
  const [ttsSupported] = useState(
    () => typeof window !== 'undefined' && 'speechSynthesis' in window
  );

  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [handsFree, setHandsFree] = useState(false);

  const [autoSpeak, setAutoSpeakState] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(AUTO_SPEAK_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [speechRate, setSpeechRateState] = useState(() => {
    if (typeof window === 'undefined') return 1;
    try {
      const val = Number(window.localStorage.getItem(SPEAK_RATE_KEY));
      return val >= 0.75 && val <= 1.75 ? val : 1;
    } catch {
      return 1;
    }
  });

  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<'idle' | 'speaking' | 'paused'>('idle');

  const setAutoSpeak = useCallback((enabled: boolean) => {
    setAutoSpeakState(enabled);
    try {
      window.localStorage.setItem(AUTO_SPEAK_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }, []);

  const setSpeechRate = useCallback((rate: number) => {
    setSpeechRateState(rate);
    try {
      window.localStorage.setItem(SPEAK_RATE_KEY, String(rate));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    setSpeakingMessageId(null);
    setSpeechState('idle');
  }, []);

  const speak = useCallback(
    (messageId: string, rawText: string, onComplete?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceError('Spoken playback is not supported in this browser.');
        return;
      }
      const cleaned = cleanTextForSpeech(rawText);
      if (!cleaned) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      utterance.rate = speechRate;
      utterance.lang = navigator.language || 'en-US';

      utterance.onstart = () => {
        setSpeakingMessageId(messageId);
        setSpeechState('speaking');
      };
      utterance.onpause = () => {
        setSpeechState('paused');
      };
      utterance.onresume = () => {
        setSpeechState('speaking');
      };
      utterance.onend = () => {
        setSpeakingMessageId(null);
        setSpeechState('idle');
        onComplete?.();
      };
      utterance.onerror = () => {
        setSpeakingMessageId(null);
        setSpeechState('idle');
      };

      setSpeakingMessageId(messageId);
      setSpeechState('speaking');
      window.speechSynthesis.speak(utterance);
    },
    [speechRate]
  );

  const pauseSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      setSpeechState('paused');
    }
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setSpeechState('speaking');
    }
  }, []);

  const stopListening = useCallback(() => {
    cancelledRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // Already stopped
    }
  }, []);

  const cancelListening = useCallback(() => {
    cancelledRef.current = true;
    finalBufferRef.current = '';
    setInterimText('');
    setIsListening(false);
    handsFreeRef.current = false;
    setHandsFree(false);
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore abort errors
    }
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      setVoiceError(
        'Voice input is not supported in this browser. Try Chrome, Edge, or Safari.'
      );
      return;
    }

    stopSpeaking();
    setVoiceError(null);
    cancelledRef.current = false;
    finalBufferRef.current = '';
    setInterimText('');

    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore stale session
    }

    const recognition = new Ctor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalBufferRef.current += `${piece} `;
        } else {
          interim += piece;
        }
      }
      setInterimText(`${finalBufferRef.current}${interim}`.trim());
    };

    recognition.onerror = (event) => {
      if (cancelledRef.current) return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceError(
          'Microphone permission was denied. Allow microphone access in your browser settings to speak.'
        );
        handsFreeRef.current = false;
        setHandsFree(false);
      } else if (event.error === 'no-speech') {
        setVoiceError('No speech was detected. Tap the microphone and try again.');
      } else if (event.error === 'network') {
        setVoiceError('Voice recognition had a connection issue. Please try again.');
      } else if (event.error !== 'aborted') {
        setVoiceError('Voice input stopped unexpectedly. Please try again.');
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      const captured = finalBufferRef.current.trim();
      if (!cancelledRef.current && captured) {
        onFinalTranscript?.(captured, handsFreeRef.current);
      }
      finalBufferRef.current = '';
      setInterimText('');
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError('Unable to start microphone input right now.');
      setIsListening(false);
    }
  }, [onFinalTranscript, stopSpeaking]);

  const toggleHandsFree = useCallback(() => {
    setHandsFree((prev) => {
      const next = !prev;
      handsFreeRef.current = next;
      if (next) {
        if (!autoSpeak && ttsSupported) {
          setAutoSpeak(true);
        }
        startListening();
      } else {
        cancelListening();
        stopSpeaking();
      }
      return next;
    });
  }, [autoSpeak, cancelListening, setAutoSpeak, startListening, stopSpeaking, ttsSupported]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        cancelListening();
        stopSpeaking();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      cancelListening();
      stopSpeaking();
    };
  }, [cancelListening, stopSpeaking]);

  return {
    sttSupported,
    ttsSupported,
    isListening,
    interimText,
    voiceError,
    setVoiceError,
    handsFree,
    toggleHandsFree,
    autoSpeak,
    setAutoSpeak,
    speechRate,
    setSpeechRate,
    speakingMessageId,
    speechState,
    startListening,
    stopListening,
    cancelListening,
    speak,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
  };
}
