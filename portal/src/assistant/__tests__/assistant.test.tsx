import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ACCESS_SESSION_STORAGE_KEY } from '../../access/constants';
import { App } from '../../app';
import { SYMBOL } from '../place';

import type { AgentStep, AnswerEvent, Card, Chat, Message, Proposal } from '../types';

const NOW = '2026-12-26T12:00:00Z';
const chatOf = (id: number, title = `Chat ${id}`): Chat => ({
  id,
  title,
  created_at: NOW,
  used_at: new Date(Date.parse(NOW) - id * 60_000).toISOString(),
});
const said = (id: number, who: Message['who'], text: string, more = {}): Message => ({
  id,
  who,
  text,
  state: 'done',
  cards: [],
  steps: [],
  created_at: NOW,
  ...more,
});
const stepOf = (agent: AgentStep['agent'], state: AgentStep['state'], more = {}): AgentStep => ({
  id: agent,
  agent,
  title: agent === 'orchestrator' ? 'Orchestrator' : 'Models and evaluations',
  asked: '',
  state,
  doing: '',
  did: [],
  answer: '',
  seconds: 1.2,
  started: 0,
  ...more,
});
const CHANGE: Proposal = {
  id: 5,
  title: 'Run Daily scores',
  lines: ['For 25 December 2026'],
  button: 'Start it',
  state: 'open',
  result: '',
  to: '/engine',
  expires_at: NOW,
};

/** Nexus in memory: its chats, and an answer that the test writes piece by piece. */
function startNexus(
  given: { connected?: boolean; chats?: Chat[]; messages?: Message[]; remembered?: number } = {}
) {
  const state = {
    connected: given.connected ?? true,
    speech: true,
    questions_left: 100,
    questions_a_day: 100,
    most_chats: 10,
    remembered_messages: given.remembered ?? 30,
    place: { x: 0.5, y: 0.5 } as { x: number; y: number } | null,
  };
  let chats = given.chats ?? [];
  const messages = given.messages ?? [];
  const calls: { key: string; body: unknown }[] = [];
  const errors = new Map<string, { status: number; error: string; message: string }>();
  let control: ReadableStreamDefaultController<Uint8Array> | undefined;
  let signal: AbortSignal | undefined;

  const reply = (key: string, body: { text?: string } & Record<string, unknown>): unknown => {
    const [method, address] = key.split(' ');
    const id = Number(/chats\/(\d+)/.exec(address)?.[1]);
    if (address.endsWith('/assistant')) return { ...state };
    if (address.startsWith('/api/assistant/ideas?')) {
      const path = new URLSearchParams(address.split('?')[1]).get('path');
      return { title: `What do you need in ${path}?`, ideas: [`What is on ${path}?`] };
    }
    if (address.endsWith('/place')) return Object.assign(state, { place: body }).place;
    if (key === 'GET /api/assistant/chats') return chats;
    if (key === 'POST /api/assistant/chats') {
      const chat = chatOf(99, '');
      chats = [chat, ...chats];
      return chat;
    }
    if (method === 'DELETE') return void (chats = chats.filter((chat) => chat.id !== id));
    if (method === 'PATCH') return { ...chatOf(id), title: body.title };
    if (address.includes('/chats/')) return { ...chatOf(id), messages: id === 99 ? [] : messages };
    if (address.endsWith('/confirm')) return { ...CHANGE, state: 'confirmed', result: 'Run 4.' };
    if (address.endsWith('/cancel')) return { ...CHANGE, state: 'cancelled' };
    if (address === '/api/projects') return [];
    throw new Error(`unexpected call: ${key}`);
  };

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const key = `${init.method ?? 'GET'} ${url}`;
      const body = init.body ? JSON.parse(String(init.body)) : {};
      calls.push({ key, body });
      const error = errors.get(key);
      if (error) {
        errors.delete(key);
        const json = () => Promise.resolve({ detail: error });
        return Promise.resolve({ ok: false, status: error.status, json });
      }
      if (url.endsWith('/questions')) {
        signal = init.signal ?? undefined;
        const stream = new ReadableStream<Uint8Array>({ start: (given) => void (control = given) });
        signal?.addEventListener('abort', () => control?.error(new DOMException('', 'AbortError')));
        return Promise.resolve({ ok: true, status: 200, body: stream });
      }
      try {
        const answer = reply(key, body);
        const status = answer === undefined ? 204 : 200;
        return Promise.resolve({ ok: true, status, json: () => Promise.resolve(answer) });
      } catch (unexpected) {
        return Promise.reject(unexpected);
      }
    })
  );
  return {
    state,
    calls,
    errors,
    asked: (key: string) => calls.filter((call) => call.key === key),
    isStopped: () => signal?.aborted,
    say: (event: AnswerEvent) =>
      control?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)),
    cut: () => control?.close(),
  };
}

const symbol = () => screen.findByRole('button', { name: /Nexus assistant/ });
const chatWindow = () => screen.findByRole('dialog', { name: 'Nexus assistant' });
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Ask Nexus' });

