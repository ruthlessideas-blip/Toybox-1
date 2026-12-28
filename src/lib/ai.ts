/**
 * Turns a voice ramble into a readable caption with plain rules: free, offline, no key.
 * Slice 2 adds the interviewer that calls this, and optional AI polish behind the same function.
 */
export async function polishStory(transcript: string): Promise<string> {
  return cleanTranscript(transcript);
}

export function cleanTranscript(transcript: string): string {
  const cleaned = transcript
    .replace(/\b(?:um+|uh+|erm+|you know)\b,?/gi, ' ')
    .replace(/\b(\w+)(?:\s+\1\b)+/gi, '$1') // "the the" -> "the"
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,]+/, '')
    .trim();
  if (!cleaned) return '';
  const sentence = cleaned.replace(/(^|[.!?]\s+)([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
