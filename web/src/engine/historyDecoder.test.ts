import { describe, expect, it } from "vitest";
import { historyEntry } from "./data";
import { Dialect } from "./model";

// How the game's values arrive: a tuple `(a, b)!` is `[a, [b, null]]`, a variant is `{ tag, value }`.
const tup = (...items: unknown[]): unknown => items.reduceRight<unknown>((rest, item) => [item, rest], null);
const unit = (tag: string) => ({ tag, value: null });

describe("historyEntry", () => {
  it("decodes the Golden Die's decision, with the first result", () => {
    const raw = tup(3, { tag: "goldenDie", value: tup({ tag: "dialect", value: unit("mouse") }, unit("true")) });
    expect(historyEntry(raw)).toEqual({
      turn: 3,
      event: { kind: "goldenDie", first: { kind: "dialect", dialect: Dialect.Mouse }, rerolled: true },
    });
  });

  it("decodes a kept result of another kind", () => {
    const raw = tup(7, { tag: "goldenDie", value: tup({ tag: "amount", value: 4 }, unit("false")) });
    expect(historyEntry(raw)).toEqual({ turn: 7, event: { kind: "goldenDie", first: { kind: "amount", amount: 4 }, rerolled: false } });
  });

  it("decodes a finished potion", () => {
    expect(historyEntry(tup(40, { tag: "potion", value: 2 }))).toEqual({ turn: 40, event: { kind: "potion", recipe: 2 } });
  });

  it("decodes how the game ended", () => {
    expect(historyEntry(tup(60, unit("won")))).toEqual({ turn: 60, event: { kind: "won" } });
    expect(historyEntry(tup(61, unit("deadEnd")))).toEqual({ turn: 61, event: { kind: "deadEnd" } });
  });

  it("refuses an event it doesn't know", () => {
    expect(() => historyEntry(tup(1, unit("nonsense")))).toThrow(/History.Event/);
  });
});
