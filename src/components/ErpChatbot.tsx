'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Bot,
  MessageSquare,
  X,
  Send,
  RotateCcw,
  ArrowUpRight,
  Loader2,
  Minimize2,
} from 'lucide-react';
import type { ErpChatContext, ErpChatResponse } from '@/lib/erp-assistant';
import type { UserSession } from '@/lib/rbac';
import { motion, AnimatePresence } from 'framer-motion';
import { MotionButton, ERP_SPRING } from '@/components/MotionPrimitives';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  payload?: ErpChatResponse;
  createdAt: string;
}

const STARTER_PROMPTS = [
  'Ajke koyta order asse?',
  'Ajke koto takar sale hoise?',
  'Pending leave koyta?',
];

const INITIAL_MESSAGE: ChatMessage = {
  id: 'welcome-msg',
  sender: 'assistant',
  text: 'Assalamu Alaikum! Ami **RegardsGarmentsERP AI**. Apnar ERP database theke order, sale, buyer, production, attendance ba salary niye jekono proshno korun.',
  createdAt: 'Live',
};

function renderFormattedText(text: string) {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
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
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export default function ErpChatbot({ currentUser }: { currentUser: UserSession }) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_MESSAGE]);
  const [lastContext, setLastContext] = useState<ErpChatContext | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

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
        .filter((m) => m.id !== 'welcome-msg' && !m.id.startsWith('err-'))
        .slice(-6)
        .map((m) => ({ role: m.sender, text: m.text }));

      const res = await fetch('/api/erp-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          role: currentUser.role,
          context: lastContext,
          history,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.data) {
        throw new Error(json.error || 'Unable to query ERP database.');
      }

      const payload: ErpChatResponse = json.data;
      if (payload.context) {
        setLastContext(payload.context);
      }
      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        sender: 'assistant',
        text: payload.answer,
        payload,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'assistant',
          text: `ERP Database query failed: ${(err as Error).message}`,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleReset = () => {
    setMessages([INITIAL_MESSAGE]);
    setLastContext(null);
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
          className="mb-3 flex h-[520px] max-h-[80vh] w-[calc(100vw-2rem)] sm:w-[395px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          role="dialog"
          aria-label="RegardsERP AI Assistant"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-gradient-to-r from-[#0b63f6] via-[#083576] to-[#041840] px-4 py-3 text-white">
            <div className="flex items-center space-x-2.5">
              <div className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
                <Bot className="h-4.5 w-4.5 text-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-indigo-800 bg-emerald-400" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold tracking-tight">RegardsERP AI</h3>
                <p className="text-[10px] text-blue-100/90">Live Garments Database Assistant</p>
              </div>
            </div>

            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={handleReset}
                title="Clear conversation"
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
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${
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

                      {/* Exact DB Rows (compact) */}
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

                      {/* Contextual Follow-up Suggestions on latest assistant message */}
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

            {/* Only show 3 clean starter suggestions before first user message */}
            {messages.length === 1 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {STARTER_PROMPTS.map((prompt) => (
                  <MotionButton
                    key={prompt}
                    type="button"
                    disabled={loading}
                    onClick={() => sendMessage(prompt)}
                    className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {prompt}
                  </MotionButton>
                ))}
              </div>
            )}

            {loading && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start"
              >
                <div className="flex items-center space-x-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                  <span>Checking database...</span>
                </div>
              </motion.div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Proshno korun (e.g. ajke koto sale hoise?)..."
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

      {/* Floating Right-Side Trigger Button (Chat icon, no star icon) */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.05, y: -2 }}
        whileTap={{ scale: 0.94 }}
        transition={ERP_SPRING}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Close ERP AI Assistant' : 'Open ERP AI Assistant'}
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
          <div className="text-xs font-extrabold leading-none">ERP AI Assistant</div>
          <div className="mt-0.5 text-[9px] font-medium text-blue-100 leading-none">
            {isOpen ? 'Click to minimize' : 'Ask Live Garments DB'}
          </div>
        </div>
      </motion.button>
    </div>
  );
}
