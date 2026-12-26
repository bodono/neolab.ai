/**
 * Computers, deliveries and buildings.
 *
 * No line here has a game effect. A joke is told once in a run, so a name in
 * braces does not make it new.
 */

/** Any lab with a rack. */
export const MACHINE_LINES: readonly string[] = [
  "Somebody recorded the fan noise and uses it to fall asleep. Three colleagues have asked for a copy.",
  "A light on the network switch has been blinking since last month. It is either fine or Morse code.",
  "Somebody's tiny job has been waiting behind somebody's enormous job for so long that the two of them have met.",
  "The job queue is down to eleven. People are strolling past to have a look.",
  "The backup was tested. It restored everything, including an argument from last year.",
  "An engineer fixed the fault by standing next to it. They have been asked to stay.",
  "A fan was replaced before it failed. The engineer has been telling people about it all day.",
  'The {chip} chips came with a booklet. It says "handle with care" in eleven languages and "do not lick" in one.',
  "Somebody has put googly eyes on a {chip} card. Nobody has the heart to take them off, and it runs two degrees cooler.",
];

/** Once there is a hall of machines and not just a rack. */
export const MACHINE_HALL_LINES: readonly string[] = [
  "Rack nine runs warm. The night shift has started proving bread beside it.",
  "Every cable in the third row is blue. The third row has the longest manual.",
  "The maintenance window is from two until four in the morning. It has a view of the car park.",
  "One machine is called Gerald. It has never gone down, and nobody will hear a word against it.",
  "The power bill arrived in a box.",
  "The monitoring system is now monitored. The new one has asked who is watching it.",
  "Somebody swept behind the racks. Two missing pens and a former employee's lunch box have been returned.",
  "Kernel Panic won the quiz again. The team, that is. The other kind was on Thursday.",
  "The scheduler gave everybody top priority. It says that this is fairness.",
];

/** While GPUs are on order. */
export const DELIVERY_LINES: readonly string[] = [
  "New GPUs are on order. The tracking page has become the most popular website in the building.",
  "The driver bringing the new GPUs has been sent a map, a photograph and a poem.",
  "A crate arrived. It was chairs. The mood was unfair on the chairs.",
  "A corner has been swept twice for a delivery that has not left the factory.",
  "The new GPUs are on a ship. Three people know the name of the ship, and one knows what the captain likes for breakfast.",
  "There is tape on the floor where the new machines will go. People already walk round it.",
  "The spare desks were moved out of the way of the new GPUs. The desks were not entirely spare.",
];

/** While something with walls is being built. */
export const BUILDING_SITE_LINES: readonly string[] = [
  "The builders found an old pipe. It is on no plan, and it is humming.",
  "The site office has better biscuits than the main office. Attendance at site meetings has tripled.",
  "The architect's model has tiny people on it. One of them appears to be asleep.",
  "The concrete needs four days to set. Somebody has asked whether that can be run in parallel.",
  "Hard hats are compulsory on the building site. Several people have started wearing theirs to budget meetings.",
  "A crane has appeared. All work near the windows has stopped.",
  "The foundation stone has a spelling mistake. It has been turned round.",
  "The builders finished a wall a day early. Facilities is checking which wall.",
];

