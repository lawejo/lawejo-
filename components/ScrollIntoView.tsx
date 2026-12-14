"use client";

import { useEffect, useRef } from "react";

// Scroller sin forælder i syne, når siden er indlæst – fx den aktuelle uge i løbeplanen.
export function ScrollIntoView() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    ref.current?.parentElement?.scrollIntoView({ block: "start" });
  }, []);

  return <span ref={ref} hidden />;
}
