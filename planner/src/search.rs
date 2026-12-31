//! Looking ahead: a beam search over one imagined future. Turn by turn it keeps the states that look best
//! (`Weights::evaluate`), up to a horizon, where the best state's looks are the value.
//!
//! Within an imagined future the search knows its dice, which no player does. The nearer the horizon, the
//! less it can make of that; and what a decision is worth is averaged over many futures (`plan.rs`).

use crate::board::{Board, HexId, Kind, NOWHERE};
use crate::dice::Dice;
use crate::evaluate::Weights;
use crate::options::{Node, Op, Options, Trail};
use crate::state::{PORTAL_STONE, Recipe, State};
use std::collections::HashSet;
use std::hash::{BuildHasherDefault, Hasher};

/// The game is lost, or hopeless.
pub const LOST: f32 = 200.0;

/// Where a state comes from: which root it grew from, its first move, and the first thing done after it.
#[derive(Clone, Copy, Debug)]
pub struct Origin {
    pub root: u16,
    pub to: HexId,
    pub goal: Option<(Op, HexId)>,
}

impl Trail for Origin {
    fn note(&mut self, op: Op, at: HexId) {
        if self.goal.is_none() {
            self.goal = Some((op, at));
        }
    }
}

#[derive(Clone, Copy)]
pub struct Limits {
    /// How many states are kept each turn.
    pub width: usize,
    /// How many turns it looks ahead.
    pub horizon: u16,
}

pub struct Outcome {
    /// The turn the game is likely to be won on.
    pub value: f32,
    pub origin: Origin,
}

pub struct Search<'a> {
    pub board: &'a Board,
    pub weights: &'a Weights,
    pub dice: &'a Dice,
}

#[derive(Clone)]
struct Scored {
    value: f32,
    node: Node<Origin>,
}

