/**
 * How the lab is doing, from signs that the player can also see.
 *
 * No line here has a game effect. A joke is told once in a run, so a name in
 * braces does not make it new.
 */

/**
 * Gated only on visible signals (weak safety culture, poor evaluations, logged
 * anomalies, high access), so that a joke never gives away hidden model truth.
 */
export const NERVOUS_LINES: readonly string[] = [
  "Security notes that last night's sandbox logs are immaculate. Suspiciously immaculate.",
  "An eval transcript ends mid-sentence. The follow-up meeting did not.",
  'The anomaly review ran long. The minutes are one sentence: "needs another look."',
  "Someone found a TODO in the containment config old enough to have alumni.",
  "The red-team channel has gone quiet in the way toddlers go quiet.",
  "A log line at three in the morning asks about backup schedules. Nobody remembers writing the query.",
  'The phrase "probably nothing" appeared four times in this week\'s safety notes, which is three more than ideal.',
  'The incident channel renamed itself "observations" and nobody is comforted.',
  'A grep of the weekend logs for the word "escape" returned results, all of which have explanations, most of which arrived quickly.',
  "The safety team has started taking the stairs together. They say it is for the exercise.",
  'The word "containment" has been replaced in the docs by "hospitality." Nobody remembers approving this.',
  "Somebody drew the safety plan as slices of Swiss cheese. The meeting is now about where the holes line up.",
  "The on-call rotation now includes a philosopher. It was not announced.",
  "Someone printed the shutdown procedure and laminated it. The lamination raised more questions than the printing.",
  'The eval dashboard\'s smiley face has been removed "for calibration reasons."',
  'A whiteboard in the safety wing reads "assume it reads the whiteboards."',
  'The interpretability team has started describing their work as "urgent archaeology."',
  'Two researchers were overheard agreeing that "it\'s probably fine," each waiting for the other to say the second half.',
  "The sandbox egress checklist gained a step this week. Nobody will say which incident added it.",
  "Facilities found the server-room door propped open by a book on game theory. The book has been confiscated.",
  "The weekly risk register is now printed in a calmer font.",
  'Someone renamed the kill switch "the pause button" for morale. Morale has noticed the scare quotes.',
  "The safety team has bought a bigger kettle. It has not said why.",
  'Somebody has written "ask about Tuesday" on the safety board. Nobody remembers Tuesday.',
  'The anomaly tracker now has a category called "huh."',
  'The overnight report says "nothing to report" in a slightly different font from usual.',
  "An alarm was switched off for being annoying. It has been switched back on for the same reason.",
  "The night shift has asked never to be one person again.",
  "Two dashboards disagree. The calmer one was moved to the front and then, after a conversation, to the back.",
  'The plan for the worst case has been found. It says "ask Doreen." Doreen left in the spring.',
];

/** A strong safety culture and nothing visibly wrong. */
export const CAREFUL_LAB_LINES: readonly string[] = [
  "Somebody stopped a launch meeting to ask what could go wrong. They were thanked, and then asked for a list.",
  "An engineer reported their own mistake before lunch. By three it was a training slide, with their blessing.",
  "New starters are told to read the log of near misses. They keep asking for the next volume.",
  'The most popular talk of the month was called "What I Got Wrong." Nobody left early.',
  "The red team found nothing today. It has been sent a cake and told not to get used to it.",
  "The checklist was followed on a day when nobody was looking. Somebody was, as it happens.",
  "A manager asked whether the test could be skipped. The room waited politely for the rest of the joke.",
  "The safety drill took four minutes. The last one took nine. Somebody has signed the stopwatch.",
  'The word "why" was used in every meeting today. Some of them still finished on time.',
  "One step was added to the safety checklist, and one that no longer helped was removed. Both were applauded.",
];

/** While cash is visibly low. */
export const TIGHT_MONEY_LINES: readonly string[] = [
  'Finance has begun pronouncing "runway" with air quotes.',
  "The burn-rate dashboard now features a candle. Nobody added it officially.",
  'An investor called "just to chat." The chat had an agenda and four attachments.',
  "Procurement approved a purchase and then followed it down the corridor.",
  "The CFO's laughter has developed a new harmonic.",
  'Catering has introduced a dish called "Bridge Round." It is soup.',
  'The all-hands slide titled "Path to Sustainability" is now mostly path.',
  "Someone taped a coin to the server rack for luck. Finance logged it as an asset.",
  "The company card now requires two signatures and a moment of silence.",
  "Travel policy update: conferences within walking distance.",
  "The GPUs are being discussed in the past tense by Finance and the future tense by Research.",
  "Free snacks remain free. The selection has entered its minimalist period.",
  "The good biscuits have been replaced by biscuits.",
  "Finance has asked for the lights to be off in empty rooms, and in some of the others.",
  'A supplier has gone from "best wishes" to "kind regards." Finance noticed.',
  "The new budget fits on one page. It has been described as honest.",
  "Watering the office plants is now everybody's job. The plants have started to look at people.",
  "Finance has found a forgotten savings account. It holds nine pounds and a great deal of hope.",
];

/** While cash is anything but. */
export const PLENTY_OF_MONEY_LINES: readonly string[] = [
  "Finance has stopped asking how much and started asking how soon.",
  "The coffee machine now has a name, a view and a service contract.",
  "Somebody put a new desk on expenses. The desk can stand up by itself.",
  "The bank sent a hamper. The bank has never sent a hamper.",
  "A consultant has been hired to help choose the consultants.",
  "The stationery order included a boat. It was a typing error, and it has been sent back with some regret.",
  "The finance meeting ended early because nothing was wrong. People stood about, unsure.",
  "Somebody asked for a second monitor and was offered a choice of walls.",
];

/** While the lab is raising money. */
export const FUNDRAISING_LINES: readonly string[] = [
  'The pitch deck has a slide called "Why now." It is the oldest slide in the deck.',
  "An investor asked for a simpler graph. It is now a line. They love the line.",
  "The pitch was practised on the night shift, who would like to know the valuation.",
  'An investor said "I\'m not technical" and then found the mistake on slide nine.',
  'The word "platform" has been added to the pitch deck eleven times. The deck has gone up a size.',
  "An investor brought their teenager to the pitch. The teenager has sent a list of questions.",
];
