import { useCallback, useEffect, useRef, useState } from 'react';
import { SIDE_CHAT_LIMIT, SIDE_CHAT_CONTEXT, SideChatDisplaySchema, SideChatActionSchema, type SideChatDisplay as Chat, type SideChatAction as Action, type CommandOutcome, type CommandRequest, type SideChatMessage } from '@rotaris/contracts';
import { Button, TextArea, layoutContractAttributes } from './design-system/index.js';
import { Markdown } from './markdown/index.js';

// PD-CHAT-020. The main window owns the exchange, including a turn in flight while the panel moves.
const empty: Chat = { messages: [], draft: '', busy: false, error: '', revision: 0 };
type OpenLink = (href: string) => void;

export function forkPrompt(messages: SideChatMessage[]): string {
  return ['Continue this side conversation.', ...messages.map(m => (m.role === 'user' ? 'You: ' : 'Assistant: ') + m.text)].join('\n\n');
}

function Panel({ chat, act, detached, onOpenLink }: { chat: Chat; act: (action: Action) => void; detached: boolean; onOpenLink: OpenLink }) {
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    if (!chat.busy) input.current?.focus();
  }, [chat.revision, chat.busy]);
  const icon = (action: Action, label: string, glyph: string) => (
    <Button type="button" className="btn btn-ghost btn-compact" title={label} aria-label={label} onClick={() => act(action)}>
      <i aria-hidden="true" className={'ph ph-' + glyph} />
    </Button>
  );
  return (
    <aside className="btw" data-detached={detached} aria-label="Side chat" {...layoutContractAttributes({ id: 'side-chat', relations: [{ kind: 'containment' }] })}>
      <div className="btw__head">
        <i className="ph ph-chats" aria-hidden="true" /><strong>Side chat</strong>
        {!detached && icon('collapse', 'Collapse side chat', 'minus')}
        {detached ? icon('dock', 'Dock side chat', 'arrows-in-simple') : icon('pop', 'Pop out side chat', 'arrow-square-out')}
        {icon('close', 'Close and clear side chat', 'x')}
      </div>
      <div ref={log} className="btw__log" role="log" aria-label="Side conversation">
        {!chat.messages.length && <p>Ask a question without interrupting your run. Only this chat is shared with the model.</p>}
        {chat.messages.map((m, i) => <div className="btw__turn" key={i}>
          <div className="card-kicker">{m.role === 'user' ? 'You' : 'Assistant'}</div>
          {m.role === 'user' ? <div className="btw__question">{m.text}</div> : <Markdown source={m.text} onOpenLink={onOpenLink} />}
        </div>)}
        {chat.busy && <p>Waiting for an answer…</p>}
      </div>
      <div className="btw__foot">
        {chat.error && <div role="alert">{chat.error}</div>}
        <TextArea ref={input} key={chat.revision} className="input" aria-label="Side question" rows={3} maxLength={SIDE_CHAT_LIMIT}
          placeholder="Ask a question…" defaultValue={chat.draft} readOnly={chat.busy}
          onChange={e => act({ draft: e.currentTarget.value })}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); act('send'); }
          }} />
        <div className="btw__actions">
          <Button type="button" className="btn btn-ghost btn-compact" disabled={chat.busy || !chat.messages.length}
            onClick={() => act('fork')}><i className="ph ph-git-fork" aria-hidden="true" />Fork into new session</Button>
          <Button type="button" className="btn btn-primary" disabled={chat.busy || !chat.draft.trim() || chat.draft.length > SIDE_CHAT_LIMIT} onClick={() => act('send')}>Send</Button>
        </div>
      </div>
    </aside>
  );
}

