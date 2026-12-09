import { beforeEach, describe, expect, it, vi } from "vitest";

const close = vi.fn(async () => {});
vi.mock("./ftp", () => ({ openBomFtp: vi.fn(async () => ({ list: vi.fn(), retrieve: vi.fn(), close })) }));
const runIngest = vi.fn();
vi.mock("./ingest", () => ({ runIngest: (deps: unknown) => runIngest(deps) }));
const runForecast = vi.fn();
vi.mock("./forecast/job", () => ({ runForecast: (deps: unknown) => runForecast(deps) }));
import worker, { shouldRunForecast } from "./index";

const report = (n: number) => ({ added: { IDR503: n }, errors: [] });

async function scheduled(scheduledTime = Date.UTC(2026, 9, 27, 3, 4)) {
  const waits: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) };
  await worker.scheduled!({ cron: "* * * * *", scheduledTime } as ScheduledController, { BUCKET: {} } as never, ctx as never);
  await Promise.all(waits);
}

describe("scheduled", () => {
  beforeEach(() => {
    runIngest.mockReset();
    runForecast.mockReset();
    runForecast.mockResolvedValue("forecast idle");
    close.mockClear();
  });

  it("runs both radars in one call, each on its own FTP connection", async () => {
    runIngest.mockResolvedValue(report(2));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled();
    expect(runIngest.mock.calls.map((c) => c[0].radar).sort()).toEqual(["marburg", "stapylton"]);
    expect(runForecast).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toBe("marburg +2 | stapylton +2");
    log.mockRestore();
  });

  it("one radar failing does not stop the other", async () => {
    runIngest.mockImplementation(async (d: { radar: string }) => {
      if (d.radar === "marburg") throw new Error("boom");
      return report(1);
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled();
    expect(runIngest).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]![0]).toBe("marburg ingest failed: boom | stapylton +1");
    log.mockRestore();
  });

  it("at minute %10 === 5 runs the forecast after both radars, on a third connection", async () => {
    const order: string[] = [];
    runIngest.mockImplementation(async (d: { radar: string }) => {
      await new Promise((r) => setTimeout(r, d.radar === "marburg" ? 5 : 1));
      order.push(d.radar);
      return report(2);
    });
    runForecast.mockImplementation(async () => {
      order.push("forecast");
      return "forecast idle";
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled(Date.UTC(2026, 9, 27, 3, 5));
    expect(order).toEqual(["stapylton", "marburg", "forecast"]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toBe("marburg +2 | stapylton +2 | forecast idle");
    expect(close).toHaveBeenCalledTimes(3);
    log.mockRestore();
  });

  it("a forecast that throws is logged and still closes its connection", async () => {
    runIngest.mockResolvedValue(report(0));
    runForecast.mockRejectedValue(new Error("ftp gone"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled(Date.UTC(2026, 9, 27, 3, 15));
    expect(log.mock.calls[0]![0]).toBe("marburg +0 | stapylton +0 | forecast failed: ftp gone");
    expect(close).toHaveBeenCalledTimes(3);
    log.mockRestore();
  });
});

describe("shouldRunForecast", () => {
  it("is true at minutes 5, 15, 25, … only", () => {
    expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 5))).toBe(true);
    expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 15))).toBe(true);
    expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 0))).toBe(false);
    expect(shouldRunForecast(Date.UTC(2026, 9, 27, 3, 4))).toBe(false);
  });
});
