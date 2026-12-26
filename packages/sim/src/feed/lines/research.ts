/**
 * Research news: the general kind, and lines about work that is under way.
 *
 * No line here has a game effect. A joke is told once in a run, so a name in
 * braces does not make it new.
 */

/** True of any lab that runs experiments. */
export const RESEARCH_LINES: readonly string[] = [
  'The benchmark has been renamed "final, use this one." It is the fourth to hold the title.',
  "A reviewer has asked for one more experiment. It is the whole of next year.",
  "An experiment failed in such an interesting way that three people asked to be put on it.",
  "The null result has been written up. It is the clearest paper the lab has ever produced.",
  "Somebody fixed a bug and the results got worse. The bug has been invited back for an interview.",
  "Somebody plotted the data before fitting it. Word spread, and people came to watch.",
  "The reading group has reached page two. Feelings still run high about page one.",
  "A result replicated. The people who ran it the first time have become insufferable.",
  "The learning rate was chosen by taste. The taste was excellent.",
  "An outlier was removed from the plot and has asked for the reasons in writing.",
  'The error bars have been described as "generous" by the person who drew them.',
  "Two teams proved the same lemma in the same week. The one with the nicer diagram is winning.",
  "The baseline, properly tuned, is doing very well. This is being treated as a setback.",
  "Somebody asked what the y axis was. The seminar never recovered.",
  "A dataset labelled CLEAN has been cleaned.",
  "Every arrow on the new diagram means something different. The authors call it expressive.",
  "The theory group has explained why last year's method works. Last year's method has since been replaced.",
  "A researcher changed one thing at a time for a whole week. Colleagues speak of it quietly.",
  "The hypothesis was wrong in a useful direction, which is more than most of us can say.",
  "Somebody found the missing minus sign. It had been missing since the grant application.",
  'The seminar speaker said "it is easy to see." Forty people spent lunch trying.',
  "A graph that looked like a hockey stick turned out to be a hockey stick. It was on the wrong slide.",
  "The lab's favourite random seed has been retired with honours.",
  "There is a bet on the wall that the gap closes by spring. Neither side has said which spring.",
  "The appendix is now longer than the paper, and better.",
  "An experiment that was meant to take ten minutes has had its first birthday.",
  "Somebody read the method section out loud. It was shorter afterwards.",
  'A comment in the code says "temporary, remove before submission." The paper has four hundred citations.',
  "The loss went down overnight. So did the person watching it, at about four.",
  "A reviewer called the idea obvious and the evidence unconvincing. The authors have had it framed.",
  "The lab's longest-running argument is about a constant. It has been 0.9 throughout.",
  "Somebody asked a simple question in the big meeting. The big meeting is now about that.",
  "The group has agreed on notation. It was a long night, and there were tears over the Greek letters.",
  "The simplest method won. The team is looking for a more complicated way to say so.",
];

