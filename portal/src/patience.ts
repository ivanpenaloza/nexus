import { configure } from '@testing-library/react';

// For the tests only. The computer that runs them in AWS is about five times slower than ours, so
// what a test looks for has time to arrive. A test that finds it at once does not wait.
configure({ asyncUtilTimeout: 15_000 });
