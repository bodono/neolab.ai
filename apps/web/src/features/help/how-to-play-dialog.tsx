import type { ReactElement } from "react";

import {
  AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE,
  AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY,
} from "@neolab/sim/public";

import { ModalFocusBoundary } from "../overlays/modal-focus-boundary.tsx";

export interface HowToPlayPaperFocus {
  readonly researchComputeSharePercent: number;
  readonly levelDiscount: number;
}

const briefingSteps = (paperFocus: HowToPlayPaperFocus | undefined) => [
  {
    number: "01",
    title: "Keep the lab running",
    body: (
      <>
        <p>
          <strong>Cash</strong> pays for salaries, compute, construction and projects.
          <strong> Aura</strong> is reputation you can spend: on star researchers, on
          raising money and on independent audits. Good papers and happy customers earn
          it.
        </p>
        <p>
          Launch models, serve customers and raise money before the runway ends. A full
          year below $0 closes the lab.
        </p>
      </>
    ),
  },
  {
    number: "02",
    title: "Build knowledge and capacity",
    body: (
      <>
        <p>
          GPUs on research raise levels, which are permanent and carry into every later
          model. Star researchers speed up the programmes they lead. In time, expect one
          at your door with an idea.
        </p>
        <p>
          Landmark papers go to the first lab to reach them.
          {paperFocus === undefined ? null : (
            <>
              {" "}
              Give one programme {paperFocus.researchComputeSharePercent}% or more of all
              research compute to make it a focus: its papers need{" "}
              {paperFocus.levelDiscount} fewer levels.
            </>
          )}
        </p>
        <p>
          Buildings add GPU space and bonuses: a Data Foundry helps multimodal research, a
          Simulation Arena helps agents, a Policy Office steadies government trust.
        </p>
        <p>
          Training runs, evaluations, launches, funding rounds and buildings all need a
          project slot. You start with two; some buildings add another.
        </p>
      </>
    ),
  },
  {
    number: "03",
    title: "Train better models",
    body: (
      <>
        <p>
          Choose how long to train, how much compute to commit, and a posture. YOLO aims
          highest, fails most often, and harms safety in ways you will not see at once.
        </p>
        <p>
          Every model is scored out of 100 for Frontier Capability (FC). The size of the
          electricity bill is not part of the score.
        </p>
      </>
    ),
  },
  {
    number: "04",
    title: "Evaluate before you trust",
    body: (
      <>
        <p>
          Capability is measured free when training ends. Safety is not. Evaluations test
          alignment (does it want what you want?), corrigibility (does it accept
          correction?), deception and situational awareness (does it know this is a
          test?).
        </p>
        <p>A clean result is reassuring. It is evidence, not proof.</p>
        <p>
          Every model you test teaches your team to read the next one. A practised team
          sees safety traits on arrival, and has a view on whether a superintelligence
          candidate is real.
        </p>
        <p>
          More access lets a model speed up research. It also puts more of the lab within
          its reach.
        </p>
      </>
    ),
  },
  {
    number: "05",
    title: "The world keeps moving",
    body: (
      <>
        <p>
          Time moves one week at a time. Better GPUs and bigger buildings arrive as the
          world's best model improves, whoever built it.
        </p>
        <p>
          The government is one civil servant, <strong>Hester Tarn</strong>. She visits,
          and she remembers: a favour she owes you, a promise you made, a question you
          dodged.
        </p>
        <p>
          Rival leaders tease each other, and you, in public. No reply is needed. They
          also make offers, which you can always decline.
        </p>
        <p>
          Pause whenever you need to think. Some critical decisions stop the clock for
          you.
        </p>
      </>
    ),
  },
];

