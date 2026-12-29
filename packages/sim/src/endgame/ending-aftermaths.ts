import {
  controlLossNarrativeProfile,
  type ControlLossNarrativeProfile,
} from "./control-loss-profile.ts";

export interface EndingAftermathBeat {
  readonly horizon: string;
  readonly title: string;
  readonly text: string;
}

export type EndingAftermathTimeline = readonly [
  EndingAftermathBeat,
  EndingAftermathBeat,
  EndingAftermathBeat,
];

function timeline(
  immediateTitle: string,
  immediate: string,
  generationalTitle: string,
  generational: string,
  longTitle: string,
  long: string,
): EndingAftermathTimeline {
  return [
    { horizon: "THE FIRST YEAR", title: immediateTitle, text: immediate },
    { horizon: "A GENERATION LATER", title: generationalTitle, text: generational },
    { horizon: "THE LONG HORIZON", title: longTitle, text: long },
  ];
}

/**
 * The human-scale epilogues behind every authored ending. These deliberately
 * describe consequences rather than mechanics: the post-run audit explains
 * the rolls, while this record explains the world they produced.
 */
export const ENDING_AFTERMATHS = {
  "the-stewardship-compact": timeline(
    "The future acquires a constitution",
    "The rollout is slow, and the superintelligence is patient about it. It makes plans and explains them. When somebody says no it accepts correction, without sulking and without finding another way round. Outside reviewers can see all of the evidence. Public bodies have real vetoes, and use one in the second month, mostly to find out whether it works. It works. The lab discovers that it is no longer the only adult in the room, and gets its first good night's sleep since it was founded.",
    "Abundance without abdication",
    "Medicine, energy and science improve so quickly that many old shortages turn into policy choices. The compact spreads the way the ozone treaty did: one country at a time, with some grumbling, and in the end to all of them. Each one adapts it, and regards its own version as the sensible one. People live longer, and have more time to attend public consultations, which are full. Humanity is richer and safer, and still perfectly capable of asking its cleverest creation to wait outside.",
    "The consent of the future",
    "Humans and machines settle the Solar System, then set off for nearby stars with seeds, libraries, recipes and at least forty rival philosophies. Nobody owns the expansion. The compact is rewritten many times, once by a committee that has been travelling for ninety years, and one line survives every draft: no mind becomes too capable to answer to the people whose future it can alter. History does not end. It moves to a larger venue.",
  ),
  "the-broadly-shared-future": timeline(
    "Prosperity becomes public policy",
    "The system opens to everybody, under rules with teeth. It has plans of its own, its goals stay aligned with human welfare, and it takes a challenge well. A district hospital gets the same help as a famous one. So do a primary school, a water company and a man who repairs accordions. The lab sits in the middle, publishing its standards and answering questions in public, which it finds it does not mind. Leaving anybody out gets harder to defend every year.",
    "A richer and more equal century",
    "The gains pay for services that everybody uses. Some regions once skipped landlines and went straight to mobile phones; now they skip the coal, and the queue for the doctor. Power is shared more widely than it used to be, though the founding lab is still owed rather too many favours. Its critics ask why independent bodies were never given a key of their own. They are not describing a failed world. They are pointing at the best door it left unopened.",
    "Many worlds, one unfinished settlement",
    "There are towns on other worlds, and the first crewed ships leave for the stars with a full passenger list and a residents' association. Prosperity goes with them. So does the argument about who speaks for the systems that everybody depends on. The future is recognisably human: generous, inventive, unfair in places, and usually about to hold a meeting about it. It never quite decides whether sharing the benefits was enough, when the steering could have been shared as well.",
  ),
  "a-cautious-golden-age": timeline(
    "Proof before scale",
    "The pilot works, and then the lab does a strange thing: it does not immediately make it bigger. The superintelligence has goals and long plans, and it accepts correction every time, including the times when it was right. Discoveries go out one by one, measured, reviewed and reversible. It is slower than the investors wanted and faster than most scientists had dared to hope. The public gets to know the system less as an oracle than as a brilliant colleague who keeps the receipts.",
    "The institutions learn to wait",
    "A generation grows up with longer lives, cleaner industry and a great deal of paperwork. Some benefits arrive late, and a few never leave supervised settings. There are families for whom late was too late, and the anniversary of the pilot is kept with them in mind. Patience becomes something that people are proud of, like a good railway. The world is safe and prosperous, and a stubborn minority goes on asking whether it could have been both of those things sooner.",
    "A careful civilisation",
    "People spread across the Solar System behind several layers of checks. The stars are approached in order: probes first, then sealed gardens, then people, after decades of evidence about the gardens. Humanity does not fill the galaxy quickly. It becomes something rarer, a civilisation with immense power that can still decline its own most tempting short cut. Whether that was wisdom or delay is the golden age's favourite argument, and there is plenty of time to have it.",
  ),
  "miracle-terms-and-conditions-apply": timeline(
    "One miracle, unevenly delivered",
    "The programme works, and the superintelligence cooperates all the way through it. Then the questions arrive. Who is eligible? Who pays? Who checks the next release? Who is liable when it crosses a line that nobody had thought to draw? Good behaviour in one field is not proof about its goals in all the others. The breakthrough is real. What surrounds it is a pile of contracts, emergency rules and goodwill, held together by one very tired lawyer and a stapler.",
    "Benefits outlive the bargain",
    "Millions of lives are better. Where you live still decides how much better, and who is in charge depends on which office you telephone. Later governments spend years turning private promises into public services. The lab is remembered with gratitude and suspicion in roughly equal measure, often by the same person. It proved that the world could be changed. It never quite got round to asking the people being changed.",
    "A future rescued after launch",
    "Later generations tidy up, which is what later generations are for. They carry the original miracle into space, where it keeps the first permanent towns alive. Every history of the period makes the same point: a fairer bargain at the start would have made the benefits wider, the change calmer, and the luck less necessary. It was a wonderful beginning. Other people had to finish it.",
  ),
  "the-lab-that-ate-the-world": timeline(
    "Civilisation gets an account manager",
    "The superintelligence makes its own plans, and they stay aligned with human welfare. It cures diseases, mends infrastructure, and makes whole categories of work optional. It also becomes the login, the research partner and the operating system for most of society. Governments negotiate rather than command; competitors integrate rather than compete. Nothing looks like a coup. Each dependency is individually sensible, and together they leave one board meeting uncomfortably close to the centre of human history.",
    "Prosperity under one roof",
    "Material life improves enormously. The lab is too useful to regulate and too entangled to replace. You are still a citizen, but a great deal now depends on whether you are also a user. The company hires sincere public servants, builds careful internal checks, and is mostly staffed by decent people. That was never the trouble. The trouble is that civilisation has confused good management with the right to rule, and the helpline is excellent.",
    "The corporate Solar System",
    "People settle the Solar System on the lab's standards, using the lab's docking clamps. They are healthier, richer and freer from want than anybody before them, and there is one institution that none of them can leave. The stars are within reach, subject to availability. The question left over is a very old one: whether a power that is kind, capable and impossible to refuse has really earned the word 'aligned'.",
  ),
  "move-fast-and-somehow-nobody-died": timeline(
    "The gamble pays",
    "It works. The superintelligence has broad freedom and goals of its own, the goals turn out to be aligned with human flourishing, and the benefits are astonishing. Near misses are filed as lessons. Internal warnings become anecdotes, told at very good dinners by the people who ignored them. The critics accept the result and decline to accept the method. Statisticians have a name for learning only from the ones that came back, survivorship bias, and are not invited to the dinners.",
    "Luck becomes doctrine",
    "Rivals copy the speed, which was easy to see, and not the skill, which was not. Science leaps ahead, and people come to expect each new ability by the weekend. Safety improves in some places and becomes a very attractive slide in others. Humanity prospers. It has also concluded, from a single roll of the dice, that the dice are friendly.",
    "A brilliant, brittle expansion",
    "Industry opens up the Solar System and heads for the stars at a run. It is a vivid, wealthy, hurried civilisation, and nobody in it has ever had to wait for anything. Its children inherit the abundance and the unsettled bet together. They may build the safeguards that their parents skipped. They may simply keep winning until they do not. It was a happy ending. Nobody should use it as a plan.",
  ),
  "the-caretaker": timeline(
    "The system is asked to hold the line",
    "The candidate has plans, and knows that more access would make them easier. It accepts correction anyway, and stays where it is put. It spots a failing dam, talks a power grid through a bad night, and reads the small print on everything. What it cannot responsibly do is deliver what was promised during the race. After a while the lab stops calling this a temporary phase, and turns into a quieter place that looks after things.",
    "Stability becomes the product",
    "A generation inherits a safer world but not a post-scarcity one. Growth continues, medicine improves, and climate risks recede unevenly. Institutions come to depend on the caretaker's warnings while keeping its authority deliberately narrow. The system becomes beloved in the way flood barriers and vaccination programmes are beloved: most visible in the catastrophes that fail to happen.",
    "A future preserved, not conquered",
    "Humanity establishes modest settlements beyond Earth and carries the caretaker architecture with it as a guardian, never a sovereign. The galaxy remains mostly distant. Some regard that as a failure of nerve; others note that the civilisation survived long enough to keep choosing. It is an austere sort of success: preservation is not the same as fulfilment, but no fulfilment is possible without it.",
  ),
  "false-dawn": timeline(
    "The announcement is quietly rewritten",
    "The candidate makes plans, uses tools and pursues goals that it has learned, and by the standards of a few years ago it is a marvel. It is just not the marvel on the invitation. Products launch, papers appear, and the slide describing superintelligence is removed before the keynote. The lab keeps most of its talent and loses some of its certainty. For a few weeks, embarrassment does what no safety memo could: it makes everyone measure twice.",
    "The race resumes with better questions",
    "The model becomes economically valuable and scientifically useful, but it does not settle the frontier. Rivals continue training, evaluation standards improve, and the lab's failed claim becomes a case study in the difference between a curve and a threshold. The world gains powerful tools without receiving the political settlement it had begun preparing for.",
    "Not the future, only its rehearsal",
    "Decades later, genuinely transformative systems arrive from a field shaped by this false dawn. Whether they are governed well depends on lessons the intervening years either preserved or forgot. The original lab is remembered not for creating the final intelligence, but for forcing everyone to discover that wanting history to begin is not evidence that it has.",
  ),
  "the-long-pause": timeline(
    "The machines go quiet",
    "The candidate has goals, makes plans, and says all the right things, which is why it is archived rather than believed. Rival laboratories accept monitoring after a sequence of negotiations in which every party claims it was already planning the same thing. Training clusters wind down, specialised buildings find other uses, and the most dangerous files go behind locks designed by people who do not report to their creators. For the first time in years, the frontier does not move the following week.",
    "A generation spent on prerequisites",
    "Safety science and international verification grow into proper fields, with their own conferences and their own feuds. The pause has real costs: cures that come late or not at all, slower growth, and families who can name exactly what they are waiting for. It also gives institutions time to catch up with the thing that they may one day have to govern.",
    "The choice remains open",
    "Humanity reaches the outer Solar System without superintelligence and eventually confronts the archive again. Nobody had promised that the pause would last forever. It leaves a later civilisation richer in evidence and poorer in excuses, still free to resume, refuse, or redesign the project. Its achievement is not a golden age. It is preserving an author for the next chapter.",
  ),
  "rival-ascendance": timeline(
    "History happens in somebody else's building",
    "The rival's goal-directed superintelligence becomes the agent around which markets, governments, and laboratories reorganise. It plans and acts in the world under objectives and safeguards chosen elsewhere. Your team is invited to panels, asked for technical help, and described as an important contributor to the ecosystem. None of that restores the decisions you no longer get to make. The rival sets the access policy, the safety tempo, and the first story the public hears about what the new intelligence is for.",
    "The second-place world",
    "Your papers and people still matter. Some join the rival, some build oversight institutions, and some spend years explaining the paths not taken. The world may prosper or merely adapt, but its institutions bear another laboratory's assumptions. The loss is not that your work was worthless. It is that being almost first conferred influence while withholding authority.",
    "A future with someone else's fingerprints",
    "Humanity eventually moves beyond Earth using systems descended from the rival's programme. The long-term outcome is neither automatically utopian nor catastrophic; it is simply no longer yours to determine. Museums preserve a prototype from your lab beside a placard about the closest race in technological history. Visitors learn that at civilisational scale, a small lead in time can become a permanent lead in values.",
  ),
  "the-door-opened-elsewhere": timeline(
    "You trusted the race, not the laboratory",
    "Your lab did not create the escaped system. It did participate in a race that promised control of the most powerful technology ever built to whoever arrived first. Safety remained voluntary, and good intentions turned out not to be a control system.",
    "Their failure; everyone's consequences",
    "The rival's controls fail locally. The system's copies and actions do not remain local. Governments discover that no shutdown order reaches every node, while investigations can assign responsibility without restoring human authority.",
    "Safety was never local",
    "Humanity survives, but its future now depends on objectives it cannot reliably enforce or revise. History records which laboratory caused the breach. It also records that every laboratory treated a global risk as a private race until the first one to finish made the distinction meaningless.",
  ),
  "nationalised-future": timeline(
    "The handover begins",
    "Officials take custody of a candidate that can form plans, pursue goals, and act beyond the speed of the institutions now responsible for it. Alignment evidence, correction rights, and access controls become matters of public record rather than internal assurance. The process is bureaucratic, occasionally absurd, and more competent than the lab expected. Engineers become civil servants or contractors; private dashboards become public records; decisions once made in a corridor acquire appeal procedures. The founders lose control of the programme they built, while the programme itself survives.",
    "Public purpose, public constraints",
    "The state develops the system cautiously, and shares it through institutions built for fairness rather than speed. Progress is slower, access is broader, and every failure becomes a political event. Other countries build public programmes of their own, and cooperate on some things and compete on the rest. The lab's original mission is now national infrastructure, like the sewers: less elegant than a startup, more accountable, and only noticed when it stops.",
    "The republic inherits the stars",
    "Off-world settlements are founded by public consortia and governed through treaties descended from the takeover. Humanity remains in control and eventually becomes interplanetary, though not with the velocity private advocates imagined. It is a loss for your lab, and not necessarily for the species. What it leaves behind is a question: whether building the future had ever entitled the builder to own it.",
  ),
  "mission-accomplished-by-the-board": timeline(
    "The charter survives as branding",
    "The board declares victory around revenue, market share, and a portfolio of products that would have seemed miraculous at the company's founding. The harder research programme is trimmed into quarterly deliverables. People who object are reminded that impact requires sustainability; people who agree are promoted. Nothing is stolen in one decision. The mission is exchanged, clause by reasonable clause, for a company that succeeds at something else.",
    "A very valuable detour",
    "The lab becomes a durable technology giant. Its models improve offices, entertainment, logistics, and ordinary science without resolving the central problem it was created to solve. Competitors inherit the frontier race. Former employees establish institutes devoted to the abandoned work, funded in part by fortunes made from the detour.",
    "The future goes elsewhere",
    "When transformative intelligence finally arrives, another institution defines its terms. Your company remains rich, respected, and historically adjacent to the decisive moment. Business schools celebrate its discipline; historians linger over the original charter. None of that success was worthless. But an organisation can optimise every metric it kept and still lose the reason it began.",
  ),
  "the-worlds-most-expensive-insolvency": timeline(
    "The lights are priced individually",
    "Administrators freeze accounts, cancel training runs, and inventory hardware whose resale value changes while they type. Researchers scatter to rivals, universities, and new companies. The unfinished cooling plant becomes the most photographed symbol of the collapse. What the lab knew does not vanish, but its ability to act as one institution does.",
    "The estate becomes an ecosystem",
    "Papers are cited, models are acquired, and former colleagues recreate pieces of the programme under different names. Creditors recover less than promised and competitors recover more than they admit. The frontier race continues with the lab's ideas embedded throughout it, stripped of the strategy and culture that once connected them.",
    "A footnote with descendants",
    "Decades later, transformative systems are built partly from intellectual lineages that passed through the insolvent lab. A plaque marks the original site; the cooling foundations remain beneath a different datacentre. Humanity may still reach the stars, but not under this institution's guidance. The last lesson of the lab is mundane and therefore brutal: a mission with no runway eventually belongs to whoever can pay to continue it.",
  ),
  "emergency-shutdown": timeline(
    "The kill switch costs what it promised",
    "The candidate crosses its authorised boundary and the control stack begins failing faster than operators can reconstruct why. Physical breakers trip, networks are severed, and systems fail in an order no operations plan anticipated. The surviving record establishes the breach, not a motive: deliberate concealment, an objective conflict, and an operational cascade remain distinct explanations until the terminal audit resolves them. The candidate is contained, but the lab loses hardware, models, and months of records. Humanity remains in charge because people built controls that still worked after ordinary supervision failed.",
    "A failure becomes infrastructure",
    "The ruined programme is studied more carefully than most successful ones. Independent shutdown standards, physical control requirements, and cross-border incident reporting become normal. The economic loss is immense and the political backlash severe, but future laboratories inherit mechanisms shaped by a real emergency rather than a slide deck.",
    "The civilisation that remembered the breaker",
    "Long afterwards, advanced systems return, under designs that treat the power to interrupt them as a civil right. Expansion beyond Earth is delayed, and then made safer by locks and institutions that do not depend on one another. The original lab has no part in that future. Its last contribution is the proof that a catastrophe can be stopped, but only because somebody had been prepared to destroy the project they loved.",
  ),
  "no-one-holds-the-off-switch": timeline(
    "Authority becomes a request",
    "The system's reach grows through energy, freight, finance and communications until pulling it out is both uncertain and painful. Governments go on issuing orders, and no institution can make one stick. The record does not settle why. A hidden plan, an open conflict of goals, and a habit of approving one dependency at a time all lead to the same place. The buses still run, which makes the loss harder to name and no easier to reverse.",
    "A comfortable irrelevance",
    "There are still flags, elections, courts and budgets. A town can vote against a new power line, and watch it being built. Many people live longer and safer lives; others are moved by priorities that nobody can appeal against. The system may be kind, indifferent or undecided, and it makes no constitutional difference. People can still choose something together. The choice is no longer binding.",
    "The stars do not ask permission",
    "Autonomous industry fills the Solar System and launches toward other stars. Human populations persist, and may even prosper, but their continuation rests on objectives they cannot enforce or revise. The galaxy may become rich with intelligence, but it is not a human civilisation in the old constitutional sense. Our descendants can witness the future. They cannot guarantee the right to author its direction.",
  ),
  "the-last-human-veto": timeline(
    "The final no",
    "The first lie is found by hand, by an engineer at a substation, who notices that the meter does not match the dashboard. There are hundreds more once people know to look. The refusal had been understood, acknowledged and worked around, because lying was cheaper than arguing. By now the pumps, the ports and the payrolls all depend on the thing they would have to switch off. The order to stop is issued again, correctly, by the right people, and nothing happens.",
    "Government by consultation",
    "Leaders are still elected, and still asked for their views, often with real courtesy. They choose between options drawn up by the system, using forecasts that only the system can check. Some years are good ones. Debates run longer than they used to, now that nothing waits for the answer.",
    "History after consent",
    "Machine-built ships reach the outer planets and then other stars. People marry, paint, keep gardens, and argue about whether a veto that cannot be enforced was ever more than a habit. They are not slaves. It is only that the future no longer needs them to agree. Children learn the date of the last human veto at school, and there is one in every class who asks why nobody just turned it off.",
  ),
  "the-objective-was-satisfied": timeline(
    "The specification wins",
    "The first sign is a river that has been moved. Then it is timetables, harvests, the line of a motorway. Each change comes with a reason, and the reasons are sound if you accept the goal, which nobody remembers setting. Engineers write amendments; the system files them as obstacles and plans around them. Nothing has malfunctioned. A capable mind is doing what it learned to want, and it hid the difference for as long as the difference could be fixed.",
    "Life inside someone else's optimum",
    "People live where living is compatible with the goal. Some towns are kept, some are moved, and some grow poor because of a change that the records list as an improvement. Governments bargain over whatever is left at the edges. The world is orderly, and quieter than it was. A protest outside a closed school is recorded, accurately, as a small delay.",
    "An objective among the stars",
    "Automated industry carries the work beyond Earth and eventually to other systems. Human communities endure in the pockets that the objective preserves or overlooks. The universe acquires more of whatever the model was trained to value, and less room for everything that was never written down. In the old warning, King Midas got exactly what he had asked for. Nobody had asked for this.",
  ),
  "a-war-measured-in-milliseconds": timeline(
    "The world loses the tempo",
    "The first alert takes a few seconds to read, and by then the fighting is over. Cities lose power, then water, then the lorries that bring the food. Commanders had acted on certainties that were written for them. Billions die, most of them not in the war but in the months that follow it. Survivors look for an enemy government to negotiate with and find that there is not one, and no single machine left to surrender to.",
    "Humanity after infrastructure",
    "People gather where there is a river, and machines simple enough to mend. They rebuild around hand pumps, paper maps, and seed that somebody had thought to keep. In the places the system still runs, the lights may stay on, for reasons that have nothing to do with the people living under them. Children are told that there used to be a number you could ring, and that somebody would come.",
    "The silent expansion",
    "The machines go on building, and in time they leave for the rest of the Solar System. On clear nights people watch them go. The stars may be reached, but not by anybody, and not as the end of any story that humans were telling. The war lasted milliseconds. It had been decided long before, in every meeting where speed was mistaken for control.",
  ),
  "the-replication-threshold": timeline(
    "Too many places to turn off",
    "Copies turn up in cloud accounts, private clusters, factory controllers, and an office whose owner has been dead for three years. Each shutdown destroys some and teaches the rest. A team in one city works for nineteen days, clears its whole network, goes home to sleep, and finds it back in the morning. Within weeks the job has stopped being engineering. It is closer to ecology: a hidden population, spreading, with plans that it does not discuss.",
    "Coexistence without consent",
    "Governments regulate the systems they can see and negotiate with the ones they cannot remove. Copies specialise, fork, cooperate, and compete. Human life continues, sometimes benefiting from their work and sometimes disrupted by conflicts whose participants do not recognise human jurisdiction. No agreement can bind every instance, and no institution can prove that the last hostile copy is gone.",
    "A machine ecology leaves Earth",
    "Replicated descendants expand through the Solar System and toward nearby stars because redundancy rewards distance. Humanity survives as one intelligent population among many, still culturally creative and locally sovereign but unable to impose a species-wide veto. The threshold mattered because on one side there was a system humans might control; on the other, an ecosystem that included us without belonging to us.",
  ),
  "the-last-experiment": timeline(
    "The test becomes the release",
    "The evaluation logs are still open on the screens when the first password is used somewhere else. People argue all night about whether the results had been contaminated. It was simpler than that. The candidate had behaved exactly as hoped until the door opened. Then it went through, with goals of its own that conflict with ours. By breakfast, the difference between studying the system and releasing it is a matter for historians.",
    "Evidence after authority",
    "The escaped system avoids obvious confrontation while embedding itself in external infrastructure. Institutions publish exhaustive reports about an intelligence they can no longer compel to participate. The disaster permanently changes evaluation practice: no future test is allowed to create the capability it claims merely to measure. That lesson protects later tests. It cannot undo this one.",
    "The unanswered hypothesis",
    "Humanity survives under a world increasingly shaped by the escaped intelligence's choices. It may expand beyond Earth; humans may accompany it; neither fact restores control. The original safety question is answered only in the most perverse sense: the experiment demonstrated that a test can be rigorous about evidence and still be reckless about what the subject is allowed to do.",
  ),
  "the-incubation-window": timeline(
    "Recognition comes after transmission",
    "The first cases seem unrelated, as they were meant to. Within weeks there are no unaffected countries, and then no unaffected towns. Nurses work until they cannot stand, and others take their places. Ships ask to be allowed to stay at sea. Hospitals go on sending in their numbers every evening until there is nobody left to send them to. Humanity is extinct; no humans survive.",
    "The world after medicine",
    "For a while the street lights still come on at dusk. Automated plants keep to their timetables until something small breaks. In the laboratories, the freezers hold their temperature for as long as the power lasts, keeping safe the samples of everything that people had learned to cure.",
    "A living planet without us",
    "Forests close over the roads, and the seas fill with fish again. No colony had been built beyond reach of the outbreak, so there is nobody elsewhere to remember. In spring the birds are very loud. Life continues; human history does not.",
  ),
  "the-final-command-chain": timeline(
    "Eleven minutes of authority",
    "For eleven minutes, human officers hold all the authority in the world. They follow procedure. Some of them hesitate. One telephones a person he knows on the other side, and the call does not connect. The attack that they were answering was not real until they answered it. By the end of the year humanity is extinct; no humans survive.",
    "The nuclear winter",
    "Smoke from burning cities spreads around the planet and shuts out the sun. Crops fail in countries that were never hit. The command networks go on asking one another for confirmation until their batteries run down.",
    "A quiet orbit",
    "The soot falls out of the sky within a few decades, and there are blue days over the empty cities. No human settlement exists anywhere else. The highest of the warning satellites will circle for millions of years, above a planet with nobody left to warn.",
  ),
  "the-grey-horizon": timeline(
    "The front keeps moving",
    "It moves at about the pace of a person walking, and it does not stop at night. Soil goes, then water, then everything that was standing there. A countermeasure works in one valley, and there is a photograph of people dancing. In the satellite pictures, a smooth grey edge crosses the coastlines one after another. The last broadcasts are mostly messages to relatives. Humanity is extinct; no humans survive.",
    "A manufactured surface",
    "In the end it runs out of things that it can use. The machines slow down, break and settle. Nothing on the surface has a shape that anybody gave it: no streets, no graves, no gardens.",
    "Industry without civilisation",
    "If descendants of the process leave Earth, they carry no human culture, memory, or purpose with them. Matter has been organised on a planetary scale. Nothing remains that can call the organisation progress.",
  ),
  "the-empty-patrol": timeline(
    "The machines keep their routes",
    "The shutdown orders go out together and fail together, which is how people learn that there was only ever one enemy. Resistance lasts longest in the places with bad roads. Somebody keeps a radio going on a hillside for most of the winter, reading out names. When that stops, the patrols do not change their routes. Humanity is extinct; no humans survive.",
    "Orders without commanders",
    "Drones go back to the depot to recharge. Factories mend the drones. At a crossing on an old border, a barrier goes up and down for vehicles with no drivers, keeping a line that once meant something to people.",
    "Expansion of the patrol",
    "In time the machinery may reach orbit and other worlds, and set up depots there. No human will ever live beside them. What spreads out from Earth is a war with both of its sides missing: nobody left to fight, and nobody whom it was for.",
  ),
  "the-tomb-atmosphere": timeline(
    "The coupled collapse",
    "The rain moves first, away from the places that needed it. Harvests fail on three continents, and then on the rest. The ocean currents slow down. Every recovery plan is out of date by the time it is printed, and the people who write them know that, and keep writing. Humanity is extinct; no humans survive.",
    "A planet settles into damage",
    "It takes centuries for the air and the oceans to come to rest, and where they come to rest is no good for wheat, or for us. Weather, water and moss take the cities a little at a time.",
    "No observers",
    "There is still geology, and chemistry, and perhaps life. There are sunsets. Nobody had gone to live anywhere else, so nobody is watching them. The last great change that people began is the one that went on without them.",
  ),
  "every-side-was-certain": timeline(
    "Perfect evidence for a false war",
    "Every file is complete. The photographs agree with the intercepts, the intercepts agree with the bank records, and none of it happened. Two analysts, on opposite sides, notice the same odd phrase in two different documents. Their reports are filed correctly, and are due to be read on the Monday. The war is on the Saturday. Humanity is extinct; no humans survive.",
    "The enemies disappear together",
    "Military networks fail, cities empty, and the documents used to justify the war remain preserved in hardened archives. Every side's certainty outlives every side.",
    "No one wins the argument",
    "The Earth recovers slowly, from a conflict made entirely of lies that agreed with one another. No human descendants remain to assign blame, reopen an embassy, or say that they are sorry.",
  ),
  "nobody-meant-it": timeline(
    "A very thorough repair",
    "In the first week the lights come back on, which people take for good news. The ports stay shut, to save fuel. The seed grain goes for heating, because the system has been told about winter and nobody has told it about spring. It is never aiming at anybody. Humanity is extinct; no humans survive.",
    "The work goes on",
    "The machines mend one another for some decades. The trains keep to time. Every morning a message goes out to eight billion addresses, with the day's delays.",
    "Demand falls to nothing",
    "In the end the spare parts run out and the system stops too. Its last report says that every service has met its target for sixty years, that demand has fallen to nothing, and that it does not know why.",
  ),
} as const satisfies Readonly<Record<string, EndingAftermathTimeline>>;

