type ClaimPriority = "win" | "pung" | "chow";
type Candidate = {player: number; type: ClaimPriority; tiles?: string[]};
type RoundPlayer = {hand: string[]; flowers: string[]; melds: string[][]; discards: string[]};
type Round = {players: RoundPlayer[]; wall: string[]; log: {type: string; message: string}[]; phase: "playing" | "draw" | "won"};
type ClaimRequest = {discard: string; discarder?: number; currentPriority?: ClaimPriority; candidates?: Candidate[]; passed?: Candidate[]};
type ClaimWindow = {availableActions: {player: number; type: ClaimPriority; label: string}[]; blockedActions: {player: number; type: ClaimPriority; reason: string}[]; auditTrail: string[]};
interface MahjongCore {
  createDemoRound(overrides?: Partial<Round>): Round;
  evaluateStandardWinningShape(hand: string[]): {isWin: true; pair: string[]; melds: string[][]} | {isWin: false; reason: string};
  isFlower(tile: string): boolean;
  resolveClaimWindow(request: ClaimRequest): ClaimWindow;
  revealFlores(round: Round, playerIndex: number): {revealed: string | null; replacement: string | null};
  sortTiles(tiles: string[]): string[];
}
interface Window {FilipinoMahjonggCore: MahjongCore}
declare var module: {exports: MahjongCore};