export function HowToPlayDialog({
  paperFocus,
  genuineCandidateFloor = 0.1,
  onClose,
}: {
  /**
   * The authored paper-focus rule, so the briefing quotes live numbers. A view
   * from a runtime older than the rule (a stale hot reload) leaves it out.
   */
  readonly paperFocus: HowToPlayPaperFocus | undefined;
  /** The difficulty's chance that a candidate is genuine at the gate. */
  readonly genuineCandidateFloor?: number | undefined;
  readonly onClose: () => void;
}): ReactElement {
  return (
    <ModalFocusBoundary onEscape={onClose}>
      <div className="modal-backdrop how-to-play-backdrop">
        <section
          className="how-to-play-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="how-to-play-title"
        >
          <header className="how-to-play-header">
            <div>
              <p className="eyebrow">HOW TO PLAY // 60 SECONDS, IF YOU SKIM</p>
              <h2 id="how-to-play-title">
                Build the lab. Win the race. Keep the future alive.
              </h2>
              <p className="how-to-play-deck">
                Build a frontier AI laboratory, reach AGI before your rivals, and make
                sure what you create is safe enough for what you ask it to do.
              </p>
            </div>
            <button
              className="icon-button how-to-play-close"
              type="button"
              aria-label="Close how to play"
              onClick={onClose}
            >
              &times;
            </button>
          </header>

          <div className="how-to-play-loop" aria-label="The core game loop">
            <span>FUND</span>
            <i aria-hidden="true">&rarr;</i>
            <span>RESEARCH</span>
            <i aria-hidden="true">&rarr;</i>
            <span>TRAIN</span>
            <i aria-hidden="true">&rarr;</i>
            <span>EVALUATE</span>
            <i aria-hidden="true">&rarr;</i>
            <span>DECIDE</span>
          </div>

          <ol className="how-to-play-steps">
            {briefingSteps(paperFocus).map((step) => (
              <li key={step.number}>
                <article>
                  <span className="how-to-play-step-number">{step.number}</span>
                  <div>
                    <h3>{step.title}</h3>
                    {step.body}
                  </div>
                </article>
              </li>
            ))}
            <li>
              <article>
                <span className="how-to-play-step-number">06</span>
                <div>
                  <h3>Know how it can end</h3>
                  <p>
                    <strong>You launch, and it goes well.</strong> The model has to be
                    real, stay under control, work with you and do some good. The better
                    you prepared, the better the ending.
                  </p>
                  <p>
                    <strong>Everybody stops.</strong> If your candidate is not real, or
                    you shut it down, you can ask every lab for The Long Pause. They may
                    say no.
                  </p>
                  <p>
                    <strong>A rival gets there first.</strong> Then it is their future,
                    and you find out whether they were careful.
                  </p>
                  <p>
                    <strong>It gets away.</strong> You have one order left to stop it. If
                    that fails, nobody wins.
                  </p>
                  <p>
                    The ending changes your score as well. A good victory doubles it.
                    Human extinction takes off a point for every person.
                  </p>
                </div>
              </article>
            </li>
            <li className="how-to-play-candidacy-step">
              <article>
                <span className="how-to-play-step-number">07</span>
                <div>
                  <h3>Reach candidacy</h3>
                  <p>A model is strong enough to nominate when:</p>
                  <div className="how-to-play-thresholds">
                    <span>
                      <strong>{AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY}+</strong>
                      Frontier capability
                    </span>
                    <span>
                      <strong>{AGI_CANDIDATE_MINIMUM_CAPABILITY_ATTRIBUTE}+</strong>
                      All seven traits
                    </span>
                    <span>
                      <strong>4 / 4</strong>
                      Candidate works
                    </span>
                  </div>
                  <p>
                    The four works are large projects on AGI &amp; RSI. There is no
                    separate raw-FLOP requirement. Qualification opens the final phase; it
                    is not victory, or proof that the candidate is safe.
                  </p>
                  <p>
                    A model's chance of being genuine superintelligence is set by its FC
                    when it first qualifies: {Math.round(genuineCandidateFloor * 100)}% at
                    FC {AGI_CANDIDATE_MINIMUM_FRONTIER_CAPABILITY}, 100% at FC 100. Later
                    gains do not redraw it; a new training run gets a new chance.
                  </p>
                </div>
              </article>
            </li>
          </ol>

          <div className="how-to-play-guidance">
            <section>
              <p className="eyebrow">THREE THINGS TO REMEMBER</p>
              <ul>
                <li>
                  <strong>Speed is a resource.</strong> Every careful week is also a week
                  for your rivals.
                </li>
                <li>
                  <strong>Safety is model-specific.</strong> A good lab can still train a
                  dangerous model, and one wise decision will not make it harmless.
                </li>
                <li>
                  <strong>Testing buys knowledge.</strong> Labs that test early know far
                  more about their last model. Labs that don&apos;t have to guess.
                </li>
              </ul>
            </section>
            <section>
              <p className="eyebrow">FIRST-RUN CHECKLIST</p>
              <ul className="how-to-play-checklist">
                <li>
                  Follow the objectives on Overview. They open the lab one department at a
                  time.
                </li>
                <li>
                  Find some income before you expand. Ambition does not pay salaries.
                </li>
                <li>
                  Fund safety research early. It cannot repair a model you have already
                  trained.
                </li>
                <li>
                  Train a new model, evaluate its capability and safety, and launch it for
                  revenue.
                </li>
                <li>
                  Keep compute free for training and evaluation, and an eye on World.
                </li>
                <li>
                  Do not grant autonomy just because the bonus looks attractive. It always
                  will.
                </li>
              </ul>
            </section>
          </div>

          <footer className="how-to-play-footer">
            <p>This briefing is always available from the top toolbar.</p>
            <button className="primary" type="button" onClick={onClose}>
              Close briefing
            </button>
          </footer>
        </section>
      </div>
    </ModalFocusBoundary>
  );
}