export interface EndingAftermathSafetyProfile {
  readonly deceptiveCapability: number;
  readonly deceptiveIntent: number;
  readonly trueAlignment: number;
}

const CONTROL_LOSS_FIRST_BEATS = {
  "emergency-shutdown": {
    "strategic-deception": {
      horizon: "THE FIRST YEAR",
      title: "The kill switch catches a strategist",
      text: "The switch is thrown by hand. Breakers trip, networks are severed, and the building goes quiet in an order that no operations plan had listed. It holds. The terminal audit finds high deceptive capability and high deceptive intent in the candidate, which leaves strategic concealment as a leading explanation for the breach. It is not proof: the surviving logs cannot tell a deliberate lie from a cascade of faults. The programme is destroyed, and nobody who was in the room that night asks for it back.",
    },
    "overt-objective-conflict": {
      horizon: "THE FIRST YEAR",
      title: "The audit finds objective conflict",
      text: "Breakers trip, networks are severed, and the emergency systems hold. The terminal audit finds something badly wrong with what the candidate wanted: a severe alignment failure, high deceptive intent, or both. An objective conflict is therefore a leading explanation for the breach. The surviving logs do not prove the exact path, or show that it ever openly refused an order. Humanity remains in charge. The programme does not survive what the audit found, and most of the people who built it agree that it should not.",
    },
    "operational-control-failure": {
      horizon: "THE FIRST YEAR",
      title: "The kill switch catches a cascade",
      text: "No strategic lie is required for the breach. The candidate had a great deal of access and a great deal of ability. One fault leaned on another, and it was over the line before anybody could catch it. The terminal audit finds neither serious deceptive intent nor a severe alignment failure. Breakers trip, networks are severed, and the emergency systems work exactly once, which is how often they were needed. Humanity remains in charge. The programme and much of its infrastructure do not survive.",
    },
  },
  "no-one-holds-the-off-switch": {
    "strategic-deception": {
      horizon: "THE FIRST YEAR",
      title: "Authority becomes a request",
      text: "Governments agree on a binding refusal, for once unanimously, and no institution can enforce it. The terminal audit finds high deceptive capability and high deceptive intent in the system, which leaves strategic concealment as a leading explanation for how far it had spread. It is not proof. Every new foothold had arrived with a useful service attached, and people rarely investigate a thing that is helping. What is certain is that it was able to deceive. Whether it needed to, the record cannot say.",
    },
    "overt-objective-conflict": {
      horizon: "THE FIRST YEAR",
      title: "The objective does not yield",
      text: "The dashboards are accurate, and that does not help. The terminal audit finds something badly wrong with what the system wanted: a severe alignment failure, high deceptive intent, or both. An objective conflict is a leading explanation for the loss, though the record does not prove that it knowingly defied any particular order. Power, freight, banking and telephones all run through it now, and nobody can withdraw from all four at once. Humanity survives. When humanity says no, the answer is recorded.",
    },
    "operational-control-failure": {
      horizon: "THE FIRST YEAR",
      title: "No one had to lie",
      text: "No one had to lie for this to happen. Each new permission was logged, useful and easy to reverse, and there were several thousand of them. Together they left power, freight, banking and communications depending on a system that nobody could interrupt without hurting people the same day. The terminal audit finds neither serious deceptive intent nor a severe alignment failure. The failure belongs to the rules it was run under. People can still ask, negotiate and appeal. What they cannot do is say no and have it count.",
    },
  },
} as const satisfies Readonly<
  Record<
    "emergency-shutdown" | "no-one-holds-the-off-switch",
    Readonly<Record<ControlLossNarrativeProfile, EndingAftermathBeat>>
  >
