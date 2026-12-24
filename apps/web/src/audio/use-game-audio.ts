import { useCallback, useEffect, useRef, useState } from "react";

import type { GameView } from "@neolab/sim/public";

import { useAudio } from "./audio-provider.tsx";
import {
  alarmCueForVisiblePresentation,
  cuesForDomainEvents,
  musicSuggestionForDomainEvent,
  resolveMusicState,
  type GameSection,
} from "./audio-presentation.ts";
import type { CueRequest } from "./audio-types.ts";
import type { BrowserGameRuntime, RuntimeReceipt } from "../runtime/index.ts";

/** The newest cards stay; older ones are in the Lab feed. */
const MAX_NOTICES = 3;
const NOTICE_LIFETIME_MS = 14_000;
const NOTICE_FADE_MS = 400;
const NOTICE_CLOCK_MS = 200;
/** Sounds take turns, so a busy week never plays several at once. */
const CUE_SPACING_MS = 4_000;

export interface GameAudioNotice extends CueRequest {
  readonly leaving?: true;
}

export interface GameAudioPresentation {
  readonly notices: readonly GameAudioNotice[];
  readonly dismissNotice: (occurrenceKey: string) => void;
  readonly dismissAllNotices: () => void;
}

/** A card only ages while it can be read, and never under the reader's pointer. */
function noticeClockHeld(): boolean {
  return (
    document.visibilityState === "hidden" ||
    document.documentElement.hasAttribute("data-modal-open") ||
    document.querySelector(
      ".audio-event-notices:hover, .audio-event-notices:focus-within",
    ) !== null
  );
}

