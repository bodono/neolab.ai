/**
 * What the lab leaders say about each other, and about you.
 *
 * These are fictionalised versions of real people, so every scene has to be
 * something its speakers would laugh at and repost: affectionate, specific and
 * largely positive. Never a claim presented as fact, and never about anyone's
 * looks, health, family, politics, money or legal affairs.
 *
 * Every speaker is a rival; the player only reads. `{LAB}`, `{AI}` and
 * `{LEADER}` are the player's own, and `{PAPER}` (trigger `player-paper` only)
 * is the paper they have just published.
 */
export type LeaderKey =
  "thomas-hassabi" | "dario-amodeo" | "sam-altmann" | "elon-tusk" | "liang-wenfang";

export type LeaderBanterVenue =
  | "chirper"
  | "podcast"
  | "group-chat"
  | "conference"
  | "panel"
  | "interview"
  | "note"
  | "memo";

export type LeaderBanterTrigger =
  | "any"
  | "early"
  | "late"
  | "player-paper"
  | "player-launch"
  | "player-incident"
  | "player-ahead"
  | "player-behind"
  | "player-raise"
  | "player-hire"
  | "rival-paper";

export interface LeaderBanterDefinition {
  readonly id: string;
  readonly kind: "compliment" | "tease" | "shade";
  readonly venue: LeaderBanterVenue;
  readonly trigger: LeaderBanterTrigger;
  /** Everyone who speaks; all of them must be rivals in this game. */
  readonly speakers: readonly LeaderKey[];
  readonly about: LeaderKey | "player" | "field";
  readonly headline: string;
  readonly lines: readonly {
    readonly by: LeaderKey | "host" | "narrator";
    readonly text: string;
  }[];
  /** One dry stage direction under the scene. */
  readonly note?: string;
}

