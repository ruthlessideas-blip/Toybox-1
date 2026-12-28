import { useState } from 'react';
import { dayName, isVideo, stopHeading } from '../../shared/slides';
import type { Day, Stop } from '../../shared/types';
import type { EditorActions } from './Editor';
import { UploadButton } from './UploadControls';
import { useAutosave } from './useAutosave';

export function MomentCard({ day, stop, ...actions }: { day: Day<Stop>; stop: Stop } & EditorActions) {
  const { trip, busy, upload, change } = actions;
  const heading = stopHeading(day, stop);
  const blank = !stop.photos.length && !stop.title && !stop.storyText;
  const [editing, setEditing] = useState(blank); // stays open while a new moment is being filled in

  const remove = () => {
    const n = stop.photos.length;
    const warning = n ? `Delete "${heading}" and the ${n === 1 ? 'item' : `${n} items`} in it?` : `Delete "${heading}"?`;
    if (blank || confirm(warning)) void change('DELETE', `/stops/${stop.id}`);
  };

  return (
    <article data-testid="moment" className="grid grid-cols-[minmax(0,1fr)] gap-3 border-t border-line pt-4">
      <h3 className="text-2xl font-bold">{blank ? 'New moment' : heading}</h3>
      {stop.title && stop.locationName && <p className="text-muted">{stop.locationName}</p>}
      {stop.storyText && <p className="max-w-[70ch] whitespace-pre-line">{stop.storyText}</p>}

      {stop.photos.length > 0 && (
        <ul className="flex gap-3 overflow-x-auto pb-2">
          {stop.photos.map((media, i) => {
            const label = `${isVideo(media) ? 'video' : 'photo'} ${i + 1}`;
            return (
              <li key={media.id} data-testid="media" className="grid w-44 shrink-0 content-start gap-1">
                {isVideo(media) ? (
                  <video
                    src={`/video/${media.id}`} poster={media.hasPoster ? `/img/${media.id}` : undefined}
                    controls playsInline preload="none" aria-label={label} className="size-44 rounded-sm bg-ink object-cover"
                  />
                ) : (
                  <img src={`/img/${media.id}`} alt={label} loading="lazy" className="size-44 rounded-sm bg-line object-cover" />
                )}
                {media.addedBy && <p className="truncate text-sm">{media.addedBy}</p>}
                {media.mine && (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <MoveSelect {...actions} from={stop} label={label} onMove={(to) => change('PATCH', `/photos/${media.id}`, to)} />
                    <button
                      className="btn btn-quiet text-red" aria-label={`Delete ${label}`}
                      onClick={() => confirm(`Delete this ${media.kind} from the trip?`) && change('DELETE', `/photos/${media.id}`)}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {day.date && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <UploadButton busy={busy} onFiles={(files) => upload(files, { stopId: stop.id })}>Add here</UploadButton>
          {stop.mine && (
            <>
              <button className="btn btn-quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>
                {editing ? 'Close words' : 'Edit words'}
              </button>
              <button className="btn btn-quiet text-red" onClick={remove}>Delete moment</button>
            </>
          )}
        </div>
      )}
      {stop.mine && day.date && editing && <MomentFields stop={stop} owner={trip.role === 'owner'} change={change} />}
    </article>
  );
}

function MomentFields({ stop, owner, change }: { stop: Stop; owner: boolean } & Pick<EditorActions, 'change'>) {
  const { title, locationName, storyText, presenterCue } = stop;
  const { bind, status } = useAutosave({ title, locationName, storyText, presenterCue }, (values) =>
    change('PATCH', `/stops/${stop.id}`, values),
  );
  return (
    <div className="grid gap-4 pt-2 sm:grid-cols-2">
      <label className="grid gap-1 font-medium">
        Name
        <input className="field" maxLength={120} placeholder="Dinner in Alfama" {...bind('title')} />
      </label>
      <label className="grid gap-1 font-medium">
        Place
        <input className="field" maxLength={120} placeholder="Lisbon, Portugal" {...bind('locationName')} />
      </label>
      <label className="grid gap-1 font-medium">
        Caption everyone sees
        <textarea className="field" rows={3} maxLength={2000} {...bind('storyText')} />
      </label>
      {owner && (
        <label className="grid gap-1 font-medium">
          Private cue, only on your remote
          <textarea className="field cue-field" rows={3} maxLength={1000} placeholder="Tell them about the waiter" {...bind('presenterCue')} />
        </label>
      )}
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </div>
  );
}

function MoveSelect({ trip, from, label, onMove }: {
  trip: EditorActions['trip'];
  from: Stop;
  label: string;
  onMove: (to: { date?: string; stopId?: string }) => void;
}) {
  return (
    <select
      className="move" aria-label={`Move ${label}`} value=""
      onChange={(e) => {
        const [kind, value] = e.target.value.split('=');
        onMove(kind === 'date' ? { date: value } : { stopId: value });
      }}
    >
      <option value="" disabled>Move</option>
      {trip.days.filter((d) => d.date).map((day) => (
        <optgroup key={day.date} label={dayName(day)}>
          <option value={`date=${day.date}`}>{dayName(day)}, on its own</option>
          {day.stops.filter((s) => s !== from).map((s) => (
            <option key={s.id} value={`stop=${s.id}`}>{stopHeading(day, s)}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
