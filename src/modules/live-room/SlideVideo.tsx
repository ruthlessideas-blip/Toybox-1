import { useCallback, useEffect, useRef, useState } from 'react';
import type { Media } from '../../shared/types';
import type { LivePlayback } from './useRoom';

const DRIFT_S = 1;

/** Plays a clip in step with the room. `sound` null means always silent (the remote). */
export function SlideVideo({ media, playback, sound, className }: {
  media: Media;
  playback: LivePlayback;
  sound: boolean | null;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [wantsSound, setWantsSound] = useState(sound === true);
  const [muted, setMuted] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [broken, setBroken] = useState(false);

  const sync = useCallback(() => {
    const el = video.current;
    if (!el || el.readyState < HTMLMediaElement.HAVE_METADATA) return;
    const target = playback.position + (playback.playing ? (performance.now() - playback.receivedAt) / 1000 : 0);
    if (target >= el.duration) {
      el.pause();
      el.currentTime = Math.max(0, el.duration - 0.05); // hold the last frame
      return;
    }
    if (Math.abs(el.currentTime - target) > DRIFT_S || !playback.playing) el.currentTime = target;
    if (!playback.playing) return el.pause();

    el.muted = !wantsSound;
    const started = () => {
      setBlocked(false);
      setMuted(el.muted);
    };
    el.play().then(started, (error: DOMException) => {
      if (error.name !== 'NotAllowedError') return; // interrupted by a newer sync
      // Browsers block sound until someone taps the page. Play silently and offer the button.
      el.muted = true;
      el.play().then(started, (e: DOMException) => e.name === 'NotAllowedError' && setBlocked(true));
    });
  }, [playback, wantsSound]);
  useEffect(sync, [sync]);

  if (broken)
    return (
      <div className={`${className} grid place-content-center gap-2 p-8 text-center`}>
        <p className="text-xl font-bold">This device cannot play this video</p>
        <p>Watch it on another screen. iPhone clips added from a computer may only play on Apple devices.</p>
      </div>
    );

  const button = blocked ? 'Tap to play' : sound === null ? '' : muted ? 'Turn on sound' : 'Mute';
  return (
    <>
      <video
        ref={video}
        className={className}
        src={`/video/${media.id}`}
        poster={media.hasPoster ? `/img/${media.id}` : undefined}
        playsInline
        muted
        preload="auto"
        onLoadedMetadata={(e) => {
          // With an unsupported picture format, browsers play the sound over black and raise no error.
          if (e.currentTarget.videoWidth === 0) setBroken(true);
          else sync();
        }}
        onError={() => setBroken(true)}
      />
      {button && (
        <button
          className="btn video-button"
          onClick={() => {
            const next = blocked ? wantsSound : muted;
            if (video.current) {
              video.current.muted = !next;
              if (blocked) void video.current.play().then(() => setBlocked(false), () => {});
            }
            setWantsSound(next);
            setMuted(!next);
          }}
        >
          {button}
        </button>
      )}
    </>
  );
}
