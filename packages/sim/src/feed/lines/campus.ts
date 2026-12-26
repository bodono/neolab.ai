/**
 * Life around the building. None of it depends on what the lab is doing.
 *
 * No line here has a game effect. A joke is told once in a run, so a name in
 * braces does not make it new.
 */

/** True of any office, in any week. */
export const CAMPUS_LINES: readonly string[] = [
  'An unattended whiteboard now contains a roadmap, three arrows, and the phrase "obvious in hindsight."',
  "The coffee machine has entered a degraded but highly available operating mode.",
  "The office plants have been moved closer to the GPU exhaust and are displaying emergent behaviour.",
  'Someone labelled a cupboard "latent space." Nobody is willing to admit who.',
  "Procurement has approved a premium whiteboard marker after a six-week evaluation programme.",
  "A cable labelled TEMPORARY has survived long enough to qualify for pension contributions.",
  "The cafeteria model predicts soup with high confidence and poor calibration.",
  "The intern's plot goes up and to the right. The axes remain under review.",
  'Someone\'s out-of-office reply has said "training" for six consecutive weeks.',
  "The Wi-Fi password changed and productivity briefly doubled.",
  "There is a second whiteboard now. Nobody discusses what happened to the first.",
  "The seminar series has a waiting list and, reportedly, a black market.",
  "An all-hands ended four minutes early, causing widespread suspicion.",
  "The GPU temperature dashboard is the most-watched channel for the third quarter running.",
  "A researcher was paged out of a dream about batch sizes. The batch size was wrong.",
  "A debate about tabs versus spaces was settled by an outage.",
  "Lost property now holds one glove, nine chargers and a hard drive labelled DO NOT LOSE.",
  "Kitchen consensus holds that the new espresso machine has better latency and worse alignment.",
  "A tour group asked to see the cloud. They were shown a large grey shed and took it quite well.",
  "A rubber duck has been listed as a co-author. It was present for all of the debugging.",
  "A fire drill was postponed for blocking a training run. Both sides claim precedent.",
  "A researcher defended their thesis over lunch. Nobody had asked, but the defence was successful.",
  "A dog visited the lab and was briefed at an appropriate level of abstraction.",
  "Every experiment in the building uses random seed 42. The statistician has stopped coming to lunch.",
  "Badge photos were retaken. The comparison with year one is kept in a drawer, for morale.",
  "Somebody tidied the shared drive. Nine people are now looking for a folder called NEW NEW FINAL.",
  "The meeting about having fewer meetings overran and has been booked again for Thursday.",
  "One chair squeaks in B flat. The musical half of the office has started tuning to it.",
  "The printer works for exactly one person. That person has been asked not to take holidays.",
  "Somebody ate the sandwich labelled CONTROL GROUP. The experiment starts again on Monday.",
  "An email asked everybody to stop emailing everybody. Everybody replied.",
  "The stationery cupboard has run out of everything except staples and a stapler that takes another size.",
  "Two people with the same first name have been getting each other's praise for a month. Neither has said anything.",
  "A lost parcel has arrived. It is the adaptor that last year's demo needed.",
  "The suggestion box holds one suggestion, which is a second suggestion box.",
  "The office quiz was won by the team that wrote the questions. An inquiry found this surprising but legal.",
  "Somebody has put the tea in alphabetical order. Morale dipped, then found the Earl Grey.",
  "The birthday cake said HAPPY BIRTHDAY FIRSTNAME. The template has been fixed, and the cake was very good.",
  "The thermostat has two settings, and a small movement behind each of them.",
  "A spreadsheet has reached column ZZ. The person who made it has asked for some privacy.",
  "Somebody brought a guitar to the Friday drinks. The Friday drinks moved.",
  "All the whiteboard pens have turned out to be permanent. The roadmap is now a commitment.",
  "A team photo was taken with everybody's eyes open. It is being treated as the year's luckiest sample.",
  "There is a new sign above the sink. It is polite, laminated and completely without power.",
  "The lunch queue has split into two. Nobody knows what the second one is for, and it is longer.",
  "Somebody left at five o'clock. Colleagues checked that everything was all right.",
  'The phrase "quick question" was timed. The average is 48 minutes.',
  "The list of acronyms has its own acronym, which is not on the list.",
  "The video call had eleven people on it and one dog. The dog made the best point.",
  "Somebody wrote DO NOT RUB OUT on a whiteboard on the very first day. Nobody has dared, and nobody can read it.",
  "The coffee rota has more rules than the security policy and is followed much more closely.",
  "The office first-aid kit was checked. It holds two plasters and a very old biscuit.",
];