export function useGameAudio(
  runtime: BrowserGameRuntime,
  view: GameView | undefined,
  section: GameSection,
): GameAudioPresentation {
  const { manager, playbackState, setMusicState } = useAudio();
  const [notices, setNotices] = useState<readonly GameAudioNotice[]>([]);
  const [soundTurn, setSoundTurn] = useState(0);
  const seenOccurrenceKeys = useRef(new Set<string>());
  const playedOccurrenceKeys = useRef(new Set<string>());
  const arrivingSounds = useRef<CueRequest[]>([]);
  const soundQueue = useRef<CueRequest[]>([]);
  const soundTimer = useRef<number | undefined>(undefined);
  const visibleKeys = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    setMusicState(resolveMusicState(view, section));
  }, [section, setMusicState, view]);

  useEffect(() => {
    if (view === undefined || playbackState !== "playing") return;
    const alarm = view.presentationQueue
      .map((item) => alarmCueForVisiblePresentation(item))
      .find((candidate) => candidate !== undefined);
    if (alarm === undefined || playedOccurrenceKeys.current.has(alarm.occurrenceKey)) {
      return;
    }
    playedOccurrenceKeys.current.add(alarm.occurrenceKey);
    manager.playCue(alarm.cueId, alarm.occurrenceKey);
  }, [manager, playbackState, view]);

  useEffect(() => {
    let lastReceipt: RuntimeReceipt | undefined;
    return runtime.subscribe((snapshot) => {
      const receipt = snapshot.lastReceipt;
      if (receipt === undefined || receipt === lastReceipt) return;
      lastReceipt = receipt;
      const newRequests = cuesForDomainEvents(
        receipt.domainEvents,
        snapshot.gameView,
        receipt.tick,
      );
      const terminal = snapshot.gameView.meta.status !== "active";
      if (terminal) {
        // Resolve the final score immediately, before React's view effect and
        // before any upbeat laboratory suggestion from this receipt can run.
        // The ending state is section-independent, so call the manager directly
        // and keep this receipt subscription stable while the UI changes section.
        manager.setMusicState(resolveMusicState(snapshot.gameView, "lab"));
      }
      // At most one music steer per receipt; the manager applies its own
      // focus-pool membership and 90-second cooldown guards.
      if (!terminal) {
        const suggestion = receipt.domainEvents
          .map((event) => musicSuggestionForDomainEvent(event, snapshot.gameView))
          .find((track) => track !== undefined);
        if (suggestion !== undefined) manager.suggestLaboratoryTrack(suggestion);
      }
      const unseenRequests = newRequests.filter((request) => {
        if (seenOccurrenceKeys.current.has(request.occurrenceKey)) return false;
        seenOccurrenceKeys.current.add(request.occurrenceKey);
        return true;
      });
      if (terminal) {
        // The ending screen explains itself, and a corner card would cover it.
        setNotices([]);
        arrivingSounds.current = [];
        soundQueue.current = [];
        window.clearTimeout(soundTimer.current);
        soundTimer.current = undefined;
        const terminalRequest = unseenRequests[0];
        if (terminalRequest === undefined) return;
        // Terminal cues have the catalogue's highest priorities. Playing now
        // interrupts any positive cue already loading or sounding.
        playedOccurrenceKeys.current.add(terminalRequest.occurrenceKey);
        manager.playCue(terminalRequest.cueId, terminalRequest.occurrenceKey);
        return;
      }
      if (unseenRequests.length === 0) return;
      arrivingSounds.current.push(...unseenRequests);
      const cards = unseenRequests.filter((request) => request.hasOwnWindow !== true);
      if (cards.length > 0) {
        setNotices((current) => [...current, ...cards].slice(-MAX_NOTICES));
      }
      setSoundTurn((turn) => turn + 1);
    });
  }, [manager, runtime]);

  // Effects run after React commits the cards, so a sound never precedes the card
  // that explains it. A sound whose card has already left is skipped.
  useEffect(() => {
    visibleKeys.current = new Set(notices.map((notice) => notice.occurrenceKey));
    soundQueue.current.push(...arrivingSounds.current.splice(0));
    const playNext = (): void => {
      soundTimer.current = undefined;
      for (;;) {
        const request = soundQueue.current.shift();
        if (request === undefined) return;
        if (
          playedOccurrenceKeys.current.has(request.occurrenceKey) ||
          (request.hasOwnWindow !== true &&
            !visibleKeys.current.has(request.occurrenceKey))
        ) {
          continue;
        }
        playedOccurrenceKeys.current.add(request.occurrenceKey);
        manager.playCue(request.cueId, request.occurrenceKey);
        soundTimer.current = window.setTimeout(playNext, CUE_SPACING_MS);
        return;
      }
    };
    if (soundTimer.current === undefined) playNext();
  }, [manager, notices, soundTurn]);

  useEffect(
    () => () => {
      window.clearTimeout(soundTimer.current);
      soundTimer.current = undefined;
    },
    [],
  );

  const cardsShown = notices.length > 0;
  useEffect(() => {
    if (!cardsShown) return undefined;
    const ages = new Map<string, number>();
    const timer = window.setInterval(() => {
      if (noticeClockHeld()) return;
      const leaving = new Set<string>();
      const gone = new Set<string>();
      for (const key of visibleKeys.current) {
        const age = (ages.get(key) ?? 0) + NOTICE_CLOCK_MS;
        ages.set(key, age);
        if (age >= NOTICE_LIFETIME_MS + NOTICE_FADE_MS) gone.add(key);
        else if (age >= NOTICE_LIFETIME_MS) leaving.add(key);
      }
      if (leaving.size === 0 && gone.size === 0) return;
      setNotices((current) =>
        current
          .filter((notice) => !gone.has(notice.occurrenceKey))
          .map((notice) =>
            leaving.has(notice.occurrenceKey) && notice.leaving !== true
              ? { ...notice, leaving: true as const }
              : notice,
          ),
      );
    }, NOTICE_CLOCK_MS);
    return () => window.clearInterval(timer);
  }, [cardsShown]);

  const dismissNotice = useCallback((occurrenceKey: string): void => {
    setNotices((current) =>
      current.filter((request) => request.occurrenceKey !== occurrenceKey),
    );
  }, []);

  const dismissAllNotices = useCallback((): void => {
    setNotices([]);
  }, []);

  return { notices, dismissNotice, dismissAllNotices };
}
