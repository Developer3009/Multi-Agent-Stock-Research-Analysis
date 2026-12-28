"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useStockMind } from "@/context/StockMindContext";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  intent?: string | null;
  engine?: string | null;
  fastPath?: boolean;
}

const QUICK_PROMPTS = [
  "Summarize risks",
  "Any signal conflicts?",
  "5D health score",
  "Z-score anomalies",
  "What is WACC?",
  "ML forecast range",
];

function renderSimpleBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={idx} className="font-bold text-[#F1F5F9]">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function ResearchCopilot() {
  const { user, selectedTicker } = useStockMind();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const msgSeqRef = useRef(0);

  useEffect(() => {
    if (!open || !user) return;
    fetch(`/api/v1/assistant?symbol=${encodeURIComponent(selectedTicker)}`)
      .then((r) => (r.ok ? r.json() : { messages: [] }))
      .then((json: { messages?: ChatMessage[] }) => {
        if (Array.isArray(json.messages)) {
          setMessages(json.messages);
        }
      })
      .catch(() => undefined);
  }, [open, user, selectedTicker]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  if (!user) return null;

  const sendQuestion = async (rawQ?: string) => {
    const q = (rawQ ?? input).trim();
    if (!q || busy) return;
    setError(null);
    setBusy(true);
    if (!rawQ) setInput("");

    const tempId = `tmp_${++msgSeqRef.current}`;
    setMessages((prev) => [...prev, { id: tempId, role: "user", content: q }]);

    try {
      const currentTab =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("tab") ??
            window.location.pathname.replace("/", "")
          : undefined;
      const res = await fetch("/api/v1/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          symbol: selectedTicker,
          activeSection: currentTab || "overview",
        }),
      });
      const json = (await res.json()) as {
        error?: { message?: string } | string;
        reply?: {
          answer: string;
          intent: string;
          engine: string;
          fastPath: boolean;
        };
      };
      if (!res.ok || !json.reply) {
        const msg =
          typeof json.error === "string"
            ? json.error
            : json.error?.message || "Copilot request failed.";
        setError(msg);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `ast_${++msgSeqRef.current}`,
          role: "assistant",
          content: json.reply!.answer,
          intent: json.reply!.intent,
          engine: json.reply!.engine,
          fastPath: json.reply!.fastPath,
        },
      ]);
    } catch {
      setError("Network error while reaching Research Copilot.");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    await fetch(
      `/api/v1/assistant?symbol=${encodeURIComponent(selectedTicker)}`,
      { method: "DELETE" }
    ).catch(() => undefined);
    setMessages([]);
  };

  return (
    <div className="no-print fixed bottom-5 right-5 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Research Copilot"
          className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#B45309] text-white border border-[#D97706] shadow-xl font-body text-[13px] font-bold hover:bg-[#92400E] transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          <span>Research Copilot</span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#0B0F14]/50 text-[#FDE68A]">
            {selectedTicker}
          </span>
        </button>
      ) : (
        <aside
          aria-label="Research Copilot drawer"
          className="w-[min(92vw,390px)] h-[520px] rounded-2xl bg-[#121821] border border-[#273244] shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#171F2B] border-b border-[#273244] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="w-4 h-4 text-[#22D3EE] shrink-0" />
              <div className="min-w-0">
                <div className="font-title text-[14px] font-bold text-[#F1F5F9] truncate">
                  Research Copilot · {selectedTicker}
                </div>
                <div className="font-mono text-[10px] text-[#94A3B8]">
                  Report-grounded · Zero-advice guardrails
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClear}
                title="Clear ticker chat history"
                className="cursor-pointer p-1.5 rounded-lg text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#FCA5A5]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Research Copilot"
                className="cursor-pointer p-1.5 rounded-lg text-[#94A3B8] hover:bg-[#1F2937] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2.5">
            {messages.length === 0 && (
              <div className="p-3 rounded-xl bg-[#0B0F14] border border-[#273244] text-[12px] text-[#94A3B8] flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-[#FDE68A] font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ask grounded questions about {selectedTicker}</span>
                </div>
                <p>
                  Metrics, anomalies, cross-agent conflicts, ML cones, and
                  literacy terms respond instantly via zero-token fast paths.
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-3 rounded-xl text-[12.5px] leading-5 whitespace-pre-wrap ${
                  m.role === "user"
                    ? "ml-8 bg-[#B45309]/25 border border-[#D97706]/40 text-[#F1F5F9]"
                    : "mr-4 bg-[#171F2B] border border-[#273244] text-[#CBD5E1]"
                }`}
              >
                {renderSimpleBold(m.content)}
                {m.role === "assistant" && m.engine && (
                  <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[10px] text-[#64748B]">
                    {m.fastPath && <Zap className="w-3 h-3 text-[#34D399]" />}
                    <span>{m.engine}</span>
                    {m.intent && <span>· {m.intent}</span>}
                  </div>
                )}
              </div>
            ))}

            {error && (
              <div className="p-2.5 rounded-lg bg-[#450A0A] border border-[#F87171]/30 text-[11.5px] text-[#FCA5A5]">
                {error}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="px-3 pt-2 pb-1 flex flex-wrap gap-1.5 border-t border-[#273244]/70 bg-[#0B0F14]/50">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={busy}
                onClick={() => sendQuestion(qp)}
                className="cursor-pointer px-2 py-1 rounded-full bg-[#171F2B] border border-[#273244] font-mono text-[10px] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-[#D97706] disabled:opacity-50"
              >
                {qp}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion();
            }}
            className="p-3 bg-[#171F2B] border-t border-[#273244] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Ask about ${selectedTicker}…`}
              maxLength={600}
              className="flex-1 px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#273244] text-[12.5px] text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#D97706]"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send question"
              className="cursor-pointer p-2 rounded-lg bg-[#B45309] text-white hover:bg-[#92400E] disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </div>
  );
}
