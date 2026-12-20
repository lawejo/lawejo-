"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { ActionButton } from "@/components/ActionButton";
import { deleteAudio } from "./actions";

type AudioFile = { pathname: string; size: number; uploadedAt: number };
type Progress = { position: number; duration: number; playedAt: number };

const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
const MB = 1024 * 1024;

// Hvor langt man er nået i hver fil, gemt på enheden i localStorage som { [pathname]: Progress }.
const STORAGE_KEY = "lyd";
const readStore = () => localStorage.getItem(STORAGE_KEY) ?? "{}";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORAGE_KEY, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORAGE_KEY, onChange);
  };
}

function writeProgress(pathname: string, progress: Progress | null) {
  const all = JSON.parse(readStore());
  if (progress) all[pathname] = progress;
  else delete all[pathname];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(STORAGE_KEY));
}

// De sidste 30 sekunder er typisk outro, så filen tæller som hørt.
const isDone = (p?: Progress) => !!p && p.duration - p.position < 30;

// "lyd/Min_bog – kapitel 1.mp3" → "Min bog – kapitel 1"
const title = (pathname: string) => pathname.slice(4).replace(/\.[^.]+$/, "").replaceAll("_", " ");

const fileSize = (bytes: number) =>
  `${(bytes / MB).toLocaleString("da-DK", { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 })} MB`;

function status(p?: Progress) {
  if (!p) return "Ny";
  if (isDone(p)) return "Færdig";
  return `${Math.floor((p.position / p.duration) * 100)} % hørt`;
}

// 75 → "1:15", 3725 → "1:02:05"
function clock(seconds: number) {
  const s = Math.floor(seconds) || 0;
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  const mm = h ? `${h}:${String(m).padStart(2, "0")}` : String(m);
  return `${mm}:${String(s % 60).padStart(2, "0")}`;
}

function seek(audio: HTMLAudioElement | null, to: number) {
  if (audio) audio.currentTime = Math.min(Math.max(to, 0), audio.duration || 0);
}

