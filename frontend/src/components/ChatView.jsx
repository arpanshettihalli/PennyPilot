import React, { useEffect, useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, CircleAlert, LoaderCircle, Plus, Send, User, Wrench } from 'lucide-react';
import { apiRequest } from '../api.js';
import { serviceMessage } from '../errors.js';
import { StatusBadge } from './StatusBadge.jsx';

const SUGGESTED_PROMPTS = [
  'Remove the creator with the highest anomaly score.',
  'Allocate the remaining budget among the most relevant creators.',
  'Show me the current campaign summary and check all constraints.',
];

export function ChatView({ campaign, health, onResume, onBusy, onCampaignUpdated }) {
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
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const openConversation = async (convId) => {
    if (sending) return;
    setSending(true);
    onBusy(true);
    setError('');
    try {
      const data = await apiRequest(`/api/chat/${convId}`);
      if (data.campaign_id && data.campaign_id !== campaign?.id) {
        onCampaignUpdated(await apiRequest(`/api/campaigns/${data.campaign_id}`));
      }
      setActiveConvId(convId);
      setInput('');
      setMessages(data.messages || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
      onBusy(false);
    }
  };

  const startNew = () => {
    setInput('');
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
    onBusy(true);
    const optimisticUser = { id: `tmp_${Date.now()}`, role: 'user', content: text };
    setMessages((prev) => [...prev, optimisticUser]);

    let sent = false;
    try {
      const res = await apiRequest('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          conversation_id: activeConvId,
          campaign_id: campaign?.id || null,
        }),
      });
      sent = true;
      setActiveConvId(res.conversation_id);
      if (res.updated_campaign && onCampaignUpdated) {
        onCampaignUpdated(res.updated_campaign);
      }
      // Reload canonical persisted history so tool messages render cleanly
      const full = await apiRequest(`/api/chat/${res.conversation_id}`);
      setMessages(full.messages || []);
      loadConversations();
    } catch (e) {
      setError(sent ? 'Message sent. Reopen the conversation to load the reply.' : e.message);
      if (sent || e.payload?.detail?.ollama_available === false) {
        loadConversations();
      } else {
        setMessages(prev => prev.filter(msg => msg !== optimisticUser));
        setInput(text);
      }
    } finally {
      setSending(false);
      onBusy(false);
    }
  };

  return (
    <div className="chat-shell">
      <aside className="chat-history">
        <div className="card-head">
          <div>
            <div className="eyebrow">HISTORY</div>
            <h2>Conversations</h2>
          </div>
          <button className="btn btn-ghost btn-sm" disabled={sending} onClick={startNew} title="New conversation">
            <Plus size={16} />
          </button>
        </div>
        <div className="chat-history-list">
          {!conversations.length ? (
            <p className="text-muted">Start a conversation to plan with PennyPilot.</p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                className={`conv-btn ${activeConvId === c.id ? 'active' : ''}`}
                disabled={sending} onClick={() => openConversation(c.id)}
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

      <section className="chat-panel">
        <div className="card-head">
          <div>
            <div className="eyebrow">PennyPilot Assistant</div>
            <h2>{campaign?.brand_name || campaign?.brief?.slice(0, 50) || 'Plan a campaign'}</h2>
          </div>
          {campaign && <button className="btn btn-secondary btn-sm" disabled={sending} onClick={onResume}>
            {campaign.status === 'approved' ? 'View approval' : campaign.plan ? 'View budget plan' : 'Open campaign'}
          </button>}
          <StatusBadge
            status={ollamaHealth?.status || 'unavailable'}
            label={ollamaHealth?.available ? 'Ready' : 'Offline'}
          />
        </div>

        {!ollamaHealth?.available && !error && (
          <div className="callout callout-warn" role="status">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{serviceMessage('conversational_agent', ollamaHealth)}</span>
          </div>
        )}

        {error && (
          <div className="callout callout-danger error mt-8" role="alert">
            <CircleAlert size={15} />
            <span>{error}</span>
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}

        <div className="chat-stream">
          {messages.length === 0 && (
            <div className="chat-empty">
              <div className="empty-art"><Bot size={26} /></div>
              <strong>Ask PennyPilot to plan, audit, or optimize</strong>
              <p className="text-muted">
                {campaign ? 'Requests to edit this campaign update its saved plan. Review changes before approval.' :
                  'Enter your product, audience and budget in rupees. Asking for a plan creates a saved campaign. To test without saving, try the budget preview on Overview.'}
              </p>
              <div className="suggestion-grid">
                {(campaign?.plan ? SUGGESTED_PROMPTS : campaign
                  ? ['Build a plan using the saved campaign budget.'] : []).map((prompt) => (
                  <button key={prompt} className="btn btn-secondary btn-sm" disabled={sending} onClick={() => sendMessage(prompt)}>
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
                <div className="tool-note" key={key}>
                  <button
                    className="tool-note-head"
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
            if (msg.role === 'assistant' && msg.tool_calls?.length) {
              return null;
            }
            return (
              <div className={`msg ${msg.role}`} key={msg.id || idx}>
                <div className="msg-avatar">
                  {msg.role === 'user' ? <User size={15} /> : msg.role === 'system' ? <CircleAlert size={15} /> : <Bot size={15} />}
                </div>
                <div className="msg-bubble">
                  <div className="bubble-meta">{msg.role === 'user' ? 'You' : msg.role === 'system' ? 'System' : 'PennyPilot'}</div>
                  <div className="bubble-text">{msg.content}</div>
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="msg assistant">
              <div className="msg-avatar"><LoaderCircle className="spin" size={15} /></div>
              <div className="msg-bubble">
                <div className="bubble-text text-muted">Consulting agents & thinking…</div>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            data-guide="message" placeholder="Describe your campaign or ask to adjust creators and budget..."
            disabled={sending}
          />
          <button className="btn btn-primary btn-sm" type="submit" disabled={sending || !input.trim()}>
            <Send size={15} /> Send
          </button>
        </form>
      </section>
    </div>
  );
}
