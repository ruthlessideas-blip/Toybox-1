import { CopyButton, QrCode } from '../../modules/live-room/parts';
import type { EditorActions } from './Editor';

export function FamilyPanel({ trip, change }: EditorActions) {
  const link = `${location.origin}/join/${trip.slug}#invite=${trip.inviteKey}`;
  return (
    <section className="grid items-center gap-6 border-2 border-ink bg-white p-6 sm:grid-cols-[1fr_auto]" aria-labelledby="family">
      <div className="grid gap-4">
        <h2 id="family" className="text-2xl font-bold">Let family add their photos</h2>
        <p className="text-muted">
          Anyone who scans this can add photos, videos and moments. They can only change what they added, and they never see your private cues.
        </p>
        {trip.members.length > 0 && (
          <ul className="divide-y divide-line border-y border-line" aria-label="People who joined">
            {trip.members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0 truncate"><strong>{m.name}</strong>, {m.count} added</span>
                <button
                  className="btn btn-quiet"
                  onClick={() => confirm(`Stop ${m.name} from adding or changing anything? Their photos stay.`) && change('DELETE', `/members/${m.id}`)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <CopyButton value={link}>Copy family link</CopyButton>
          <button
            className="btn btn-quiet"
            onClick={() => confirm('Make a new link? The old one stops working. People who already joined keep access.') && change('POST', '/invite')}
          >
            Replace link
          </button>
        </div>
      </div>
      <div className="w-36 justify-self-center"><QrCode value={link} label="QR code for family to add photos" /></div>
    </section>
  );
}

export function LivePanel({ slug, editKey }: { slug: string; editKey: string }) {
  return (
    <section className="grid items-center gap-6 bg-navy p-6 text-white sm:grid-cols-[1fr_auto]" aria-labelledby="live">
      <div className="grid gap-4">
        <h2 id="live" className="text-2xl font-bold">Present it live</h2>
        <ol className="grid list-inside list-decimal gap-1 text-white/85">
          <li>Open the big screen on your laptop or TV. Family scans the code there.</li>
          <li>Scan this code with your phone to use it as the remote.</li>
        </ol>
        <div className="flex flex-wrap gap-3">
          <a className="btn btn-light" href={`/r/${slug}/screen`} target="_blank" rel="noreferrer">Open big screen</a>
          <a className="btn btn-outline" href={`/t/${slug}/remote`}>Use this device as remote</a>
          <CopyButton value={`${location.origin}/r/${slug}`}>Copy viewer link</CopyButton>
        </div>
      </div>
      <figure className="grid justify-items-center gap-2">
        <div className="w-36">
          <QrCode value={`${location.origin}/t/${slug}/remote#key=${editKey}`} label="QR code that turns your phone into the remote" />
        </div>
        <figcaption className="max-w-44 text-center text-sm text-white/85">Just for you: this code gives full control of the trip.</figcaption>
      </figure>
    </section>
  );
}
