// @breezystack/lamejs: vedligeholdt ESM-fork af lamejs (ren JS, ingen afhængigheder, LGPL-3.0, ca. 56 kB gzip, men
// indlæses kun, når der komprimeres). Browsere kan afkode lyd, men ikke lave MP3, og MP3 afspilles overalt,
// også på iPhones låseskærm.
import { Mp3Encoder } from "@breezystack/lamejs";

// Tale lyder fint i mono, 22 050 Hz og 48 kbit/s. En lydbog i 128 kbit/s stereo fylder ca. en tredjedel.
const RATE = 22050;
const KBPS = 48;
const BLOCK = 1152 * 64; // ca. 3 sekunder lyd pr. bid til koderen
// MP3 afkodes i bidder på ca. 4 MB (4 min ved 128 kbit/s). Afkodet på én gang bruger 35 minutter over 2 GB.
const SLICE = 4 * 1024 * 1024;

// Giver browseren et øjeblik til at vise fremskridtet. MessageChannel bremses ikke i en skjult fane, som setTimeout gør.
const yieldToBrowser = () =>
  new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = resolve;
    channel.port2.postMessage(null);
  });

// Første MP3-frame (lag III med gyldig bitrate og samplerate) fra pos, så en bid starter på en frame-grænse.
async function nextFrame(file: Blob, pos: number) {
  const bytes = new Uint8Array(await file.slice(pos, pos + 16384).arrayBuffer());
  for (let i = 0; i + 2 < bytes.length; i++) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    if (a === 0xff && (b & 0xe6) === 0xe2 && c >> 4 !== 0 && c >> 4 !== 15 && (c & 0x0c) !== 0x0c) return pos + i;
  }
  return pos;
}

// Giver null, hvis filen ikke kan afkodes (ukendt format eller for lidt hukommelse, fx en stor m4a på iPhone).
export async function compressSpeech(file: Blob, onProgress: (percent: number) => void): Promise<Blob | null> {
  const encoder = new Mp3Encoder(1, RATE, KBPS);
  const pcm = new Int16Array(BLOCK);
  const parts: BlobPart[] = [];
  // Andre formater end MP3 kan ikke deles og afkodes i ét stykke.
  const slice = file.type === "audio/mpeg" ? SLICE : file.size;

  for (let pos = 0; pos < file.size; ) {
    // Den sidste bid tager resten med, så den ikke kun består af et par bytes uden lyd.
    const end = pos + slice * 1.25 >= file.size ? file.size : await nextFrame(file, pos + slice);
    let audio: AudioBuffer;
    try {
      // Afkodes direkte i den lave samplerate, så der skal holdes mindre i hukommelsen.
      audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.slice(pos, end).arrayBuffer());
    } catch {
      return null;
    }
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
    for (let start = 0; start < audio.length; start += BLOCK) {
      const length = Math.min(BLOCK, audio.length - start);
      // Mono: gennemsnit af kanalerne, som 16-bit heltal.
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (const channel of channels) sum += channel[start + i];
        pcm[i] = Math.max(-1, Math.min(1, sum / channels.length)) * 0x7fff;
      }
      parts.push(encoder.encodeBuffer(pcm.subarray(0, length)) as Uint8Array<ArrayBuffer>);
      onProgress(Math.round(((pos + ((end - pos) * (start + length)) / audio.length) / file.size) * 100));
      await yieldToBrowser();
    }
    pos = end;
  }
  parts.push(encoder.flush() as Uint8Array<ArrayBuffer>);
  return new Blob(parts, { type: "audio/mpeg" });
}
