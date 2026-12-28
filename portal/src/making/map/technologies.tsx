import airflow from './logos/airflow.svg';
import docker from './logos/docker.svg';
import mlflow from './logos/mlflow.svg';
import pytorch from './logos/pytorch.svg';
import scikitLearn from './logos/scikit-learn.svg';
import xgboost from './logos/xgboost.png';

/**
 * The tools that do the work, with the logo that each project publishes, never changed. A part of
 * the map names one only if that tool really does its work: what can be made with many, as files
 * or tables, has none.
 */
const TECHNOLOGIES = {
  airflow: { name: 'Apache Airflow', logo: airflow, ratio: 1, height: 24 },
  mlflow: { name: 'MLflow', logo: mlflow, ratio: 1, height: 24 },
  docker: { name: 'Docker', logo: docker, ratio: 128 / 80, height: 22 },
  xgboost: { name: 'XGBoost', logo: xgboost, ratio: 408 / 141, height: 25 },
  scikitLearn: { name: 'scikit-learn', logo: scikitLearn, ratio: 1251 / 675, height: 24 },
  pytorch: { name: 'PyTorch', logo: pytorch, ratio: 104 / 126, height: 26 },
};

export type Technology = keyof typeof TECHNOLOGIES;

function Logo(props: { of: Technology; height: number; alt: string }) {
  const { logo, ratio } = TECHNOLOGIES[props.of];
  return (
    <img
      src={logo}
      alt={props.alt}
      width={Math.round(props.height * ratio)}
      height={props.height}
      style={{ display: 'block', flexShrink: 0 }}
    />
  );
}

/** The logos of a part, each in a white tile. */
export function LogoTiles({ uses }: { uses: Technology[] }) {
  return uses.map((one) => (
    <span
      key={one}
      style={{
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 38,
        height: 38,
        padding: '0 6px',
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        boxShadow: '0 0 0 1px #BCD3DA, 0 3px 8px rgba(0, 55, 70, .14)',
      }}
    >
      <Logo of={one} height={TECHNOLOGIES[one].height} alt={TECHNOLOGIES[one].name} />
    </span>
  ));
}

/** The logos of a part with their names, in a line of text. */
export function LogoNames({ uses }: { uses: Technology[] }) {
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px' }}>
      {uses.map((one) => (
        <span key={one} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Logo of={one} height={22} alt="" />
          {TECHNOLOGIES[one].name}
        </span>
      ))}
    </span>
  );
}
