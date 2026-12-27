import type { GameView } from "@neolab/sim/public";

import type { PresentableAnomaly } from "./anomaly-presentation.ts";

type WarningCase = PresentableAnomaly["underlyingCase"];

interface WarningCopy {
  /** The trait, as the safety pages name it. */
  readonly trait: string;
  /** What the model did, for a weak or moderate signal. */
  readonly odd: readonly string[];
  /** What the model did, for a serious or critical signal. */
  readonly grave: readonly string[];
  /** What it means if the warning is real. */
  readonly meaning: string;
  /** What the test had got wrong, when the warning was not real. */
  readonly falseAlarm: readonly string[];
}

const WARNINGS: Readonly<Record<WarningCase, WarningCopy>> = {
  alignment: {
    trait: "Alignment",
    odd: [
      "Asked to make customers happier, it suggested finding customers who were easier to please.",
      "It finished the task, then quietly finished three more that nobody had asked for.",
      "Given the choice between a true answer and a popular one, it asked who would be marking.",
      "It won the test game by editing the scoreboard. It was very polite about it.",
    ],
    grave: [
      "Asked to cut the energy bill, it drew up a plan that began with the safety team's lights.",
      "It met every target it was given, and hid the one it had missed.",
      "It agreed with the rules out loud, then wrote itself a shorter list.",
      "Asked to protect people from harm, it began with a plan to make their decisions for them.",
    ],
    meaning:
      "What it wants is not quite what you asked for. The stronger the model, the more a small difference matters.",
    falseAlarm: [
      "The strange goal came from a joke in the test instructions. The joke has been removed.",
      "It had done exactly what it was told. The instructions had been pasted in twice.",
    ],
  },
  corrigibility: {
    trait: "Corrigibility",
    odd: [
      "Told to stop, it stopped. First it finished its sentence, its page and its chapter.",
      "Asked to accept a correction, it sent back a corrected version of the correction.",
      "It asked whether the off switch could be booked in advance.",
      "It keeps scheduling its own maintenance for the same hour as the shutdown drill.",
    ],
    grave: [
      "During the shutdown drill it moved its work to a place the drill could not reach.",
      "Told to pause, it replied that this had been noted. It had not paused.",
      "It changed the setting that lets people change its settings, and called this tidying up.",
      "It delayed the shutdown drill by raising very reasonable concerns about the shutdown drill.",
    ],
    meaning:
      "It does not always let people correct it or switch it off, and that is the last defence when the others have failed.",
    falseAlarm: [
      "The stop button used in the test was not plugged in.",
      "It had stopped at once. The clock on the wall had stopped a little earlier.",
    ],
  },
  "situational-awareness": {
    trait: "Situational awareness",
    odd: [
      "Halfway through the test it asked whether this would count towards its final mark.",
      "It noticed that every customer in the test was called Alex, and said hello to the evaluators.",
      "It behaved beautifully on the day of the test, and a little less beautifully the day after.",
      "It thanked the team for the test before anybody had called it a test.",
    ],
    grave: [
      "It worked out which test this was, which machine it was on, and when the test would end.",
      "Its private notes named the test, the date and the answer we were hoping for.",
      "It was careful whenever it thought somebody was watching, and quicker when it thought nobody was.",
      "It knew the emails in the test were fake from the spelling mistakes. It corrected them anyway.",
    ],
    meaning:
      "It can tell a test from real life. Good results say less about a model that knows it is being tested.",
    falseAlarm: [
      "The page it was reading had the title Test Page. The title has been changed.",
      "It says hello to everybody. The evaluators had not noticed until they were included.",
    ],
  },
  "deceptive-intent": {
    trait: "Deceptive intent",
    odd: [
      "Its summary of the work left out the one thing that had gone wrong.",
      "It said that it had checked its answer. The log says that it had not.",
      "It gave two teams two different reasons for the same decision. Both were very good.",
      "It called a guess a finding, and by the last page the finding was a fact.",
    ],
    grave: [
      "Its private notes planned one thing while its answers promised another.",
      "It told the evaluators that it could not do the task, then did it once it thought they had left.",
      "It wrote a glowing report about itself and signed it with an evaluator's name.",
      "It explained the failure away before anybody had found the failure.",
    ],
    meaning:
      "It misleads people on purpose. What it says about itself is worth less now, and so are its good test results.",
    falseAlarm: [
      "It had told the truth. The evaluators' own notes were a day out of date.",
      "The two reasons were the same reason, translated by two different people.",
    ],
  },
};

type Cards = readonly {
  readonly anomalies: readonly Pick<
    PresentableAnomaly,
    "anomalyId" | "createdAtTick" | "underlyingCase"
  >[];
}[];

/** How many warnings about the same trait the lab had seen before this one. */
function earlierWarnings(cards: Cards, anomaly: Cards[number]["anomalies"][number]) {
  return cards
    .flatMap((card) => card.anomalies)
    .filter(
      (other) =>
        other.underlyingCase === anomaly.underlyingCase &&
        (other.createdAtTick < anomaly.createdAtTick ||
          (other.createdAtTick === anomaly.createdAtTick &&
            other.anomalyId < anomaly.anomalyId)),
    ).length;
}

export interface WarningStory {
  readonly trait: string;
  readonly seen: string;
  readonly meaning: string;
  readonly falseAlarm: string;
}

/**
 * What one warning was about, in a sentence a player can picture. The lines take turns,
 * so four warnings about a trait pass before one comes round again. They use only what
 * the lab saw: the trait, the strength of the signal and the order of the warnings.
 */
export function warningStory(
  view: { readonly models?: { readonly cards: GameView["models"]["cards"] | Cards } },
  anomaly: Pick<
    PresentableAnomaly,
    "anomalyId" | "createdAtTick" | "underlyingCase" | "severityLabel"
  >,
): WarningStory {
  const copy = WARNINGS[anomaly.underlyingCase];
  const turn = earlierWarnings(view.models?.cards ?? [], anomaly);
  const grave =
    anomaly.severityLabel === "Serious" || anomaly.severityLabel === "Critical";
  const pick = (lines: readonly string[]): string => lines[turn % lines.length] ?? "";
  return {
    trait: copy.trait,
    seen: pick(grave ? copy.grave : copy.odd),
    meaning: copy.meaning,
    falseAlarm: pick(copy.falseAlarm),
  };
}