export function useSideChat(command: (req: CommandRequest) => Promise<CommandOutcome>, onOpenLink: OpenLink, fork: (prompt: string) => Promise<string | null>) {
  const [chat, setChat] = useState(empty);
  const [mode, setMode] = useState<'closed' | 'open' | 'collapsed' | 'detached'>('closed');
  const remote = useRef<BroadcastChannel | null>(null);
  const serial = useRef(0);
  const dock = useCallback(() => {
    remote.current?.postMessage('close');
    remote.current?.close();
    remote.current = null;
  }, []);
  useEffect(() => dock, [dock]);
  const open = useCallback((question: string) => {
    dock();
    setChat(c => {
      const draft = [c.draft, question].filter(Boolean).join('\n');
      return { ...c, draft, revision: c.revision + 1, error: draft.length > SIDE_CHAT_LIMIT ? 'Shorten the question before sending.' : c.error };
    });
    setMode('open');
  }, [dock]);
  const send = async () => {
    const text = chat.draft.trim();
    if (chat.busy || !text || text.length > SIDE_CHAT_LIMIT) return;
    const turn = ++serial.current;
    const messages: SideChatMessage[] = [...chat.messages, { role: 'user', text }];
    setChat({ messages, draft: '', busy: true, error: '', revision: chat.revision + 1 });
    const answer = await command({ kind: 'sideChat.ask', messages: messages.slice(-SIDE_CHAT_CONTEXT) }).catch(() => null);
    if (serial.current !== turn) return;
    setChat(c => answer?.ok && typeof answer.value === 'string'
      ? { ...c, busy: false, messages: [...messages, { role: 'assistant', text: answer.value }] }
      : { ...chat, draft: [text, c.draft].filter(Boolean).join('\n'), revision: c.revision + 1, error: answer && !answer.ok ? answer.headline : 'Could not reach the model. Try again.' });
  };
  const act = (action: Action) => {
    if (typeof action === 'object') { setChat(c => ({ ...c, draft: action.draft, error: '' })); return; }
    switch (action) {
      case 'ready': setMode('detached'); remote.current?.postMessage(chat); break;
      case 'dock': open(''); break;
      case 'collapse': setMode('collapsed'); break;
      case 'close':
        serial.current++;
        dock();
        setMode('closed');
        setChat(empty);
        document.querySelector<HTMLTextAreaElement>('.composer__input')?.focus();
        break;
      case 'send': void send(); break;
      case 'fork':
        if (!chat.busy && chat.messages.length) {
          void fork(forkPrompt(chat.messages)).then(error => {
            if (error) { setChat(c => ({ ...c, error })); return; }
            dock();
            setMode('collapsed');
          });
        }
        break;
      case 'pop': {
        if (remote.current || chat.draft.length > SIDE_CHAT_LIMIT) return;
        const channel = crypto.randomUUID();
        const port = new BroadcastChannel(channel);
        remote.current = port;
        port.onmessage = (e: MessageEvent<unknown>) => {
          const action = SideChatActionSchema.safeParse(e.data);
          if (action.success && remote.current === port) handle.current(action.data);
        };
        void command({ kind: 'sideChat.popOut', channel }).catch(() => null).then(result => {
          if (!result?.ok && remote.current === port) {
            dock();
            setMode('open');
            setChat(c => ({ ...c, error: 'Could not open a separate window.' }));
          }
        });
        break;
      }
    }
  };
  const handle = useRef(act);
  useEffect(() => { handle.current = act; });
  useEffect(() => {
    if (mode === 'detached') remote.current?.postMessage(chat);
  }, [chat, mode]);
  const panel = mode === 'open' ? <Panel chat={chat} act={act} detached={false} onOpenLink={onOpenLink} />
    : mode === 'collapsed' || mode === 'detached' ? <Button type="button" className="btn btn-secondary btw-restore" onClick={() => open('')}>
      <i className="ph ph-chats" aria-hidden="true" />{mode === 'detached' ? 'Dock side chat' : 'Restore side chat'}</Button> : null;
  return { open, panel };
}

// PD-CHAT-020. A per-pop-out channel, never a workspace identifier or conversation in the window URL.
export function SideChatWindow({ channel, onOpenLink }: { channel: string; onOpenLink: OpenLink }) {
  const [chat, setChat] = useState<Chat | null>(null);
  const port = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const bus = new BroadcastChannel(channel);
    port.current = bus;
    bus.onmessage = (e: MessageEvent<unknown>) => {
      if (e.data === 'close') { window.close(); return; }
      const state = SideChatDisplaySchema.safeParse(e.data);
      if (state.success) setChat(state.data);
    };
    const leave = () => bus.postMessage('dock');
    window.addEventListener('pagehide', leave);
    bus.postMessage('ready');
    return () => { window.removeEventListener('pagehide', leave); bus.close(); };
  }, [channel]);
  return chat && <Panel chat={chat} act={a => port.current?.postMessage(a)} detached onOpenLink={onOpenLink} />;
}
