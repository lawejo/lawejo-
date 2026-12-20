import Link from "next/link";
import { ChargingCalculator } from "./ChargingCalculator";

export default function ChargingPage() {
  return (
    <>
      <Link href="/vaerktoejer" className="back muted">
        ← Værktøjer
      </Link>
      <h1>Opladning af elbil</h1>
      <p className="muted">Udgangspunkt: Tesla Model 3 SR+ (2021), ca. 55 kWh brugbart batteri.</p>
      <ChargingCalculator />
    </>
  );
}
