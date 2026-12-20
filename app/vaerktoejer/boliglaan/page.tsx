import { MortgageCalculator } from "./MortgageCalculator";

export default function MortgagePage() {
  return (
    <>
      <h1>Boliglån</h1>
      <p className="muted">Realkredit (højst 80 %) + banklån for resten. Overslag for første år.</p>
      <MortgageCalculator />
    </>
  );
}
