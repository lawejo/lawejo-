"use client";

import { useState } from "react";

// Rentefradrag (ca.): 33 % af de første 50.000 kr. pr. låntager, 25 % af resten.
const DEDUCTION_CAP = 50_000;
const DEDUCTION_LOW = 0.33;
const DEDUCTION_HIGH = 0.25;

const da = (value: number) => Math.round(value).toLocaleString("da-DK");

// Annuitetslån: summerer renter og afdrag for de første 12 måneder.
function firstYear(principal: number, ratePct: number, years: number) {
  const r = ratePct / 100 / 12;
  const n = years * 12;
  if (!principal || !n) return { interest: 0, payment: 0 };
  const payment = r ? (principal * r) / (1 - (1 + r) ** -n) : principal / n;
  let balance = principal;
  let interest = 0;
  for (let m = 0; m < 12; m++) {
    interest += balance * r;
    balance -= payment - balance * r;
  }
  return { interest, payment };
}

// Skyderne: nøgle, tekst, min, max, trin og hvordan værdien vises.
const FIELDS = [
  { key: "price", label: "Købspris", min: 1_000_000, max: 10_000_000, step: 50_000, unit: " kr." },
  { key: "down", label: "Udbetaling", min: 5, max: 50, step: 1, unit: " %" },
  { key: "borrowers", label: "Låntagere", min: 1, max: 2, step: 1, unit: "" },
  { key: "rate", label: "Realkredit rente", min: 0, max: 8, step: 0.1, unit: " %" },
  { key: "fee", label: "Bidragssats", min: 0, max: 1.5, step: 0.05, unit: " %" },
  { key: "years", label: "Realkredit løbetid", min: 10, max: 30, step: 1, unit: " år" },
  { key: "bankRate", label: "Banklån rente", min: 0, max: 12, step: 0.1, unit: " %" },
  { key: "bankYears", label: "Banklån løbetid", min: 5, max: 30, step: 1, unit: " år" },
] as const;

type Key = (typeof FIELDS)[number]["key"];

export function MortgageCalculator() {
  const [v, setV] = useState<Record<Key, number>>({
    price: 4_500_000,
    down: 5,
    borrowers: 2,
    rate: 4,
    fee: 0.75,
    years: 30,
    bankRate: 6,
    bankYears: 20,
  });

  const total = v.price;
  const downPayment = (total * v.down) / 100;
  const mortgage = Math.min(total * 0.8, total - downPayment);
  const bankLoan = total - downPayment - mortgage;

  const m = firstYear(mortgage, v.rate, v.years);
  const b = firstYear(bankLoan, v.bankRate, v.bankYears);
  const feeYear = (mortgage * v.fee) / 100;

  const monthly = m.payment + b.payment + feeYear / 12;
  const deductible = m.interest + b.interest + feeYear;
  const cap = DEDUCTION_CAP * v.borrowers;
  const deduction = Math.min(deductible, cap) * DEDUCTION_LOW + Math.max(deductible - cap, 0) * DEDUCTION_HIGH;

  return (
    <section className="card">
      <form onSubmit={(e) => e.preventDefault()}>
        {/* Fuld bredde på alle skydere, så hvert trin er til at ramme med en finger. */}
        {FIELDS.map(({ key, label, min, max, step, unit }) => (
          <label key={key} className="full">
            <span>
              {label}:{" "}
              <strong>
                {v[key].toLocaleString("da-DK")}
                {unit}
              </strong>
            </span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={v[key]}
              aria-valuetext={`${v[key].toLocaleString("da-DK")}${unit}`}
              onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </form>

      <p className="result" aria-live="polite">
        {da(monthly)} kr./md.
      </p>
      <p>Ca. {da(monthly - deduction / 12)} kr./md. efter rentefradrag</p>
      <p className="muted">
        Realkredit {da(mortgage)} kr. · banklån {da(bankLoan)} kr. · udbetaling {da(downPayment)} kr.
      </p>
      <p className="muted">
        Fast rente med afdrag. Kurstab, gebyrer, ejendomsskat og forsikring er ikke med. Tjek renten i et konkret
        lånetilbud.
      </p>
    </section>
  );
}
