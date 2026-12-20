import { signedUrl } from "../r2";

// Lydfilerne er private i R2. Efter login (proxy.ts) sendes browseren videre til en signeret URL, der gælder
// et døgn. Så henter <audio> direkte fra R2, som selv svarer på Range-forespørgsler (Safari kræver det for at
// kende længden og kunne spole). At streame gennem en route handler virker ikke: Next fjerner Content-Length,
// og så kan browseren ikke spole ud over det hentede. Bucketens CORS-regel tillader også fetch() fra siden,
// som bruges, når en fil komprimeres i browseren.
export async function GET(request: Request) {
  const pathname = new URL(request.url).searchParams.get("navn") ?? "";
  if (!/^lyd\/[^/]+$/.test(pathname)) return new Response(null, { status: 404 });
  const location = await signedUrl(pathname, 24 * 60 * 60);
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
