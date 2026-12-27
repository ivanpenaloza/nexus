import { useState } from 'react';

import { AccessForm } from './access-form';
import { AccessLanding } from './access-landing';
import { AccessTerrain } from './access-terrain';
import { StyledAccessStage } from './styled-components';

import type { AccessMode, AccountStore } from './types';

interface AccessScreenProps {
  accounts: AccountStore;
  onSignedIn: (email: string, token: string) => void;
  /** Opens the form at once, for someone who already chose to log in. */
  start?: AccessMode;
  /** Goes back to where they were. Without it, the form closes and the landing page is seen. */
  onClose?: () => void;
}

/**
 * What people see before they enter Nexus: a landing page over a moving landscape, which
 * settles as the page lifts away to reveal the log in or sign up form.
 */
export function AccessScreen({ accounts, onSignedIn, start, onClose }: AccessScreenProps) {
  const [mode, setMode] = useState(start);

  const handleLogInOpen = () => setMode('login');
  const handleSignUpOpen = () => setMode('signup');
  const handleFormClose = onClose ?? (() => setMode(undefined));
  const handleModeSwitch = (nextMode: AccessMode) => setMode(nextMode);

  return (
    <StyledAccessStage>
      <AccessTerrain calm={mode !== undefined} />
      <AccessLanding
        hidden={mode !== undefined}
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