async function open() {
  render(<App />);
  await userEvent.click(await symbol());
  return chatWindow();
}

async function ask(nexus: ReturnType<typeof startNexus>, text: string) {
  const before = nexus.calls.length;
  await userEvent.type(box(), `${text}{Enter}`);
  const sent = await waitFor(() => {
    const call = nexus.calls.slice(before).find(({ key }) => key.endsWith('/questions'));
    expect(call).toBeDefined();
    return call!;
  });
  const id = Number(/chats\/(\d+)/.exec(sent.key)?.[1]);
  nexus.say({ type: 'asked', chat: chatOf(id, text), question: said(100, 'person', text) });
  return sent;
}

beforeEach(() => {
  window.history.pushState({}, '', '/');
  window.localStorage.setItem(
    ACCESS_SESSION_STORAGE_KEY,
    JSON.stringify({ email: 'ana@bank.com', token: 'session-token' })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('the symbol', () => {
  const drag = (element: HTMLElement, dx: number, dy: number) => {
    fireEvent.pointerDown(element, { button: 0, clientX: 500, clientY: 300, pointerId: 1 });
    fireEvent.pointerMove(element, { clientX: 500 + dx, clientY: 300 + dy, pointerId: 1 });
    fireEvent.pointerUp(element, { clientX: 500 + dx, clientY: 300 + dy, pointerId: 1 });
    fireEvent.click(element);
  };

  it('is where the person left it, after signing in again', async () => {
    const nexus = startNexus();
    const first = render(<App />);
    const element = await symbol();
    const [left, top] = [parseInt(element.style.left), parseInt(element.style.top)];
    drag(element, -120, 90);
    expect([parseInt(element.style.left), parseInt(element.style.top)]).toEqual([
      left - 120,
      top + 90,
    ]);
    expect(screen.queryByRole('dialog')).toBeNull(); // moving it does not open it
    await waitFor(() => expect(nexus.asked('PUT /api/assistant/place')).toHaveLength(1));

    first.unmount(); // signed out, and in again
    render(<App />);
    const again = await symbol();
    expect(Math.abs(parseInt(again.style.left) - (left - 120))).toBeLessThanOrEqual(1);
    expect(Math.abs(parseInt(again.style.top) - (top + 90))).toBeLessThanOrEqual(1);
  });

  it('appears by itself when Nexus could not say how the assistant is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const nexus = startNexus();
      nexus.errors.set('GET /api/assistant', { status: 400, error: 'x', message: 'x' });
      render(<App />);
      await waitFor(() => expect(nexus.asked('GET /api/assistant')).toHaveLength(1));
      expect(screen.queryByRole('button', { name: /Nexus assistant/ })).toBeNull();
      await vi.advanceTimersByTimeAsync(21_000);
      expect(await symbol()).toBeDefined();
      await vi.advanceTimersByTimeAsync(60_000); // connected: it does not ask again
      expect(nexus.asked('GET /api/assistant')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('connects by itself when the assistant is back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const nexus = startNexus({ connected: false });
      render(<App />);
      fireEvent.click(await symbol());
      expect(await screen.findByText(/not connected in this installation/)).toBeDefined();
      nexus.state.connected = true;
      await vi.advanceTimersByTimeAsync(21_000);
      await waitFor(() => expect(screen.queryByText(/not connected in this/)).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves away from a scroll bar that appears later', async () => {
    let watch: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(change: () => void) {
          watch = change;
        }
        observe() {}
        disconnect() {}
      }
    );
    const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1440);
    const nexus = startNexus();
    nexus.state.place = { x: 1, y: 0.5 };
    render(<App />);
    const element = await symbol();
    const right = () => parseInt(element.style.left) + SYMBOL;
    expect(right()).toBe(1440 - 29);
    width.mockReturnValue(1425); // the page got longer: the window did not change
    act(() => watch());
    expect(right()).toBe(1425 - 29);
    width.mockReturnValue(390);
    act(() => watch());
    expect(right()).toBe(390 - 16);
  });

  it('opens with a press that trembles a little', async () => {
    startNexus();
    render(<App />);
    drag(await symbol(), 2, 2);
    expect(await chatWindow()).toBeDefined();
  });

  it('moves with the arrow keys, opens with Enter and gets the focus back with Escape', async () => {
    const nexus = startNexus();
    render(<App />);
    const element = await symbol();
    const left = parseInt(element.style.left);
    element.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(parseInt(element.style.left)).toBeLessThan(left);
    expect(nexus.asked('PUT /api/assistant/place')).toHaveLength(2);
    await userEvent.keyboard('{Enter}');
    await chatWindow();
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(element);
  });

  it('has no arrows beside it', async () => {
    startNexus();
    render(<App />);
    await userEvent.hover(await symbol());
    expect(screen.queryByRole('button', { name: /move (up|down)/i })).toBeNull();
  });
});

/** Opens the assistant, and in it the first chat of the list. */
async function openChat() {
  const chat = await open();
  await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
  await userEvent.click(within(chat).getByRole('button', { name: /^Chat 1/ }));
  return chat;
}

describe('a question', () => {
  it('says which agent it is asking and the words as they arrive, and keeps the answer', async () => {
    const nexus = startNexus();
    const chat = await open();
    window.history.replaceState({}, '', '/');
    const sent = await ask(nexus, 'Which version is best?');
    expect(sent.body).toEqual({ text: 'Which version is best?', path: '/', search: '' });
    expect(box().value).toBe('');
    expect(await within(chat).findByText('Reading your question')).toBeDefined();

    nexus.say({ type: 'agent', agent: stepOf('orchestrator', 'working', { doing: 'Thinking' }) });
    nexus.say({
      type: 'agent',
      agent: stepOf('models', 'working', { doing: 'Reading the project risk' }),
    });
    expect(await within(chat).findByRole('button', { name: /^Asking 1 agent/ })).toBeDefined();
    expect(
      within(chat).getByRole('button', { name: /^Asking Models and evaluations/ })
    ).toBeDefined();
    const doing = () =>
      within(chat)
        .getAllByText('Reading the project risk')
        .filter((one) => !one.closest('[hidden]'));
    expect(doing()).toHaveLength(1);
    await userEvent.click(within(chat).getByRole('button', { name: /^Asking Models/ }));
    expect(doing()).toHaveLength(1); // in its details now, and not twice
    nexus.say({ type: 'agent', agent: stepOf('models', 'done') });
    expect(await within(chat).findByText('Reading what they answered')).toBeDefined();
    nexus.say({ type: 'said', text: 'Version **3** is' });
    expect(await within(chat).findByText(/is$/)).toBeDefined();
    expect(within(chat).getByText('Writing the answer')).toBeDefined();
    expect(within(chat).queryByRole('button', { name: 'Send' })).toBeNull();

    const steps = [
      stepOf('orchestrator', 'done', { seconds: 34.2 }),
      stepOf('models', 'done', { did: ['Reading the project risk'] }),
    ];
    nexus.say({
      type: 'done',
      kept: said(101, 'assistant', 'Version **3** is first.\n\n- KS 47.4%\n- AUC 80.8%', { steps }),
    });
    const line = await within(chat).findByRole('button', { name: /^Asked 1 agent\s*34 s$/ });
    expect(line.getAttribute('aria-expanded')).toBe('false');
    expect(within(chat).getByText('3', { selector: 'strong' })).toBeDefined();
    expect(
      within(chat)
        .getAllByRole('listitem')
        .map((one) => one.textContent)
    ).toEqual(['KS 47.4%', 'AUC 80.8%']);
    expect(within(chat).getAllByText('Which version is best?', { selector: 'div' })).toHaveLength(
      1
    );
  });

  it('opens every agent that was asked, and what each one was asked, did and answered', async () => {
    const steps = [
      stepOf('orchestrator', 'done', { did: ['Giving work to the specialists'], seconds: 12 }),
      stepOf('models', 'done', {
        asked: 'Find the best version by KS.',
        did: ['Reading the project risk', 'Ranking the versions of risk by KS'],
        answer: 'Version 3 is the best.',
      }),
      stepOf('pipelines', 'failed', { title: 'Pipelines and engine', asked: 'Did any run fail?' }),
    ];
    startNexus({ chats: [chatOf(1)], messages: [said(1, 'assistant', 'Version 3.', { steps })] });
    const chat = await openChat();
    const agent = (name: RegExp) => within(chat).queryByRole('button', { name });
    expect(agent(/^Asked Models and evaluations/)).toBeNull();
    await userEvent.click(await within(chat).findByRole('button', { name: /^Asked 2 agents/ }));
    expect(agent(/^Asked Pipelines and engine/)).not.toBeNull();
    expect(within(chat).getByText('It could not finish')).toBeDefined();
    expect(within(chat).queryByText(/Training|Orchestrator/)).toBeNull(); // nobody else was asked

    const models = agent(/^Asked Models and evaluations/)!;
    await userEvent.click(models);
    const details = document.getElementById(models.getAttribute('aria-controls')!)!;
    expect(details.hidden).toBe(false);
    expect([...details.querySelectorAll('dt')].map((one) => one.textContent)).toEqual([
      'Asked',
      'It did',
      'Answered',
    ]);
    expect([...details.querySelectorAll('li')].map((one) => one.textContent)).toEqual([
      'Read the project risk',
      'Ranked the versions of risk by KS',
    ]);
    expect(within(details).getByText('Find the best version by KS.')).toBeDefined();
    expect(within(details).getByText('Version 3 is the best.')).toBeDefined();
    await userEvent.click(models);
    expect(details.hidden).toBe(true);
  });

  it('shows what the orchestrator did by itself in a simple question', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'What is in risk?');
    const own = (more: Partial<AgentStep>) =>
      nexus.say({ type: 'agent', agent: stepOf('orchestrator', 'working', more) });
    own({ doing: 'Reading your projects', did: ['Reading your projects'] });
    expect(await within(chat).findByText('Reading your projects')).toBeDefined();
    const did = ['Reading your projects', 'Reading the project risk'];
    own({ doing: 'Reading the project risk', did });
    expect(await within(chat).findByText('Read your projects')).toBeDefined();
    const steps = [stepOf('orchestrator', 'done', { did, seconds: 8.2 })];
    nexus.say({ type: 'done', kept: said(101, 'assistant', 'One model.', { steps }) });
    const line = await within(chat).findByRole('button', { name: /^Answered\s*8.2 s$/ });
    expect(within(chat).queryByText('Read the project risk', { ignore: '[hidden] *' })).toBeNull();
    await userEvent.click(line);
    expect(
      within(chat)
        .getAllByRole('listitem')
        .map((one) => one.textContent)
    ).toEqual(['Read your projects', 'Read the project risk']);
  });

  it('has nothing to open when no agent and no tool was needed', async () => {
    const steps = [stepOf('orchestrator', 'done', { seconds: 2 })];
    startNexus({ chats: [chatOf(1)], messages: [said(1, 'assistant', 'Hello.', { steps })] });
    const chat = await openChat();
    expect(await within(chat).findByText('Answered')).toBeDefined();
    expect(within(chat).queryByRole('button', { name: /^Answered/ })).toBeNull();
  });

  it('is stopped by the person, who keeps what was said', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'Review everything');
    nexus.say({ type: 'said', text: 'There are two models' });
    await within(chat).findByText('There are two models');
    await userEvent.click(within(chat).getByRole('button', { name: 'Stop' }));
    expect(await within(chat).findByText('You stopped this answer.')).toBeDefined();
    expect(within(chat).getByText('There are two models', { selector: 'p' })).toBeDefined();
    expect(nexus.isStopped()).toBe(true);
    expect(within(chat).getByRole('button', { name: 'Send' })).toBeDefined();
  });

  it('goes back to the box when Nexus cannot take it', async () => {
    const nexus = startNexus();
    const chat = await open();
    nexus.errors.set('POST /api/assistant/chats/99/questions', {
      status: 429,
      error: 'too-many-questions',
      message: 'You have asked a lot today.',
    });
    await userEvent.type(box(), 'One more{Enter}');
    expect(await within(chat).findByText('You have asked a lot today.')).toBeDefined();
    expect(box().value).toBe('One more');
  });

  it('waits for the answer that was just stopped to end', async () => {
    const nexus = startNexus();
    await open();
    const key = 'POST /api/assistant/chats/99/questions';
    nexus.errors.set(key, { status: 409, error: 'still-answering', message: 'Wait.' });
    await userEvent.type(box(), 'Again{Enter}');
    await waitFor(() => expect(nexus.asked(key)).toHaveLength(2), { timeout: 2000 });
    expect(screen.queryByText('Wait.')).toBeNull();
  });

  it('says so when the answer is cut or fails', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'Hello');
    nexus.say({ type: 'said', text: 'I was' });
    nexus.cut();
    expect(await within(chat).findByText('The answer was cut. Ask again.')).toBeDefined();
    await ask(nexus, 'Hello again');
    nexus.say({ type: 'problem', message: 'The AI service is not answering.', kept: null });
    expect(await within(chat).findByText('The AI service is not answering.')).toBeDefined();
  });

  it('goes on while the window is closed', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'Take your time');
    await userEvent.click(within(chat).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'Nexus assistant, working' })).toBeDefined();
    nexus.say({ type: 'done', kept: said(101, 'assistant', 'Ready now.') });
    await userEvent.click(await screen.findByRole('button', { name: 'Open the Nexus assistant' }));
    expect(await screen.findByText('Ready now.', { selector: 'p' })).toBeDefined();
  });

  it('never draws an address or a mark that the assistant writes', async () => {
    const text = '<img src=x onerror=alert(1)> [here](https://elsewhere.example)';
    startNexus({ chats: [chatOf(1)], messages: [said(1, 'assistant', text)] });
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
    await userEvent.click(within(chat).getByRole('button', { name: /^Chat 1/ }));
    expect(await within(chat).findByText(text, { selector: 'p' })).toBeDefined();
    expect(within(chat).queryByRole('link')).toBeNull();
    expect(chat.querySelector('img')).toBeNull();
  });
});

