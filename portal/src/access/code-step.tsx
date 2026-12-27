import { useEffect, useRef, useState } from 'react';

import { BackArrow } from './back-arrow';
import { UNREACHABLE } from './constants';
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
import type { AccessResult, AccountStore } from './types';

interface CodeStepProps {
  email: string;
  password: string;
  accounts: AccountStore;
  onBack: () => void;
  onSignedIn: (email: string, token: string) => void;
}

/** The code that was sent by mail shows that the email belongs to the person. */
export function CodeStep({ email, password, accounts, onBack, onSignedIn }: CodeStepProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [isSentAgain, setIsSentAgain] = useState(false);
  const [pending, setPending] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    codeInput.current?.focus({ preventScroll: true });
  }, []);

  const wait = (answer: Promise<AccessResult>) => {
    setError(undefined);
    setIsSentAgain(false);
    setPending(true);
    answer
      .then((result) => {
        if (result.state === 'signed-in') onSignedIn(result.email, result.token);
        else if (result.state === 'code-sent') setIsSentAgain(true);
        else setError(result.message);
      })
      .catch(() => setError(UNREACHABLE))
      .finally(() => setPending(false));
  };

  const handleCodeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const digits = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) setError('The code has 6 digits.');
    else wait(accounts.confirm(email, password, digits));
  };

  return (
    <StyledAccessFormLayer>
      <StyledAccessCard>
        <StyledAccessForm noValidate onSubmit={handleCodeSubmit}>
          <StyledLinkButton type="button" onClick={onBack}>
            <BackArrow />
            Back
          </StyledLinkButton>

          <StyledFormIntro>
            <StyledFormHeading>Check your email</StyledFormHeading>
            <StyledFormLead>We sent a code of 6 digits to {email}.</StyledFormLead>
          </StyledFormIntro>

          <StyledAccessField>
            <StyledAccessLabel htmlFor="access-code">Code</StyledAccessLabel>
            <StyledAccessInput
              ref={codeInput}
              id="access-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event: FormEvent<HTMLInputElement>) => setCode(event.currentTarget.value)}
              aria-describedby="access-code-hint"
            />
            <StyledAccessHint id="access-code-hint">
              It works for 15 minutes. If you do not see it, look in the spam folder.
            </StyledAccessHint>
          </StyledAccessField>

          {error && <StyledAccessError role="alert">{error}</StyledAccessError>}
          {isSentAgain && <StyledAccessHint role="status">We sent a new code.</StyledAccessHint>}

          <StyledSubmitButton type="submit" disabled={pending}>
            Create account
          </StyledSubmitButton>

          <StyledAccessSwitch>
            <span>Did it not arrive?</span>
            <StyledLinkButton
              type="button"
              disabled={pending}
              onClick={() => wait(accounts.signUp(email, password))}
            >
              Send another code
            </StyledLinkButton>
          </StyledAccessSwitch>
        </StyledAccessForm>
      </StyledAccessCard>
    </StyledAccessFormLayer>
  );
}
