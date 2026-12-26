import './print.css';

const CHECK_MS = 250;
const MOST_MS = 30_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether everything on the page has been read and drawn. */
export function isReady(page: ParentNode): boolean {
  const content = page.querySelector('#content');
  if (!content?.querySelector('h1')) return false;
  if (content.querySelector('[role="status"][aria-label="Loading"]')) return false;
  return [...content.querySelectorAll('[data-chart]')].every((chart) => chart.childElementCount);
}

/**
 * Opens the print window of the browser with a page of Nexus, where it can also be saved as a
 * PDF. It waits until the page is there and drawn. Going to another page meanwhile means that
 * the person no longer wants it. It says whether it printed.
 */
export async function printPage(path = window.location.pathname): Promise<boolean> {
  const isThere = () => window.location.pathname === path;
  if (!(await untilReady(isThere))) return false;
  const root = document.documentElement;
  root.dataset.printing = '';
  try {
    window.dispatchEvent(new Event('resize')); // the charts take their printed width
    await wait(2 * CHECK_MS);
    if (!isThere()) return false;
    window.print();
  } finally {
    delete root.dataset.printing;
    window.dispatchEvent(new Event('resize'));
  }
  return true;
}

async function untilReady(isThere: () => boolean): Promise<boolean> {
  const end = Date.now() + MOST_MS;
  let timesReady = 0;
  let hasArrived = false;
  while (Date.now() < end) {
    await wait(CHECK_MS);
    if (!isThere()) {
      if (hasArrived) return false;
      continue;
    }
    hasArrived = true;
    timesReady = isReady(document) ? timesReady + 1 : 0;
    // Twice in a row: a chart can start to read more once it is drawn.
    if (timesReady === 2) return true;
  }
  return false;
}
