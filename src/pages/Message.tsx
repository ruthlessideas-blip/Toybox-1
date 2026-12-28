import type { ReactNode } from 'react';

export function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-3 p-6">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="text-muted">{children}</p>
      <a className="btn btn-primary mt-3 justify-self-start" href="/">
        Your trips
      </a>
    </main>
  );
}
