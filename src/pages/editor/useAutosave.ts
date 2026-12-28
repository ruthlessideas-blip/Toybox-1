import { useRef, useState, type ChangeEvent } from 'react';

/** Text fields that save when you leave them. */
export function useAutosave<T extends Record<string, string>>(initial: T, save: (values: T) => Promise<boolean>) {
  const [values, setValues] = useState(initial);
  const [status, setStatus] = useState('');
  const saved = useRef(JSON.stringify(initial));

  const onBlur = async () => {
    const next = JSON.stringify(values);
    if (next === saved.current) return;
    setStatus('Saving…');
    const ok = await save(values);
    if (ok) saved.current = next;
    setStatus(ok ? 'Saved' : 'Not saved');
  };
  const bind = (name: keyof T) => ({
    value: values[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValues({ ...values, [name]: e.target.value });
      setStatus('');
    },
    onBlur,
  });
  return { bind, status };
}
