import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { CompiledContent } from "@neolab/content/browser";

import { createRuntimeStoreBridge, type RuntimeStoreBridge } from "../app/game-store.ts";
import { RuntimeProvider } from "../app/runtime-provider.tsx";
import { AudioProvider } from "../audio/audio-provider.tsx";
import { DEFAULT_AUDIO_SETTINGS } from "../audio/audio-settings.ts";
import { WebAudioManager } from "../audio/web-audio-manager.ts";
import { BrowserGameRuntime } from "../runtime/index.ts";
import { GameShell } from "../screens/game-shell.tsx";

type State = ConstructorParameters<typeof BrowserGameRuntime>[0];

export interface OpenGame {
  readonly runtime: BrowserGameRuntime;
  /** How often the page asked the program around it for something, such as a new game. */
  readonly calls: () => number;
  readonly close: () => void;
}

/** One saved moment on the whole game screen, with the clock standing still. */
export function openGame(state: State, content: CompiledContent): OpenGame {
  // What a player set for good must not follow the walk into the next moment.
  localStorage.clear();
  document.body.innerHTML = "<div id='mount'></div>";
  const mount = document.querySelector("#mount");
  if (mount === null) throw new Error("The page has no place for the game");
  const root: Root = createRoot(mount);
  const runtime = new BrowserGameRuntime(state, content, {
    scheduler: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined },
  });
  const bridge: RuntimeStoreBridge = createRuntimeStoreBridge(runtime);
  let calls = 0;
  const called = (): void => {
    calls += 1;
  };
  act(() =>
    root.render(
      <RuntimeProvider session={{ runtime, bridge, content }}>
        <AudioProvider
          manager={new WebAudioManager()}
          repository={{ load: () => DEFAULT_AUDIO_SETTINGS, save: called }}
        >
          <GameShell
            onRestart={() => {
              called();
              return Promise.resolve(undefined);
            }}
            onHighScores={called}
            highScoreBoards={{ "all-finished-runs": [], "winning-runs": [] }}
            highScoreBusy={false}
            highScoreError={undefined}
            onDeleteHighScore={called}
          />
        </AudioProvider>
      </RuntimeProvider>,
    ),
  );
  return {
    runtime,
    calls: () => calls,
    close: () => {
      act(() => root.unmount());
      bridge.dispose();
      runtime.dispose();
      document.body.replaceChildren();
    },
  };
}
