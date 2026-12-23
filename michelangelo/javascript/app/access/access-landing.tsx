import { AccessGlyph } from './access-glyph';
import { AccessMark } from './access-mark';
import { ACCESS_TILES, HERO_SCATTER, NOTE_SCATTER } from './constants';
import {
  StyledAccessActions,
  StyledAccessBento,
  StyledAccessHeadline,
  StyledAccessLead,
  StyledAccessNote,
  StyledAccessTile,
  StyledGhostButton,
  StyledHeroCopy,
  StyledPrimaryButton,
  StyledTileCopy,
  StyledTileDescription,
  StyledTileTitle,
} from './styled-components';

interface AccessLandingProps {
  /** True once the form is open: the tiles fly apart and stop being reachable. */
  scattered: boolean;
  onLogIn: () => void;
  onSignUp: () => void;
}

export function AccessLanding({ scattered, onLogIn, onSignUp }: AccessLandingProps) {
  return (
    <StyledAccessBento aria-hidden={scattered} $scattered={scattered}>
      <StyledAccessTile
        $scattered={scattered}
        $scatter={HERO_SCATTER}
        $tone="white"
        $index={0}
        $size="hero"
      >
        <AccessMark />
        <StyledHeroCopy>
          <StyledAccessHeadline>Everything a model needs, in one place.</StyledAccessHeadline>
          <StyledAccessLead>
            The bank&apos;s machine learning platform, from first project to live deployment.
          </StyledAccessLead>
        </StyledHeroCopy>
        <StyledAccessActions>
          <StyledPrimaryButton type="button" onClick={onLogIn}>
            Log in
          </StyledPrimaryButton>
          <StyledGhostButton type="button" onClick={onSignUp}>
            Create account
          </StyledGhostButton>
        </StyledAccessActions>
      </StyledAccessTile>

      {ACCESS_TILES.map((tile, index) => (
        <StyledAccessTile
          key={tile.title}
          $scattered={scattered}
          $scatter={tile.scatter}
          $tone={tile.tone}
          $index={index + 1}
        >
          <AccessGlyph kind={tile.glyph} />
          <StyledTileCopy>
            <StyledTileTitle>{tile.title}</StyledTileTitle>
            <StyledTileDescription>{tile.description}</StyledTileDescription>
          </StyledTileCopy>
        </StyledAccessTile>
      ))}

      <StyledAccessTile
        $scattered={scattered}
        $scatter={NOTE_SCATTER}
        $tone="note"
        $index={ACCESS_TILES.length + 1}
        $size="wide"
      >
        <StyledAccessNote>
          Internal tool for bank staff. Available on authorised networks only.
        </StyledAccessNote>
      </StyledAccessTile>
    </StyledAccessBento>
  );
}