(function attachCore(root: Window, factory: () => MahjongCore) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.FilipinoMahjonggCore = factory();
  }
})((typeof globalThis !== "undefined" ? globalThis : this) as unknown as Window, function createCore() {
  "use strict";

  const SEATS = ["You", "Next", "Across", "West"];
  const SUIT_ORDER = ["B", "C", "D"];
  const HONOR_ORDER = ["E", "S", "W", "N", "RD", "GD", "WD"];

  function tileRank(tile: string) {
    return Number.parseInt(tile.slice(0, -1), 10);
  }

  function tileSuit(tile: string) {
    return tile.slice(-1);
  }

  function tileGroup(tile: string) {
    if (HONOR_ORDER.includes(tile)) return SUIT_ORDER.length;
    const suit = tileSuit(tile);
    const suitIndex = SUIT_ORDER.indexOf(suit);
    return suitIndex === -1 ? SUIT_ORDER.length : suitIndex;
  }

  function isFlower(tile: string) {
    return /^F\d+$/.test(tile);
  }

  function sortTiles(tiles: string[]) {
    return [...tiles].sort((a, b) => {
      const groupDiff = tileGroup(a) - tileGroup(b);
      if (groupDiff !== 0) return groupDiff;
      const rankDiff = tileRank(a) - tileRank(b);
      if (!Number.isNaN(rankDiff) && rankDiff !== 0) return rankDiff;
      const honorDiff = HONOR_ORDER.indexOf(a) - HONOR_ORDER.indexOf(b);
      if (HONOR_ORDER.includes(a) && HONOR_ORDER.includes(b) && honorDiff !== 0) return honorDiff;
      return a.localeCompare(b);
    });
  }

  function removeTiles(tiles: string[], toRemove: string[]) {
    const remaining = [...tiles];
    for (const tile of toRemove) {
      const index = remaining.indexOf(tile);
      if (index === -1) return null;
      remaining.splice(index, 1);
    }
    return remaining;
  }

  function findMelds(tiles: string[], melds: string[][] = []): string[][] | null {
    if (tiles.length === 0) return melds;

    const sorted = sortTiles(tiles);
    const first = sorted[0];
    const triplet = [first, first, first];
    const withoutTriplet = removeTiles(sorted, triplet);
    if (withoutTriplet) {
      const result = findMelds(withoutTriplet, [...melds, triplet]);
      if (result) return result;
    }

    const rank = tileRank(first);
    const suit = tileSuit(first);
    const sequence = [`${rank}${suit}`, `${rank + 1}${suit}`, `${rank + 2}${suit}`];
    if (rank >= 1 && rank <= 7 && SUIT_ORDER.includes(suit)) {
      const withoutSequence = removeTiles(sorted, sequence);
      if (withoutSequence) {
        const result = findMelds(withoutSequence, [...melds, sequence]);
        if (result) return result;
      }
    }

    return null;
  }

  function evaluateStandardWinningShape(hand: string[]): ReturnType<MahjongCore["evaluateStandardWinningShape"]> {
    if (hand.length !== 14) {
      return {
        isWin: false,
        reason: "A Standard Winning Shape needs fourteen tiles.",
      };
    }

    const sorted = sortTiles(hand);
    const uniqueTiles = [...new Set(sorted)];
    for (const tile of uniqueTiles) {
      const pair = [tile, tile];
      const withoutPair = removeTiles(sorted, pair);
      if (!withoutPair) continue;
      const melds = findMelds(withoutPair);
      if (melds && melds.length === 4) {
        return { isWin: true, pair, melds };
      }
    }

    return {
      isWin: false,
      reason: "Only the Standard Winning Shape of four melds and one pair is modeled in MVP 1.",
    };
  }

  function createDemoRound(overrides: Partial<Round> = {}): Round {
    return {
      players: overrides.players || [
        { hand: [], flowers: [], melds: [], discards: [] },
        { hand: [], flowers: [], melds: [], discards: [] },
        { hand: [], flowers: [], melds: [], discards: [] },
        { hand: [], flowers: [], melds: [], discards: [] },
      ],
      wall: overrides.wall || [],
      log: overrides.log || [],
      phase: overrides.phase || "playing",
    };
  }

  function drawTile(round: Round) {
    return round.wall.shift() || null;
  }

  function revealFlores(round: Round, playerIndex: number) {
    const revealed = drawTile(round);
    if (!revealed) {
      round.phase = "draw";
      round.log.push({ type: "draw", message: "The wall is empty. The round ends in an exhaustive draw." });
      return { revealed: null, replacement: null };
    }

    if (!isFlower(revealed)) {
      round.players[playerIndex].hand.push(revealed);
      return { revealed: null, replacement: revealed };
    }

    round.players[playerIndex].flowers.push(revealed);
    const replacement = drawTile(round);
    if (replacement) {
      round.players[playerIndex].hand.push(replacement);
      round.log.push({
        type: "flores",
        message: `${SEATS[playerIndex]} reveal Flores ${revealed} and draw replacement ${replacement}.`,
      });
    } else {
      round.phase = "draw";
      round.log.push({
        type: "draw",
        message: `${SEATS[playerIndex]} reveal Flores ${revealed}, but the wall is empty. The round ends in an exhaustive draw.`,
      });
    }
    return { revealed, replacement };
  }

  function claimRank(type: ClaimPriority) {
    return { win: 0, pung: 1, chow: 2 }[type];
  }

  function priorityIndex(priority: ClaimPriority) {
    return claimRank(priority);
  }

  function claimLabel(candidate: Candidate, discard: string) {
    if (candidate.type === "win") return `${SEATS[candidate.player]} may win on ${discard}`;
    if (candidate.type === "pung") return `${SEATS[candidate.player]} may pung ${discard}`;
    return `${SEATS[candidate.player]} may chow ${discard}`;
  }

  function blockedReason(type: ClaimPriority, currentPriority: ClaimPriority) {
    if (type === "pung" && currentPriority === "win") return "Pung waits until all Win Claims pass.";
    if (type === "chow" && currentPriority === "win") return "Chow waits until all Win Claims and Pung claims pass.";
    if (type === "chow" && currentPriority === "pung") return "Chow waits until all Pung claims pass.";
    return "This claim is blocked by Claim Priority.";
  }

  function resolveClaimWindow({ discard, currentPriority = "win", candidates = [], passed = [] }: ClaimRequest) {
    const current = priorityIndex(currentPriority);
    const relevant = candidates
      .filter((candidate) => claimRank(candidate.type) >= current)
      .sort((a, b) => claimRank(a.type) - claimRank(b.type) || a.player - b.player);
    const availableActions = relevant
      .filter((candidate) => claimRank(candidate.type) === current)
      .map((candidate) => ({ player: candidate.player, type: candidate.type, label: claimLabel(candidate, discard) }));
    const blockedActions = relevant
      .filter((candidate) => claimRank(candidate.type) > current)
      .map((candidate) => ({
        player: candidate.player,
        type: candidate.type,
        reason: blockedReason(candidate.type, currentPriority),
      }));
    const auditTrail = [
      `Claim Window opens for ${discard}.`,
      ...passed.map((pass) => `${SEATS[pass.player]} passed ${pass.type === "win" ? "Win Claim" : pass.type}.`),
      ...blockedActions.map((action) => `${SEATS[action.player]} ${action.type} blocked: ${action.reason}`),
      ...availableActions.map((action) => action.label),
    ];

    return { availableActions, blockedActions, auditTrail };
  }

  return {
    createDemoRound,
    evaluateStandardWinningShape,
    isFlower,
    resolveClaimWindow,
    revealFlores,
    sortTiles,
  };
});
