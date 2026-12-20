import { useTranslation } from "react-i18next";
import { CYCLE_CLOCK_ICON } from "../art/assets.ts";
import { useCountdown } from "./useCountdown.ts";

/** Time left in the cycle as h:mm:ss, ticking each second, with fixed-width digit cells so the pixel font doesn't jitter. */
export function CycleCountdown({ nextCycleAt }: { nextCycleAt: number }) {
  const { t } = useTranslation();
  const time = useCountdown(nextCycleAt);
  return (
    <span className="cycle-clock" role="img" aria-label={t(($) => $.stat.nextCycle, { time })}>
      <img src={CYCLE_CLOCK_ICON} alt="" />
      <span className="cycle-countdown" aria-hidden="true">
        <ClockDigits time={time} />
      </span>
    </span>
  );
}

/** An h:mm:ss reading in fixed-width digit cells (the top bar's clocks), hidden from screen readers: the caller names it. */
export function ClockDigits({ time }: { time: string }) {
  return (
    <>
      {Array.from(time, (ch, i) =>
        ch === ":" ? (
          <span key={i} aria-hidden="true">
            :
          </span>
        ) : (
          <span key={i} className="clock-digit" aria-hidden="true">
            {ch}
          </span>
        ),
      )}
    </>
  );
}
