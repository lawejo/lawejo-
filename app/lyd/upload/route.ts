import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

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
        return { allowedContentTypes: ["audio/*"], maximumSizeInBytes: 1024 * 1024 * 1024 };
      },
    });
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
