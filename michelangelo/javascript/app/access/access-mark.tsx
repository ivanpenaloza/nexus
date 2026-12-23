import { BANAMEX_PALETTE } from '../theme/banamex-theme';
import { StyledAccessMark } from './styled-components';

export function AccessMark() {
  return (
    <StyledAccessMark>
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <path
          d="M6 21 L14 7 L22 21"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <circle cx="6" cy="21" r="3.4" fill={BANAMEX_PALETTE.red} />
        <circle cx="14" cy="7" r="3.4" fill="currentColor" />
        <circle cx="22" cy="21" r="3.4" fill="currentColor" />
      </svg>
      <span>Nexus</span>
    </StyledAccessMark>
  );
}
