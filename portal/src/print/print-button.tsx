import { useState } from 'react';
import { Button } from 'baseui/button';

import { printPage } from './print-page';

/** Prints the page, or saves it as a PDF, from the print window of the browser. */
export function PrintButton() {
  const [isPreparing, setIsPreparing] = useState(false);
  const print = () => {
    setIsPreparing(true);
    void printPage().finally(() => setIsPreparing(false));
  };
  return (
    <Button kind="secondary" size="compact" isLoading={isPreparing} onClick={print}>
      Print
    </Button>
  );
}
