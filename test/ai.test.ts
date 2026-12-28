import { expect, it } from 'vitest';
import { cleanTranscript } from '../src/lib/ai';

it('cleans a ramble without a key', () => {
  expect(cleanTranscript('um so the the waiter, uh, brought us you know six desserts')).toBe(
    'So the waiter, brought us six desserts.',
  );
  expect(cleanTranscript('  um ')).toBe('');
});
