"use client";

import { useLayoutEffect } from "react";

// Skifter mellem Nat (standard) og Violet. Valget huskes i et år i cookien "theme".
// Inline-scriptet i layoutet sætter temaet før første visning; knappens tekst kommer fra CSS.
export function ThemeToggle() {
  // Sætter browserbjælkens farve og genskaber temaet, hvis React har nulstillet <html> (dev).
  useLayoutEffect(() => apply(document.cookie.includes("theme=violet")), []);

  function toggle() {
    const violet = document.documentElement.dataset.theme !== "violet";
    document.cookie = violet ? "theme=violet; path=/; max-age=31536000; SameSite=Lax" : "theme=; path=/; max-age=0";
    apply(violet);
  }

  return (
    <button type="button" className="link theme-toggle" onClick={toggle}>
      Tema
    </button>
  );
}

function apply(violet: boolean) {
  if (violet) document.documentElement.dataset.theme = "violet";
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", violet ? "#6d28d9" : "#0b1129");
}
