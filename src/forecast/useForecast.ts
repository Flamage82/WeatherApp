import { useEffect, useState } from "react";
import type { ForecastFile } from "../../shared/forecast";
import { fetchForecast } from "../data/api";

/** The Worker rewrites the forecast a few times a day; this is often enough to pick up a new issue. */
const REFRESH_MS = 30 * 60_000;

/**
 * The combined forecast file: fetched on mount, every 30 min while the page is visible, and on becoming
 * visible again if the last fetch was 30 min ago or more. A failed fetch (or a 404) keeps what was there.
 */
export function useForecast(): ForecastFile | null {
  const [file, setFile] = useState<ForecastFile | null>(null);
  useEffect(() => {
    let alive = true;
    let last = 0;
    const load = () => {
      last = Date.now();
      fetchForecast()
        .then((f) => {
          if (alive && f) setFile(f);
        })
        .catch(() => {});
    };
    const visible = () => document.visibilityState === "visible";
    load();
    const id = setInterval(() => {
      if (visible()) load();
    }, REFRESH_MS);
    const onVisibility = () => {
      if (visible() && Date.now() - last >= REFRESH_MS) load();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return file;
}
