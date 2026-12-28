import { dateLabel, dayName } from '../../shared/slides';
import type { Day, Stop } from '../../shared/types';
import type { EditorActions } from './Editor';
import { MomentCard } from './MomentCard';
import { UploadButton } from './UploadControls';
import { useAutosave } from './useAutosave';

export function DaySection({ day, ...actions }: { day: Day<Stop> } & EditorActions) {
  const { trip, busy, upload, change } = actions;
  const { date } = day;
  const owner = trip.role === 'owner';
  return (
    <section id={`day-${date}`} data-testid="day" className="grid grid-cols-[minmax(0,1fr)] gap-5 border-t-4 border-ink pt-5" aria-label={dayName(day)}>
      <header>
        <h2 className="text-4xl font-extrabold tracking-tight">{dayName(day)}</h2>
        {date ? (
          <p className="text-xl">{dateLabel(date, 'long')}</p>
        ) : (
          <p className="text-muted">These have no date, so they could not be sorted. Use Move to put them on a day.</p>
        )}
      </header>

      {date && (owner ? <DayFields day={day} date={date} change={change} /> : <DayText day={day} />)}

      {day.stops.map((stop) => <MomentCard key={stop.id} day={day} stop={stop} {...actions} />)}

      {date && (
        <div className="flex flex-wrap gap-3">
          <UploadButton busy={busy} onFiles={(files) => upload(files, { date })}>Add to {dayName(day)}</UploadButton>
          <button className="btn btn-line" onClick={() => change('POST', '/stops', { date })}>Write a moment</button>
          {owner && !day.stops.length && (
            <button className="btn btn-quiet text-red" onClick={() => change('DELETE', `/days/${date}`)}>Remove day</button>
          )}
        </div>
      )}
    </section>
  );
}

function DayFields({ day, date, change }: { day: Day; date: string } & Pick<EditorActions, 'change'>) {
  const { bind, status } = useAutosave({ title: day.title, note: day.note }, (values) => change('PUT', `/days/${date}`, values));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="grid content-start gap-1 font-medium">
        Name this day
        <input className="field" maxLength={120} placeholder="Tarts and trams" {...bind('title')} />
      </label>
      <label className="grid gap-1 font-medium">
        About this day
        <textarea className="field" rows={2} maxLength={2000} placeholder="Shown on the day's opening card" {...bind('note')} />
      </label>
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </div>
  );
}

function DayText({ day }: { day: Day }) {
  if (!day.title && !day.note) return null;
  return (
    <div>
      {day.title && <p className="text-xl font-bold">{day.title}</p>}
      {day.note && <p className="whitespace-pre-line">{day.note}</p>}
    </div>
  );
}
