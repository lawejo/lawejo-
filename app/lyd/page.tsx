import { Suspense } from "react";
import { connection } from "next/server";
import { list } from "@vercel/blob";
import { AudioPlayer } from "./AudioPlayer";

export default function LydPage() {
  return (
    <>
      <h1>Lyd</h1>
      <Suspense fallback={<p className="muted">Henter lydfiler…</p>}>
        <Library />
      </Suspense>
    </>
  );
}

async function Library() {
  await connection();
  // Ét kald giver op til 1.000 filer, hvilket er rigeligt her.
  const { blobs } = await list({ prefix: "lyd/" });
  const files = blobs.map(({ pathname, size, uploadedAt }) => ({ pathname, size, uploadedAt: uploadedAt.getTime() }));
  return <AudioPlayer files={files} />;
}