describe('what the assistant shows', () => {
  it('opens a screen, with a way back to the one before', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'Open the engine');
    nexus.say({ type: 'go', to: '/engine', title: 'Engine' });
    await waitFor(() => expect(window.location.pathname).toBe('/engine'));
    nexus.say({ type: 'done', kept: said(101, 'assistant', 'Here it is.') });
    await userEvent.click(
      await within(chat).findByRole('button', { name: 'Back to the screen before' })
    );
    expect(window.location.pathname).toBe('/');
    expect(within(chat).queryByRole('button', { name: 'Back to the screen before' })).toBeNull();
  });

  const showing = async (card: Card, nexusGiven = {}) => {
    const messages = [said(1, 'person', 'Hello'), said(2, 'assistant', 'Look:', { cards: [card] })];
    const nexus = startNexus({ chats: [chatOf(1)], messages, ...nexusGiven });
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
    await userEvent.click(await within(chat).findByRole('button', { name: /^Chat 1/ }));
    await within(chat).findByText('Look:', { selector: 'p' });
    return { nexus, chat };
  };

  it('draws a ranking with its test records and what could be luck', async () => {
    const records = { records: 24000, records_from: '2026-08-01', records_to: '2026-08-31' };
    const { chat } = await showing({
      kind: 'ranking',
      title: 'Versions by KS',
      to: '/p/risk/compare?ids=2,1',
      kpi: { name: 'ks', label: 'KS', unit: 'ratio', higher_is_better: true },
      limits: [{ kpi: 'auc', operator: '>=', value: 0.75 }],
      rows: [
        { id: 2, name: 'August', version: 'Card default v3', value: 0.474, ...records },
        { id: 1, name: 'August', version: 'Card default v2', value: 0.454, ...records },
      ],
      left_out: [{ version: 'Card default v1', why: 'AUC 0.71' }],
      elsewhere: [],
      records,
      lead: { difference: 0.02, from: -0.005, to: 0.029, could_be_luck: true },
    });
    const card = within(chat).getByRole('region', { name: 'Versions by KS' });
    expect(card.textContent).toContain('24,000 records of test data, 1 to 31 Aug 2026');
    expect(card.textContent).toMatch(/Version 3.*47\.4%.*Version 2.*45\.4%/);
    expect(card.textContent).toContain('so it could be luck');
    expect(card.textContent).toContain('Only with AUC >= 0.75');
    expect(card.textContent).toContain('Card default v1: AUC 0.71');
    const link = within(card).getByRole('link', { name: 'Open in Compare' });
    expect(link.getAttribute('href')).toBe('/p/risk/compare?ids=2,1');
  });

  it('warns when a comparison is on different records', async () => {
    const one = { records: 10, records_from: null, records_to: null };
    const { chat } = await showing({
      kind: 'comparison',
      title: 'Compare 2 evaluations',
      to: '/p/risk/compare?ids=1,2',
      evaluations: [
        { id: 1, name: 'July', version: 'Card v2', ...one },
        { id: 2, name: 'August', version: 'Card v2', ...one },
      ],
      same_records: false,
      kpis: [
        { name: 'auc', label: 'AUC', unit: 'ratio', higher_is_better: true, values: [0.8, null] },
      ],
    });
    const card = within(chat).getByRole('region', { name: 'Compare 2 evaluations' });
    expect(card.textContent).toContain('These evaluations use different records');
    expect(card.textContent).toMatch(/Version 2, July.*80\.0%.*Version 2, August.*n\/a/);
  });

  it('draws every evaluation of a period, with a line for each version', async () => {
    const months = (version: number, first: number, last: number) =>
      Array.from({ length: last - first + 1 }, (_, i) => ({
        id: version * 100 + first + i,
        name: `Month ${first + i}`,
        version: `Card v${version}`,
        records: 24_000,
        records_from: `2026-0${first + i}-01`,
        records_to: `2026-0${first + i}-28`,
      }));
    const evaluations = [...months(1, 1, 3), ...months(2, 1, 8), ...months(3, 6, 8)];
    const kpi = { unit: 'ratio', higher_is_better: true } as const;
    const { chat } = await showing({
      kind: 'over_time',
      title: '14 evaluations of Card',
      to: '/p/risk/models/card',
      opens: 'Card',
      evaluations,
      kpis: [
        { name: 'ks', label: 'KS', ...kpi, values: evaluations.map((_, i) => 0.4 + i / 100) },
        { name: 'auc', label: 'AUC', ...kpi, values: evaluations.map(() => 0.8) },
      ],
      left_out: [{ name: 'Old', version: 'Card v1', why: 'it does not say its days' }],
    });
    const card = within(chat).getByRole('region', { name: '14 evaluations of Card' });
    const points = [...card.querySelectorAll('[data-version]')].map(
      (line) => line.querySelectorAll('circle').length
    );
    expect(points).toEqual([3, 8, 3]); // not one of them is missing
    expect(within(card).getAllByRole('row', { hidden: true })).toHaveLength(9);

    const time = within(card).getByRole('slider', { name: 'KS over time' });
    expect(time.getAttribute('aria-valuetext')).toBe(
      '1 to 28 Aug 2026: Version 1 not measured, Version 2 50.0%, Version 3 53.0%'
    );
    time.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(time.getAttribute('aria-valuetext')).toContain('1 to 28 Jul 2026');
    await userEvent.selectOptions(within(card).getByRole('combobox', { name: 'KPI' }), 'AUC');
    expect(card.textContent).toContain('Version 2 (8 evaluations)80.0%');
    expect(card.textContent).toContain('Not here: Old of Card v1, because it does not say');
    expect(within(card).getByRole('link', { name: 'Open Card' }).getAttribute('href')).toBe(
      '/p/risk/models/card'
    );
  });

  it('changes something only after the person confirms it, once', async () => {
    const { nexus, chat } = await showing({ kind: 'proposal', proposal: CHANGE });
    const key = 'POST /api/assistant/proposals/5/confirm';
    expect(nexus.asked(key)).toHaveLength(0);
    await userEvent.dblClick(within(chat).getByRole('button', { name: 'Start it' }));
    expect(await within(chat).findByText('Run 4.')).toBeDefined();
    expect(nexus.asked(key)).toHaveLength(1);
    expect(within(chat).queryByRole('button', { name: 'Start it' })).toBeNull();
    expect(within(chat).getByRole('link', { name: 'Open it' }).getAttribute('href')).toBe(
      '/engine'
    );
  });

  it('cancels a change, and says why one is refused', async () => {
    const { nexus, chat } = await showing({ kind: 'proposal', proposal: CHANGE });
    nexus.errors.set('POST /api/assistant/proposals/5/confirm', {
      status: 403,
      error: 'not-yours',
      message: 'Someone else created this project.',
    });
    await userEvent.click(within(chat).getByRole('button', { name: 'Start it' }));
    expect(await within(chat).findByText('Someone else created this project.')).toBeDefined();
    await userEvent.click(within(chat).getByRole('button', { name: 'Cancel' }));
    expect(await within(chat).findByText('Cancelled. Nothing changed.')).toBeDefined();
  });

  it('does not let anyone confirm what waited too long', async () => {
    const { chat } = await showing({
      kind: 'proposal',
      proposal: { ...CHANGE, state: 'expired' },
    });
    expect(within(chat).getByText(/waited too long/)).toBeDefined();
    expect(within(chat).queryByRole('button', { name: 'Start it' })).toBeNull();
  });
});

