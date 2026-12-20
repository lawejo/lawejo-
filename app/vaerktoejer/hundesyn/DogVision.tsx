"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

// Hunde har kun to slags tappe (ca. 430 og 555 nm), så de ser omtrent som et menneske med deuteranopi.
// Matrixen er Machado m.fl. (2009), deuteranopi med styrke 1,0, og gælder for lineært lys.
const DOG = [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881];

// Opslagstabeller for sRGB ↔ lineært lys, så omregningen pr. pixel kun er opslag og gange.
const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const toSrgb = Uint8ClampedArray.from({ length: 4096 }, (_, i) => {
  const c = i / 4095;
  return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
});
const srgb = (v: number) => toSrgb[Math.min(4095, Math.max(0, Math.round(v * 4095)))];

// Canvas 2D med getImageData frem for et SVG-filter: iOS Safari filtrerer ikke <video> pålideligt med
// filter: url(#…), og WebGL kræver mere kode. Billedet regnes ud i højst 800 px, så det kører glat på en telefon.
const MAX_SIDE = 800;

function drawDogView(source: HTMLVideoElement | HTMLImageElement, canvas: HTMLCanvasElement) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  // Kun ved ny størrelse: at sætte width nulstiller canvasset.
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !canvas.width) return;

  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = toLinear[d[i]];
    const g = toLinear[d[i + 1]];
    const b = toLinear[d[i + 2]];
    d[i] = srgb(DOG[0] * r + DOG[1] * g + DOG[2] * b);
    d[i + 1] = srgb(DOG[3] * r + DOG[4] * g + DOG[5] * b);
    d[i + 2] = srgb(DOG[6] * r + DOG[7] * g + DOG[8] * b);
  }
  ctx.putImageData(image, 0, 0);
}

export function DogVision() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [blur, setBlur] = useState(true);
  const [split, setSplit] = useState(50);
  // mounted sættes i effekten (ikke i useRef), så den også er sand efter StrictModes dobbeltkørsel i dev.
  const mounted = useRef(false);
  // Sand, når kameraet blev slukket, fordi siden blev skjult. Så tændes det igen, når man kommer tilbage.
  const resume = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const resumeWhenVisible = () => {
      if (document.hidden || !resume.current) return;
      resume.current = false;
      startCamera();
    };
    document.addEventListener("visibilitychange", resumeWhenVisible);
    return () => {
      mounted.current = false;
      document.removeEventListener("visibilitychange", resumeWhenVisible);
    };
  }, []);

  // Kameraet tegnes som hundesyn ved hver ny kameraframe og slukkes, når siden forlades eller skjules.
  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;
    video.srcObject = stream;
    video.play().catch(() => {}); // sikkerhedsnet, hvis iOS ikke starter autoplay
    let frame = video.requestVideoFrameCallback(function draw() {
      if (canvasRef.current) drawDogView(video, canvasRef.current);
      frame = video.requestVideoFrameCallback(draw);
    });
    // iOS kan selv lukke kameraet (fx ved et opkald). Så skal knappen ikke blive stående på "Stop kamera".
    stream.getVideoTracks()[0].onended = () => setStream(null);
    const stopWhenHidden = () => {
      if (!document.hidden) return;
      resume.current = true;
      setStream(null);
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      video.cancelVideoFrameCallback(frame);
      document.removeEventListener("visibilitychange", stopWhenHidden);
      stream.getTracks().forEach((track) => track.stop());
    };
  }, [stream]);

  // Frigiv det gamle foto, når et nyt vælges.
  useEffect(() => {
    return () => {
      if (photo) URL.revokeObjectURL(photo);
    };
  }, [photo]);

  // iOS kræver, at kameraet startes af et tryk.
  async function startCamera() {
    setError("");
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      // Siden blev forladt eller skjult, mens der blev spurgt om adgang: sluk igen, så kameraet ikke kører videre.
      if (!mounted.current || document.hidden) {
        camera.getTracks().forEach((track) => track.stop());
        resume.current = mounted.current;
        return;
      }
      setPhoto(null);
      setStream(camera);
    } catch (e) {
      setError(
        e instanceof DOMException && e.name === "NotAllowedError"
          ? "Du har ikke givet adgang til kameraet. Genindlæs siden og tryk Tillad, eller vælg et foto i stedet."
          : "Kameraet kan ikke bruges her. Vælg et foto i stedet.",
      );
    }
  }

  function choosePhoto(file: File | undefined) {
    if (!file) return;
    setError("");
    setStream(null);
    setPhoto(URL.createObjectURL(file));
  }

  // Træk vandret i billedet for at flytte delelinjen (lodret træk scroller siden som normalt).
  function dragSplit(e: PointerEvent<HTMLDivElement>) {
    if (!e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    setSplit(Math.round(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100))));
  }

  return (
    <section className="card">
      {(stream || photo) && (
        <div
          className="dog-view"
          role="img"
          aria-label="Til venstre dit billede, til højre samme billede set med en hunds øjne"
          style={{ "--split": `${split}%` } as CSSProperties}
          onPointerDown={dragSplit}
          onPointerMove={dragSplit}
        >
          {/* Originalen ligger nederst, hundesynet ovenpå og beskåret til højre for delelinjen. */}
          {stream ? (
            <video ref={videoRef} autoPlay playsInline muted />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- lokalt valgt foto, ingen optimering mulig
            <img src={photo!} alt="" onLoad={(e) => canvasRef.current && drawDogView(e.currentTarget, canvasRef.current)} />
          )}
          <canvas ref={canvasRef} className={blur ? "blur" : undefined} />
          <span className="dog-label">Dig</span>
          <span className="dog-label right">Hund</span>
        </div>
      )}

      <form onSubmit={(e) => e.preventDefault()}>
        {(stream || photo) && (
          <>
            <label className="full">
              Delelinje
              <input
                type="range"
                min={0}
                max={100}
                value={split}
                aria-valuetext={`${split} % dig, ${100 - split} % hund`}
                onChange={(e) => setSplit(Number(e.target.value))}
              />
            </label>
            <div className="chips full">
              <button type="button" aria-pressed={blur} onClick={() => setBlur(!blur)}>
                Sløring
              </button>
            </div>
          </>
        )}
        {stream ? (
          <button type="button" className="secondary" onClick={() => setStream(null)}>
            Stop kamera
          </button>
        ) : (
          <button type="button" onClick={startCamera}>
            Start kamera
          </button>
        )}
        {/* Ligner en knap. Det native felt er skjult, men labelen åbner det og kan nås med tastaturet. */}
        <label className="full file">
          Vælg et foto
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              choosePhoto(e.target.files?.[0]);
              e.target.value = ""; // så samme foto kan vælges igen
            }}
          />
        </label>
        {error && (
          <p className="error full" role="alert">
            {error}
          </p>
        )}
      </form>

      <p className="muted">
        Hunde har kun to slags tappe i øjet. De ser blå og gul fint, mens rød og grøn glider over i gulbrun og grå, og
        de ser mindre skarpt end os. Billedet behandles kun på telefonen og bliver ikke sendt nogen steder.
      </p>
    </section>
  );
}
