"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";
import { ActionButton } from "@/components/ActionButton";
import { deleteAudio } from "./actions";

type AudioFile = { pathname: string; size: number };
type Progress = { position: number; duration: number; playedAt: number };

const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
const MB = 1024 * 1024;
// Linket fra /lyd/fil gælder et døgn. Lidt før hentes et nyt.
const LINK_MS = 23 * 60 * 60 * 1000;

// Hvor langt man er nået i hver fil, gemt på enheden i localStorage som { [pathname]: Progress }.
const STORAGE_KEY = "lyd";
const readStore = () => localStorage.getItem(STORAGE_KEY) ?? "{}";
const SPEED_KEY = "lyd-hastighed";
const readSpeed = () => localStorage.getItem(SPEED_KEY) ?? "1";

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
const title = (pathname: string) =>
  pathname.slice(4).replace(/\.[^.]+$/, "").replace(/[_\s]+/g, " ").trim();

const fileSize = (bytes: number) =>
  `${(bytes / MB).toLocaleString("da-DK", { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 })} MB`;

function status(file: AudioFile, p?: Progress) {
  if (!p) return `${fileSize(file.size)} · Ny`; // længden kendes først, når filen er åbnet
  if (isDone(p)) return "Færdig";
  return `${clock(p.duration - p.position)} tilbage`;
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
  const loadedAt = useRef(0);
  const [current, setCurrent] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [uploading, setUploading] = useState<{ name: string; percent: number; index: number; count: number } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [playError, setPlayError] = useState(false);
  const stored = useSyncExternalStore(subscribe, readStore, () => "{}");
  const progress = useMemo(() => JSON.parse(stored) as Record<string, Progress>, [stored]);
  const rate = Number(useSyncExternalStore(subscribe, readSpeed, () => "1"));

  // Titelrækkefølge med tal sorteret som tal (kapitel 2 før 10). Det, man er i gang med, står i afspilleren.
  const sorted = [...files].sort((a, b) => title(a.pathname).localeCompare(title(b.pathname), "da", { numeric: true }));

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

  // Den senest afspillede, ufærdige fil ligger klar i afspilleren, så man kan fortsætte med ét tryk.
  useEffect(() => {
    const saved = JSON.parse(readStore()) as Record<string, Progress>;
    const last = files
      .filter((f) => saved[f.pathname] && !isDone(saved[f.pathname]))
      .sort((a, b) => saved[b.pathname].playedAt - saved[a.pathname].playedAt)[0];
    if (last) load(last.pathname);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- kun ved første visning

  // Låseskærm, høretelefoner og bilens knapper. ±-knapperne bruges frem for næste/forrige spor,
  // for iOS viser kun den ene slags på låseskærmen.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = current
      ? new MediaMetadata({
          title: title(current),
          artist: "lawejo",
          artwork: [{ src: "/apple-icon", sizes: "180x180", type: "image/png" }],
        })
      : null;
  }, [current]);

  // Sættes ved hver visning, så "play" altid kender den aktuelle fil og kan hente et nyt link.
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    const audio = audioRef.current;
    navigator.mediaSession.setActionHandler("play", () => open(current));
    navigator.mediaSession.setActionHandler("pause", () => audio?.pause());
    navigator.mediaSession.setActionHandler("seekbackward", (d) =>
      seek(audio, (audio?.currentTime ?? 0) - (d.seekOffset ?? 15)),
    );
    navigator.mediaSession.setActionHandler("seekforward", (d) =>
      seek(audio, (audio?.currentTime ?? 0) + (d.seekOffset ?? 30)),
    );
    navigator.mediaSession.setActionHandler("seekto", (d) => seek(audio, d.seekTime ?? 0));
  });

  // Henter et nyt link til filen uden at starte den. Positionen sættes i resume, når længden kendes.
  function load(pathname: string) {
    const audio = audioRef.current!;
    savePosition();
    audio.defaultPlaybackRate = Number(readSpeed()); // et nyt src nulstiller hastigheden til denne
    audio.src = `/lyd/fil?navn=${encodeURIComponent(pathname)}`;
    loadedAt.current = Date.now();
    setCurrent(pathname);
    setTime(0);
    setDuration(0);
    setPlayError(false);
  }

  // play() kaldes i selve trykket, for iOS afspiller kun lyd, der er startet af brugeren.
  // Efter en fejl eller et døgn (udløbet link) hentes filen igen og fortsætter fra den gemte position.
  function open(pathname: string) {
    const audio = audioRef.current!;
    if (pathname !== current || audio.error || Date.now() - loadedAt.current > LINK_MS) load(pathname);
    audio.play().catch(() => {});
  }

  // Lydbøger ligger tit som én fil pr. kapitel, så den næste i titelrækkefølge startes af sig selv.
  function playNext() {
    const next = sorted[sorted.findIndex((f) => f.pathname === current) + 1];
    if (next) open(next.pathname);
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

  // Hastigheden huskes på enheden og gælder også den næste fil.
  function changeRate(speed: number) {
    const audio = audioRef.current!;
    audio.defaultPlaybackRate = audio.playbackRate = speed;
    localStorage.setItem(SPEED_KEY, String(speed));
    window.dispatchEvent(new Event(STORAGE_KEY));
  }

  function forget(pathname: string) {
    writeProgress(pathname, null);
    if (pathname !== current) return;
    audioRef.current!.removeAttribute("src");
    audioRef.current!.load();
    setCurrent(null); // rydder også låseskærmen
  }

  async function uploadFiles(list: FileList | null) {
    setError("");
    const chosen = Array.from(list ?? []);
    // iOS stopper uploaden, hvis skærmen slukker. Hold den tændt, hvor det understøttes.
    const wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
    const failed: string[] = [];
    const skipped: string[] = [];
    for (const [i, file] of chosen.entries()) {
      // # ? % og \ ødelægger Blob-URL'en, så de bliver til _ (vises som mellemrum). æøå og – bevares.
      const pathname = `lyd/${file.name.replace(/[#?%\\]/g, "_")}`;
      // Filer, der allerede findes, springes over, så man kan vælge en hel mappe igen og kun få de manglende.
      if (files.some((f) => f.pathname === pathname)) {
        skipped.push(title(pathname));
        continue;
      }
      const report = (percent: number) =>
        setUploading({ name: title(pathname), percent, index: i + 1, count: chosen.length });
      report(0);
      // Ved mange filer i træk fejler en enkelt af og til, så hver fil prøves to gange.
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          // Filen går direkte fra browseren til Vercel Blob. Store filer sendes i dele, der prøves igen ved fejl.
          await upload(pathname, file, {
            access: "private",
            handleUploadUrl: "/lyd/upload",
            multipart: file.size > 100 * MB,
            // .m4b (lydbøger) kendes ikke altid som lyd ud fra endelsen.
            contentType: /\.m4b$/i.test(file.name) ? "audio/mp4" : undefined,
            onUploadProgress: ({ percentage }) => report(Math.round(percentage)),
          });
          break;
        } catch (e) {
          if (attempt === 2) failed.push(`${title(pathname)} (${e instanceof Error ? e.message : "ukendt fejl"})`);
        }
      }
    }
    const notes = [
      skipped.length && (skipped.length === 1 ? `${skipped[0]} findes allerede.` : `${skipped.length} fandtes allerede og blev sprunget over.`),
      failed.length && `Kunne ikke uploades: ${failed.join(", ")}. Prøv igen.`,
    ];
    setError(notes.filter(Boolean).join(" "));
    wakeLock?.release();
    setUploading(null);
    router.refresh();
  }

  return (
    <>
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => resume(e.currentTarget)}
        onError={() => {
          setPlaying(false);
          setPlayError(true);
        }}
        onEnded={playNext}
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
              Kunne ikke afspilles. Tryk Afspil for at prøve igen.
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
              aria-label="−15 sekunder"
              onClick={() => seek(audioRef.current, time - 15)}
            >
              −15
            </button>
            <button
              type="button"
              className="main"
              onClick={() => (playing ? audioRef.current!.pause() : open(current))}
            >
              {playing ? "Pause" : "Afspil"}
            </button>
            <button
              type="button"
              className="secondary"
              aria-label="+30 sekunder"
              onClick={() => seek(audioRef.current, time + 30)}
            >
              +30
            </button>
          </div>
          <div className="chips speeds" role="group" aria-label="Hastighed">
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
              onOpen={() => {
                open(file.pathname);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onDeleted={() => forget(file.pathname)}
            />
          ))}
        </ul>
      ) : (
        <p className="muted">Ingen lydfiler endnu. Upload en lydbog eller et podcastafsnit herunder.</p>
      )}

      <section>
        {/* Ligner en knap. Det native felt er skjult, men labelen åbner det og kan nås med tastaturet. */}
        <label className="file">
          {uploading ? "Uploader …" : "Upload lydfiler"}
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
        {/* Altid i DOM'en, så skærmlæsere annoncerer, når en upload starter. Procenten læses fra progressbar'en. */}
        <p className="muted" role="status">
          {uploading && (
            <>
              Uploader {uploading.count > 1 && `${uploading.index} af ${uploading.count}: `}
              {uploading.name} … <span aria-hidden="true">{uploading.percent} %</span>
              <br />
              Hold appen åben, til den er færdig.
            </>
          )}
        </p>
        {uploading && (
          <>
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
  // undefined: Slet er ikke brugt endnu. Ellers flyttes fokus til Annuller og tilbage til Slet.
  const [confirming, setConfirming] = useState<boolean>();
  const name = title(file.pathname);

  return (
    <li className={active ? "card audio-item today" : "card audio-item"}>
      <button type="button" className="audio-open" aria-current={active || undefined} onClick={onOpen}>
        <strong>{name}</strong>
        <span className="muted">
          {status(file, progress)}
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
          <button type="button" className="secondary" autoFocus onClick={() => setConfirming(false)}>
            Annuller
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="link"
          autoFocus={confirming === false}
          aria-label={`Slet ${name}`}
          onClick={() => setConfirming(true)}
        >
          Slet
        </button>
      )}
    </li>
  );
}
