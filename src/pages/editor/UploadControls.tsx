import { useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';

function FileInput({ busy, onFiles }: { busy: boolean; onFiles: (files: File[]) => void }) {
  return (
    <input
      type="file"
      multiple
      accept="image/*,video/*,.heic,.heif,.mov"
      className="sr-only"
      disabled={busy}
      onChange={(e: ChangeEvent<HTMLInputElement>) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = '';
        onFiles(files);
      }}
    />
  );
}

export function UploadButton({ busy, onFiles, children }: { busy: boolean; onFiles: (files: File[]) => void; children: ReactNode }) {
  return (
    <label className={`btn btn-line file-button ${busy ? 'opacity-45' : ''}`}>
      <FileInput busy={busy} onFiles={onFiles} />
      {children}
    </label>
  );
}

export function DropZone({ busy, hasMedia, onFiles }: { busy: boolean; hasMedia: boolean; onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  return (
    <label
      className={`envelope drop grid cursor-pointer gap-1 p-6 ${dragging ? 'is-over' : ''}`}
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        onFiles([...e.dataTransfer.files]);
      }}
    >
      <FileInput busy={busy} onFiles={onFiles} />
      <span className="text-xl font-bold">{hasMedia ? 'Add more photos and videos' : 'Add your photos and videos'}</span>
      <span className="text-muted">
        They are sorted into days by when they were taken. Videos can be up to 5 minutes. Location tags are removed from the files.
      </span>
    </label>
  );
}
