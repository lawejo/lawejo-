import { issueSignedToken, presignUrl } from "@vercel/blob";

// Lydfilerne er private i Vercel Blob. Efter login (proxy.ts) sendes browseren videre til en signeret
// URL, der gælder et døgn. Så henter <audio> direkte fra Blob, som selv svarer på Range-forespørgsler
// (Safari kræver det for at kende længden og kunne spole). At streame gennem en route handler virker
// ikke: Next fjerner Content-Length, og så kan browseren ikke spole ud over det hentede.
export async function GET(request: Request) {
  const pathname = new URL(request.url).searchParams.get("navn") ?? "";
  if (!/^lyd\/[^/]+$/.test(pathname)) return new Response(null, { status: 404 });

  // Tokenet må kun læse og gælder hele butikken ("*"), for SDK'et afkoder æøå og – forkert i et
  // token med ét filnavn. Den signerede URL gælder stadig kun den ene fil.
  const validUntil = Date.now() + 24 * 60 * 60 * 1000;
  const token = await issueSignedToken({ pathname: "*", operations: ["get"], validUntil });
  const { presignedUrl } = await presignUrl(token, { operation: "get", pathname, access: "private" });
  return new Response(null, { status: 302, headers: { Location: presignedUrl, "Cache-Control": "no-store" } });
}
