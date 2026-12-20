import { STORAGE_LIMIT } from "../limit";
import { listFiles, signedUrl } from "../r2";

const MAX_FILE = 1024 * 1024 * 1024; // 1 GB. Én upload kan være op til 5 GB i R2, men så store lydfiler er ikke forventet.

// Giver browseren en signeret URL, der gælder 15 minutter, så den kan uploade direkte til R2.
// Lydbøger er langt større, end en serverfunktion kan modtage, så filen går ikke gennem serveren.
// Ruten er beskyttet af login i proxy.ts.
export async function POST(request: Request) {
  const { pathname, size, contentType } = (await request.json()) as { pathname: string; size: number; contentType: string };
  if (!/^lyd\/[^/]+$/.test(pathname)) return Response.json({ error: "Filer skal ligge i lyd/" }, { status: 400 });
  if (!/^audio\//.test(contentType)) return Response.json({ error: "Kun lydfiler" }, { status: 400 });
  if (!(size > 0 && size <= MAX_FILE)) return Response.json({ error: "Filen er for stor (højst 1 GB)" }, { status: 400 });
  try {
    // Filen må højst fylde den plads, der er tilbage under grænsen.
    const used = (await listFiles("lyd/")).reduce((sum, f) => sum + f.size, 0);
    if (used + size > STORAGE_LIMIT) return Response.json({ error: "Ikke plads på lageret" }, { status: 507 });
    return Response.json({ url: await signedUrl(pathname, 15 * 60, { contentType, size }) });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Lageret svarer ikke" }, { status: 502 });
  }
}
