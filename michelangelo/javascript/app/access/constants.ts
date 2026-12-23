import type { AccessFailure } from './types';

export const ACCESS_SESSION_STORAGE_KEY = 'nexus-access-session';
export const MIN_PASSWORD_LENGTH = 8;

export const ACCESS_FAILURE_MESSAGES: Record<AccessFailure, string> = {
  'user-taken': 'That user already exists. Log in, or choose another user.',
  'wrong-credentials': 'The user or the password is not right.',
  'invalid-user': 'Use 3 to 64 letters, digits, dots, dashes or underscores for the user.',
  'invalid-password': `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`,
  unavailable: 'Nexus could not be reached. Try again in a moment.',
};
