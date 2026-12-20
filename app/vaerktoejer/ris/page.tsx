import Link from "next/link";
import { RiceCalculator } from "./RiceCalculator";

export default function RicePage() {
  return (
    <>
      <Link href="/vaerktoejer" className="back muted">
        ← Værktøjer
      </Link>
      <h1>Vand til ris</h1>
      <p className="muted">Jasminris i gryde: ca. 1,5 ml vand pr. gram ris.</p>
      <RiceCalculator />
    </>
  );
}
