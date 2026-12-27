const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)';
const STILL = { [REDUCED_MOTION]: { animationDuration: '0s', animationName: 'none' } };

/** The symbol turning: under the pointer, and while the assistant works. */
export const TURNS = {
  animationName: { to: { transform: 'rotate(360deg)' } },
  animationDuration: '2.6s',
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
  ...STILL,
};

/** A window or a list opening out of what was pressed. */
export const RISES = {
  animationName: { from: { transform: 'scale(.92)', opacity: 0.4 } },
  animationDuration: '.22s',
  animationTimingFunction: 'ease-out',
  ...STILL,
};

/** The dot of an agent that is working. */
export const BEATS = {
  animationName: { from: { transform: 'scale(.6)' } },
  animationDuration: '.7s',
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
  animationDirection: 'alternate',
  ...STILL,
};
