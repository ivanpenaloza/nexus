import { useEffect, useRef, useState } from 'react';

import { BackArrow } from './back-arrow';
import { CodeStep } from './code-step';
import { MIN_PASSWORD_LENGTH, UNREACHABLE } from './constants';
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
  onSignedIn: (email: string, token: string) => void;
}

export function AccessForm({ mode, accounts, onModeChange, onBack, onSignedIn }: AccessFormProps) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  /** Who a code was sent to. It is asked for before the account is created. */
  const [waiting, setWaiting] = useState<{ email: string; password: string }>();
  const emailInput = useRef<HTMLInputElement>(null);
  const isSignUp = mode === 'signup';

  useEffect(() => {
    emailInput.current?.focus({ preventScroll: true });
  }, []);

  const handleModeSwitch = () => {
    setError(undefined);
    onModeChange(isSignUp ? 'login' : 'signup');
  };

  const handleAccessSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = readField(data, 'email').trim();
    const password = readField(data, 'password');
    const problem = findProblem(mode, email, password, readField(data, 'confirm'));
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setPending(true);
    (isSignUp ? accounts.signUp(email, password) : accounts.logIn(email, password))
      .then((result) => {
        if (result.state === 'signed-in') onSignedIn(result.email, result.token);
        else if (result.state === 'code-sent') setWaiting({ email, password });
        else setError(result.message);
      })
      .catch(() => setError(UNREACHABLE))
      .finally(() => setPending(false));
  };

  if (waiting) {
    return (
      <CodeStep
        {...waiting}
        accounts={accounts}
        onBack={() => setWaiting(undefined)}
        onSignedIn={onSignedIn}
      />
    );
  }

  return (
    <StyledAccessFormLayer>
      <StyledAccessCard>
        <StyledAccessForm noValidate onSubmit={handleAccessSubmit}>
          <StyledLinkButton type="button" onClick={onBack}>
            <BackArrow />
            Back
          </StyledLinkButton>

          <StyledFormIntro>
            <StyledFormHeading>
              {isSignUp ? 'Create your account' : 'Welcome back'}
            </StyledFormHeading>
            <StyledFormLead>
              {isSignUp ? 'Use your email and choose a password.' : 'Log in with your email.'}
            </StyledFormLead>
          </StyledFormIntro>

          <StyledAccessField>
            <StyledAccessLabel htmlFor="access-email">Email</StyledAccessLabel>
            <StyledAccessInput
              ref={emailInput}
              id="access-email"
              name="email"
              type="email"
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
  email: string,
  password: string,
  confirm: string
): string | undefined {
  if (!email || !password) return 'Enter your email and your password.';
  if (mode !== 'signup') return undefined;
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  }
  if (password !== confirm) return 'The two passwords do not match.';
  return undefined;
}
