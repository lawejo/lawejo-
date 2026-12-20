import { AwsClient } from "aws4fetch";

// Lydfilerne ligger i en privat Cloudflare R2-bucket, der taler S3's API. aws4fetch (MIT, ca. 11 kB, ingen
// afhængigheder) signerer forespørgslerne, så det tunge AWS-SDK ikke er nødvendigt. Kun til brug på serveren.
// R2_ENDPOINT bruges kun til at teste lokalt mod en S3-kompatibel server.
function bucket() {
  const env = process.env;
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID ?? "",
    secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "",
    service: "s3",
    region: "auto",
  });
  const endpoint = env.R2_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const url = (key = "") => `${endpoint}/${env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return { client, url };
}

// S3 svarer i XML. Her skal kun nøgler og størrelser bruges, så det læses med et par regulære udtryk.
const unescape = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp|#\d+);/g, (_, e: string) =>
    e[0] === "#" ? String.fromCharCode(Number(e.slice(1))) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e]!,
  );
const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];

async function check(response: Response, what: string) {
  if (response.ok) return response;
  const message = `R2: ${what} fejlede med ${response.status}: ${await response.text()}`;
  console.error(message);
  throw new Error(message);
}

// Alle filer under prefix. Ét svar giver op til 1.000 filer, så resten hentes med continuation-token.
export async function listFiles(prefix: string) {
  const { client, url } = bucket();
  const files: { pathname: string; size: number }[] = [];
  let token: string | undefined;
  do {
    const query = new URLSearchParams({ "list-type": "2", prefix });
    if (token) query.set("continuation-token", token);
    const xml = await (await check(await client.fetch(`${url()}?${query}`), "Liste")).text();
    for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      files.push({ pathname: unescape(tag(item, "Key") ?? ""), size: Number(tag(item, "Size")) });
    }
    token = tag(xml, "IsTruncated") === "true" ? unescape(tag(xml, "NextContinuationToken") ?? "") : undefined;
  } while (token);
  return files;
}

export async function deleteFile(key: string) {
  const { client, url } = bucket();
  await check(await client.fetch(url(key), { method: "DELETE" }), "Sletning");
}

// En signeret URL, som browseren kan bruge direkte mod R2 i det angivne antal sekunder.
// Ved upload indgår Content-Type og Content-Length i signaturen, så kun den aftalte fil kan sendes.
export async function signedUrl(key: string, seconds: number, put?: { contentType: string; size: number }) {
  const { client, url } = bucket();
  const request = await client.sign(`${url(key)}?X-Amz-Expires=${seconds}`, {
    method: put ? "PUT" : "GET",
    headers: put ? { "Content-Type": put.contentType, "Content-Length": String(put.size) } : {},
    aws: { signQuery: true, allHeaders: true },
  });
  return request.url;
}
