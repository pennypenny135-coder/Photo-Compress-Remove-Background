import type { BgErrorCode } from "./errors";
import type { ModelId } from "./models";

export type WorkerRequest =
  | { type: "run"; id: string; model: ModelId; file: Blob; maxEdge: number }
  | { type: "preload"; id: string; model: ModelId };

export type WorkerPhase = "loading-model" | "processing";

export type WorkerResponse =
  | {
      type: "status";
      id: string;
      phase: WorkerPhase;
      /** 0–100 */
      progress: number;
      message: string;
    }
  | {
      type: "result";
      id: string;
      /** 8-bit alpha mask (0–255), row-major */
      mask: ArrayBuffer;
      width: number;
      height: number;
      provider: string;
      note?: string;
      elapsedMs: number;
    }
  | { type: "preloaded"; id: string; provider: string }
  | { type: "error"; id: string; code: BgErrorCode; detail?: string };