/** Once the lab has a headquarters: rooms, floors, doors and departments. */
export const PREMISES_LINES: readonly string[] = [
  "Facilities reports that the server room is now cooler than the boardroom, emotionally and thermally.",
  'Two teams have booked the meeting room called "Convergence." Neither will move.',
  "The night shift has achieved consensus that the day shift broke the build.",
  "Facilities replaced a door handle and three superstitions formed immediately.",
  'Legal has asked the roadmap to stop using the word "inevitable."',
  'A visiting professor described the cluster as "romantic." Facilities has accepted the compliment.',
  "Someone has been leaving encouraging sticky notes on the dev cluster. Uptime is, coincidentally, up.",
  "The fire extinguisher has been holding that door open for so long that it has its own desk number.",
  "The clock in the big meeting room is seven minutes fast. Meetings there are the only ones that end on time.",
  "A pigeon walked in through the loading bay, toured the second floor and left without signing out.",
  "New starters are told that the third window does not open. Every one of them tries it.",
  'The password hint in the meeting room is "the usual." Nobody can remember the usual.',
  "A visitor's badge from last spring still works. Its owner now runs the reading group.",
];

/** While everything still fits in one room. */
export const SMALL_LAB_LINES: readonly string[] = [
  "The lab's whole organisation chart fits on a sticky note, with room for a shopping list.",
  "The meeting room is also the kitchen. Decisions taken near the kettle are considered binding.",
  "There is one key to the front door. It has its own calendar.",
  "The lab had a visitor. They were looking for next door.",
  "The staff handbook is two pages long, and one of them is about the bins.",
  "Everybody at the lab can still share one pizza. Somebody took a photograph, in case it matters later.",
  "The sign on the door is printed on ordinary paper. It says LABORATORY and is slightly wet.",
  "The server is called Server. There has been no need for a second name.",
];

/** Once the second headquarters is open. */
export const BIG_LAB_LINES: readonly string[] = [
  "The lift stops at every floor. The engineers have proposed a fix, and the floors have proposed a committee.",
  "Two people had the same idea on different floors in the same hour. They have been introduced.",
  "A new starter asked the boss which team they were in. The boss was very nice about it.",
  "The organisation chart no longer fits on a slide. It has been given a deck, and the deck has an owner.",
  "The canteen now serves more lunches in a day than the lab once sent emails in a month.",
  "A team of nine discovered another team of nine. They have agreed to be a team of eighteen and tell nobody.",
  "The internal newsletter now has an internal newsletter.",
  "The longest-serving member of staff was asked about the early days. The answer ran for two hours and had slides.",
];

/** By time of year. */
export const SEASON_LINES = {
  newYear: [
    "The new year's resolutions are on the wall. Three of them are about logging, and one is about sleep.",
    "The gym on the corner is full of researchers. Experience suggests that it will converge by February.",
    "Everybody is still writing last year's date in the experiment names. Sorting them is now a research problem.",
    "The first meeting of the year was to agree what was decided in the last meeting of the old one.",
  ],
  spring: [
    "The clocks went forward. Eleven scheduled jobs ran early and one has not been seen since.",
    "The first warm day of the year emptied the office and filled the nearest park with laptops.",
    "Somebody's hay fever has been added to the noise model.",
    "A duck is nesting by the front door. Everybody now uses the back door, and the duck has a name.",
    "The spring clean found a group of four machines that nobody had paid for, owned or switched off.",
  ],
  summer: [
    "It is hot outside. People keep finding reasons to check on the servers in person.",
    "The interns have arrived. One of them has already found the bug that everybody had learned to walk around.",
    "Half the lab is on holiday. The out-of-office replies are answering each other.",
    "Ice cream was served at three. The loss curve was steeper than forecast.",
    "The interns gave their talks all afternoon. Two of them were hired during the questions.",
    "The barbecue had a safety plan, an owner and a rollback. The sausages were excellent.",
  ],
  autumn: [
    "The heating came on. So did a smell that can only be described as historical.",
    "A conference deadline is near. The kitchen has run out of everything with sugar in it.",
    "Leaves blocked the air intake. For one afternoon the servers depended on a person with a rake.",
    "Somebody came to the Halloween party as a graph with no labels. Several people had to sit down.",
    "The clocks went back. The experiment log has the same hour twice, and the second one went better.",
  ],
  december: [
    "The office tree is decorated with old network cards. It is the best-connected tree in the city.",
    "Secret Santa was assigned with a random seed. Everybody drew the same person, who has had a wonderful day.",
    'The end-of-year slides open with "what a year" and do not say which kind.',
    "The code freeze has begun. Somebody is standing outside it with a very small, very urgent change.",
    "The Christmas party has a quiet room. It is full, and everybody in it is talking about optimisers.",
    "Somebody is running one last experiment before the holidays. They said so last week as well.",
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;
