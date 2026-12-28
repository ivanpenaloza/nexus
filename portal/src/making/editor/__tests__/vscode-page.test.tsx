import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { closePage, MODEL, openPage, PAGE, PROJECT, WORKSPACE } from './bench';

vi.mock('plotly.js-dist-min', () => ({ default: { react: vi.fn(), purge: vi.fn() } }));

const API = `/api/projects/${PROJECT}/models/${MODEL}`;
const OPEN = `POST ${API}/vscode`;
const ENTRANCE = { address: 'http://localhost:5280/login?to=x', fields: { password: 'secret' } };

const submitted = vi.fn();
beforeEach(() => {
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (
    this: HTMLFormElement
  ) {
    submitted(this.action, this.target, Object.fromEntries(new FormData(this)));
  });
});
afterEach(() => {
  cleanup();
  closePage();
  submitted.mockClear();
});

it('goes into VS Code with a form, so the password is never in an address', async () => {
  openPage(`${PAGE}/vscode`, { answers: { [OPEN]: { body: ENTRANCE } } });
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
  const frame = screen.getByTitle<HTMLIFrameElement>('VS Code');
  expect(submitted).toHaveBeenCalledWith(ENTRANCE.address, frame.name, ENTRANCE.fields);
  expect(window.location.href).not.toContain('secret');
  const back = screen.getByRole('link', { name: /editor of Nexus/ });
  expect(back.getAttribute('href')).toBe(`${PAGE}/editor`);
});

it('says why it did not open, and tries again', async () => {
  let isOn = false;
  const off = { detail: { error: 'unavailable', message: 'VS Code is not on.' } };
  openPage(`${PAGE}/vscode`, {
    answers: { [OPEN]: () => (isOn ? { body: ENTRANCE } : { status: 503, body: off }) },
  });
  expect(await screen.findByText('VS Code is not on.')).toBeDefined();
  isOn = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
});

it('is offered in the editor where there is a VS Code', async () => {
  const withIt = { [`GET ${API}/workspace`]: { body: { ...WORKSPACE, has_vscode: true } } };
  openPage(`${PAGE}/editor`, { answers: { ...withIt, [OPEN]: { body: ENTRANCE } } });
  await userEvent.click(await screen.findByRole('button', { name: 'Open in VS Code' }));
  await waitFor(() => expect(window.location.pathname).toBe(`${PAGE}/vscode`));
});

it('is not offered where there is none', async () => {
  openPage(`${PAGE}/editor`);
  expect(await screen.findByRole('textbox', { name: /^Code of/ })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Open in VS Code' })).toBeNull();
});