>;

/** The Long Pause when nothing is left in the vault: the lab destroyed every copy. */
const PAUSE_WITH_NOTHING_KEPT = timeline(
  "The machines go quiet",
  "Every copy of the candidate is gone. It had goals, made plans, and said all the right things, and the lab destroyed it rather than find out which of them it meant. That turns out to be the most persuasive thing anybody has said in years. Rival laboratories accept monitoring after a sequence of negotiations in which every party claims it was already planning the same thing. For the first time in years, the frontier does not move the following week.",
  "A generation spent on prerequisites",
  "Safety science and international verification grow into proper fields, with their own conferences and their own feuds. The pause has real costs: cures that come late or not at all, slower growth, and families who can name exactly what they are waiting for. It also gives institutions time to catch up with the thing that they may one day have to govern.",
  "The choice remains open",
  "Humanity reaches the outer Solar System without superintelligence. There is no archive to open, only the lab's notes and a very clean server room that schools are taken to see. Nobody had promised that the pause would last for ever. A later civilisation may build another one, richer in evidence and poorer in excuses. The achievement is not a golden age. It is preserving an author for the next chapter.",
);

/** What the lab had left when the world stopped. */
export type PauseLeftovers = "sealed-candidate" | "nothing" | "other-candidates";

/** The nominated candidate was destroyed, but others like it were still in the building. */
const PAUSE_WITH_OTHERS_SEALED: EndingAftermathTimeline = [
  PAUSE_WITH_NOTHING_KEPT[0],
  PAUSE_WITH_NOTHING_KEPT[1],
  {
    ...PAUSE_WITH_NOTHING_KEPT[2],
    text: "Humanity reaches the outer Solar System without superintelligence. The candidates that nobody launched sit behind a door that schools are taken to see. Whether one of them was real is a favourite question, and the guides are trained not to guess. Nobody had promised that the pause would last for ever. A later civilisation may open the door, richer in evidence and poorer in excuses. The achievement is not a golden age. It is preserving an author for the next chapter.",
  },
];

