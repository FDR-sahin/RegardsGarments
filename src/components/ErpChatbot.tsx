'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bot,
  MessageSquare,
  X,
  Send,
  RotateCcw,
  ArrowUpRight,
  Loader2,
  Minimize2,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import type { ErpChatContext, ErpChatResponse } from '@/lib/erp-assistant';
import type { PendingAgentAction } from '@/lib/erp-agent-actions';
import type { UserSession } from '@/lib/rbac';
import { motion, AnimatePresence } from 'framer-motion';
import { MotionButton, ERP_SPRING } from '@/components/MotionPrimitives';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  payload?: ErpChatResponse;
  actionResolved?: 'confirmed' | 'cancelled';
  createdAt: string;
}

const FALLBACK_WELCOME: ChatMessage = {
  id: 'welcome-msg',
  sender: 'assistant',
  text: 'Assalamu Alaikum! Ami **RegardsERP AI Agent**. Apni jekono proshno korun ba command din (jemon: *"Pending leave approve koro"* ba *"Automation scan chalaw"*).',
  createdAt: 'Live',
};

function renderFormattedText(text: string) {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, idx) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={idx} className="font-bold text-slate-900 dark:text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith('`') && part.endsWith('`')) {
            return (
              <code
                key={idx}
                className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] text-blue-700 dark:bg-slate-800 dark:text-blue-300"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return (
              <em key={idx} className="italic text-slate-700 dark:text-slate-300">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export default function ErpChatbot({ currentUser }: { currentUser: UserSession }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([FALLBACK_WELCOME]);
  const [lastContext, setLastContext] = useState<ErpChatContext | null>(null);
  const [greetingLoaded, setGreetingLoaded] = useState(false);
  const [voiceOutput, setVoiceOutput] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [micLang, setMicLang] = useState<'en-US' | 'bn-BD'>('en-US');
  const [showGuide, setShowGuide] = useState(true);
  const [guideTab, setGuideTab] = useState<'ask' | 'task' | 'hr'>('ask');
  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const sendMessageRef = useRef<(text: string) => void>(() => {});

  const speakText = useCallback(
    (text: string) => {
      if (!voiceOutput || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        // Clean markdown, currency symbols, emojis, bullets, and keep spoken summary crisp
        const firstLine = text
          .split('\n')[0]
          .replace(/৳/g, ' taka ')
          .replace(/\$/g, ' dollar ')
          .replace(/[*`•>]/g, '')
          .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 200);
        if (!firstLine) return;

        const utter = new SpeechSynthesisUtterance(firstLine);
        const voices = window.speechSynthesis.getVoices();
        const hasBengali = /[\u0980-\u09FF]/.test(firstLine);
        const preferred =
          (hasBengali && voices.find((v) => v.lang.startsWith('bn'))) ||
          voices.find((v) => /natural|neural|google|aria|jenny|sonia|zira/i.test(v.name) && v.lang.startsWith('en')) ||
          voices.find((v) => v.lang.startsWith('en'));
        if (preferred) utter.voice = preferred;
        utter.lang = preferred?.lang || (hasBengali ? 'bn-BD' : 'en-US');
        utter.rate = 0.96;
        utter.pitch = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {}
    },
    [voiceOutput]
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      setSpeechSupported(Boolean(SR));
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const loadProactiveGreeting = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/erp-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'greeting',
          role: currentUser.role,
          username: currentUser.username,
          name: currentUser.name,
        }),
      });
      const json = await res.json();
      if (res.ok && json.data) {
        const payload: ErpChatResponse = json.data;
        setMessages([
          {
            id: `greet-${Date.now()}`,
            sender: 'assistant',
            text: payload.answer,
            payload,
            createdAt: 'Live',
          },
        ]);
        if (payload.context) setLastContext(payload.context);
        speakText(payload.answer);
      }
    } catch {
      // Keep fallback welcome silently
    } finally {
      setLoading(false);
      setGreetingLoaded(true);
    }
  }, [currentUser.name, currentUser.role, currentUser.username, speakText]);

  useEffect(() => {
    if (isOpen && !greetingLoaded) {
      loadProactiveGreeting();
    }
  }, [isOpen, greetingLoaded, loadProactiveGreeting]);

  // Reload live agent greeting & permissions whenever Super Admin switches active role
  const prevRoleRef = useRef(currentUser.role);
  useEffect(() => {
    if (prevRoleRef.current !== currentUser.role) {
      prevRoleRef.current = currentUser.role;
      setLastContext(null);
      if (isOpen) {
        loadProactiveGreeting();
      } else {
        setGreetingLoaded(false);
      }
    }
  }, [currentUser.role, isOpen, loadProactiveGreeting]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      createdAt: nowLabel,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const history = messages
        .filter((m) => !m.id.startsWith('err-'))
        .slice(-6)
        .map((m) => ({ role: m.sender, text: m.text }));

      const res = await fetch('/api/erp-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'query',
          message: trimmed,
          role: currentUser.role,
          username: currentUser.username,
          currentPath: pathname,
          context: lastContext,
          history,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.data) {
        throw new Error(json.error || 'Unable to query ERP database.');
      }

      const payload: ErpChatResponse = json.data;
      setLastContext(
        payload.context ?? (lastContext ? { ...lastContext, awaitingSlot: undefined } : null)
      );

      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        sender: 'assistant',
        text: payload.answer,
        payload,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, botMsg]);
      speakText(payload.answer);
      if (payload.navigateTo && payload.navigateTo !== pathname) {
        router.push(payload.navigateTo);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'assistant',
          text: `ERP Agent error: ${(err as Error).message}`,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmAction = async (msgId: string, action: PendingAgentAction) => {
    setConfirmingId(action.id);
    try {
      const res = await fetch('/api/erp-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'confirm_action',
          action,
          role: currentUser.role,
          username: currentUser.username,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.data) {
        throw new Error(json.error || 'Action execution failed');
      }
      const payload: ErpChatResponse = json.data;
      setLastContext((prev) => (prev ? { ...prev, awaitingSlot: undefined } : null));
      setMessages((prev) => [
        ...prev.map((m) => (m.id === msgId ? { ...m, actionResolved: 'confirmed' as const } : m)),
        {
          id: `exec-${Date.now()}`,
          sender: 'assistant',
          text: payload.answer,
          payload,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      speakText(payload.answer);
      router.refresh();
      window.dispatchEvent(
        new CustomEvent('erp:data-updated', { detail: { actionType: action.actionType } })
      );
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'assistant',
          text: `Execution failed: ${(err as Error).message}`,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setConfirmingId(null);
    }
  };

  const handleCancelAction = (msgId: string) => {
    setLastContext((prev) => (prev ? { ...prev, awaitingSlot: undefined } : null));
    setMessages((prev) => [
      ...prev.map((m) => (m.id === msgId ? { ...m, actionResolved: 'cancelled' as const } : m)),
      {
        id: `cancel-${Date.now()}`,
        sender: 'assistant',
        text: 'Thik ache, kajta cancel kora hoyeche. R ki korte hobe bolun.',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const stopMicMonitor = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicMonitor();
      try {
        recognitionRef.current?.stop();
      } catch {}
    };
  }, [stopMicMonitor]);

  const toggleVoiceListen = async () => {
    if (typeof window === 'undefined') return;
    setVoiceError('');

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      stopMicMonitor();
      setIsListening(false);
      setInterimText('');
      return;
    }

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceError('Ei browser-e voice recognition supported na — Google Chrome ba Microsoft Edge use korun, othoba niche type korun.');
      return;
    }

    // Start live microphone volume meter so user immediately sees audio input!
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((s, v) => s + v, 0) / (data.length || 1);
            setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch {
        setVoiceError('Microphone permission denied! Browser address bar-er Mic icon theke Allow korun.');
        return;
      }
    }

    try {
      const recognition = new SR();
      recognition.lang = micLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: any) => {
        let interim = '';
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += piece;
          } else {
            interim += piece;
          }
        }
        if (interim) {
          setInterimText(interim);
          setInput(interim);
        }
        if (finalTranscript.trim()) {
          setInterimText('');
          setInput('');
          stopMicMonitor();
          setIsListening(false);
          sendMessageRef.current(finalTranscript.trim());
        }
      };

      recognition.onerror = (ev: any) => {
        const errCode = ev?.error || 'unknown';
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setVoiceError('Microphone permission blocked! Browser setting theke Allow korun.');
        } else if (errCode === 'no-speech') {
          setVoiceError('Kono kotha shona jayni — mic-er kache ektu jore bolun.');
        } else if (errCode === 'audio-capture') {
          setVoiceError('Kono microphone device pawa jayni.');
        } else if (errCode === 'network') {
          setVoiceError('Speech server network error — Chrome/Edge use korun ba type korun.');
        } else if (errCode !== 'aborted') {
          setVoiceError(`Voice error (${errCode}) — abar try korun.`);
        }
        stopMicMonitor();
        setIsListening(false);
        setInterimText('');
      };

      recognition.onend = () => {
        stopMicMonitor();
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setInterimText('');
      setIsListening(true);
      recognition.start();
    } catch {
      stopMicMonitor();
      setIsListening(false);
      setVoiceError('Voice recognition start kora jayni — browser permission check korun.');
    }
  };

  sendMessageRef.current = sendMessage;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleReset = () => {
    setLastContext(null);
    loadProactiveGreeting();
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
      {/* Floating Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="erp-chat-dialog"
            initial={{ opacity: 0, y: 20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            transition={ERP_SPRING}
            style={{ transformOrigin: 'bottom right' }}
            className="mb-3 flex h-[540px] max-h-[82vh] w-[calc(100vw-2rem)] sm:w-[410px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            role="dialog"
            aria-label="RegardsERP AI Agent"
          >
            {/* Header */}
            <div className="flex items-center justify-between bg-gradient-to-r from-[#0b63f6] via-[#083576] to-[#041840] px-4 py-3 text-white">
              <div className="flex items-center space-x-2.5">
                <div className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
                  <Bot className="h-4.5 w-4.5 text-white" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-indigo-800 bg-emerald-400" />
                </div>
                <div>
                  <h3 className="text-xs font-extrabold tracking-tight">RegardsERP AI Agent</h3>
                  <p className="text-[10px] text-blue-100/90">
                    {currentUser.role} &bull; Voice &amp; Live Automation
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-1">
                <button
                  type="button"
                  onClick={() => setVoiceOutput((p) => !p)}
                  title={voiceOutput ? 'Mute Agent Voice' : 'Enable Agent Voice Reply'}
                  className={`rounded-lg p-1.5 transition ${
                    voiceOutput ? 'bg-white/25 text-white' : 'text-blue-100 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {voiceOutput ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  title="Refresh Greeting & Reset"
                  className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 hover:text-white transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Minimize"
                  className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 hover:text-white transition"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Close"
                  className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 hover:text-white transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-3.5 dark:bg-slate-950/40">
              {messages.map((msg, msgIdx) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${
                      msg.sender === 'user'
                        ? 'rounded-br-sm bg-[#0b63f6] text-white'
                        : 'rounded-bl-sm border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {msg.sender === 'user' ? (
                      <span>{msg.text}</span>
                    ) : (
                      <div className="space-y-2">
                        <div>{renderFormattedText(msg.text)}</div>

                        {/* Interactive Confirmation Card for Agent Actions */}
                        {msg.payload?.pendingAction && (
                          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/30 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900 dark:text-white">
                                <ShieldCheck className="h-3.5 w-3.5 text-[#0b63f6]" />
                                <span>{msg.payload.pendingAction.title}</span>
                              </div>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  msg.payload.pendingAction.riskLevel === 'high'
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-700'
                                }`}
                              >
                                {msg.payload.pendingAction.riskLevel} risk
                              </span>
                            </div>

                            <div className="space-y-1 rounded-lg bg-white/90 p-2 text-[10px] dark:bg-slate-900/80">
                              {msg.payload.pendingAction.fields.map((f, fIdx) => (
                                <div key={fIdx} className="flex justify-between gap-2">
                                  <span className="text-slate-500">{f.label}:</span>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                                    {f.value}
                                  </span>
                                </div>
                              ))}
                            </div>

                            {msg.actionResolved ? (
                              <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-600">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>
                                  {msg.actionResolved === 'confirmed' ? 'Confirmed & Executed' : 'Cancelled'}
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-2 pt-0.5">
                                <MotionButton
                                  type="button"
                                  disabled={confirmingId === msg.payload.pendingAction.id}
                                  onClick={() => handleCancelAction(msg.id)}
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                                >
                                  Cancel
                                </MotionButton>
                                <MotionButton
                                  type="button"
                                  disabled={confirmingId === msg.payload.pendingAction.id}
                                  onClick={() => handleConfirmAction(msg.id, msg.payload!.pendingAction!)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[10px] font-bold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
                                >
                                  {confirmingId === msg.payload.pendingAction.id && (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  )}
                                  <span>Confirm &amp; Execute</span>
                                </MotionButton>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Compact KPI Metrics */}
                        {msg.payload?.metrics && msg.payload.metrics.length > 0 && (
                          <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                            {msg.payload.metrics.map((m, idx) => (
                              <div
                                key={idx}
                                className="rounded-lg bg-slate-50 px-2 py-1 dark:bg-slate-800/70"
                              >
                                <div className="text-[9px] font-medium text-slate-500 dark:text-slate-400">
                                  {m.label}
                                </div>
                                <div className="text-[11px] font-extrabold text-slate-900 dark:text-white">
                                  {m.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Exact DB Rows */}
                        {msg.payload?.rows && msg.payload.rows.length > 0 && (
                          <div className="space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                            {msg.payload.rows.map((row, idx) => (
                              <div
                                key={idx}
                                className="rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-800/60"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                                    {row.title}
                                  </span>
                                  {row.badge && (
                                    <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                                      {row.badge}
                                    </span>
                                  )}
                                </div>
                                {row.subtitle && (
                                  <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                    {row.subtitle}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Direct Link(s) */}
                        {msg.payload?.links && msg.payload.links.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {msg.payload.links.map((lnk) => (
                              <Link
                                key={lnk.href}
                                href={lnk.href}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                              >
                                <span>{lnk.label}</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </Link>
                            ))}
                          </div>
                        )}

                        {/* Contextual Follow-up Suggestions */}
                        {msgIdx === messages.length - 1 &&
                          msg.payload?.suggestions &&
                          msg.payload.suggestions.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {msg.payload.suggestions.map((sug) => (
                                <MotionButton
                                  key={sug}
                                  type="button"
                                  disabled={loading}
                                  onClick={() => sendMessage(sug)}
                                  className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  {sug}
                                </MotionButton>
                              ))}
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                  <span className="mt-0.5 px-1 text-[9px] text-slate-400">{msg.createdAt}</span>
                </motion.div>
              ))}

              {loading && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start"
                >
                  <div className="flex items-center space-x-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    <span>AI Agent thinking...</span>
                  </div>
                </motion.div>
              )}
              <div ref={endRef} />
            </div>

            {/* Interactive Prompt Guide Bar ("What can I say?") */}
            <div className="border-t border-slate-100 bg-slate-50/90 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {([
                    { id: 'ask', label: 'Ask Data' },
                    { id: 'task', label: 'Do Task' },
                    { id: 'hr', label: 'HR & Acc' },
                  ] as const).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setGuideTab(t.id);
                        setShowGuide(true);
                      }}
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                        guideTab === t.id && showGuide
                          ? 'bg-[#0b63f6] text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:border-blue-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide((p) => !p)}
                  className="text-[10px] font-semibold text-[#0b63f6] hover:underline"
                >
                  {showGuide ? 'Hide Ideas' : 'Show Ideas'}
                </button>
              </div>

              {showGuide && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {(guideTab === 'ask'
                    ? [
                        'Buyer der gmail dao',
                        'Ajke koyta order?',
                        'Ke absent?',
                        'Accounting summary dekhaw',
                      ]
                    : guideTab === 'task'
                      ? [
                          'Notun buyer add koro',
                          'Notun PO entry koro',
                          'AURORA ke message pathao',
                          'Pending leave approve koro',
                        ]
                      : [
                          'Monthly salary sheet koto?',
                          'Export LC koto baki?',
                          'Automation scan chalaw',
                          'Manpower requisition dao',
                        ]
                  ).map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      disabled={loading}
                      onClick={() => sendMessage(ex)}
                      className="rounded-full border border-blue-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-[#0b63f6] hover:bg-blue-50 hover:text-[#0b63f6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live Listening Visualizer / Error Banner */}
            <AnimatePresence>
              {(isListening || voiceError) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className={`border-t px-3 py-2 text-[11px] ${
                    voiceError
                      ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                      : 'border-blue-200 bg-blue-50/90 text-[#0b63f6] dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300'
                  }`}
                >
                  {voiceError ? (
                    <div className="flex items-center justify-between gap-2">
                      <span>{voiceError}</span>
                      <button
                        type="button"
                        onClick={() => setVoiceError('')}
                        className="shrink-0 font-bold underline"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="flex items-end gap-0.5 h-4">
                          {[0.4, 0.7, 1.0, 0.8, 0.5].map((mult, idx) => (
                            <span
                              key={idx}
                              style={{
                                height: `${Math.max(20, Math.min(100, micLevel * mult + 15))}%`,
                              }}
                              className="w-1 rounded-full bg-red-500 transition-all duration-75"
                            />
                          ))}
                        </div>
                        <span className="truncate font-semibold">
                          {interimText
                            ? `Shunchi: "${interimText}"`
                            : `Shunchi (${micLang === 'bn-BD' ? 'বাংলা' : 'EN/Banglish'}) — kotha bolun...`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={toggleVoiceListen}
                        className="shrink-0 rounded bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white"
                      >
                        Stop
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Input Bar with Always-Visible Voice Mic & Language Toggle */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-1.5 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              {speechSupported && (
                <button
                  type="button"
                  onClick={() => setMicLang((l) => (l === 'en-US' ? 'bn-BD' : 'en-US'))}
                  title="Switch Voice Language (Banglish/EN vs Bangla)"
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-1.5 text-[9px] font-bold text-slate-600 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  {micLang === 'bn-BD' ? 'বাংলা' : 'EN'}
                </button>
              )}
              <MotionButton
                type="button"
                onClick={toggleVoiceListen}
                title={isListening ? 'Stop listening' : 'Speak with Mic'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                  isListening
                    ? 'border-red-400 bg-red-50 text-red-600 ring-2 ring-red-200'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-400 hover:text-[#0b63f6] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </MotionButton>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={isListening ? 'Listening...' : 'Proshno ba command din...'}
                disabled={loading}
                className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
              />
              <MotionButton
                type="submit"
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0b63f6] text-white shadow-sm hover:bg-[#0952cc] disabled:opacity-50 transition"
              >
                <Send className="h-4 w-4" />
              </MotionButton>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Right-Side Trigger Button */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.05, y: -2 }}
        whileTap={{ scale: 0.94 }}
        transition={ERP_SPRING}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Close ERP AI Agent' : 'Open ERP AI Agent'}
        className="group flex items-center space-x-2.5 rounded-full bg-gradient-to-r from-[#0b63f6] via-[#083576] to-[#041840] px-4 py-3 text-white shadow-xl ring-2 ring-white/80 hover:shadow-2xl dark:ring-slate-800"
      >
        <div className="relative flex items-center justify-center">
          {isOpen ? <X className="h-5 w-5" /> : <MessageSquare className="h-5 w-5" />}
          {!isOpen && (
            <span className="absolute -right-1 -top-1 flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
          )}
        </div>
        <div className="text-left">
          <div className="text-xs font-extrabold leading-none">ERP AI Agent</div>
          <div className="mt-0.5 text-[9px] font-medium text-blue-100 leading-none">
            {isOpen ? 'Click to minimize' : 'Voice & Live Automation'}
          </div>
        </div>
      </motion.button>
    </div>
  );
}
