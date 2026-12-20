import { list } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { STORAGE_LIMIT } from "../limit";

// Udsteder en kortvarig token, så browseren kan uploade direkte til Vercel Blob.
// Lydbøger er langt større end de ca. 4,5 MB, en Vercel-funktion kan modtage, så filen går ikke gennem serveren.
// Ruten er beskyttet af login i proxy.ts.
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^lyd\/[^/]+$/.test(pathname)) throw new Error("Filer skal ligge i lyd/");
        // Filen må højst fylde den plads, der er tilbage under grænsen. Blob afviser selv en større fil.
        const { blobs } = await list({ prefix: "lyd/" });
        const free = STORAGE_LIMIT - blobs.reduce((sum, b) => sum + b.size, 0);
        if (free < 1024 * 1024) throw new Error("Ikke plads på lageret");
        return { allowedContentTypes: ["audio/*"], maximumSizeInBytes: free };
      },
    });
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
