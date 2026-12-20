"use client";

import { useState } from "react";

// Rentefradrag (ca.): 33 % af de første 50.000 kr. pr. låntager, 25 % af resten.
const DEDUCTION_CAP = 50_000;
const DEDUCTION_LOW = 0.33;
const DEDUCTION_HIGH = 0.25;

const number = (value: string) => Number(value.replace(",", ".")) || 0;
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

export function MortgageCalculator() {
  const [price, setPrice] = useState("4500000");
  const [down, setDown] = useState("5");
  const [rate, setRate] = useState("4");
  const [fee, setFee] = useState("0,75");
  const [years, setYears] = useState("30");
  const [bankRate, setBankRate] = useState("6");
  const [bankYears, setBankYears] = useState("20");
  const [borrowers, setBorrowers] = useState("2");

  const total = number(price);
  const downPayment = (total * number(down)) / 100;
  const mortgage = Math.min(total * 0.8, total - downPayment);
  const bankLoan = total - downPayment - mortgage;

  const m = firstYear(mortgage, number(rate), number(years));
  const b = firstYear(bankLoan, number(bankRate), number(bankYears));
  const feeYear = (mortgage * number(fee)) / 100;

  const monthly = m.payment + b.payment + feeYear / 12;
  const deductible = m.interest + b.interest + feeYear;
  const cap = DEDUCTION_CAP * number(borrowers);
  const deduction = Math.min(deductible, cap) * DEDUCTION_LOW + Math.max(deductible - cap, 0) * DEDUCTION_HIGH;

  return (
    <section className="card">
      <form onSubmit={(e) => e.preventDefault()}>
        <label className="full">
          Købspris (kr.)
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Udbetaling (%)
          <input value={down} onChange={(e) => setDown(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Låntagere
          <input value={borrowers} onChange={(e) => setBorrowers(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Realkredit rente (%)
          <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Bidragssats (%)
          <input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" />
        </label>
        <label className="full">
          Realkredit løbetid (år)
          <input value={years} onChange={(e) => setYears(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Banklån rente (%)
          <input value={bankRate} onChange={(e) => setBankRate(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Banklån løbetid (år)
          <input value={bankYears} onChange={(e) => setBankYears(e.target.value)} inputMode="numeric" />
        </label>
      </form>

      <p className="result">{da(monthly)} kr./md.</p>
      <p className="muted">
        Ca. {da(monthly - deduction / 12)} kr./md. efter rentefradrag · realkredit {da(mortgage)} kr. · banklån{" "}
        {da(bankLoan)} kr. · udbetaling {da(downPayment)} kr.
      </p>
      <p className="muted">
        Fast rente med afdrag. Kurstab, gebyrer, ejendomsskat og forsikring er ikke med. Tjek renten i et konkret
        lånetilbud.
      </p>
    </section>
  );
}