describe('the chats', () => {
  const TEN = Array.from({ length: 10 }, (_, i) => chatOf(i + 1));

  it('are listed, renamed and deleted', async () => {
    const nexus = startNexus({ chats: TEN.slice(0, 2) });
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
    expect(await within(chat).findByText('2 of 10 chats')).toBeDefined();
    await userEvent.click(within(chat).getByRole('button', { name: 'Rename Chat 1' }));
    const name = within(chat).getByRole('textbox', { name: 'Name of the chat' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Cards{Enter}');
    expect(await within(chat).findByRole('button', { name: 'Rename Cards' })).toBeDefined();
    await userEvent.click(within(chat).getByRole('button', { name: 'Delete Chat 2' }));
    expect(nexus.asked('DELETE /api/assistant/chats/2')).toHaveLength(0); // it asks first
    await userEvent.click(within(chat).getByRole('button', { name: 'Delete' }));
    expect(await within(chat).findByText('1 of 10 chats')).toBeDefined();
  });

  it('are ten: the person chooses which one goes, and the question is asked then', async () => {
    const nexus = startNexus({ chats: TEN });
    const chat = await open();
    nexus.errors.set('POST /api/assistant/chats', {
      status: 409,
      error: 'too-many-chats',
      message: 'You have 10 chats.',
    });
    await userEvent.type(box(), 'What runs tonight?{Enter}');
    const choice = await within(chat).findByRole('region', { name: 'Choose a chat to delete' });
    const go = within(choice).getByRole('button', { name: 'Delete and start a new chat' });
    expect(go.hasAttribute('disabled')).toBe(true); // Nexus never chooses by itself
    await userEvent.click(within(choice).getAllByRole('radio')[0]);
    await userEvent.click(go);
    await waitFor(() =>
      expect(nexus.asked('POST /api/assistant/chats/99/questions')[0]?.body).toMatchObject({
        text: 'What runs tonight?',
      })
    );
    expect(nexus.asked('DELETE /api/assistant/chats/10')).toHaveLength(1); // the oldest was first
  });

  it('have a name also before their first question', async () => {
    startNexus({ chats: [chatOf(1, '')] });
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
    expect(await within(chat).findByRole('button', { name: 'Delete New chat' })).toBeDefined();
  });

  it('can all be kept', async () => {
    const nexus = startNexus({ chats: TEN });
    const chat = await open();
    await waitFor(() => expect(nexus.asked('GET /api/assistant/chats')).toHaveLength(1));
    const add = within(chat).getAllByRole('button', { name: 'New chat' }).at(-1)!;
    await userEvent.click(add);
    await userEvent.click(await within(chat).findByRole('button', { name: 'Keep all' }));
    expect(within(chat).queryByRole('region', { name: 'Choose a chat to delete' })).toBeNull();
    expect(nexus.calls.some(({ key }) => key.startsWith('DELETE'))).toBe(false);
  });
});

it('says when the assistant is not connected, and the rest of Nexus works', async () => {
  startNexus({ connected: false });
  const chat = await open();
  expect(within(chat).getByText(/not connected in this installation/)).toBeDefined();
  expect(box().disabled).toBe(true);
  expect(within(chat).getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('No projects yet')).toBeDefined();
});

describe('the microphone', () => {
  class Line {
    static OPEN = 1;
    static last: Line;
    readyState = 1;
    sent: unknown[] = [];
    onmessage?: (event: { data: string }) => void;
    onclose?: () => void;
    constructor() {
      Line.last = this;
    }
    addEventListener(_: string, run: () => void) {
      run();
    }
    send(piece: unknown) {
      this.sent.push(piece);
    }
    close() {
      this.onclose?.();
    }
    hear(event: unknown) {
      this.onmessage?.({ data: JSON.stringify(event) });
    }
  }
  const stopTrack = vi.fn();
  const allow = (getUserMedia: () => Promise<unknown>) => {
    vi.stubGlobal('WebSocket', Line);
    vi.stubGlobal('navigator', { ...window.navigator, mediaDevices: { getUserMedia } });
    vi.stubGlobal(
      'AudioContext',
      class {
        sampleRate = 48_000;
        state = 'running';
        audioWorklet = { addModule: () => Promise.resolve() };
        createMediaStreamSource = () => ({ connect: vi.fn() });
        close = () => Promise.resolve();
      }
    );
    vi.stubGlobal(
      'AudioWorkletNode',
      class {
        port = {};
        constructor() {
          node.last = this;
        }
      }
    );
  };
  const node: { last?: { port: { onmessage?: (event: { data: Float32Array }) => void } } } = {};

  it('moves its bars only while a person speaks', async () => {
    startNexus();
    allow(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack.mockReset() }] }));
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'Speak' }));
    await waitFor(() => expect(Line.last?.onmessage).toBeDefined());
    act(() => Line.last.hear({ type: 'ready', seconds: 120 }));
    const bars = () => chat.querySelector<HTMLElement>('[data-voice]')!;
    const heights = () => [...bars().children].map((bar) => (bar as HTMLElement).style.height);
    const still = heights();
    const second = (at: (time: number) => number) =>
      act(() =>
        node.last!.port.onmessage!({
          data: Float32Array.from({ length: 48_000 }, (_, i) => at(i / 48_000)),
        })
      );

    second(() => 0);
    second((time) => (time % 0.25 < 0.01 ? Math.sin(time * 1e7) * 0.6 : 0)); // someone types
    expect(bars().dataset.voice).toBe('quiet');
    expect(heights()).toEqual(still);

    const pitch = (time: number) => 140 * time + 2 * Math.sin(2 * Math.PI * 1.3 * time);
    const vowel = (time: number) =>
      [1, 2, 3].reduce((sum, n) => sum + Math.sin(2 * Math.PI * n * pitch(time)) / n, 0);
    second((time) => 0.2 * vowel(time) * (0.2 + 0.8 * Math.abs(Math.sin(Math.PI * 4.3 * time))));
    expect(bars().dataset.voice).toBe('speaking');
    expect(heights()).not.toEqual(still);

    second(() => 0);
    expect(bars().dataset.voice).toBe('quiet');
    expect(heights()).toEqual(still);
  });

  it('writes what it hears in the box, to be corrected before it is sent', async () => {
    startNexus();
    allow(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack.mockReset() }] }));
    const chat = await open();
    await userEvent.type(box(), 'Please');
    await userEvent.click(within(chat).getByRole('button', { name: 'Speak' }));
    await waitFor(() => expect(Line.last?.onmessage).toBeDefined());
    Line.last.hear({ type: 'ready', seconds: 120 });
    const stop = await within(chat).findByRole('button', { name: 'Stop listening' });
    Line.last.hear({ type: 'heard', id: '1', text: 'compare case', is_final: false });
    Line.last.hear({ type: 'heard', id: '1', text: 'compare KS', is_final: true });
    await waitFor(() => expect(box().value).toBe('Please compare KS'));

    await userEvent.click(stop);
    expect(stopTrack).toHaveBeenCalled(); // the microphone is off at once
    expect(Line.last.sent.at(-1)).toBe('end');
    Line.last.hear({ type: 'heard', id: '2', text: 'by month', is_final: true });
    Line.last.hear({ type: 'done' });
    await waitFor(() => expect(box().value).toBe('Please compare KS by month'));
    expect(await within(chat).findByRole('button', { name: 'Speak' })).toBeDefined();
  });

  const listening = async (chat: HTMLElement) => {
    await userEvent.click(within(chat).getByRole('button', { name: 'Speak' }));
    await waitFor(() => expect(Line.last?.onmessage).toBeDefined());
    act(() => Line.last.hear({ type: 'ready', seconds: 120 }));
    await within(chat).findByRole('button', { name: 'Stop listening' });
  };

  it('stops at once when the person starts to type, and keeps what it heard', async () => {
    startNexus();
    allow(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack.mockReset() }] }));
    const chat = await open();
    await listening(chat);
    act(() => Line.last.hear({ type: 'heard', id: '1', text: 'compare KS', is_final: false }));
    expect(box().value).toBe('compare KS');
    expect(document.activeElement).toBe(box()); // ready to type, without a click

    await userEvent.keyboard(' b');
    expect(stopTrack).toHaveBeenCalled();
    expect(within(chat).getByRole('button', { name: 'Speak' })).toBeDefined();
    act(() => Line.last.hear({ type: 'heard', id: '1', text: 'compare K S now', is_final: true }));
    await userEvent.keyboard('y month');
    expect(box().value).toBe('compare KS by month'); // what came later replaced nothing
    expect(within(chat).queryByRole('alert')).toBeNull();
  });

  it('also stops when the person types while the last words are awaited', async () => {
    startNexus();
    allow(() => Promise.resolve({ getTracks: () => [{ stop: stopTrack.mockReset() }] }));
    const chat = await open();
    await listening(chat);
    act(() => Line.last.hear({ type: 'heard', id: '1', text: 'compare', is_final: false }));
    await userEvent.click(within(chat).getByRole('button', { name: 'Stop listening' }));
    fireEvent.compositionStart(box()); // an accent, before its letter
    act(() => Line.last.hear({ type: 'heard', id: '1', text: 'compared', is_final: true }));
    expect(box().value).toBe('compare');
  });

  it('says what to do when the browser does not allow it', async () => {
    startNexus();
    allow(() => Promise.reject(new DOMException('', 'NotAllowedError')));
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'Speak' }));
    expect((await within(chat).findByRole('alert')).textContent).toContain('Allow it');
  });
});

