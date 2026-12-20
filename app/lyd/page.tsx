import { Suspense } from "react";
import { connection } from "next/server";
import { AudioPlayer } from "./AudioPlayer";
import { listFiles } from "./r2";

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
  return <AudioPlayer files={await listFiles("lyd/")} />;
}