export function AudioPlayer({ files }: { files: AudioFile[] }) {
  const router = useRouter();
  const audioRef = useRef<HTMLAudioElement>(null);
  const lastSave = useRef(0);
  const [current, setCurrent] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [uploading, setUploading] = useState<{ name: string; percent: number } | null>(null);
  const [error, setError] = useState("");
  const [playError, setPlayError] = useState(false);
  const stored = useSyncExternalStore(subscribe, readStore, () => "{}");
  const progress = useMemo(() => JSON.parse(stored) as Record<string, Progress>, [stored]);

  // Senest afspillet øverst, derefter nyeste upload.
  const sorted = [...files].sort(
    (a, b) => (progress[b.pathname]?.playedAt ?? 0) - (progress[a.pathname]?.playedAt ?? 0) || b.uploadedAt - a.uploadedAt,
  );

  function savePosition() {
    const audio = audioRef.current;
    if (!audio || !current || !audio.duration) return;
    lastSave.current = Date.now();
    writeProgress(current, { position: audio.currentTime, duration: audio.duration, playedAt: Date.now() });
  }

  // Gem også, når appen lukkes eller lægges i baggrunden (pagehide kommer ikke altid på iOS).
  useEffect(() => {
    const saveWhenHidden = () => document.hidden && savePosition();
    window.addEventListener("pagehide", savePosition);
    document.addEventListener("visibilitychange", saveWhenHidden);
    return () => {
      window.removeEventListener("pagehide", savePosition);
      document.removeEventListener("visibilitychange", saveWhenHidden);
    };
  });

  // Låseskærm, høretelefoner og bilens knapper.
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title(current),
      artist: "lawejo",
      artwork: [{ src: "/apple-icon", sizes: "180x180", type: "image/png" }],
    });
    const audio = audioRef.current;
    navigator.mediaSession.setActionHandler("play", () => audio?.play());
    navigator.mediaSession.setActionHandler("pause", () => audio?.pause());
    navigator.mediaSession.setActionHandler("seekbackward", () => seek(audio, (audio?.currentTime ?? 0) - 15));
    navigator.mediaSession.setActionHandler("seekforward", () => seek(audio, (audio?.currentTime ?? 0) + 30));
    navigator.mediaSession.setActionHandler("seekto", (details) => seek(audio, details.seekTime ?? 0));
  }, [current]);

  // Startes i selve trykket, for iOS afspiller kun lyd, der er startet af brugeren.
  // Ved fejl (fx udløbet link efter et døgn) hentes filen forfra og fortsætter fra den gemte position.
  function open(pathname: string) {
    const audio = audioRef.current!;
    setPlayError(false);
    if (pathname !== current || audio.error) {
      savePosition();
      audio.src = `/lyd/fil?navn=${encodeURIComponent(pathname)}`;
      setCurrent(pathname);
      setTime(0);
      setDuration(0);
    }
    audio.play().catch(() => {});
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Fortsæt 3 sekunder før, hvor man slap, medmindre filen er hørt færdig.
  function resume(audio: HTMLAudioElement) {
    setDuration(audio.duration);
    const saved = current ? progress[current] : undefined;
    if (saved && !isDone(saved)) seek(audio, saved.position - 3);
  }

  function update(audio: HTMLAudioElement) {
    setTime(audio.currentTime);
    if (Number.isFinite(audio.duration) && audio.currentTime <= audio.duration) {
      navigator.mediaSession?.setPositionState?.({
        duration: audio.duration,
        position: audio.currentTime,
        playbackRate: audio.playbackRate,
      });
    }
    if (!audio.paused && Date.now() - lastSave.current > 5000) savePosition();
  }

  function changeRate(speed: number) {
    const audio = audioRef.current!;
    // defaultPlaybackRate gør, at hastigheden også gælder for den næste fil.
    audio.defaultPlaybackRate = audio.playbackRate = speed;
    setRate(speed);
  }

  function forget(pathname: string) {
    writeProgress(pathname, null);
    if (pathname !== current) return;
    audioRef.current!.removeAttribute("src");
    audioRef.current!.load();
    setCurrent(null);
  }

  async function uploadFiles(list: FileList | null) {
    setError("");
    for (const file of Array.from(list ?? [])) {
      const pathname = `lyd/${file.name}`;
      if (files.some((f) => f.pathname === pathname)) {
        setError(`${file.name} findes allerede.`);
        continue;
      }
      setUploading({ name: file.name, percent: 0 });
      try {
        // Filen går direkte fra browseren til Vercel Blob. Store filer sendes i dele, der prøves igen ved fejl.
        await upload(pathname, file, {
          access: "private",
          handleUploadUrl: "/lyd/upload",
          multipart: file.size > 100 * MB,
          onUploadProgress: ({ percentage }) => setUploading({ name: file.name, percent: Math.round(percentage) }),
        });
      } catch {
        setError(`${file.name} kunne ikke uploades. Prøv igen.`);
      }
    }
    setUploading(null);
    router.refresh();
  }

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => resume(e.currentTarget)}
        onError={() => setPlayError(true)}
        onTimeUpdate={(e) => update(e.currentTarget)}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          savePosition();
        }}
      />

      {current && (
        <section className="card" aria-label="Afspiller">
          <h2>{title(current)}</h2>
          {playError && (
            <p className="error" role="alert">
              Filen kunne ikke afspilles. Tryk på den i listen for at prøve igen.
            </p>
          )}
          <input
            type="range"
            aria-label="Position"
            aria-valuetext={`${clock(time)} af ${clock(duration)}`}
            min={0}
            max={duration || 0}
            step={1}
            value={time}
            onChange={(e) => {
              // time sættes med det samme, ellers hopper skyderen tilbage, før lyden når at spole.
              setTime(Number(e.target.value));
              seek(audioRef.current, Number(e.target.value));
            }}
          />
          <div className="player-times muted">
            <span>{clock(time)}</span>
            <span>−{clock(Math.max(duration - time, 0))}</span>
          </div>
          <div className="check-buttons">
            <button
              type="button"
              className="secondary"
              aria-label="15 sekunder tilbage"
              onClick={() => seek(audioRef.current, time - 15)}
            >
              −15
            </button>
            <button
              type="button"
              className="main"
              onClick={() => (playing ? audioRef.current!.pause() : audioRef.current!.play().catch(() => {}))}
            >
              {playing ? "Pause" : "Afspil"}
            </button>
            <button
              type="button"
              className="secondary"
              aria-label="30 sekunder frem"
              onClick={() => seek(audioRef.current, time + 30)}
            >
              +30
            </button>
          </div>
          <div className="chips" role="group" aria-label="Hastighed">
            {SPEEDS.map((speed) => (
              <button key={speed} type="button" aria-pressed={rate === speed} onClick={() => changeRate(speed)}>
                {speed.toLocaleString("da-DK")}×
              </button>
            ))}
          </div>
        </section>
      )}

      {sorted.length ? (
        <ul className="section-list">
          {sorted.map((file) => (
            <AudioItem
              key={file.pathname}
              file={file}
              progress={progress[file.pathname]}
              active={file.pathname === current}
              onOpen={() => open(file.pathname)}
              onDeleted={() => forget(file.pathname)}
            />
          ))}
        </ul>
      ) : (
        <p className="muted">Ingen lydfiler endnu. Upload en lydbog eller et podcastafsnit herunder.</p>
      )}

      <section className="card">
        {/* Ligner en knap. Det native felt er skjult, men labelen åbner det og kan nås med tastaturet. */}
        <label className="file">
          Upload lydfiler
          <input
            type="file"
            accept="audio/*"
            multiple
            className="sr-only"
            disabled={!!uploading}
            onChange={async (e) => {
              const input = e.currentTarget;
              await uploadFiles(input.files);
              input.value = "";
            }}
          />
        </label>
        {uploading && (
          <>
            <p className="muted">
              Uploader {uploading.name} … {uploading.percent} %
            </p>
            <div
              className="progress"
              role="progressbar"
              aria-label="Upload"
              aria-valuenow={uploading.percent}
            >
              <span style={{ width: `${uploading.percent}%` }} />
            </div>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </>
  );
}

type ItemProps = {
  file: AudioFile;
  progress?: Progress;
  active: boolean;
  onOpen: () => void;
  onDeleted: () => void;
};

// Hele titlen er en knap, der afspiller filen. Sletning kræver et ekstra tryk.
function AudioItem({ file, progress, active, onOpen, onDeleted }: ItemProps) {
  const [confirming, setConfirming] = useState(false);
  const name = title(file.pathname);

  return (
    <li className={active ? "card audio-item today" : "card audio-item"}>
      <button type="button" className="audio-open" aria-current={active || undefined} onClick={onOpen}>
        <strong>{name}</strong>
        <span className="muted">
          {fileSize(file.size)} · {status(progress)}
        </span>
      </button>
      {confirming ? (
        <div className="check-buttons">
          <ActionButton
            className="main danger"
            action={async () => {
              await deleteAudio(file.pathname);
              onDeleted();
            }}
          >
            Bekræft sletning
          </ActionButton>
          <button type="button" className="secondary" onClick={() => setConfirming(false)}>
            Annuller
          </button>
        </div>
      ) : (
        <button type="button" className="link" aria-label={`Slet ${name}`} onClick={() => setConfirming(true)}>
          Slet
        </button>
      )}
    </li>
  );
}