export const LEADER_BANTER: readonly LeaderBanterDefinition[] = [
  // player-paper
  {
    id: "paper-highest-honour",
    kind: "compliment",
    venue: "podcast",
    trigger: "player-paper",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "The highest honour in research",
    lines: [
      {
        by: "host",
        text: "I read '{PAPER}' last night, and then everything it cites. What did your own team say when it came out?",
      },
      {
        by: "thomas-hassabi",
        text: "We have a phrase that we keep for the very best papers. Somebody reads the abstract, puts it down and says: 'Oh, that's annoying.'",
      },
    ],
  },
  {
    id: "paper-every-number-matched",
    kind: "compliment",
    venue: "note",
    trigger: "player-paper",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "A letter about your numbers",
    lines: [
      {
        by: "liang-wenfang",
        text: "We reproduced '{PAPER}'. Every number matched at the first attempt.",
      },
      {
        by: "liang-wenfang",
        text: "We assumed the mistake was ours and looked for it for a week. There was no mistake. I have never had to write this letter before.",
      },
    ],
    note: "Enclosed: one pencil, borrowed from {LAB} at a conference. It has been sharpened.",
  },
  {
    id: "paper-brief-remarks",
    kind: "compliment",
    venue: "memo",
    trigger: "player-paper",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "Some brief remarks",
    lines: [
      {
        by: "narrator",
        text: "Mario Amodeo has written some brief remarks on '{PAPER}'. Section 1 is called 'What I admired'. So are Sections 2 to 9.",
      },
      {
        by: "dario-amodeo",
        text: "Section 10 raises a small concern about Figure 3. Section 11 withdraws it.",
      },
    ],
  },
  {
    id: "paper-deleted-equations",
    kind: "compliment",
    venue: "chirper",
    trigger: "player-paper",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "Peer review at 3:14am",
    lines: [
      {
        by: "elon-tusk",
        text: "Reading '{PAPER}'. Deleting every equation that doesn't need to be there.",
      },
      { by: "elon-tusk", text: "Update: put them all back. Great paper." },
    ],
  },
  {
    id: "paper-power-station",
    kind: "compliment",
    venue: "chirper",
    trigger: "player-paper",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "A paper with breakfast",
    lines: [
      {
        by: "sam-altmann",
        text: "read '{PAPER}' over breakfast. some papers make you want to sit quietly and think. this one made me want to phone a power station",
      },
    ],
  },
  {
    id: "paper-its-just-good",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-paper",
    speakers: ["thomas-hassabi", "liang-wenfang", "sam-altmann"],
    about: "player",
    headline: "The group chat has gone quiet",
    lines: [
      {
        by: "narrator",
        text: "'{PAPER}' came out two hours ago. Nobody in the group chat has typed a word since.",
      },
      { by: "thomas-hassabi", text: "I take it we're all reading the same thing." },
      {
        by: "liang-wenfang",
        text: "I am reading it a second time, to find where they hid the trick.",
      },
      { by: "sam-altmann", text: "i looked. there isn't one. it's just good" },
    ],
  },
  {
    id: "paper-my-only-criticism",
    kind: "compliment",
    venue: "chirper",
    trigger: "player-paper",
    speakers: ["dario-amodeo", "elon-tusk", "liang-wenfang"],
    about: "player",
    headline: "Three rivals review {LAB}'s new paper",
    lines: [
      {
        by: "dario-amodeo",
        text: "'{PAPER}' is superb. My only criticism is that it ends.",
      },
      {
        by: "elon-tusk",
        text: "Great paper. My only criticism is that it isn't a building.",
      },
      {
        by: "liang-wenfang",
        text: "Excellent. My only criticism is the idle GPU in Figure 3.",
      },
    ],
    note: "The GPU has been spoken to.",
  },
  // player-launch
  {
    id: "launch-chess-notation",
    kind: "tease",
    venue: "group-chat",
    trigger: "player-launch",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "Your launch, annotated",
    lines: [
      {
        by: "thomas-hassabi",
        text: "My notes on the {AI} launch, in chess notation. The model: !! The demo: ! The chart on slide nine: !? The name: ??",
      },
    ],
    note: "In chess, '!!' is a brilliant move. '??' is how you lose a queen.",
  },
  {
    id: "launch-completely-unrelated",
    kind: "shade",
    venue: "chirper",
    trigger: "player-launch",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "Completely unrelated",
    lines: [
      {
        by: "sam-altmann",
        text: "congrats to {LAB} on the launch, really lovely work. completely unrelated, we're also launching something today. it will be ready in about forty minutes",
      },
    ],
    note: "The livestream opens on four people sharing a sofa, slightly out of breath.",
  },
  {
    id: "launch-axis-starts-at-87",
    kind: "tease",
    venue: "podcast",
    trigger: "player-launch",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "A question about the y-axis",
    lines: [
      {
        by: "host",
        text: "The y-axis on {LAB}'s launch chart starts at 87. Last time it started at 91. Is that progress?",
      },
      {
        by: "dario-amodeo",
        text: "I'd like to think so. I'd want to see it plotted from zero.",
      },
    ],
  },
  {
    id: "launch-a-fifth-answer",
    kind: "shade",
    venue: "note",
    trigger: "player-launch",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "Congratulations from DeepSearch AI",
    lines: [
      {
        by: "liang-wenfang",
        text: "Congratulations on the new {AI}. We asked it how it could be made smaller. It gave four very good answers. I enclose a fifth.",
      },
    ],
    note: "The fifth one works.",
  },
  {
    id: "launch-waitlist",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-launch",
    speakers: ["elon-tusk", "thomas-hassabi", "sam-altmann"],
    about: "player",
    headline: "Everyone is on your waitlist",
    lines: [
      { by: "elon-tusk", text: "4,016th on the {AI} waitlist. Been here since 3am." },
      { by: "thomas-hassabi", text: "4,017th. I've brought a book." },
      { by: "sam-altmann", text: "6th. i had dinner with someone" },
    ],
  },
  {
    id: "launch-rhymes-with",
    kind: "shade",
    venue: "chirper",
    trigger: "player-launch",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "Not saying who",
    lines: [
      {
        by: "elon-tusk",
        text: "A certain lab's launch chart has six benchmarks. It wrote four of them itself. Not saying who. Rhymes with {LAB}.",
      },
      {
        by: "elon-tusk",
        text: "Checked our last chart. Five benchmarks. We wrote five.",
      },
    ],
  },
  {
    id: "launch-nobody-has-tried-it",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-launch",
    speakers: ["thomas-hassabi", "sam-altmann", "elon-tusk"],
    about: "player",
    headline: "Nobody has tried the new {AI}",
    lines: [
      { by: "thomas-hassabi", text: "Has anybody tried the new {AI} yet?" },
      { by: "sam-altmann", text: "not yet, crazy week" },
      { by: "elon-tusk", text: "No." },
      {
        by: "narrator",
        text: "{LAB}'s three busiest accounts today are 'd.hassabi.test', 'stan (personal)' and 'NOT ELON'.",
      },
    ],
  },
  // player-ahead
  {
    id: "ahead-offer-a-draw",
    kind: "compliment",
    venue: "podcast",
    trigger: "player-ahead",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "Who has the better position?",
    lines: [
      {
        by: "host",
        text: "Speaking as a chess player, who has the better position today? You or {LAB}?",
      },
      {
        by: "thomas-hassabi",
        text: "{LAB}. If this were a tournament, I'd be offering them a draw.",
      },
      { by: "host", text: "And if you were {LAB}, would you take it?" },
      { by: "thomas-hassabi", text: "Goodness, no." },
    ],
  },
  {
    id: "ahead-not-a-race",
    kind: "tease",
    venue: "interview",
    trigger: "player-ahead",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "'We don't think of it as a race'",
    lines: [
      {
        by: "narrator",
        text: "Asked whether {LAB} has pulled ahead, Stan Altmann is completely relaxed.",
      },
      { by: "sam-altmann", text: "we really don't think of it as a race" },
      { by: "narrator", text: "The interview was held on two treadmills. He won." },
    ],
  },
  {
    id: "ahead-crackle",
    kind: "tease",
    venue: "panel",
    trigger: "player-ahead",
    speakers: ["elon-tusk", "liang-wenfang"],
    about: "player",
    headline: "Trouble with the microphones",
    lines: [
      { by: "narrator", text: "The moderator asks which lab is in front at the moment." },
      {
        by: "elon-tusk",
        text: "Fine, I'll say it. Right now {LAB} is clearly [crackle].",
      },
      { by: "liang-wenfang", text: "I agree completely. They are [crackle]." },
    ],
    note: "The sound engineer has tested both microphones. There is nothing wrong with them.",
  },
  {
    id: "ahead-second-group",
    kind: "shade",
    venue: "group-chat",
    trigger: "player-ahead",
    speakers: ["elon-tusk", "dario-amodeo"],
    about: "player",
    headline: "You may not have been meant to see this",
    lines: [
      {
        by: "elon-tusk",
        text: "{LAB} is getting too far ahead. Should we start a second group without them?",
      },
      { by: "dario-amodeo", text: "We did. This isn't it." },
    ],
  },
  // player-behind
  {
    id: "behind-postcard",
    kind: "compliment",
    venue: "note",
    trigger: "player-behind",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "A postcard with a chess position on it",
    lines: [
      {
        by: "narrator",
        text: "On the front is a chess position. Black looks completely lost.",
      },
      {
        by: "thomas-hassabi",
        text: "Thought of {LAB} when I found this. The whole hall could see that Black was finished. I was White. I resigned an hour later.",
      },
    ],
  },
  {
    id: "behind-appendix-f",
    kind: "tease",
    venue: "podcast",
    trigger: "player-behind",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "How to catch up, in one sentence",
    lines: [
      { by: "host", text: "{LAB} is behind at the moment. What would you tell them?" },
      {
        by: "liang-wenfang",
        text: "To read our last paper. Everything we know is in Appendix F.",
      },
      { by: "host", text: "I've read Appendix F. It's one sentence long." },
      {
        by: "liang-wenfang",
        text: "It was eleven months of work. We took out the rest.",
      },
    ],
  },
  {
    id: "behind-fifth-curve",
    kind: "compliment",
    venue: "interview",
    trigger: "player-behind",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "Is {LAB} out of the race?",
    lines: [
      {
        by: "dario-amodeo",
        text: "I've fitted {LAB}'s progress five different ways. In four of them, they overtake us.",
      },
      { by: "narrator", text: "'And in the fifth?'" },
      { by: "dario-amodeo", text: "I much prefer the fifth. I can't defend it." },
    ],
  },
  {
    id: "behind-you-rang-us",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-behind",
    speakers: ["sam-altmann", "liang-wenfang"],
    about: "player",
    headline: "{LAB} has gone quiet",
    lines: [
      { by: "sam-altmann", text: "has anyone noticed how quiet {LAB} is?" },
      { by: "liang-wenfang", text: "We were quiet for a year once." },
      { by: "sam-altmann", text: "what happened?" },
      { by: "liang-wenfang", text: "You rang us." },
    ],
  },
  {
    id: "behind-rocket-three",
    kind: "compliment",
    venue: "chirper",
    trigger: "player-behind",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "A short history of rockets",
    lines: [
      {
        by: "elon-tusk",
        text: "Rocket one: failed. Rocket two: failed. Rocket three: failed. Rocket four: orbit.",
      },
      {
        by: "elon-tusk",
        text: "Seeing a lot of people write off {LAB}. They're on rocket three.",
      },
    ],
  },
  // player-raise
  {
    id: "raise-per-week",
    kind: "tease",
    venue: "chirper",
    trigger: "player-raise",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "Congratulations on the round",
    lines: [
      {
        by: "sam-altmann",
        text: "huge congrats to {LAB} on the raise. beautiful number. is that per week?",
      },
    ],
  },
  {
    id: "raise-condolences",
    kind: "shade",
    venue: "note",
    trigger: "player-raise",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "With sympathy on your funding round",
    lines: [
      {
        by: "liang-wenfang",
        text: "I heard about the money. I am so sorry. It is very hard to think with that much of it in the room.",
      },
    ],
    note: "Written on the back of a card that {LAB} sent him last year.",
  },
  {
    id: "raise-a-protein-each",
    kind: "tease",
    venue: "podcast",
    trigger: "player-raise",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "If you had {LAB}'s money",
    lines: [
      {
        by: "host",
        text: "{LAB} has just closed its round. What would you do with that money?",
      },
      { by: "thomas-hassabi", text: "Oh, something wonderfully ambitious in biology." },
      { by: "host", text: "And what would the investors get?" },
      { by: "thomas-hassabi", text: "A protein each." },
    ],
  },
  {
    id: "raise-second-world",
    kind: "tease",
    venue: "chirper",
    trigger: "player-raise",
    speakers: ["dario-amodeo", "elon-tusk"],
    about: "player",
    headline: "Mario Amodeo extends your trend line",
    lines: [
      {
        by: "dario-amodeo",
        text: "Congratulations to {LAB} on the raise. I extended the trend, as one does. Two rounds from now, they will need more money than there is in the world.",
      },
      { by: "elon-tusk", text: "Then we need a second world. On it." },
    ],
  },
  // player-hire
  {
    id: "hire-offered-a-rocket",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-hire",
    speakers: ["thomas-hassabi", "sam-altmann", "elon-tusk"],
    about: "player",
    headline: "Warmest congratulations on the hire",
    lines: [
      {
        by: "thomas-hassabi",
        text: "A superb hire for {LAB}. We couldn't be more pleased for them.",
      },
      { by: "sam-altmann", text: "so happy for them both" },
      { by: "elon-tusk", text: "I offered a rocket." },
    ],
  },
  {
    id: "hire-lost-to-a-whiteboard",
    kind: "compliment",
    venue: "interview",
    trigger: "player-hire",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "How {LAB} won the hire",
    lines: [
      {
        by: "sam-altmann",
        text: "we offered compute, a big title and two very good dinners. {LAB} offered a whiteboard with a hard problem on it",
      },
      {
        by: "sam-altmann",
        text: "no hard feelings, we learn fast. we've ordered eleven thousand whiteboards",
      },
    ],
  },
  {
    id: "hire-mug-returned",
    kind: "tease",
    venue: "note",
    trigger: "player-hire",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "One mug, returned",
    lines: [
      {
        by: "liang-wenfang",
        text: "You have chosen well. Your new colleague left this mug behind after our interview. I return it with thanks. We kept it at 96 per cent utilisation.",
      },
    ],
  },
  {
    id: "hire-persuasive-letter",
    kind: "compliment",
    venue: "memo",
    trigger: "player-hire",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "A very persuasive letter",
    lines: [
      {
        by: "narrator",
        text: "Mario Amodeo wrote forty pages on why your new star should join Humanic. He finished them on Monday.",
      },
      {
        by: "dario-amodeo",
        text: "I'm told it's the most persuasive thing they've read since starting at {LAB}.",
      },
    ],
  },
  // player-incident
  {
    id: "incident-hook-for-the-wall",
    kind: "compliment",
    venue: "note",
    trigger: "player-incident",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "Something for the wall",
    lines: [
      {
        by: "elon-tusk",
        text: "Every part that ever failed on us hangs on one wall. Best teacher in the building. Here's a hook for yours.",
      },
    ],
    note: "One steel hook, rated to eleven tonnes. He says you will only need the one.",
  },
  {
    id: "incident-please-go-first",
    kind: "compliment",
    venue: "group-chat",
    trigger: "player-incident",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "A quiet evening in the group chat",
    lines: [
      {
        by: "thomas-hassabi",
        text: "Before anybody comments on {AI}'s week: would whoever has never had an incident please go first?",
      },
      { by: "narrator", text: "Everybody is typing. Everybody stops typing." },
    ],
  },
  {
    id: "incident-biscuits-for-on-call",
    kind: "compliment",
    venue: "note",
    trigger: "player-incident",
    speakers: ["dario-amodeo", "sam-altmann"],
    about: "player",
    headline: "A parcel from two rivals",
    lines: [
      {
        by: "dario-amodeo",
        text: "Every lab has a week like this one. Enclosed is the template we use for writing it up. You'll see that it has been used.",
      },
      {
        by: "sam-altmann",
        text: "the biscuits are for whoever is on call. they will say they're fine. give them the biscuits",
      },
    ],
  },
  {
    id: "incident-lucky-mug",
    kind: "compliment",
    venue: "note",
    trigger: "player-incident",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "On loan from Dennis Hassabi",
    lines: [
      {
        by: "narrator",
        text: "A parcel arrives at {LAB}. Inside is a mug with a chess knight on it.",
      },
      {
        by: "thomas-hassabi",
        text: "This is my lucky mug. You need it more than I do this week. I'd like it back when everything is boring again.",
      },
    ],
    note: "He has put a tea bag in it.",
  },
  {
    id: "incident-please-sleep-first",
    kind: "compliment",
    venue: "note",
    trigger: "player-incident",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "Some advice from Liang Wenfang",
    lines: [
      {
        by: "liang-wenfang",
        text: "When this happened to us, we stayed up all night and removed half of the system. The fault was in the other half. Please sleep first.",
      },
    ],
  },
  // rival-paper
  {
    id: "rival-paper-waitlist-for-a-theory",
    kind: "tease",
    venue: "conference",
    trigger: "rival-paper",
    speakers: ["sam-altmann", "thomas-hassabi"],
    about: "thomas-hassabi",
    headline: "Stan Altmann loved the DeepBrain paper",
    lines: [
      { by: "sam-altmann", text: "loved the paper. when can people use it?" },
      {
        by: "thomas-hassabi",
        text: "Use it? It's a contribution to the theory of learning.",
      },
      { by: "sam-altmann", text: "amazing. is there a waitlist?" },
    ],
    note: "Forty thousand people are now waiting for the theory.",
  },
  {
    id: "rival-paper-compressed",
    kind: "tease",
    venue: "group-chat",
    trigger: "rival-paper",
    speakers: ["dario-amodeo", "liang-wenfang"],
    about: "dario-amodeo",
    headline: "Liang Wenfang compresses the Humanic paper",
    lines: [
      {
        by: "dario-amodeo",
        text: "Our new paper is out. It's 94 pages, with a short appendix of 60.",
      },
      {
        by: "liang-wenfang",
        text: "I have compressed it to one page. The loss is 0.4 per cent.",
      },
      { by: "dario-amodeo", text: "Which 0.4 per cent?" },
      { by: "liang-wenfang", text: "The jokes." },
    ],
    note: "Mario has asked for the jokes back.",
  },
  {
    id: "rival-paper-one-sentence-of-method",
    kind: "shade",
    venue: "chirper",
    trigger: "rival-paper",
    speakers: ["thomas-hassabi", "sam-altmann"],
    about: "sam-altmann",
    headline: "A hundred pages, one sentence of method",
    lines: [
      {
        by: "thomas-hassabi",
        text: "I read a hundred-page paper this week. The methods section was one sentence long. It was a very good sentence.",
      },
      { by: "sam-altmann", text: "it was two. we optimised" },
    ],
  },
  {
    id: "rival-paper-two-hard-hats",
    kind: "tease",
    venue: "group-chat",
    trigger: "rival-paper",
    speakers: ["dario-amodeo", "elon-tusk"],
    about: "elon-tusk",
    headline: "Mario Amodeo reads the safety section",
    lines: [
      {
        by: "dario-amodeo",
        text: "I turned straight to the safety section of the new xMind paper. It's twelve pages. Eleven are load calculations.",
      },
      { by: "elon-tusk", text: "Page twelve is the hard hat." },
    ],
    note: "Gronk has one too.",
  },
  {
    id: "rival-paper-one-afternoon",
    kind: "compliment",
    venue: "note",
    trigger: "rival-paper",
    speakers: ["thomas-hassabi", "liang-wenfang"],
    about: "liang-wenfang",
    headline: "DeepBrain reproduces the DeepSearch AI paper",
    lines: [
      {
        by: "thomas-hassabi",
        text: "We reproduced your result in one afternoon. This is outrageous. A paper is supposed to cost us a quarter and two committees. Warmest congratulations.",
      },
      { by: "liang-wenfang", text: "Thank you. Which step took the afternoon?" },
    ],
  },
  {
    id: "rival-paper-nothing-was-restarted",
    kind: "compliment",
    venue: "chirper",
    trigger: "rival-paper",
    speakers: ["dario-amodeo", "liang-wenfang"],
    about: "liang-wenfang",
    headline: "Mario Amodeo has a favourite sentence",
    lines: [
      {
        by: "dario-amodeo",
        text: "Everyone is quoting the results of the new DeepSearch AI paper. The finest sentence is in the appendix: 'No run was restarted.' I stood up to read it.",
      },
      { by: "liang-wenfang", text: "There was no budget for restarting." },
    ],
  },
  {
    id: "rival-paper-ours-has-a-trailer",
    kind: "tease",
    venue: "conference",
    trigger: "rival-paper",
    speakers: ["dario-amodeo", "liang-wenfang", "sam-altmann"],
    about: "field",
    headline: "Three papers, one idea",
    lines: [
      {
        by: "narrator",
        text: "Three labs have published the same idea in the same week.",
      },
      { by: "dario-amodeo", text: "In our paper it's Chapters 3 to 11." },
      { by: "liang-wenfang", text: "In ours it is Equation 4." },
      { by: "sam-altmann", text: "ours has a trailer" },
    ],
  },
  // early
  {
    id: "early-say-statistics",
    kind: "tease",
    venue: "conference",
    trigger: "early",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "Advice at the drinks reception",
    lines: [
      {
        by: "thomas-hassabi",
        text: "A tip for {LAB}. When people here ask what you work on, say 'statistics'. If you say 'general intelligence', they back away and you get all the canapés.",
      },
    ],
    note: "He is holding a full tray.",
  },
  {
    id: "early-every-network-that-works",
    kind: "tease",
    venue: "chirper",
    trigger: "early",
    speakers: ["dario-amodeo", "elon-tusk"],
    about: "field",
    headline: "A small plot of the entire field",
    lines: [
      {
        by: "dario-amodeo",
        text: "I've plotted every neural network that works. There are three, and they make a very straight line. I extended it by ten years. I'm going for a walk.",
      },
      { by: "elon-tusk", text: "How long a walk?" },
      { by: "dario-amodeo", text: "It's a log scale." },
    ],
  },
  {
    id: "early-the-brick-game",
    kind: "compliment",
    venue: "conference",
    trigger: "early",
    speakers: ["thomas-hassabi", "elon-tusk"],
    about: "thomas-hassabi",
    headline: "An AI teaches itself the brick game",
    lines: [
      {
        by: "thomas-hassabi",
        text: "Nobody told it the rules. It worked out for itself that you can tunnel round the side of the bricks.",
      },
      { by: "elon-tusk", text: "Can it lay bricks?" },
      { by: "thomas-hassabi", text: "So far, it only removes them." },
      { by: "elon-tusk", text: "Hired." },
    ],
  },
  {
    id: "early-hypothetically",
    kind: "tease",
    venue: "conference",
    trigger: "early",
    speakers: ["sam-altmann", "liang-wenfang"],
    about: "field",
    headline: "A hypothetical is raised over dinner",
    lines: [
      {
        by: "sam-altmann",
        text: "hypothetically, what if one training run cost a hundred million dollars?",
      },
      { by: "narrator", text: "The table laughs for some time." },
      { by: "liang-wenfang", text: "Hypothetically, what if it did not?" },
    ],
    note: "Stan has written the number on a napkin and kept the napkin.",
  },
  {
    id: "early-gaming-cards",
    kind: "tease",
    venue: "conference",
    trigger: "early",
    speakers: ["thomas-hassabi", "liang-wenfang", "sam-altmann"],
    about: "field",
    headline: "The last gaming cards in town",
    lines: [
      {
        by: "narrator",
        text: "The computer shop opposite the conference has a queue for graphics cards. The assistant asks everyone what they like to play.",
      },
      { by: "thomas-hassabi", text: "Everything, eventually." },
      { by: "liang-wenfang", text: "Nothing. I need it for multiplication." },
      { by: "sam-altmann", text: "how many are in the back?" },
    ],
    note: "In 2012 a famous neural network was trained on two cards built for video games.",
  },
  // late
  {
    id: "late-found-a-zero",
    kind: "compliment",
    venue: "chirper",
    trigger: "late",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "{AI} reviews a budget",
    lines: [
      {
        by: "liang-wenfang",
        text: "We showed {AI} our training budget and asked if anything in it was unnecessary. It found a zero.",
      },
      { by: "liang-wenfang", text: "I was sure we had got them all." },
    ],
  },
  {
    id: "late-board-game",
    kind: "compliment",
    venue: "interview",
    trigger: "late",
    speakers: ["thomas-hassabi"],
    about: "player",
    headline: "A game {AI} had never seen",
    lines: [
      {
        by: "thomas-hassabi",
        text: "I invented a board game at breakfast, so that it couldn't possibly be in the training data. {AI} had beaten me by elevenses.",
      },
      {
        by: "thomas-hassabi",
        text: "Then it suggested a new rule, to give me a chance. I'm sorry to say it's a much better game now.",
      },
    ],
  },
  {
    id: "late-phone-number",
    kind: "tease",
    venue: "chirper",
    trigger: "late",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "Honest feedback from {AI}",
    lines: [
      {
        by: "sam-altmann",
        text: "showed {AI} our infrastructure plan and asked for honest feedback. it asked if the total was a phone number",
      },
      { by: "sam-altmann", text: "really useful note. we've added the country code" },
    ],
  },
  {
    id: "late-next-year",
    kind: "tease",
    venue: "panel",
    trigger: "late",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "When will {LAB} get there?",
    lines: [
      {
        by: "narrator",
        text: "The moderator asks when {LAB} will reach human-level AI.",
      },
      { by: "elon-tusk", text: "Next year." },
      { by: "narrator", text: "The moderator points out that he says this every year." },
      {
        by: "elon-tusk",
        text: "Correct. And one of these years it's going to be very embarrassing for everybody else.",
      },
    ],
  },
  {
    id: "late-names-in-order",
    kind: "tease",
    venue: "group-chat",
    trigger: "late",
    speakers: ["thomas-hassabi", "sam-altmann"],
    about: "sam-altmann",
    headline: "ClopenAI simplifies its model names",
    lines: [
      {
        by: "thomas-hassabi",
        text: "We are within sight of human-level intelligence, and no human can put your models in order.",
      },
      {
        by: "sam-altmann",
        text: "that's why we simplified. this one is just GBT new mini high",
      },
      { by: "thomas-hassabi", text: "Is that before or after GBT mini new?" },
      { by: "sam-altmann", text: "during" },
    ],
  },
  {
    id: "late-joins-the-chat",
    kind: "tease",
    venue: "group-chat",
    trigger: "late",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "{AI} has joined the group chat",
    lines: [
      {
        by: "narrator",
        text: "{AI} has been added to the group chat. It has read every message ever sent there. This took one second.",
      },
      {
        by: "dario-amodeo",
        text: "Welcome, {AI}. Please be honest. How do we come across?",
      },
      { by: "narrator", text: "{AI} has muted the group." },
    ],
  },
  {
    id: "late-happy-to-play-black",
    kind: "tease",
    venue: "group-chat",
    trigger: "late",
    speakers: ["sam-altmann", "thomas-hassabi"],
    about: "field",
    headline: "The joint statement is finished",
    lines: [
      {
        by: "narrator",
        text: "The labs' joint statement was going nowhere, so somebody gave it to {AI}. It took four seconds and it is excellent. All it needs is a first signature.",
      },
      { by: "sam-altmann", text: "someone should go first. could be anyone!" },
      { by: "thomas-hassabi", text: "I'm very happy to play Black." },
    ],
    note: "In chess, White moves first.",
  },
  {
    id: "late-have-some-water",
    kind: "compliment",
    venue: "podcast",
    trigger: "late",
    speakers: ["sam-altmann"],
    about: "player",
    headline: "The hardest question",
    lines: [
      {
        by: "host",
        text: "I asked {AI} to write the hardest question anyone could put to you. It did. Then it asked me to make sure you'd had some water first.",
      },
      { by: "sam-altmann", text: "that's so thoughtful. what's the question?" },
      { by: "host", text: "Have some water." },
    ],
  },
  // any
  {
    id: "remembering-the-future",
    kind: "tease",
    venue: "podcast",
    trigger: "any",
    speakers: ["thomas-hassabi", "dario-amodeo"],
    about: "thomas-hassabi",
    headline: "Swarkesh has read Dennis Hassabi's thesis",
    lines: [
      {
        by: "host",
        text: "Your thesis says that memory and imagination share the same machinery. So when you describe the far future, Dennis, how do you know you aren't remembering it?",
      },
      {
        by: "thomas-hassabi",
        text: "I'd like to go home now and think about that for a year.",
      },
      {
        by: "dario-amodeo",
        text: "I've waited a decade to see somebody do that to him.",
      },
    ],
    note: "DeepBrain now has a team on it.",
  },
  {
    id: "six-more-rooks",
    kind: "tease",
    venue: "chirper",
    trigger: "any",
    speakers: ["thomas-hassabi", "sam-altmann"],
    about: "sam-altmann",
    headline: "Dennis Hassabi plays Stan Altmann at chess",
    lines: [
      {
        by: "thomas-hassabi",
        text: "Enjoyed my game with Stan this evening. On move twelve he asked for six more rooks by the autumn.",
      },
      { by: "sam-altmann", text: "the position was compute constrained" },
    ],
  },
  {
    id: "an-idea-over-soup",
    kind: "shade",
    venue: "interview",
    trigger: "any",
    speakers: ["thomas-hassabi", "sam-altmann"],
    about: "sam-altmann",
    headline: "An idea is mentioned over soup",
    lines: [
      {
        by: "thomas-hassabi",
        text: "Over the soup, a colleague told me about an idea they'd just had. By pudding it had a launch date. I shan't say which colleague.",
      },
      {
        by: "narrator",
        text: "The newspaper asked Stan Altmann whether he was the colleague.",
      },
      { by: "sam-altmann", text: "thursday" },
    ],
  },
  {
    id: "chess-without-pawns",
    kind: "tease",
    venue: "chirper",
    trigger: "any",
    speakers: ["elon-tusk", "thomas-hassabi"],
    about: "elon-tusk",
    headline: "Elon Tusk improves chess",
    lines: [
      { by: "elon-tusk", text: "Chess has 32 parts. Too many. Deleted the pawns." },
      {
        by: "thomas-hassabi",
        text: "We tried it overnight. Forty-four million games. The bishops have never been happier.",
      },
    ],
  },
  {
    id: "a-result-that-replicates",
    kind: "tease",
    venue: "panel",
    trigger: "any",
    speakers: ["thomas-hassabi", "elon-tusk"],
    about: "field",
    headline: "The panel is asked when it will arrive",
    lines: [
      { by: "thomas-hassabi", text: "Five to ten years." },
      { by: "elon-tusk", text: "Next year." },
      {
        by: "narrator",
        text: "The moderator points out that these were also the answers last year, and the year before.",
      },
      {
        by: "thomas-hassabi",
        text: "Then it's the one result in our field that replicates.",
      },
    ],
  },
  {
    id: "one-sheet-of-a4",
    kind: "compliment",
    venue: "conference",
    trigger: "any",
    speakers: ["thomas-hassabi", "liang-wenfang"],
    about: "liang-wenfang",
    headline: "The most popular poster in the hall",
    lines: [
      {
        by: "narrator",
        text: "DeepBrain has brought a video wall. DeepSearch AI has taped up one sheet of A4.",
      },
      {
        by: "thomas-hassabi",
        text: "I've been reading this sheet of paper for forty minutes.",
      },
      { by: "liang-wenfang", text: "There is more on the back." },
    ],
    note: "The video wall now shows a live feed of the sheet of paper.",
  },
  {
    id: "documented-fruit",
    kind: "tease",
    venue: "note",
    trigger: "any",
    speakers: ["dario-amodeo", "sam-altmann"],
    about: "sam-altmann",
    headline: "A fruit basket arrives with documentation",
    lines: [
      {
        by: "dario-amodeo",
        text: "Congratulations from all of us at Humanic. Enclosed are one fruit basket and its safety evaluation. The pears were cooperative. Please wait for our results on the pineapple.",
      },
      { by: "sam-altmann", text: "thank you!! we shipped the pineapple this morning" },
    ],
    note: "Early reviews of the pineapple are excellent.",
  },
  {
    id: "swapping-sides",
    kind: "tease",
    venue: "podcast",
    trigger: "any",
    speakers: ["dario-amodeo", "sam-altmann"],
    about: "field",
    headline: "Swarkesh asks two rivals to swap sides",
    lines: [
      {
        by: "host",
        text: "Could you each put the other's case, in his own style, so well that he would sign it?",
      },
      { by: "dario-amodeo", text: "huge things coming. so proud of the team. more soon" },
      {
        by: "sam-altmann",
        text: "There are seven considerations here, and I want to be careful about how I state the first.",
      },
      { by: "host", text: "I'd like to keep you both like this." },
    ],
  },
  {
    id: "one-working-microphone",
    kind: "tease",
    venue: "panel",
    trigger: "any",
    speakers: ["dario-amodeo", "sam-altmann"],
    about: "field",
    headline: "The panel is down to one microphone",
    lines: [
      { by: "dario-amodeo", text: "Before I answer, a little context." },
      {
        by: "narrator",
        text: "The last working battery in the building dies during the context.",
      },
      { by: "sam-altmann", text: "this is what i keep saying about power" },
    ],
  },
  {
    id: "spherical-data-centre",
    kind: "tease",
    venue: "conference",
    trigger: "any",
    speakers: ["dario-amodeo", "elon-tusk"],
    about: "field",
    headline: "Two physicists meet by the coffee",
    lines: [
      { by: "dario-amodeo", text: "Assume, for simplicity, a spherical data centre." },
      { by: "elon-tusk", text: "Assume? We poured it on Monday." },
    ],
  },
  {
    id: "the-day-the-lines-crossed",
    kind: "tease",
    venue: "podcast",
    trigger: "any",
    speakers: ["dario-amodeo", "liang-wenfang"],
    about: "field",
    headline: "Swarkesh has drawn two lines on one chart",
    lines: [
      {
        by: "host",
        text: "Mario, each generation costs you ten times more. Liang, each one costs you less. I extended both lines. What were you each doing on the day they crossed?",
      },
      { by: "dario-amodeo", text: "I was presenting the first line." },
      {
        by: "liang-wenfang",
        text: "I was in the audience. I did not like to interrupt.",
      },
    ],
  },
  {
    id: "the-grid-joins-the-chat",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["sam-altmann", "elon-tusk"],
    about: "field",
    headline: "Somebody has been added to the group chat",
    lines: [
      { by: "sam-altmann", text: "thinking about a campus with its own power station" },
      { by: "elon-tusk", text: "Two power stations." },
      { by: "narrator", text: "The electricity grid has joined the chat." },
      { by: "sam-altmann", text: "hey! we were just talking about you" },
    ],
  },
  {
    id: "the-happy-bar",
    kind: "shade",
    venue: "conference",
    trigger: "any",
    speakers: ["liang-wenfang", "sam-altmann"],
    about: "sam-altmann",
    headline: "A familiar chart in somebody else's talk",
    lines: [
      {
        by: "liang-wenfang",
        text: "This chart is from a recent launch. I will not say whose. The bar for 53 is taller than the bar for 69.",
      },
      { by: "narrator", text: "There is a pause. A voice comes from the second row." },
      { by: "sam-altmann", text: "the 53 was just really happy to be there" },
    ],
  },
  {
    id: "the-other-ninety-per-cent",
    kind: "tease",
    venue: "chirper",
    trigger: "any",
    speakers: ["elon-tusk", "liang-wenfang"],
    about: "elon-tusk",
    headline: "Elon Tusk opens the largest GPU hall on Earth",
    lines: [
      {
        by: "elon-tusk",
        text: "Largest GPU hall on Earth. Empty field to full power in four months.",
      },
      {
        by: "liang-wenfang",
        text: "Congratulations. What is the other ninety per cent for?",
      },
      { by: "elon-tusk", text: "Morale." },
    ],
  },
  {
    id: "chat-renamed-provisional",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["sam-altmann", "dario-amodeo"],
    about: "field",
    headline: "The group chat has a new name",
    lines: [
      {
        by: "narrator",
        text: "Mario Amodeo has renamed the group 'Leading AI Laboratories: A Forum for Candid Exchange (Provisional)'.",
      },
      { by: "sam-altmann", text: "love it. might tighten it a little" },
      { by: "narrator", text: "Stan Altmann has renamed the group 'agi'." },
      { by: "dario-amodeo", text: "You've kept the only word we never defined." },
    ],
  },
  {
    id: "chat-input-is-cheaper",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["elon-tusk", "liang-wenfang"],
    about: "player",
    headline: "{LEADER} never replies",
    lines: [
      {
        by: "elon-tusk",
        text: "{LEADER} reads every message in this group and has never replied to one.",
      },
      {
        by: "liang-wenfang",
        text: "This is good engineering. Input is much cheaper than output.",
      },
    ],
    note: "Seen by {LEADER}.",
  },
  {
    id: "chat-typing-since-thursday",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["elon-tusk", "dario-amodeo"],
    about: "dario-amodeo",
    headline: "Mario Amodeo is typing",
    lines: [
      { by: "narrator", text: "Mario Amodeo has been typing since Thursday." },
      { by: "elon-tusk", text: "This is going to be enormous." },
      { by: "narrator", text: "On Sunday evening, the message arrives." },
      { by: "dario-amodeo", text: "Agreed." },
    ],
    note: "The question was whether to move Thursday's call.",
  },
  {
    id: "call-that-is-the-fridge",
    kind: "compliment",
    venue: "group-chat",
    trigger: "any",
    speakers: ["thomas-hassabi", "liang-wenfang"],
    about: "liang-wenfang",
    headline: "A faint hum on the line",
    lines: [
      {
        by: "narrator",
        text: "The monthly group call. For once there is no rocket, drill or ribbon-cutting in the background. There is only a faint hum.",
      },
      { by: "thomas-hassabi", text: "Liang, is that your cluster?" },
      {
        by: "liang-wenfang",
        text: "That is the fridge. The cluster finished on Tuesday.",
      },
    ],
  },
  {
    id: "call-let-him-land-it",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["sam-altmann", "thomas-hassabi"],
    about: "elon-tusk",
    headline: "Elon Tusk is on mute",
    lines: [
      {
        by: "narrator",
        text: "Elon Tusk has joined the group call on mute. He has now been talking for nine minutes, mostly with his hands.",
      },
      { by: "sam-altmann", text: "should somebody tell him?" },
      { by: "thomas-hassabi", text: "Let him land it first." },
    ],
  },
  {
    id: "mug-little-horse",
    kind: "tease",
    venue: "chirper",
    trigger: "any",
    speakers: ["elon-tusk", "thomas-hassabi"],
    about: "field",
    headline: "The test payload",
    lines: [
      {
        by: "elon-tusk",
        text: "Perfect flight. We needed a small test payload, so we used a mug somebody left here. It has a little horse on it.",
      },
      { by: "thomas-hassabi", text: "It's a knight. And it's my mug." },
    ],
    note: "It now passes over his office every ninety minutes.",
  },
  {
    id: "podcast-count-to-three",
    kind: "tease",
    venue: "podcast",
    trigger: "any",
    speakers: ["thomas-hassabi", "dario-amodeo"],
    about: "field",
    headline: "Slowing down on three",
    lines: [
      {
        by: "host",
        text: "You have each said you'd slow down if the other one did. You're both here, so I'll count. Ready?",
      },
      { by: "thomas-hassabi", text: "Ready." },
      { by: "dario-amodeo", text: "On three, or after three?" },
    ],
    note: "The episode is five hours long. They are still on two.",
  },
  {
    id: "panel-early-stopping",
    kind: "tease",
    venue: "panel",
    trigger: "any",
    speakers: ["liang-wenfang", "thomas-hassabi"],
    about: "field",
    headline: "A microphone has been left on",
    lines: [
      {
        by: "narrator",
        text: "During the opening speeches, two of the panel can be heard whispering. They are playing chess without a board.",
      },
      { by: "liang-wenfang", text: "I resign." },
      { by: "thomas-hassabi", text: "We've only played four moves." },
      {
        by: "liang-wenfang",
        text: "It is called early stopping. I could already see the loss.",
      },
    ],
  },
  {
    id: "panel-thank-you-for-not-naming-us",
    kind: "shade",
    venue: "panel",
    trigger: "any",
    speakers: ["dario-amodeo", "sam-altmann"],
    about: "sam-altmann",
    headline: "One lab, which I won't name",
    lines: [
      {
        by: "dario-amodeo",
        text: "There is one lab, which I won't name, that has announced four products since this panel began.",
      },
      { by: "sam-altmann", text: "five. but thank you for not naming us" },
    ],
    note: "It was seven by the closing remarks.",
  },
  {
    id: "conference-escape-room",
    kind: "tease",
    venue: "conference",
    trigger: "any",
    speakers: ["dario-amodeo", "elon-tusk", "thomas-hassabi"],
    about: "field",
    headline: "Team building: the escape room",
    lines: [
      {
        by: "narrator",
        text: "To build trust, the lab leaders have been locked in an escape room.",
      },
      {
        by: "dario-amodeo",
        text: "Before we open the door, have we thought about what's on the other side?",
      },
      { by: "elon-tusk", text: "Door's off." },
      { by: "thomas-hassabi", text: "It was a pull." },
    ],
  },
  {
    id: "a-certain-laboratory",
    kind: "shade",
    venue: "podcast",
    trigger: "any",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "A certain laboratory",
    lines: [
      {
        by: "host",
        text: "Your last essay mentions 'a certain laboratory' forty-six times. Which laboratory?",
      },
      { by: "dario-amodeo", text: "I felt that readers would know." },
      {
        by: "host",
        text: "They do. It's in your index. 'Laboratory, a certain: see {LAB}.'",
      },
    ],
  },
  {
    id: "nobody-tagged-me",
    kind: "shade",
    venue: "chirper",
    trigger: "any",
    speakers: ["dario-amodeo", "elon-tusk"],
    about: "elon-tusk",
    headline: "No names were mentioned",
    lines: [
      {
        by: "dario-amodeo",
        text: "There is a strong case for writing a post at 3am and sending it at 9. I name nobody. (1/46)",
      },
      { by: "elon-tusk", text: "Nobody tagged me. Why do I have 4,000 notifications?" },
    ],
    note: "Part 46 arrived at 9.",
  },
  {
    id: "reading-by-your-screen",
    kind: "shade",
    venue: "conference",
    trigger: "any",
    speakers: ["liang-wenfang"],
    about: "player",
    headline: "The stand next to yours",
    lines: [
      {
        by: "narrator",
        text: "{LAB}'s stand has a smoothie bar and a screen you can see from the car park. The stand next to it is Liang Wenfang and a stool.",
      },
      {
        by: "liang-wenfang",
        text: "Please thank {LEADER} for the enormous screen. We are reading by it.",
      },
    ],
  },
  {
    id: "one-page-policy",
    kind: "tease",
    venue: "interview",
    trigger: "any",
    speakers: ["dario-amodeo"],
    about: "player",
    headline: "Thoughts on {LAB}'s safety policy",
    lines: [
      {
        by: "dario-amodeo",
        text: "I read {LAB}'s new safety policy this morning. It's one page long.",
      },
      { by: "dario-amodeo", text: "I had no idea you were allowed to stop." },
    ],
  },
  {
    id: "big-red-button",
    kind: "tease",
    venue: "chirper",
    trigger: "any",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "A tour of {LAB}",
    lines: [
      {
        by: "elon-tusk",
        text: "Toured {LAB} today. Great team. There's a big red button on the wall with a small sign under it.",
      },
      { by: "elon-tusk", text: "The sign says 'Not you, Elon'." },
      { by: "elon-tusk", text: "Fair." },
    ],
  },
  {
    id: "diplomacy-on-sunday",
    kind: "tease",
    venue: "group-chat",
    trigger: "any",
    speakers: ["thomas-hassabi", "liang-wenfang"],
    about: "player",
    headline: "Board games on Sunday",
    lines: [
      {
        by: "thomas-hassabi",
        text: "Diplomacy at mine on Sunday. I've already told {LEADER} that we're allies.",
      },
      { by: "liang-wenfang", text: "You told me that we were allies." },
      { by: "thomas-hassabi", text: "And I meant it both times." },
    ],
    note: "Diplomacy is a board game for seven people. He has six allies.",
  },
  {
    id: "minute-94",
    kind: "tease",
    venue: "podcast",
    trigger: "any",
    speakers: ["elon-tusk"],
    about: "player",
    headline: "Minute 94",
    lines: [
      {
        by: "host",
        text: "Twenty-six months ago, at minute 94, you gave {LAB} eighteen months before it ran out of ideas. What have you learned?",
      },
      { by: "elon-tusk", text: "That they have a lot of ideas. Respect." },
      { by: "host", text: "Anything about timelines?" },
      { by: "elon-tusk", text: "No." },
    ],
  },
  {
    id: "memo-had-to-sit-down",
    kind: "compliment",
    venue: "memo",
    trigger: "any",
    speakers: ["sam-altmann", "liang-wenfang"],
    about: "dario-amodeo",
    headline: "Comments on Mario Amodeo's draft",
    lines: [
      {
        by: "narrator",
        text: "Mario Amodeo has asked the group for comments on his new essay. The margins have come back full.",
      },
      { by: "sam-altmann", text: "loved this. could it also be a number?" },
      {
        by: "liang-wenfang",
        text: "I tried to remove a sentence. I could not. I have had to sit down.",
      },
    ],
  },
  {
    id: "one-phone-call",
    kind: "compliment",
    venue: "conference",
    trigger: "any",
    speakers: ["elon-tusk", "sam-altmann"],
    about: "sam-altmann",
    headline: "Stan Altmann steps outside to make a call",
    lines: [
      {
        by: "narrator",
        text: "The conference has lost its caterer, its lights and its hall. Stan Altmann steps outside to make one phone call.",
      },
      {
        by: "elon-tusk",
        text: "Nine minutes. We now have a hall, dinner for 200 and a small data centre. Incredible.",
      },
      { by: "sam-altmann", text: "medium" },
    ],
  },
  {
    id: "weighing-the-arrow",
    kind: "compliment",
    venue: "interview",
    trigger: "any",
    speakers: ["liang-wenfang", "elon-tusk"],
    about: "elon-tusk",
    headline: "Liang Wenfang explains Elon Tusk",
    lines: [
      {
        by: "liang-wenfang",
        text: "Other people draw an arrow on a slide and write 'deployment' on it. Elon asks what the arrow weighs.",
      },
      { by: "narrator", text: "The newspaper rang Elon Tusk to check." },
      { by: "elon-tusk", text: "Forty tonnes. We can get it down to nine." },
    ],
  },
];
