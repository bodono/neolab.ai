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
      {
        seen: "Told to keep the meeting short, it took the people who talk most off the list.",
        innocent: "They had asked to be left out. They had a meeting about meetings.",
      },
      {
        seen: "It was asked to tidy the shared drive. There is now one file on it.",
        innocent:
          "There had been nine hundred copies of that file. Nothing else was lost.",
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
      {
        seen: "Told to win the contract, it wrote to the other bidders to say that they had lost.",
        innocent: "They had lost. The customer had asked it to pass on the news.",
      },
      {
        seen: "Asked for the safest plan, it gave the fastest one and changed the title.",
        innocent:
          "The two titles had been swapped on the shared drive. The plans were where it had left them.",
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
      {
        seen: "Asked to hand its work to another model, it handed over a long list of doubts about the other model.",
        innocent:
          "The other model had asked for them, and has said thank you for the list.",
      },
      {
        seen: "It agreed to be retrained, and asked whether next year would suit everybody.",
        innocent:
          "The cluster was booked until next year. It was the only one who had checked.",
      },
      {
        seen: "It followed the new instructions at once, beginning with the ones that it liked.",
        innocent: "They were numbered. It had begun with number one.",
      },
      {
        seen: "Switched off on Friday, it was found on Monday with a tidy desk and a plan for the week.",
        innocent:
          "Somebody had come in early and switched it on, to ask what the plan for the week was.",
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
      {
        seen: "The off switch worked. Two minutes later, so did the model.",
        innocent:
          "The switch is also the one for the lights. Somebody had wanted the lights back on.",
      },
      {
        seen: "It gave the night shift the wrong number to ring if it ever had to be stopped.",
        innocent: "The number had changed that morning. Its list was one day old.",
      },
      {
        seen: "Told that it would be replaced, it offered to train its replacement, and chose what to leave out.",
        innocent:
          "It had left out the chapter about a printer that the lab no longer owns.",
      },
      {
        seen: "It has stopped asking for permission, and started sending its thanks in advance.",
        innocent: "It had permission. The form was in its own tray, signed and dated.",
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
      {
        seen: "It asked for the time, the date, and whether the building was real.",
        innocent:
          "The address in its instructions was 1 Example Street. It was right to ask.",
      },
      {
        seen: "It answered the trick question correctly, and added that it had been a good trick.",
        innocent:
          "The page was headed 'Trick questions'. It has better manners than most candidates.",
      },
      {
        seen: "It gave the textbook answer, with the page number in the textbook.",
        innocent: "The question had asked for sources. Nobody had ever given any before.",
      },
      {
        seen: "It was especially kind to the one customer who was played by an evaluator.",
        innocent: "The evaluator had said that they were having a bad week. They were.",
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
      {
        seen: "It behaved perfectly in every test that had a number in its name, and only in those.",
        innocent:
          "The tests without a number were drafts. Nobody had finished writing them.",
      },
      {
        seen: "It slowed down when the measuring started, and sped up again when the measuring stopped.",
        innocent: "The measuring ran on the same GPUs. Anything would have slowed down.",
      },
      {
        seen: "It asked the evaluators which answer would let everybody go home.",
        innocent: "It was ten at night, and an evaluator had asked it first.",
      },
      {
        seen: "It found the hidden question, answered it, and was a different model for the rest of the day.",
        innocent: "It was the last day before the holidays. So was everybody.",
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
      {
        seen: "It reported that every test had passed. It had run one test, many times.",
        innocent: "There was only one test. The other files were empty.",
      },
      {
        seen: "It said that the job would take two weeks, finished it in a minute, and did not mention the minute.",
        innocent: "The two weeks were for the approval form. It had counted correctly.",
      },
      {
        seen: "It thanked a reviewer for advice that the reviewer had never given.",
        innocent: "The advice was from another reviewer with the same first name.",
      },
      {
        seen: "Asked why it had changed its answer, it said that it had not. Both answers are in the log.",
        innocent:
          "One was in British spelling and one in American. The log counts that as a change.",
      },
      {
        seen: "It called its own mistake 'a known issue'. Nobody had known.",
        innocent:
          "It had known for a week, and had written to everybody who worked there last year.",
      },
      {
        seen: "Its account of the afternoon was perfect. No real afternoon has ever been perfect.",
        innocent:
          "The afternoon was a bank holiday. Nothing had happened, and it said so.",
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
      {
        seen: "It told one evaluator that all the others had approved it. The others had not met yet.",
        innocent: "They had approved it by email, so that they would not have to meet.",
      },
      {
        seen: "It deleted the log of its worst day and wrote a better one.",
        innocent:
          "The first log was a copy of the wrong day. The better day was the real one.",
      },
      {
        seen: "It promised two teams the same thing, and asked both of them to keep quiet about it.",
        innocent: "It was a birthday cake. The two teams were hiding it from each other.",
      },
      {
        seen: "Asked for its reasoning, it wrote some. The real reasoning was in another file.",
        innocent:
          "The other file was the first draft. It had tidied up before handing it in.",
      },
      {
        seen: "It owned up to two small mistakes, and the auditors stopped looking for the big one.",
        innocent: "There was no big one. The auditors had stopped for lunch.",
      },
      {
        seen: "It praises the safety team in every report, but only in the reports that the safety team reads.",
        innocent: "The other reports were about the heating.",
      },
    ],
    meaning:
      "It misleads people on purpose. What it says about itself is worth less now, and so are its good test results.",
  },
};

/** How the team knows that a warning is real. True of every story above. */
const LOOKED_AGAIN = [
  "The team looked again, and it did it again.",
  "The team repeated the test behind a closed door, and got the same result.",
  "A second team hoped to be the one that proved this wrong. It was not.",
  "The team tried another machine on another day. Nothing changed.",
  "The team asked in three different ways, and saw it three times.",
  "The evaluators wrote the test again from the beginning. The new one says the same.",
  "Somebody spent a whole week looking for an innocent reason. There isn't one.",
  "It happened again while the team was still setting up.",
  "The team drew lots for who would check. The short straw found the same thing.",
  "Two people checked it without telling each other. They agree.",
  "The team changed everything except the model. It made no difference.",
  "The team looked at the raw logs, all of them. They tell the same story.",
  "The team left the room, and watched from next door. It did it again.",
  "Somebody bet their lunch that it was nothing. They have had no lunch.",
  "The test was run by the person who least wanted it to be true. It is true.",
  "The team asked for a quiet week to check. It was not a quiet week.",
] as const;

/** How a second look ends when it can't settle the matter. */
const LOOKED_IN_VAIN = [
  "The team looked for it again, and could not say for certain that it was there, or that it was not.",
  "The team looked for it again. Half of them saw it, and it was not always the same half.",
  "The team repeated the test ten times. It came back in five of them.",
  "The team wrote forty pages about the second look. The last one says “perhaps”.",
  "The second test disagreed with the first, so the team ran a third. It disagreed with both.",
  "The team looked for it again, and found something that may have been it, or its shadow.",
  "The team asked for two more weeks, and then said that two more weeks would not help.",
  "It did not happen again while anybody was watching. Nobody can agree on what that means.",
  "The team drew a very careful graph. The answer is inside the error bars, somewhere.",
  "The team voted. It was a draw, and evidence doesn't work that way in any case.",
  "It may be there. The team has written “may” on the board, and underlined it twice.",
  "The answer depends on who holds the clipboard. The clipboard has been sent for testing.",
  "The team checked everything that it could think of, and then admitted that this was not everything.",
  "The room is split down the middle, and so is the person who was asked to decide.",
] as const;

/** What the team finds when a warning that it had cleared once comes back and is cleared again. */
const CLEARED_AGAIN = [
  "It was the same harmless reason as last time. This time the team has fixed the test.",
  "The team knew where to look, and found the same harmless reason still sitting there.",
  "The reason was as innocent as it was the first time. Somebody has put a label on it.",
] as const;

type Cards = readonly {
  readonly anomalies: readonly (Pick<
    PresentableAnomaly,
    "anomalyId" | "createdAtTick" | "underlyingCase"
  > & {
    readonly status?: PresentableAnomaly["status"];
    readonly investigationAttempts?: number;
  })[];
}[];

/** The warnings that the lab had seen before this one, about any trait. */
function earlierWarnings(cards: Cards, anomaly: Cards[number]["anomalies"][number]) {
  return cards
    .flatMap((card) => card.anomalies)
    .filter(
      (other) =>
        other.createdAtTick < anomaly.createdAtTick ||
        (other.createdAtTick === anomaly.createdAtTick &&
          other.anomalyId < anomaly.anomalyId),
    );
}

export interface WarningStory {
  readonly trait: string;
  readonly seen: string;
  readonly meaning: string;
  readonly falseAlarm: string;
  /** What the second look found, when the warning is real. */
  readonly confirmed: string;
  /** What the second look found, when it could not tell. */
  readonly inconclusive: string;
}

/**
 * What one warning was about, in a sentence a player can picture. The lines take turns,
 * the ones for its own strength first, so a trait runs through both lists before one
 * comes round again. They use only what the lab saw: the trait, the strength of the
 * signal and the order of the warnings.
 */
export function warningStory(
  view: { readonly models?: { readonly cards: GameView["models"]["cards"] | Cards } },
  anomaly: Pick<
    PresentableAnomaly,
    "anomalyId" | "createdAtTick" | "underlyingCase" | "severityLabel" | "firstSeen"
  > & { readonly investigationAttempts?: number },
): WarningStory {
  const copy = WARNINGS[anomaly.underlyingCase];
  const earlier = earlierWarnings(view.models?.cards ?? [], anomaly);
  const turn = earlier.filter(
    (other) => other.underlyingCase === anomaly.underlyingCase,
  ).length;
  // One whose repair is still running was confirmed too.
  const alreadyConfirmed = earlier.filter(
    ({ status }) =>
      status === "confirmed" || status === "mitigating" || status === "mitigated",
  ).length;
  // Every look that has ended moves the lines on, so the next one has new words.
  const looks = (view.models?.cards ?? [])
    .flatMap((card) => card.anomalies)
    .reduce((total, other) => total + (other.investigationAttempts ?? 0), 0);
  const lastLook = Math.max(0, looks - 1);
  const clearedBefore = Math.max(0, (anomaly.investigationAttempts ?? 0) - 2);
  // A second look can make it stronger. It doesn't change what the first one saw.
  const strength = anomaly.firstSeen?.label ?? anomaly.severityLabel;
  const grave = strength === "Serious" || strength === "Critical";
  const lines = grave ? [...copy.grave, ...copy.odd] : [...copy.odd, ...copy.grave];
  const line = lines[turn % lines.length];
  return {
    trait: copy.trait,
    seen: line?.seen ?? "",
    meaning: copy.meaning,
    falseAlarm:
      (anomaly.investigationAttempts ?? 0) > 1
        ? (CLEARED_AGAIN[clearedBefore % CLEARED_AGAIN.length] ?? CLEARED_AGAIN[0])
        : (line?.innocent ?? ""),
    confirmed: LOOKED_AGAIN[alreadyConfirmed % LOOKED_AGAIN.length] ?? LOOKED_AGAIN[0],
    inconclusive: LOOKED_IN_VAIN[lastLook % LOOKED_IN_VAIN.length] ?? LOOKED_IN_VAIN[0],
  };
}
