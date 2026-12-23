import { useState } from 'react';

import { AccessForm } from './access-form';
import { AccessLanding } from './access-landing';
import { StyledAccessStage } from './styled-components';

import type { AccessMode, AccountStore } from './types';

interface AccessScreenProps {
  accounts: AccountStore;
  onSignedIn: (user: string, token: string) => void;
}

/**
 * What people see before they enter Studio: a landing page that introduces the platform,
 * and a log in or sign up form that the landing tiles fly apart to reveal.
 */
export function AccessScreen({ accounts, onSignedIn }: AccessScreenProps) {
  const [mode, setMode] = useState<AccessMode>();

  const handleLogInOpen = () => setMode('login');
  const handleSignUpOpen = () => setMode('signup');
  const handleFormClose = () => setMode(undefined);
  const handleModeSwitch = (nextMode: AccessMode) => setMode(nextMode);

  return (
    <StyledAccessStage>
      <AccessLanding
        scattered={mode !== undefined}
        onLogIn={handleLogInOpen}
        onSignUp={handleSignUpOpen}
      />
      {mode && (
        <AccessForm
          mode={mode}
          accounts={accounts}
          onModeChange={handleModeSwitch}
          onBack={handleFormClose}
          onSignedIn={onSignedIn}
        />
      )}
    </StyledAccessStage>
  );
}