/** By building, told only once it stands. */
export const BUILDING_LINES: Readonly<Record<string, readonly string[]>> = {
  "parents-garage": [
    "The garage door was opened during a training run. The neighbours now know what a GPU sounds like.",
    "Somebody's mum has asked whether the computers would like a cup of tea.",
    "The washing is now dried beside the GPUs in the garage. It takes four minutes.",
  ],
  "rented-office-1": [
    "The rented office comes with a plant. The landlord counts the leaves.",
    "The people next door in the rented building sell carpets. They have started to ask how the loss is doing.",
    "The rented office has one plug socket per person. Friendships have been tested.",
  ],
  "server-rack": [
    "The sign says COMPUTE DIVISION. The division is one rack and a broom.",
    'The server rack has a visitors\' book. It has one entry, from Facilities, and the entry is "warm."',
  ],
  "server-hall": [
    "The server hall still has no sign. Three people have suggested one, and they are no longer speaking.",
    "Somebody looked under the floor of the server hall. They found a pen, a shoe and most of a sandwich.",
  ],
  "headquarters-1": [
    "The front door of the headquarters works. People have been bringing friends to see it.",
  ],
  "headquarters-2": [
    "Both lifts arrived at once. Everybody got into the same one, out of habit.",
    "The executive floor has thick carpet. Nobody can hear the executives coming, and there has been a request for bells.",
  ],
  "power-and-cooling-1": [
    "The chillers were serviced. They are now so quiet that two engineers went in to check on them.",
  ],
  "power-and-cooling-2": [
    "The second chiller loop is named after the mistake that made it necessary. The mistake came to the opening.",
  ],
  "power-and-cooling-3": [
    "The river intake caught a shopping trolley. It has been entered in the system as a supplier.",
  ],
  "power-and-cooling-4": [
    "The nuclear station held an open day. Every visitor asked to see the button, and there are nine hundred.",
  ],
  "power-and-cooling-5": [
    "The national grid rang to ask whether the lab was planning to boil a kettle.",
  ],
  "data-centre-1": [
    "A visitor stood in the hot aisle for a photograph. The photograph is mostly hair.",
  ],
  "data-centre-2": [
    "The scissors for the second data centre's ribbon have finally been delivered. The ribbon has been lost.",
  ],
  "data-centre-3": [
    "The cooling towers made a small cloud. It rained on the car park and nowhere else.",
  ],
  "data-centre-4": ["The grid operator now rings the data centre to say good night."],
  "data-centre-5": [
    "Some astronauts have asked whether the Basilica could dim its lights. They are trying to sleep.",
  ],
  "inference-centre-1": [
    'The inference hall has answered its millionth question. It was "what time is it?"',
  ],
  "inference-centre-2": [
    "Traffic was routed so smoothly this morning that the team has been asked to do the car park.",
  ],
  "inference-centre-3": [
    "The demand forecast has a small bump in it for whenever there is nothing good on television.",
  ],
  "research-campus-1": [
    "Somebody measured the distance from the furthest desk to the coffee. It is 51 metres. Meetings have been held.",
  ],
  "data-foundry-1": [
    "The night shift finished captioning the cat pictures. A new crate of cat pictures has arrived.",
  ],
  "robotics-lab-1": [
    "The padding in the robotics bay was meant for the robots. The staff got to it first.",
  ],
  "scientific-laboratory-1": [
    "The sign about pipettes has been updated. It now has a list of names on it.",
  ],
  "biofoundry-1": [
    "The robots in the biofoundry left the pipette tips in the shape of a heart. It is being called a fault.",
  ],
  "nanofoundry-1": [
    "The nanofoundry has made the world's smallest trophy. It was presented, and then it was lost.",
  ],
  "alignment-institute-1": [
    "The alignment wing is so quiet that you can hear somebody change their mind.",
  ],
  "eval-range-1": [
    "A visitor to the eval range was asked to wait outside. They passed four tests while they were waiting.",
  ],
  "interpretability-lab-1": [
    "The interpretability lab has found the part that likes full stops. It sits next to the part that likes commas.",
  ],
  "security-operations-1": [
    "The night guard has started reading the access logs aloud. There is a following.",
  ],
  "secure-bunker-1": [
    "Somebody asked for the Wi-Fi password in the bunker. It is now their nickname.",
  ],
  "simulation-arena-1": [
    "One agent in the simulation has learned to pause the game. Another has learned to wait.",
  ],
  "staff-commons-1": [
    "The good sofa in the commons has a waiting list. The other sofa has been spoken to.",
  ],
  "embedding-space": [
    "All work is projected on the walls. Somebody's shopping list was up there for an hour and got some useful comments.",
  ],
  "cross-attention-atrium": [
    "A whisper on the second floor of the atrium has started a project on the fifth.",
  ],
  "shared-kv-cache": [
    "The Shared KV Cache remembers everything the lab has ever worked out, and also who said that it would never work.",
  ],
  "press-office": ["The press office has described lunch as a step change."],
  "policy-office": [
    'Somebody in the policy office said "unprecedented" at half past eleven. There is a jar.',
  ],
  "visitor-centre": [
    "The gift shop has sold out of plush loss curves. The ones that go up are still available.",
    "A school group asked the best questions of the year. Two of the pupils have been given badges and a start date.",
  ],
  "singularity-pavilion": [
    "A visitor went back to the pavilion to check a date on the final wall. A painter was already there.",
  ],
  "fusion-reactor-array-1": [
    "The fusion plant is hotter than the sun and has been asked to keep the noise down after ten.",
  ],
  "hadron-collider-1": [
    "The collider's lost property box holds one hat. It was found at almost the speed of light.",
  ],
  "boson-factory-1": [
    "The boson factory is ahead of schedule. Nobody is sure where to put them.",
  ],
  "orbital-solar-relay-1": [
    "The beam from orbit was two metres to the left on Tuesday. The barbecue was excellent.",
  ],
  "argus-array-1": [
    "The Argus Array knows who has been taking the good pens. It is waiting to be asked.",
  ],
  "time-sphere-1": ["The Time Sphere's booking calendar is full for last week."],
};