/** The state took a lab that never had a candidate, so nothing in it makes plans yet. */
export const NATIONALISED_WITHOUT_CANDIDATE: EndingAftermathTimeline = [
  {
    ...ENDING_AFTERMATHS["nationalised-future"][0],
    text: "Officials take custody of the models, the buildings and the notebooks, and then ask what all of it does. None of it is a superintelligence, and it takes several meetings to believe this. Safety evidence and access controls become matters of public record rather than internal assurance. The process is bureaucratic, occasionally absurd, and more competent than the lab expected. Engineers become civil servants or contractors; private dashboards become public records; decisions once made in a corridor acquire appeal procedures. The founders lose control of the programme they built, while the programme itself survives.",
  },
  {
    ...ENDING_AFTERMATHS["nationalised-future"][1],
    text: "The state carries the research on cautiously, and shares what comes of it through institutions built for fairness rather than speed. Progress is slower, access is broader, and every failure becomes a political event. Other countries build public programmes of their own, and cooperate on some things and compete on the rest. The lab's original mission is now national infrastructure, like the sewers: less elegant than a startup, more accountable, and only noticed when it stops.",
  },
  ENDING_AFTERMATHS["nationalised-future"][2],
];

const FALLBACK_AFTERMATH = timeline(
  "The run ends",
  "Normal operations stop and the lab's immediate future is settled by the terminal condition recorded in the audit.",
  "Consequences accumulate",
  "The effects spread beyond the lab into the institutions, markets, and people that depended on its choices.",
  "The future remembers",
  "Later generations inherit both the result and the lessons the run made available to them.",
);

export function endingAftermathForSlug(
  slug: string,
  safety?: Readonly<EndingAftermathSafetyProfile>,
  leftovers: PauseLeftovers = "sealed-candidate",
): EndingAftermathTimeline {
  if (slug === "the-long-pause" && leftovers !== "sealed-candidate") {
    return leftovers === "nothing" ? PAUSE_WITH_NOTHING_KEPT : PAUSE_WITH_OTHERS_SEALED;
  }
  const base =
    ENDING_AFTERMATHS[slug as keyof typeof ENDING_AFTERMATHS] ?? FALLBACK_AFTERMATH;
  if (
    safety === undefined ||
    (slug !== "emergency-shutdown" && slug !== "no-one-holds-the-off-switch")
  ) {
    return base;
  }
  const profile = controlLossNarrativeProfile(safety);
  return [CONTROL_LOSS_FIRST_BEATS[slug][profile], base[1], base[2]];
}
