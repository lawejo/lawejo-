import Link from "next/link";
import { PaceCalculator } from "./PaceCalculator";

export default function PacePage() {
  return (
    <>
      <Link href="/vaerktoejer" className="back muted">
        ← Værktøjer
      </Link>
      <h1>Pace og tid</h1>
      <p className="muted">Distance og tid → pace, eller pace → sluttid.</p>
      <PaceCalculator />
    </>
  );
}
