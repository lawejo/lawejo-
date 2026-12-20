"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ActionButton } from "@/components/ActionButton";
import { deleteAllAudio, deleteAudio } from "./actions";
import { STORAGE_LIMIT } from "./limit";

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
const COMPRESS_KEY = "lyd-komprimer";
const readCompress = () => localStorage.getItem(COMPRESS_KEY) !== "nej";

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

// Filer, der har været gennem komprimeringen, hedder "….tale.mp3" (eller "….tale.m4a", hvis det ikke sparede
// noget). list() giver kun navn og størrelse, så navnet er det eneste, der viser, hvad der mangler.
const isProcessed = (pathname: string) => /\.tale\.[^.]+$/.test(pathname);

// "lyd/Min_bog – kapitel 1.tale.mp3" → "Min bog – kapitel 1"
const title = (pathname: string) =>
  pathname.slice(4).replace(/(\.tale)?\.[^.]+$/, "").replace(/[_\s]+/g, " ").trim();

const fileSize = (bytes: number) =>
  bytes >= 1024 * MB
    ? `${(bytes / 1024 / MB).toLocaleString("da-DK", { maximumFractionDigits: 1 })} GB`
    : `${(bytes / MB).toLocaleString("da-DK", { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 })} MB`;

// Fejl bliver til en kort dansk årsag. Den mest almindelige er det fulde lager.
const FULL = `Ikke plads på lageret (højst ${fileSize(STORAGE_LIMIT)})`;
function reason(e: unknown) {
  const message = e instanceof Error ? e.message : "Ukendt fejl";
  return /ikke plads/i.test(message) ? FULL : message;
}

// Én linje pr. årsag med antal filer, så 25 ens fejl ikke står 25 gange. Navne vises kun, når der er få.
function names(list: string[]) {
  return list.length <= 3 ? list.join(", ") : `${list.length} filer`;
}
function failureText(failed: { name: string; reason: string }[], verb: string) {
  const groups = new Map<string, string[]>();
  for (const f of failed) groups.set(f.reason, [...(groups.get(f.reason) ?? []), f.name]);
  return [...groups].map(([why, list]) => `${why}: ${names(list)} blev ikke ${verb}.`).join(" ");
}

// Serveren tjekker pladsen og giver en signeret URL. Så går filen direkte fra browseren til R2.
// XMLHttpRequest bruges, fordi fetch() ikke melder fremskridt for uploads.
async function upload(pathname: string, body: Blob, onProgress: (percent: number) => void) {
  // .m4b (lydbøger) kendes ikke altid som lyd.
  const contentType = /\.m4b$/i.test(pathname) ? "audio/mp4" : body.type;
  const response = await fetch("/lyd/upload", {
    method: "POST",
    body: JSON.stringify({ pathname, size: body.size, contentType }),
  });
  const { url, error } = await response.json();
  if (!response.ok) throw new Error(error);
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload fejlede (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Upload fejlede (netværk)"));
    xhr.send(body);
  });
}

// Ved mange filer i træk fejler en enkelt af og til, så hver fil prøves to gange.
async function send(pathname: string, body: Blob, onProgress: (percent: number) => void) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await upload(pathname, body, onProgress);
    } catch (e) {
      if (attempt === 2 || reason(e) === FULL) throw e;
    }
  }
}

