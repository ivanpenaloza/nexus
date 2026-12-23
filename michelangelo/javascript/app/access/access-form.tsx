import { useEffect, useRef, useState } from 'react';

import { ACCESS_FAILURE_MESSAGES, MIN_PASSWORD_LENGTH } from './constants';
import {
  StyledAccessCard,
  StyledAccessError,
  StyledAccessField,
  StyledAccessForm,
  StyledAccessFormLayer,
  StyledAccessHint,
  StyledAccessInput,
  StyledAccessLabel,
  StyledAccessSwitch,
  StyledFormHeading,
  StyledFormIntro,
  StyledFormLead,
  StyledLinkButton,
  StyledSubmitButton,
} from './styled-components';

import type { FormEvent } from 'react';
import type { AccessMode, AccountStore } from './types';

interface AccessFormProps {
  mode: AccessMode;
  accounts: AccountStore;
  onModeChange: (mode: AccessMode) => void;
  onBack: () => void;
  onSignedIn: (user: string, token: string) => void;
}

export function AccessForm({ mode, accounts, onModeChange, onBack, onSignedIn }: AccessFormProps) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const userInput = useRef<HTMLInputElement>(null);
  const isSignUp = mode === 'signup';

  useEffect(() => {
    userInput.current?.focus({ preventScroll: true });
  }, []);

  const handleModeSwitch = () => {
    setError(undefined);
    onModeChange(isSignUp ? 'login' : 'signup');
  };

  const handleAccessSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const user = readField(data, 'user').trim();
    const password = readField(data, 'password');
    const problem = findProblem(mode, user, password, readField(data, 'confirm'));
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setPending(true);
    (isSignUp ? accounts.signUp(user, password) : accounts.logIn(user, password))
      .then((result) => {
        if (result.ok) onSignedIn(result.user, result.token);
        else setError(ACCESS_FAILURE_MESSAGES[result.reason]);
      })
      .catch(() => setError(ACCESS_FAILURE_MESSAGES.unavailable))
      .finally(() => setPending(false));
  };

  return (
    <StyledAccessFormLayer>
      <StyledAccessCard>
        <StyledAccessForm noValidate onSubmit={handleAccessSubmit}>
          <StyledLinkButton type="button" onClick={onBack}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M11 3 L5 9 L11 15"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Back
          </StyledLinkButton>

          <StyledFormIntro>
            <StyledFormHeading>
              {isSignUp ? 'Create your account' : 'Welcome back'}
            </StyledFormHeading>
            <StyledFormLead>
              {isSignUp
                ? 'Choose a user and a password. No email needed.'
                : 'Log in with your Nexus user.'}
            </StyledFormLead>
          </StyledFormIntro>

          <StyledAccessField>
            <StyledAccessLabel htmlFor="access-user">User</StyledAccessLabel>
            <StyledAccessInput
              ref={userInput}
              id="access-user"
              name="user"
              type="text"
              autoComplete="username"
            />
          </StyledAccessField>

          <StyledAccessField>
            <StyledAccessLabel htmlFor="access-password">Password</StyledAccessLabel>
            <StyledAccessInput
              id="access-password"
              name="password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
            />
          </StyledAccessField>

          {isSignUp && (
            <StyledAccessField>
              <StyledAccessLabel htmlFor="access-confirm">Confirm password</StyledAccessLabel>
              <StyledAccessInput
                id="access-confirm"
                name="confirm"
                type="password"
                autoComplete="new-password"
                aria-describedby="access-confirm-hint"
              />
              <StyledAccessHint id="access-confirm-hint">
                At least {MIN_PASSWORD_LENGTH} characters.
              </StyledAccessHint>
            </StyledAccessField>
          )}

          {error && <StyledAccessError role="alert">{error}</StyledAccessError>}

          <StyledSubmitButton type="submit" disabled={pending}>
            {isSignUp ? 'Create account' : 'Log in'}
          </StyledSubmitButton>

          <StyledAccessSwitch>
            <span>{isSignUp ? 'Already have an account?' : 'New to Nexus?'}</span>
            <StyledLinkButton type="button" onClick={handleModeSwitch}>
              {isSignUp ? 'Log in instead' : 'Create one'}
            </StyledLinkButton>
          </StyledAccessSwitch>
        </StyledAccessForm>
      </StyledAccessCard>
    </StyledAccessFormLayer>
  );
}

function readField(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

function findProblem(
  mode: AccessMode,
  user: string,
  password: string,
  confirm: string
): string | undefined {
  if (!user || !password) return 'Enter your user and your password.';
  if (mode !== 'signup') return undefined;
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  }
  if (password !== confirm) return 'The two passwords do not match.';
  return undefined;
}
