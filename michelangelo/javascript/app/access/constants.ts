import type { AccessFailure, AccessTile } from './types';

export const ACCESS_SESSION_STORAGE_KEY = 'nexus-access-session';
export const MIN_PASSWORD_LENGTH = 8;

export const ACCESS_FAILURE_MESSAGES: Record<AccessFailure, string> = {
  'user-taken': 'That user already exists. Log in, or choose another user.',
  'wrong-credentials': 'The user or the password is not right.',
  'invalid-user': 'Use 3 to 64 letters, digits, dots, dashes or underscores for the user.',
  'invalid-password': `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`,
  unavailable: 'Nexus could not be reached. Try again in a moment.',
};

export const ACCESS_TILES: readonly AccessTile[] = [
  {
    title: 'Projects',
    description: "A home for each team's models.",
    glyph: 'ring',
    tone: 'teal',
    scatter: ['30vw', '-60vh', '10deg'],
  },
  {
    title: 'Pipelines',
    description: 'Repeatable training and evaluation runs.',
    glyph: 'line',
    tone: 'white',
    scatter: ['60vw', '-30vh', '14deg'],
  },
  {
    title: 'Training',
    description: 'Runs on the shared cluster.',
    glyph: 'bars',
    tone: 'mint',
    scatter: ['50vw', '10vh', '-10deg'],
  },
  {
    title: 'Evaluation',
    description: 'KPIs, charts and maps for each model.',
    glyph: 'bars',
    tone: 'white',
    scatter: ['70vw', '30vh', '8deg'],
  },
  {
    title: 'Registry',
    description: 'Every model version, tracked.',
    glyph: 'ring',
    tone: 'white',
    scatter: ['-50vw', '60vh', '12deg'],
  },
  {
    title: 'Deployment',
    description: 'Promote a model to serving.',
    glyph: 'line',
    tone: 'red',
    scatter: ['-10vw', '70vh', '-12deg'],
  },
];

export const HERO_SCATTER = ['-60vw', '-20vh', '-8deg'] as const;
export const NOTE_SCATTER = ['40vw', '70vh', '9deg'] as const;