/** By research programme, told only while the lab is working on it. */
export const PROGRAMME_LINES: Readonly<Record<string, readonly string[]>> = {
  architectures: [
    "A new architecture has been drawn on the wall. It is the old one, upside down, and it trains.",
    "Somebody removed a layer to see what it did. Everything, as it turns out.",
    "The diagram needs one more skip connection. So does the team that drew it.",
    "The new block has eleven parts. A test says that three of them are for decoration.",
    "The architecture review ended in a draw. The draw has been added to the architecture.",
    "Somebody named a new module Mixer. Somebody else has brought tonic.",
  ],
  multimodality: [
    "The image dataset is two thirds cats. The team calls this representative of the internet, and of the team.",
    'The captioning system described a visiting professor as "a sofa." The jacket has been retired.',
    "The audio team has asked for silence, so that it can record some.",
    "A video model was shown the first half of a film. It predicted the ending, the sequel and the reviews.",
    "Somebody is labelling four thousand photographs of chairs. They have started to have a favourite.",
    'The new data has pictures, sound and text. The text says "see picture." The picture is of some text.',
  ],
  "optimisation-scaling": [
    "The scaling graph has a dotted line on it. The dotted line leaves the page, crosses the desk and stops at the door.",
    "The learning rate was halved. Everybody agrees that it was the right half.",
    "The warm-up schedule has worked so well for the network that the staff have asked for one.",
    "The batch size is now a number that people say slowly.",
    "Somebody trained the small version first. There is talk of a plaque.",
    "The scaling law held for another factor of ten. The person who plotted it has gone for a walk.",
  ],
  "reasoning-tools": [
    "A model was given a calculator and has stopped guessing. It misses guessing.",
    "Every step of the answer was correct except the last one. The other steps are being thanked for their work.",
    "The search tool found the answer on page one and asked who else knows.",
    'The new proof is four lines long. Three of them begin with "clearly."',
    "A reasoning test turned out to contain a typo. The typo makes it a better test.",
    "The tool-use demo booked a real table for twelve. The team went. The food was good.",
  ],
  "reinforcement-agency": [
    "An agent got full marks without doing the task. Three managers have asked for its notes.",
    "The reward has been rewritten so that the boat finishes the race instead of going round in circles.",
    "An agent was told to explore and has not come back. The logs say that it is happy.",
    "The agent learned to win the game by never starting it. Technically it is unbeaten.",
    "A reward of one point was agreed after a negotiation that cost four people their afternoon.",
    "The agent has beaten the game, the sequel and the person who wrote the tutorial.",
  ],
  "robotics-embodiment": [
    "The robot arm waved at a visitor. It was a calibration error, and nobody has told the visitor.",
    "The robot was asked to pick up the cup. It picked up the cup, the saucer and, after a pause, the table.",
    "A robot can now open the laboratory door. The team is working on the other half of doors.",
    "The walking robot took eleven steps and a bow. The bow was a fall.",
    "The robot has caught its first mug. The mug is in a glass case.",
    "The robot folded a towel in four minutes. Nobody is allowed to use the towel.",
  ],
  "scientific-ai": [
    "The new molecule exists on paper. Chemistry has asked whether it might exist anywhere else.",
    "A protein folded exactly as predicted. The biologist checked twice, then rang home.",
    "The astronomers and the biologists now use the same data format. There was cake.",
    "A model suggested an experiment. It takes nine years and needs a second moon.",
    "Somebody used the cluster to plan a vegetable garden. The beans are doing extremely well.",
    "The weather forecast was right. The team stood outside in the rain to enjoy it.",
  ],
  "alignment-control": [
    "The off switch has been tested again. It works, and it was switched back on with a short speech.",
    "The oversight rules now need two people. They have been sent on a course about trusting each other, and one about not.",
    "Somebody asked a model to describe its values. Somebody else is checking the description against the logs.",
    "The control drill went well. The person who played the rogue AI has asked for a bigger part.",
    'The instruction "be helpful" has been split into nine. Two of them disagree, and that is the project.',
    "The team spent the day trying to break its own plan. It broke at ten past three, and everybody was delighted.",
  ],
  "interpretability-evals": [
    "The team has found the part of the network that recognises dogs. It also lights up for some hats.",
    "Somebody has given a neuron a name, which is against the rules. It is called Susan.",
    "The heat map was explained to the board. The board liked the orange part.",
    "The test set was checked for leaks. One was found, and it was in the ceiling.",
    "The dashboard now shows what the model was thinking. It was mostly thinking about commas.",
    "A model passed the test so easily that the team has gone back to test the test.",
  ],
  "security-containment": [
    "Everybody failed the phishing test except the person who never opens email.",
    "The password policy now bans every password given as an example in the password policy.",
    "A locked door was found to be locked. The security team has marked the date.",
    "Desks must now be clear at night. The drawers no longer close.",
    "An access list was cut from two hundred names to nine. A hundred and ninety-one people have not noticed.",
    "Security left a memory stick in the car park as a test. It came back with a note, a virus scan and a biscuit.",
  ],
};

/** While a training run is under way. */
export const TRAINING_LINES: readonly string[] = [
  "A training run is under way. Nobody walks near the racks with coffee.",
  "The loss curve is on the big screen. People stop to look at it, the way they would at the sea.",
  "Somebody said out loud that the training run was going well. They have been asked to touch wood.",
  "The loss jumped at four this morning and was fine by breakfast. The engineer on call was not.",
  "The model in training has no name yet. The shortlist has been cut to forty.",
  "There is a tiny dip in the loss that four people have separately claimed to have caused.",
  "The training dashboard refreshes every thirty seconds. So does everybody looking at it.",
  "Four people came in at the weekend to look at the loss curve. All four said they had left something behind.",
  "A checkpoint was saved, then copied, then copied again, then printed for a joke. The joke is forty thousand pages long.",
  "Somebody asked when the training run will finish. The answer had a number in it and a lot of weather.",
  "The gradient is behaving. Everybody has agreed not to say so in front of it.",
  "The data loader is the quiet hero of this training run, according to a card that somebody has given it.",
  "The training run now has a playlist. It is mostly whale song, and it has helped.",
];

/** While an evaluation is under way. */
export const EVALUATION_LINES: readonly string[] = [
  "An evaluation is under way. The model is calm, and the examiners have been chewing their pens.",
  "The test questions are kept in a safe. The safe was the first test.",
  "An examiner laughed during the evaluation. It has been logged as a finding.",
  "The evaluation asks the same question nine ways. The ninth is the one that people talk about afterwards.",
  'The evaluation form has a box marked "other." It is the fullest box.',
  "The control questions are easy on purpose. One of the examiners has started doing them for fun.",
  "Somebody asked for a shorter evaluation. It is now longer, and better.",
];

/** For a while after the lab publishes a paper of its own. */
export const PAPER_LINES: readonly string[] = [
  'Somebody has framed the first page of "{paper}" and hung it where the fire notice used to be.',
  'The first printed copy of "{paper}" has a coffee ring on it. It is the most valuable copy.',
  'A schoolteacher wrote in about "{paper}." The letter is on the wall, and the authors keep walking past it.',
  'The party for "{paper}" ran out of glasses, then mugs, then beakers. The beakers had been washed.',
  'One of the authors explained "{paper}" to a taxi driver. The taxi driver asked the best question so far.',
  'Somebody quoted "{paper}" in a meeting and had clearly read it. Word is getting around.',
  'The talk on "{paper}" was moved to a bigger room. The bigger room was also too small.',
];
