import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { Link, useParams } from 'react-router-dom';

import { useModel, useProject } from '../../api/hooks';
import { Loading, Problem } from '../../components/layout';
import { useProjectKey } from '../../pages/use-project-key';
import { Trail } from '../../shell/trail';
import { NEXUS_PALETTE } from '../../theme/nexus-theme';
import { useOpenVsCode } from '../hooks';
import { editorPath, modelPath } from '../paths';
import { FullPage, STACKED } from './full-page';

const FRAME = 'nexus-vscode';

/** The complete VS Code, with the files of a model. What is saved there is saved in Nexus. */
export function VsCodePage() {
  const project = useProjectKey();
  const { model = '' } = useParams();
  return <VsCode key={`${project}/${model}`} project={project} model={model} />;
}

function VsCode({ project, model }: { project: string; model: string }) {
  const [css, theme] = useStyletron();
  const projectName = useProject(project).data?.name ?? project;
  const modelName = useModel(project, model).data?.name ?? model;
  const opening = useOpenVsCode(project, model);
  const { mutate, data: entrance } = opening;
  const [isShown, setIsShown] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => mutate(), [mutate]);
  // The password goes in a form and never in the address, where the browser would remember it.
  useEffect(() => {
    if (entrance) form.current?.submit();
  }, [entrance]);

  const again = () => {
    setIsShown(false);
    mutate();
  };

  return (
    <FullPage>
      <div
        className={css({
          display: 'flex',
          flex: 'none',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0 16px',
          padding: '6px 24px',
          borderBottom: `1px solid ${NEXUS_PALETTE.teal100}`,
          backgroundColor: NEXUS_PALETTE.white,
        })}
      >
        <div style={{ marginBottom: -16 }}>
          <Trail
            steps={[
              { label: 'Projects', to: '/' },
              { label: projectName, to: `/p/${project}` },
              { label: modelName, to: modelPath(project, model) },
              { label: 'VS Code' },
            ]}
          />
        </div>
        <Link
          to={editorPath(project, model)}
          className={css({ ...theme.typography.LabelSmall, color: NEXUS_PALETTE.teal700 })}
        >
          Results, versions and the editor of Nexus
        </Link>
      </div>
      {opening.error ? (
        <div className={css({ padding: '24px' })}>
          <Problem error={opening.error} />
          <Button onClick={again}>Try again</Button>
        </div>
      ) : (
        <div
          className={css({
            position: 'relative',
            flex: '1 1 auto',
            minHeight: 0,
            backgroundColor: '#1F1F1F',
            [STACKED]: { height: '85vh', flex: 'none' },
          })}
        >
          {!isShown && (
            <div
              className={css({
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeContent: 'center',
                backgroundColor: '#F6FAFB',
              })}
            >
              <Loading />
            </div>
          )}
          {entrance && (
            <form ref={form} method="post" action={entrance.address} target={FRAME} hidden>
              {Object.entries(entrance.fields).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
            </form>
          )}
          <iframe
            name={FRAME}
            title="VS Code"
            allow="clipboard-read; clipboard-write; fullscreen"
            onLoad={() => entrance && setIsShown(true)}
            className={css({ display: 'block', width: '100%', height: '100%', border: 0 })}
          />
        </div>
      )}
    </FullPage>
  );
}
