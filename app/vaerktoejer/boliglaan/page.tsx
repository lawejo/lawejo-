import Link from "next/link";
import { MortgageCalculator } from "./MortgageCalculator";

export default function MortgagePage() {
  return (
    <>
      <Link href="/vaerktoejer" className="back muted">
        ← Værktøjer
      </Link>
      <h1>Boliglån</h1>
      <p className="muted">Realkredit (højst 80 %) + banklån for resten. Overslag for første år.</p>
      <MortgageCalculator />
    </>
  );
}
