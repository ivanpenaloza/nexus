import { AccessMark } from './access-mark';
import {
  StyledAccessActions,
  StyledAccessEyebrow,
  StyledAccessHeadline,
  StyledAccessIntro,
  StyledAccessLanding,
  StyledAccessLead,
  StyledAccessNote,
  StyledGhostButton,
  StyledPrimaryButton,
} from './styled-components';

interface AccessLandingProps {
  /** True once the form is open: the landing page lifts away and stops being reachable. */
  hidden: boolean;
  onLogIn: () => void;
  onSignUp: () => void;
}

export function AccessLanding({ hidden, onLogIn, onSignUp }: AccessLandingProps) {
  return (
    <StyledAccessLanding aria-hidden={hidden} $hidden={hidden}>
      <AccessMark />
      <StyledAccessIntro>
        <StyledAccessEyebrow>Machine learning platform</StyledAccessEyebrow>
        <StyledAccessHeadline>From first experiment to production.</StyledAccessHeadline>
        <StyledAccessLead>
          Nexus is the bank&apos;s machine learning platform: projects, pipelines, training,
          evaluation and deployment for every team.
        </StyledAccessLead>
        <StyledAccessActions>
          <StyledPrimaryButton type="button" onClick={onLogIn}>
            Log in
          </StyledPrimaryButton>
          <StyledGhostButton type="button" onClick={onSignUp}>
            Create account
          </StyledGhostButton>
        </StyledAccessActions>
        <StyledAccessNote>
          Internal tool for bank staff. Available on authorised networks only.
        </StyledAccessNote>
      </StyledAccessIntro>
    </StyledAccessLanding>
  );
}