// # ? % og \ ødelægger filens URL, så de bliver til _ (vises som mellemrum). æøå og – bevares.
const safeName = (name: string) => name.replace(/[#?%\\]/g, "_");

// Komprimerer tale, hvis det sparer mindst en femtedel. Ellers bevares originalen, men får også ".tale" i navnet,
// så den ikke prøves igen. Kan filen ikke afkodes, bevares den uændret (og kan prøves igen fra en computer).
async function prepare(source: Blob, name: string, onProgress: (percent: number) => void) {
  const base = `lyd/${safeName(name).replace(/\.[^.]+$/, "")}`;
  const ext = name.match(/\.[^.]+$/)?.[0] ?? "";
  const { compressSpeech } = await import("./compress"); // MP3-koderen hentes først, når den skal bruges
  const mp3 = await compressSpeech(source, onProgress);
  if (!mp3) return { body: source, pathname: base + ext, decoded: false };
  if (mp3.size < source.size * 0.8) return { body: mp3, pathname: `${base}.tale.mp3`, decoded: true };
  return { body: source, pathname: `${base}.tale${ext}`, decoded: true };
}

type Busy = { phase: string; name: string; percent: number; index: number; count: number };
type Job = { name: string; run: (report: (phase: string, percent: number) => void) => Promise<number> };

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
  const [busy, setBusy] = useState<Busy | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [playError, setPlayError] = useState(false);
  const stored = useSyncExternalStore(subscribe, readStore, () => "{}");
  const progress = useMemo(() => JSON.parse(stored) as Record<string, Progress>, [stored]);
  const rate = Number(useSyncExternalStore(subscribe, readSpeed, () => "1"));
  const compress = useSyncExternalStore(subscribe, readCompress, () => true);
  const uncompressed = files.filter((f) => !isProcessed(f.pathname));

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

  // Serveren afviser filer, der ikke er plads til. Pladsen tjekkes også her, så de ikke sendes forgæves.
  const used = useRef(0);
  async function sendIfRoom(pathname: string, body: Blob, onProgress: (percent: number) => void) {
    if (used.current + body.size > STORAGE_LIMIT) throw new Error("Ikke plads");
    await send(pathname, body, onProgress);
    used.current += body.size;
  }

  // Kører filerne én ad gangen med status, holder skærmen tændt og samler fejl og sparet plads til sidst.
  async function runJobs(jobs: Job[], verb: string, note = () => "") {
    setError("");
    setNotice("");
    used.current = files.reduce((sum, f) => sum + f.size, 0);
    // iOS stopper arbejdet, hvis skærmen slukker. Hold den tændt, hvor det understøttes.
    const wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
    const failed: { name: string; reason: string }[] = [];
    let saved = 0;
    for (const [i, job] of jobs.entries()) {
      // Er lageret fuldt, fejler resten også, så de springes over i stedet for at blive komprimeret forgæves.
      if (failed.some((f) => f.reason === FULL)) {
        failed.push({ name: job.name, reason: FULL });
        continue;
      }
      // Upload-fremskridt kommer forsinket (throttle), så meldinger efter jobbets afslutning ignoreres.
      let running = true;
      try {
        saved += await job.run(
          (phase, percent) => running && setBusy({ phase, name: job.name, percent, index: i + 1, count: jobs.length }),
        );
      } catch (e) {
        failed.push({ name: job.name, reason: reason(e) });
      }
      running = false;
    }
    wakeLock?.release();
    setBusy(null);
    setError([note(), failureText(failed, verb)].filter(Boolean).join(" "));
    if (saved > 0) setNotice(`Sparede ${fileSize(saved)}.`);
    router.refresh();
    return failed;
  }

  function uploadFiles(list: FileList | null) {
    const chosen = Array.from(list ?? []);
    // Filer, der allerede findes (også komprimeret), springes over, så man kan vælge en hel mappe igen.
    const isNew = (file: File) => !files.some((f) => title(f.pathname) === title(`lyd/${safeName(file.name)}`));
    const skipped = chosen.length - chosen.filter(isNew).length;
    const raw: string[] = [];
    const jobs = chosen.filter(isNew).map((file) => ({
      name: title(`lyd/${safeName(file.name)}`),
      run: async (report: (phase: string, percent: number) => void) => {
        const { body, pathname, decoded } = compress
          ? await prepare(file, file.name, (p) => report("Komprimerer", p))
          : { body: file, pathname: `lyd/${safeName(file.name)}`, decoded: true };
        if (!decoded) raw.push(title(pathname));
        await sendIfRoom(pathname, body, (p) => report("Uploader", p));
        return file.size - body.size;
      },
    }));
    return runJobs(jobs, "uploadet", () =>
      [
        skipped === 1 ? "1 fil fandtes allerede." : skipped ? `${skipped} fandtes allerede og blev sprunget over.` : "",
        raw.length ? `${names(raw)} kunne ikke komprimeres og blev uploadet ukomprimeret.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  // Henter hver ukomprimeret fil, komprimerer og uploader den og sletter så originalen. Afbrydes det,
  // kan det startes igen: findes den komprimerede udgave allerede, slettes kun originalen.
  // Mindste fil først: er lageret fuldt, kræver den mindst ledig plads, og hver fil frigiver mere.
  async function compressExisting() {
    const jobs = [...uncompressed].sort((a, b) => a.size - b.size).map((file) => ({
      name: title(file.pathname),
      run: async (report: (phase: string, percent: number) => void) => {
        const done = files.find((f) => isProcessed(f.pathname) && title(f.pathname) === title(file.pathname));
        let target = done?.pathname;
        let saved = 0;
        if (!target) {
          report("Henter", 0);
          const response = await fetch(`/lyd/fil?navn=${encodeURIComponent(file.pathname)}`);
          if (!response.ok) throw new Error("Kunne ikke hentes");
          const source = await response.blob();
          const result = await prepare(source, file.pathname.slice(4), (p) => report("Komprimerer", p));
          if (!result.decoded) throw new Error("Kunne ikke afkodes");
          await sendIfRoom(result.pathname, result.body, (p) => report("Uploader", p));
          target = result.pathname;
          saved = source.size - result.body.size;
        }
        // Positionen flyttes med til den nye fil. Spiller originalen, stoppes den, før den slettes.
        const position = JSON.parse(readStore())[file.pathname];
        if (file.pathname === current) forget(file.pathname);
        await deleteAudio(file.pathname);
        used.current -= file.size;
        writeProgress(file.pathname, null);
        if (position) writeProgress(target, position);
        return saved;
      },
    }));
    const failed = await runJobs(jobs, "komprimeret");
    if (failed.some((f) => f.reason === FULL)) setError((e) => `${e} Slet en fil for at gøre plads, og prøv igen.`);
  }

  // Valget huskes på enheden.
  function toggleCompress() {
    localStorage.setItem(COMPRESS_KEY, compress ? "nej" : "ja");
    window.dispatchEvent(new Event(STORAGE_KEY));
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
        <p className="muted">
          Brugt {fileSize(files.reduce((sum, f) => sum + f.size, 0))} af {fileSize(STORAGE_LIMIT)}
        </p>
        {/* Ligner en knap. Det native felt er skjult, men labelen åbner det og kan nås med tastaturet. */}
        <label className="file">
          {busy ? `${busy.phase} …` : "Upload lydfiler"}
          <input
            type="file"
            accept="audio/*"
            multiple
            className="sr-only"
            disabled={!!busy}
            onChange={async (e) => {
              const input = e.currentTarget;
              await uploadFiles(input.files);
              input.value = "";
            }}
          />
        </label>
        <div className="chips">
          <button type="button" aria-pressed={compress} disabled={!!busy} onClick={toggleCompress}>
            Komprimér tale
          </button>
          {uncompressed.length > 0 && !busy && (
            <button type="button" onClick={compressExisting}>
              Komprimér {uncompressed.length} eksisterende
            </button>
          )}
          {files.length > 0 && !busy && !confirmAll && (
            <button type="button" onClick={() => setConfirmAll(true)}>
              Slet alle
            </button>
          )}
        </div>
        {confirmAll && (
          <div className="check-buttons">
            <ActionButton
              className="main danger"
              action={async () => {
                await deleteAllAudio();
                if (current) forget(current);
                setConfirmAll(false);
              }}
            >
              Slet alle {files.length} filer
            </ActionButton>
            <button type="button" className="secondary" autoFocus onClick={() => setConfirmAll(false)}>
              Annuller
            </button>
          </div>
        )}
        {/* Altid i DOM'en, så skærmlæsere annoncerer, når arbejdet starter. Procenten læses fra progressbar'en. */}
        <p className="muted" role="status">
          {busy ? (
            <>
              {busy.phase} {busy.count > 1 && `${busy.index} af ${busy.count}: `}
              {busy.name} … <span aria-hidden="true">{busy.phase !== "Henter" && `${busy.percent} %`}</span>
              <br />
              Hold appen åben, til den er færdig.
            </>
          ) : (
            notice
          )}
        </p>
        {busy && (
          <div className="progress" role="progressbar" aria-label={busy.phase} aria-valuenow={busy.percent}>
            <span style={{ width: `${busy.percent}%` }} />
          </div>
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