impl Search<'_> {
    /// The best that can come of any of `roots` (states with nothing left to do before the next move), by
    /// the turn `until`.
    pub fn run(&self, roots: Vec<Node<Origin>>, until: u16, width: usize) -> Outcome {
        let board = self.board;
        let options = Options { board, dice: self.dice, weights: self.weights };
        let lost = Outcome { value: LOST, origin: Origin { root: 0, to: NOWHERE, goal: None } };
        let Some(start) = roots.iter().map(|n| n.state.turn).min() else { return lost };
        // By turn, from `start`: an interaction can take several.
        let mut turns: Vec<Vec<Scored>> = vec![];
        let add = |turns: &mut Vec<Vec<Scored>>, node: Node<Origin>| {
            let at = (node.state.turn - start) as usize;
            if turns.len() <= at {
                turns.resize(at + 1, vec![]);
            }
            turns[at].push(Scored { value: self.weights.evaluate(board, &node.state), node });
        };
        for root in roots {
            add(&mut turns, root);
        }
        let mut now = 0;
        while now < turns.len() {
            if start + now as u16 >= until {
                return self.look(turns.drain(now..).flatten().collect()).unwrap_or(lost);
            }
            let layer = std::mem::take(&mut turns[now]);
            // (Sorting the places, some at a time, is quicker than sorting all the states.)
            let mut order: Vec<(f32, u32)> = layer.iter().enumerate().map(|(i, s)| (s.value, i as u32)).collect();
            let by_value = |a: &(f32, u32), b: &(f32, u32)| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1));
            let mut sorted = 0;
            if let Some(won) = layer.iter().find(|s| s.node.state.won(board)) {
                return Outcome { value: won.node.state.turn as f32, origin: won.node.trail };
            }
            let mut seen: HashSet<u64, BuildHasherDefault<Fnv>> = HashSet::default();
            let mut at_hex = [0u16; 256];
            let mut kept = 0;
            for place in 0..order.len() {
                if kept == width {
                    break;
                }
                if place == sorted {
                    let rest = &mut order[sorted..];
                    let some = rest.len().min(8 * width);
                    if some < rest.len() {
                        rest.select_nth_unstable_by(some, by_value);
                    }
                    rest[..some].sort_unstable_by(by_value);
                    sorted += some;
                }
                let node = &layer[order[place].1 as usize].node;
                // Not all from the same hex.
                let here = &mut at_hex[node.state.pos as usize];
                if *here as usize >= 4.max(width / 12) || !seen.insert(fingerprint(&node.state)) {
                    continue;
                }
                *here += 1;
                kept += 1;
                self.each_move(&node.state, |to, _| {
                    let mut next = node.clone();
                    if next.trail.to == NOWHERE {
                        next.trail.to = to;
                    }
                    next.state.step(to);
                    if board.near[to as usize].iter().all(|&h| board.kind[h as usize] == Kind::Plain) {
                        add(&mut turns, next);
                    } else {
                        for node in options.all(next) {
                            add(&mut turns, node);
                        }
                    }
                });
            }
            now += 1;
        }
        lost
    }

    /// Where a state can go in a turn: the hex, and the portal if through one.
    pub fn each_move(&self, state: &State, mut visit: impl FnMut(HexId, Option<HexId>)) {
        let board = self.board;
        state.moves_from(board, state.pos, state.speed(), |h| visit(h, None));
        if state.found(PORTAL_STONE) {
            for &portal in &board.near[state.pos as usize] {
                if board.kind[portal as usize] == Kind::Portal {
                    for &other in board.portals.iter().filter(|&&p| p != portal) {
                        for &h in &board.near[other as usize] {
                            if state.free(board, h) {
                                visit(h, Some(portal));
                            }
                        }
                    }
                }
            }
        }
    }

    /// The best of the states at the horizon, watching out for dead ends.
    fn look(&self, mut leaves: Vec<Scored>) -> Option<Outcome> {
        leaves.sort_by(|a, b| a.value.total_cmp(&b.value));
        let mut best: Option<Outcome> = None;
        for leaf in leaves.iter().take(40) {
            if best.as_ref().is_some_and(|b| b.value <= leaf.value) {
                break;
            }
            let value = leaf.value + self.danger(&leaf.node.state);
            if best.as_ref().is_none_or(|b| value < b.value) {
                best = Some(Outcome { value, origin: leaf.node.trail });
            }
        }
        best
    }

    /// Turns to add for a state from which there is little room to go on: moves can pass visited hexes but
    /// not end on them, so the board can close in, and part of it can be cut off from Marlon or home.
    fn danger(&self, state: &State) -> f32 {
        let board = self.board;
        let (seen, count) = self.reach(state);
        let home = |seen: &[bool; 256], at: HexId| {
            (0..board.len() as HexId)
                .any(|h| (h == at || seen[h as usize]) && board.distance(h, board.home) <= state.speed())
        };
        let mut turns = (8.0 - count as f32).max(0.0) * 1.5;
        if state.all_finished() {
            return if home(&seen, state.pos) { turns } else { turns + 60.0 };
        }
        // There must be a way to Marlon, and home from there.
        let way = board.near[board.marlon as usize].iter().any(|&m| {
            seen[m as usize] && {
                let mut there = state.clone();
                there.pos = m;
                there.mark(m);
                home(&self.reach(&there).0, m)
            }
        });
        if !way {
            turns += 60.0;
        }
        turns
    }

    /// The hexes that can be reached from where a state is, by any number of moves; and how many.
    fn reach(&self, state: &State) -> ([bool; 256], usize) {
        let mut seen = [false; 256];
        let mut queue = vec![state.pos];
        seen[state.pos as usize] = true;
        let mut at = 0;
        while at < queue.len() {
            let from = queue[at];
            at += 1;
            state.moves_from(self.board, from, state.speed(), |h| {
                if !std::mem::replace(&mut seen[h as usize], true) {
                    queue.push(h);
                }
            });
        }
        (seen, queue.len())
    }
}

/// A hash of what matters in a state for going on from it (states that agree on it differ only in where
/// they have been).
fn fingerprint(s: &State) -> u64 {
    let mut h = Fnv::default();
    h.write(&[s.pos, s.rubies, s.skills, s.artifacts, s.last_cave]);
    h.write(&s.goods);
    h.write(&s.raw);
    h.write(&s.translated);
    for v in &s.villages {
        h.write(&[v.revealed * 3 + v.bought]);
    }
    for r in &s.recipes {
        match r {
            Recipe::Unknown => h.write(&[100]),
            Recipe::Known(d) => h.write(&[*d]),
            Recipe::Collecting(needs) => h.write(needs),
            Recipe::Finished => h.write(&[101]),
        }
    }
    h.write(&s.built.to_le_bytes());
    h.finish()
}

struct Fnv(u64);

impl Default for Fnv {
    fn default() -> Self {
        Fnv(0xcbf2_9ce4_8422_2325)
    }
}

impl Hasher for Fnv {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.0 = (self.0 ^ *b as u64).wrapping_mul(0x100_0000_01b3);
        }
    }
    fn write_u64(&mut self, x: u64) {
        self.0 = x ^ (x >> 29);
    }
}
