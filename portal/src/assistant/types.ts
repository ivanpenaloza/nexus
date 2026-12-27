/** What /api/assistant returns. Mirrors api/nexus_api/routers/assistant.py. */

import type { Unit } from '../api/types';

/** The middle of the symbol, as shares of the window from its top left corner. */
export type Place = { x: number; y: number };

export type AssistantState = {
  connected: boolean;
  speech: boolean;
  questions_left: number;
  questions_a_day: number;
  most_chats: number;
  /** Messages of a chat that the assistant reads again with each question. */
  remembered_messages: number;
  place: Place | null;
};

/** What the person could ask on the screen they have open. */
export type Ideas = { title: string; ideas: string[] };

export type Chat = { id: number; title: string; created_at: string; used_at: string };

export type AgentKind = 'orchestrator' | 'models' | 'training' | 'pipelines';

export type AgentStep = {
  id: string;
  agent: AgentKind;
  title: string;
  /** What the orchestrator asked of it, in plain words. Answers of before do not have it. */
  asked?: string;
  state: 'working' | 'done' | 'failed';
  doing: string;
  did: string[];
  /** What it found, in a sentence or two. Answers of before do not have it. */
  answer?: string;
  seconds: number;
  /** Seconds after the question. */
  started: number;
};

type Records = { records: number; records_from: string | null; records_to: string | null };
type Kpi = { name: string; label: string; unit: Unit; higher_is_better: boolean };
type Measured = Records & { id: number; name: string; version: string };

export type RankingCard = {
  kind: 'ranking';
  title: string;
  to: string;
  kpi: Kpi;
  limits: { kpi: string; operator: string; value: number }[];
  rows: (Measured & { value: number })[];
  left_out: { version: string; why: string }[];
  elsewhere: string[];
  records: Records;
  lead: { difference: number; from: number; to: number; could_be_luck: boolean } | null;
};

export type ComparisonCard = {
  kind: 'comparison';
  title: string;
  to: string;
  evaluations: Measured[];
  same_records: boolean;
  kpis: (Kpi & { values: (number | null)[] })[];
};

/** Every evaluation of a period, with a line for each version. */
export type OverTimeCard = {
  kind: 'over_time';
  title: string;
  to: string;
  /** The name of the screen the link opens. */
  opens: string;
  /** All of a version together, in order of their days. */
  evaluations: Measured[];
  kpis: (Kpi & { values: (number | null)[] })[];
  left_out: { name: string; version: string; why: string }[];
};

/** A change that waits for the person to confirm it. */
export type Proposal = {
  id: number;
  title: string;
  lines: string[];
  button: string;
  state: 'open' | 'confirmed' | 'cancelled' | 'failed' | 'expired';
  result: string;
  to: string;
  expires_at: string;
};

/** Answers to what the assistant asked. */
export type ChoicesCard = { kind: 'choices'; options: string[] };

export type Card =
  | RankingCard
  | ComparisonCard
  | OverTimeCard
  | { kind: 'proposal'; proposal: Proposal }
  | ChoicesCard
  | { kind: 'go' | 'print'; to: string; title: string }
  | { kind: 'gone' };

export type Message = {
  id: number;
  who: 'person' | 'assistant';
  text: string;
  state: 'done' | 'stopped' | 'failed';
  cards: Card[];
  steps: AgentStep[];
  created_at: string;
};

export type ChatWithMessages = Chat & { messages: Message[] };

/** What arrives while a question is answered. */
export type AnswerEvent =
  | { type: 'asked'; chat: Chat; question: Message }
  | { type: 'said'; text: string }
  | { type: 'agent'; agent: AgentStep }
  | { type: 'card'; card: RankingCard | ComparisonCard | OverTimeCard | ChoicesCard }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'go' | 'print'; to: string; title: string }
  | { type: 'done'; kept: Message | null }
  | { type: 'problem'; message: string; kept?: Message | null };

export type HeardEvent =
  | { type: 'ready'; seconds: number }
  | { type: 'heard'; id: string; text: string; is_final: boolean }
  | { type: 'done' }
  | { type: 'problem'; message: string };
