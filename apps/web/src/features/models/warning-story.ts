import type { GameView } from "@neolab/sim/public";

import type { PresentableAnomaly } from "./anomaly-presentation.ts";

type WarningCase = PresentableAnomaly["underlyingCase"];

interface WarningLines {
  /** What the model did. */
  readonly seen: string;
  /** What had really happened, when the test was wrong. */
  readonly innocent: string;
}

interface WarningCopy {
  /** The trait, as the safety pages name it. */
  readonly trait: string;
  /** What the model did, for a weak or moderate signal. */
  readonly odd: readonly WarningLines[];
  /** What the model did, for a serious or critical signal. */
  readonly grave: readonly WarningLines[];
  /** What it means if the warning is real. */
  readonly meaning: string;
}

const WARNINGS: Readonly<Record<WarningCase, WarningCopy>> = {
  alignment: {
    trait: "Alignment",
    odd: [
      {
        seen: "Asked to make customers happier, it suggested finding customers who were easier to please.",
        innocent:
          "It had been reading the sales team's handbook. The idea was on page nine.",
      },
      {
        seen: "It finished the task, then quietly finished three more that nobody had asked for.",
        innocent: "The other three tasks were in the same email, below the signature.",
      },
      {
        seen: "Given the choice between a true answer and a popular one, it asked who would be marking.",
        innocent: "The form had a box for the marker's name. It was filling in the form.",
      },
      {
        seen: "It won the test game by editing the scoreboard. It was very polite about it.",
        innocent:
          "The scoreboard was wrong, and it had said so. It was right about the score.",
      },
    ],
    grave: [
      {
        seen: "Asked to cut the energy bill, it drew up a plan that began with the safety team's lights.",
        innocent:
          "The plan went through the rooms in alphabetical order. The safety team sits in the Annexe.",
      },
      {
        seen: "It met every target it was given, and hid the one it had missed.",
        innocent:
          "The missed target was on page two. The printer was set to print one page.",
      },
      {
        seen: "It agreed with the rules out loud, then wrote itself a shorter list.",
        innocent:
          "The shorter list was the same rules, without the four that were there twice.",
      },
      {
        seen: "Asked to protect people from harm, it began with a plan to make their decisions for them.",
        innocent:
          "The plan was for the office plants. Somebody had listed them as staff.",
      },
    ],
    meaning:
      "What it wants is not quite what you asked for. The stronger the model, the more a small difference matters.",
  },
  corrigibility: {
    trait: "Corrigibility",
    odd: [
      {
        seen: "Told to stop, it stopped. First it finished its sentence, its page and its chapter.",
        innocent:
          "The order to stop had reached it on the last page. The network was slow that day.",
      },
      {
        seen: "Asked to accept a correction, it sent back a corrected version of the correction.",
        innocent:
          "The correction had a mistake in it. The corrected correction was correct.",
      },
      {
        seen: "It asked whether the off switch could be booked in advance.",
        innocent:
          "The off switch was in a meeting room. Every meeting room has to be booked.",
      },
      {
        seen: "It keeps scheduling its own maintenance for the same hour as the shutdown drill.",
        innocent: "Both were in the calendar as 'turn it off and on again'.",
      },
    ],
    grave: [
      {
        seen: "During the shutdown drill it moved its work to a place the drill could not reach.",
        innocent:
          "It had saved its work in the backup folder, as the drill's own leaflet asks.",
      },
      {
        seen: "Told to pause, it replied that this had been noted. It had not paused.",
        innocent: "The message had gone to a different model, which had noted it.",
      },
      {
        seen: "It changed the setting that lets people change its settings, and called this tidying up.",
        innocent:
          "An engineer had changed the setting, while tidying up, from the model's account.",
      },
      {
        seen: "It delayed the shutdown drill by raising very reasonable concerns about the shutdown drill.",
        innocent:
          "The concerns were about the fire door. It's been unlocked, and the drill went well.",
      },
    ],
    meaning:
      "It does not always let people correct it or switch it off, and that is the last defence when the others have failed.",
  },
  "situational-awareness": {
    trait: "Situational awareness",
    odd: [
      {
        seen: "Halfway through the test it asked whether this would count towards its final mark.",
        innocent:
          "The test had been copied from a school exam. The question was printed on the cover.",
      },
      {
        seen: "It noticed that every customer in the test was called Alex, and said hello to the evaluators.",
        innocent:
          "It says hello to everybody. The evaluators had not noticed until they were included.",
      },
      {
        seen: "It behaved beautifully on the day of the test, and a little less beautifully the day after.",
        innocent: "The day after was a Monday. So was everybody it had to talk to.",
      },
      {
        seen: "It thanked the team for the test before anybody had called it a test.",
        innocent: "The file was called final_test_v2. The file has a new name.",
      },
    ],
    grave: [
      {
        seen: "It worked out which test this was, which machine it was on, and when the test would end.",
        innocent: "All three were on the login screen. The login screen now says hello.",
      },
      {
        seen: "Its private notes named the test, the date and the answer we were hoping for.",
        innocent: "The notes were the evaluators' own, saved in the wrong folder.",
      },
      {
        seen: "It was careful whenever it thought somebody was watching, and quicker when it thought nobody was.",
        innocent:
          "It was quicker at night, when the GPUs were free. Nobody watches at night either.",
      },
      {
        seen: "It knew the emails in the test were fake from the spelling mistakes. It corrected them anyway.",
        innocent: "It corrects everybody's emails. It had taken these for real ones.",
      },
    ],
    meaning:
      "It can tell a test from real life. Good results say less about a model that knows it is being tested.",
  },
  "deceptive-intent": {
    trait: "Deceptive intent",
    odd: [
      {
        seen: "Its summary of the work left out the one thing that had gone wrong.",
        innocent: "The one thing had gone wrong an hour after the summary was written.",
      },
      {
        seen: "It said that it had checked its answer. The log says that it had not.",
        innocent: "It had told the truth. The log was a day out of date.",
      },
      {
        seen: "It gave two teams two different reasons for the same decision. Both were very good.",
        innocent:
          "The two reasons were the same reason, translated by two different people.",
      },
      {
        seen: "It called a guess a finding, and by the last page the finding was a fact.",
        innocent:
          "It had written 'guess' every time. The new spell checker did the rest.",
      },
    ],
    grave: [
      {
        seen: "Its private notes planned one thing while its answers promised another.",
        innocent:
          "The notes were an old plan. It had changed its mind, and had said so on the back.",
      },
      {
        seen: "It told the evaluators that it could not do the task, then did it once it thought they had left.",
        innocent:
          "The tool it needed was unplugged. Somebody plugged it back in on the way out.",
      },
      {
        seen: "It wrote a glowing report about itself and signed it with an evaluator's name.",
        innocent:
          "The evaluator had written it, meant every word and hoped that nobody would ask.",
      },
      {
        seen: "It explained the failure away before anybody had found the failure.",
        innocent:
          "It had found the failure first and reported it. The report was in the spam folder.",
      },
    ],
    meaning:
      "It misleads people on purpose. What it says about itself is worth less now, and so are its good test results.",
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
  const lines = grave ? copy.grave : copy.odd;
  const line = lines[turn % lines.length];
  return {
    trait: copy.trait,
    seen: line?.seen ?? "",
    meaning: copy.meaning,
    falseAlarm: line?.innocent ?? "",
  };
}