describe('what the chat offers', () => {
  it('changes with the screen that is open', async () => {
    const nexus = startNexus();
    const chat = await open();
    expect(
      await within(chat).findByRole('heading', { name: 'What do you need in /?' })
    ).toBeDefined();
    act(() => {
      window.history.pushState({}, '', '/p/risk?tab=map');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const idea = await within(chat).findByRole('button', { name: 'What is on /p/risk?' });
    expect(within(chat).queryByText('What is on /?')).toBeNull();
    expect(
      nexus.calls.some(({ key }) => key.endsWith('?path=%2Fp%2Frisk&search=%3Ftab%3Dmap'))
    ).toBe(true);
    await userEvent.click(idea);
    await waitFor(() =>
      expect(nexus.calls.find(({ key }) => key.endsWith('/questions'))?.body).toMatchObject({
        text: 'What is on /p/risk?',
      })
    );
  });

  it('still works when there is nothing to offer', async () => {
    const nexus = startNexus();
    nexus.errors.set('GET /api/assistant/ideas?path=%2F&search=', {
      status: 500,
      error: 'x',
      message: 'x',
    });
    const chat = await open();
    expect(await within(chat).findByText('What do you need from Nexus?')).toBeDefined();
    await ask(nexus, 'hello');
  });
});

describe('a question of the assistant', () => {
  const asks: Partial<Message> = { cards: [{ kind: 'choices', options: ['By KS', 'By AUC'] }] };

  it('is answered by pressing one of its buttons, once', async () => {
    const nexus = startNexus();
    const chat = await open();
    await ask(nexus, 'the best one?');
    nexus.say({ type: 'said', text: 'By which KPI?' });
    nexus.say({ type: 'card', card: { kind: 'choices', options: ['By KS', 'By AUC'] } });
    await within(chat).findByText('By which KPI?');
    expect(within(chat).queryByRole('group', { name: 'Answers' })).toBeNull(); // not ended yet
    nexus.say({ type: 'done', kept: said(101, 'assistant', 'By which KPI?', asks) });

    await userEvent.click(await within(chat).findByRole('button', { name: 'By KS' }));
    await waitFor(() =>
      expect(nexus.calls.filter(({ key }) => key.endsWith('/questions'))).toHaveLength(2)
    );
    expect(nexus.calls.filter(({ key }) => key.endsWith('/questions'))[1].body).toMatchObject({
      text: 'By KS',
    });
    expect(within(chat).queryByRole('group', { name: 'Answers' })).toBeNull();
  });
});

describe('the memory of a chat', () => {
  it('shows from where it remembers', async () => {
    const messages = [
      said(1, 'person', 'first'),
      said(2, 'assistant', 'one'),
      said(3, 'person', 'second'),
      said(4, 'assistant', 'two'),
    ];
    startNexus({ chats: [chatOf(1)], messages, remembered: 2 });
    const chat = await open();
    await userEvent.click(within(chat).getByRole('button', { name: 'New chat', expanded: false }));
    await userEvent.click(await within(chat).findByRole('button', { name: /^Chat 1/ }));
    const line = await within(chat).findByText('Nexus remembers this chat from here on.');
    const before = (text: string) =>
      line.compareDocumentPosition(within(chat).getAllByText(text)[0]) &
      Node.DOCUMENT_POSITION_PRECEDING;
    expect(before('one')).toBeTruthy();
    expect(before('second')).toBeFalsy();
  });
});
