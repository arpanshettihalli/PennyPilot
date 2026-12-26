import React, { useEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, CircleAlert, LoaderCircle, Plus, Send, User, Wrench } from 'lucide-react';
import { apiRequest } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

const SUGGESTED_PROMPTS = [
  'Find suitable fitness influencers with a budget of ₹5 lakh.',
  'Remove the creator with the highest anomaly score.',
  'Allocate the remaining budget among the most relevant creators.',
  'Show me the current campaign summary and check all constraints.',
];

export function ChatView({ campaign, health, onCampaignUpdated }) {
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [expandedTools, setExpandedTools] = useState({});
  const endRef = useRef(null);

  const ollamaHealth = health?.services?.conversational_agent;

  const loadConversations = async () => {
    try {
      const data = await apiRequest('/api/conversations');
      setConversations(data.conversations || []);
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const openConversation = async (convId) => {
    setError('');
    try {
      const data = await apiRequest(`/api/chat/${convId}`);
      setActiveConvId(convId);
      setMessages(data.messages || []);
    } catch (e) {
      setError(e.message);
    }
  };

  const startNew = () => {
    setActiveConvId(null);
    setMessages([]);
    setError('');
  };

  const sendMessage = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setError('');
    setInput('');
    setSending(true);
    const optimisticUser = { id: `tmp_${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await apiRequest('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          conversation_id: activeConvId,
          campaign_id: campaign?.id || null,
        }),
      });
      setActiveConvId(res.conversation_id);
      if (res.updated_campaign && onCampaignUpdated) {
        onCampaignUpdated(res.updated_campaign);
      }
      // Reload canonical persisted history so tool messages render cleanly
      const full = await apiRequest(`/api/chat/${res.conversation_id}`);
      setMessages(full.messages || []);
      loadConversations();
    } catch (e) {
      setError(e.message);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'system',
          content: `Conversational AI unavailable: ${e.message}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="chat-layout">
      <aside className="panel chat-sidebar">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">HISTORY</div>
            <h2>Conversations</h2>
          </div>
          <button className="icon-btn" onClick={startNew} title="New conversation">
            <Plus size={16} />
          </button>
        </div>
        <div className="conv-list">
          {!conversations.length ? (
            <p className="muted">Start a conversation to plan with PennyPilot.</p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                className={`list-item-btn ${activeConvId === c.id ? 'active' : ''}`}
                onClick={() => openConversation(c.id)}
              >
                <div>
                  <strong>{c.title}</strong>
                  <small>{new Date(c.updated_at).toLocaleDateString()}</small>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="panel chat-main">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">CONVERSATIONAL AGENT</div>
            <h2>PennyPilot AI Strategist ({ollamaHealth?.model || 'Qwen3.5'})</h2>
          </div>
          <StatusBadge
            status={ollamaHealth?.status || 'unavailable'}
            label={ollamaHealth?.available ? 'Ollama Ready' : 'LLM Unavailable'}
          />
        </div>

        {!ollamaHealth?.available && (
          <div className="notice strong-warn">
            <CircleAlert size={16} />
            <div>
              <strong>Conversational model offline:</strong>{' '}
              {ollamaHealth?.detail || 'The private server-side Ollama service is unreachable.'} All
              other tabs (dashboard, agents, creator review, planner, approval) remain usable.
            </div>
          </div>
        )}

        {error && (
          <div className="alert error mt-8">
            <CircleAlert size={15} />
            <span>{error}</span>
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}

        <div className="chat-messages">
          {messages.length === 0 && (
            <div className="chat-empty">
              <div className="empty-art"><Bot size={26} /></div>
              <strong>Ask PennyPilot to plan, audit, or optimize</strong>
              <p className="muted">
                Responses use real FastAPI tool calls against the saved ML agents and OR-Tools solver.
                No numbers are fabricated.
              </p>
              <div className="suggestion-grid">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button key={prompt} className="chip-btn" onClick={() => sendMessage(prompt)}>
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            if (msg.role === 'tool') {
              const key = msg.id || idx;
              const open = !!expandedTools[key];
              return (
                <div className="tool-card" key={key}>
                  <button
                    className="tool-card-head"
                    onClick={() => setExpandedTools((p) => ({ ...p, [key]: !p[key] }))}
                  >
                    <Wrench size={13} />
                    <span>Tool executed: <strong>{msg.tool_name}</strong></span>
                    <StatusBadge
                      status={msg.tool_result?.ok === false ? 'failed' : 'ok'}
                      label={msg.tool_result?.ok === false ? 'Error' : 'OK'}
                    />
                    {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {open && (
                    <pre className="tool-json">
                      {JSON.stringify(msg.tool_result || msg.content, null, 2)}
                    </pre>
                  )}
                </div>
              );
            }
            if (msg.role === 'assistant' && !msg.content && msg.tool_calls?.length) {
              return null;
            }
            return (
              <div className={`chat-bubble ${msg.role}`} key={msg.id || idx}>
                <div className="bubble-icon">
                  {msg.role === 'user' ? <User size={15} /> : msg.role === 'system' ? <CircleAlert size={15} /> : <Bot size={15} />}
                </div>
                <div className="bubble-body">
                  <div className="bubble-meta">{msg.role === 'user' ? 'You' : msg.role === 'system' ? 'System' : 'PennyPilot'}</div>
                  <div className="bubble-text">{msg.content}</div>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="chat-bubble assistant">
              <div className="bubble-icon"><LoaderCircle className="spin" size={15} /></div>
              <div className="bubble-body">
                <div className="bubble-text muted">Consulting agents & thinking…</div>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="chat-input-bar"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Describe your campaign or ask to adjust creators and budget..."
            disabled={sending}
          />
          <button className="primary-button compact" type="submit" disabled={sending || !input.trim()}>
            <Send size={15} /> Send
          </button>
        </form>
      </section>
    </div>
  );
}
