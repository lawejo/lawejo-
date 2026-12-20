import { get, issueSignedToken, presignUrl } from "@vercel/blob";

// Lydfilerne er private i Vercel Blob. Efter login (proxy.ts) sendes browseren videre til en signeret
// URL, der gælder et døgn. Så henter <audio> direkte fra Blob, som selv svarer på Range-forespørgsler
// (Safari kræver det for at kende længden og kunne spole). At streame gennem en route handler virker
// ikke: Next fjerner Content-Length, og så kan browseren ikke spole ud over det hentede.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const pathname = searchParams.get("navn") ?? "";
  if (!/^lyd\/[^/]+$/.test(pathname)) return new Response(null, { status: 404 });

  // ?hent=1 bruges, når en fil komprimeres i browseren: fetch() kan ikke læse svaret efter en redirect til Blob
  // uden CORS-headere, og dem lover Blob ikke for private filer. Så sendes filen gennem serveren i stedet.
  if (searchParams.has("hent")) {
    const result = await get(pathname, { access: "private" });
    if (result?.statusCode !== 200) return new Response(null, { status: 404 });
    return new Response(result.stream, { headers: { "Content-Type": result.blob.contentType, "Cache-Control": "no-store" } });
  }

  // Tokenet må kun læse og gælder hele butikken ("*"), for SDK'et afkoder æøå og – forkert i et
  // token med ét filnavn. Den signerede URL gælder stadig kun den ene fil.
  const validUntil = Date.now() + 24 * 60 * 60 * 1000;
  const token = await issueSignedToken({ pathname: "*", operations: ["get"], validUntil });
  const { presignedUrl } = await presignUrl(token, { operation: "get", pathname, access: "private" });
  return new Response(null, { status: 302, headers: { Location: presignedUrl, "Cache-Control": "no-store" } });
}
