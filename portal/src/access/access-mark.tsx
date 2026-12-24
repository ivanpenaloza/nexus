import { NexusSymbol } from '../components/nexus-symbol';
import { StyledAccessMark } from './styled-components';

export function AccessMark() {
  return (
    <StyledAccessMark>
      <NexusSymbol size={44} />
      <span>Nexus</span>
    </StyledAccessMark>
  );
}
