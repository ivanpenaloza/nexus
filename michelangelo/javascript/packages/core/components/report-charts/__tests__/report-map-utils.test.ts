import { buildMapPopup } from '../utils/report-map-utils';

it('lists the record and its details as text, never as markup', () => {
  const popup = buildMapPopup('1', {
    pointLabel: 'C001',
    pointMetadata: { credit_limit: '50000', note: '<img src=x onerror=alert(1)>' },
  });

  expect(popup.querySelector('strong')?.textContent).toBe('C001');
  expect(popup.querySelector('img')).toBeNull();
  expect(popup.textContent).toContain('Credit limit');
  expect(popup.textContent).toContain('<img src=x onerror=alert(1)>');
});

it('falls back to the group name when the record has no identifier', () => {
  expect(buildMapPopup('Monterrey', {}).querySelector('strong')?.textContent).toBe('Monterrey');
});
