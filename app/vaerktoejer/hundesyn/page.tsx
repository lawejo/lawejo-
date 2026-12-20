import Link from "next/link";
import { DogVision } from "./DogVision";

export default function DogVisionPage() {
  return (
    <>
      <Link href="/vaerktoejer" className="back muted">
        ← Værktøjer
      </Link>
      <h1>Hundesyn</h1>
      <p className="muted">Se kameraet eller et foto med en hunds farver. Træk i delelinjen for at sammenligne.</p>
      <DogVision />
    </>
  );
}
