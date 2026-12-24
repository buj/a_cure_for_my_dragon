//! Deciding: what to do next, and the choices that come up while doing it.
//!
//! The planner imagines many futures that fit what the player can see (`dice.rs`), looks for good play in
//! each (`search.rs`), and takes the decision that does best over all of them: up to the next roll of the
//! dice, or the next move. After that it decides again, with what it has learnt.

use crate::board::{HexId, Kind, NOWHERE};
use crate::dice::{Dice, Random};
use crate::evaluate::Weights;
use crate::options::{Node, Op, Options, leave_cave};
use crate::read::Game;
use crate::search::{Origin, Outcome, Search};
use crate::state::{BARRELS, Barrel, Page, State};
use std::collections::BTreeMap;

#[derive(Clone, Copy)]
pub struct Effort {
    /// How many futures are imagined.
    pub futures: usize,
    /// How many decisions are compared over all of them.
    pub candidates: usize,
    /// How many states the search keeps each turn, and how many turns it looks ahead.
    pub width: usize,
    pub horizon: u16,
}

impl Default for Effort {
    fn default() -> Self {
        Effort { futures: 8, candidates: 5, width: 64, horizon: 14 }
    }
}

/// What to do: `ops` where the player stands, then (if they don't end in a roll of the dice) a move.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub struct Decision {
    pub ops: Vec<Op>,
    pub to: Option<HexId>,
}

/// What the decision is for: the first thing to do after the move, and the hex it's with.
pub type Goal = Option<(Op, HexId)>;

/// A roll of the dice, as the Golden Die offers it for a second one.
#[derive(Clone, Copy, Debug)]
pub enum Roll {
    Dialect { recipe: u8, dialect: u8 },
    Pair { recipe: u8, pair: [u8; 2] },
    First { recipe: u8, pair: [u8; 2], amount: u8 },
    Second { recipe: u8, pair: [u8; 2], first: u8, amount: u8 },
    Page { village: HexId, page: Page },
    FirstBarrel { cave: HexId, barrel: Barrel },
    SecondBarrel { cave: HexId, barrel: Barrel },
    Artifact { cave: HexId, artifact: u8 },
}

pub struct Thinker<'a> {
    pub game: &'a Game,
    pub weights: &'a Weights,
    pub effort: Effort,
    futures: Vec<Dice>,
}

impl<'a> Thinker<'a> {
    pub fn new(game: &'a Game, weights: &'a Weights, effort: Effort, seed: u64) -> Self {
        let mut random = Random::new(seed);
        let futures = (0..effort.futures).map(|_| Dice::roll(&game.state, &game.unknown, &mut random)).collect();
        Thinker { game, weights, effort, futures }
    }

    fn options<'b>(&'b self, dice: &'b Dice) -> Options<'b> {
        Options { board: &self.game.board, dice, weights: self.weights }
    }

    fn search(&self, dice: &Dice, roots: Vec<Node<Origin>>) -> Outcome {
        let until = self.game.state.turn + self.effort.horizon;
        Search { board: &self.game.board, weights: self.weights, dice }.run(roots, until, self.effort.width)
    }

    pub fn any_future(&self) -> &Dice {
        &self.futures[0]
    }

    /// What to do now.
    pub fn decide(&self) -> Option<(Decision, Goal)> {
        // The best decision in each future; how often each comes out best, and what it is for.
        let mut votes: BTreeMap<Decision, (usize, Goal)> = BTreeMap::new();
        for dice in &self.futures {
            let nodes = self.options(dice).all(Node { state: self.game.state.clone(), trail: vec![] });
            let roots = nodes.iter().enumerate().map(|(i, n)| rooted(n.state.clone(), i, NOWHERE)).collect();
            let origin = self.search(dice, roots).origin;
            if origin.to == NOWHERE && !nodes.get(origin.root as usize).is_some_and(|n| n.trail.iter().any(|o| o.is_random())) {
                continue;
            }
            let decision = Decision::from(&nodes[origin.root as usize].trail, origin.to);
            votes.entry(decision).or_insert((0, origin.goal)).0 += 1;
        }
        let mut votes: Vec<_> = votes.into_iter().collect();
        votes.sort_by_key(|(_, (count, _))| std::cmp::Reverse(*count));
        votes.truncate(self.effort.candidates);
        // Each in every future; but for the second half of the futures, only the better half of them.
        let mut scored: Vec<(f32, Decision, Goal)> = votes.into_iter().map(|(d, (_, goal))| (0.0, d, goal)).collect();
        let (first, second) = self.futures.split_at(self.futures.len().div_ceil(2));
        self.compare(&mut scored, first);
        scored.truncate(scored.len().div_ceil(2).max(2));
        self.compare(&mut scored, second);
        scored.into_iter().next().map(|(_, decision, goal)| (decision, goal)).or_else(|| self.any_move())
    }

    /// Adds what each decision is worth in `futures`, and puts the best first.
    fn compare(&self, scored: &mut [(f32, Decision, Goal)], futures: &[Dice]) {
        if scored.len() > 1 {
            for (total, decision, _) in scored.iter_mut() {
                *total += futures.iter().map(|dice| self.value(decision, dice)).sum::<f32>();
            }
            scored.sort_by(|a, b| a.0.total_cmp(&b.0));
        }
    }

    /// When every future looks lost: any move there is, or a cave.
    fn any_move(&self) -> Option<(Decision, Goal)> {
        let state = &self.game.state;
        let dice = self.futures.first()?;
        let mut to = None;
        Search { board: &self.game.board, weights: self.weights, dice }.each_move(state, |h, _| to = to.or(Some(h)));
        if to.is_some() {
            return Some((Decision { ops: vec![], to }, None));
        }
        let nodes = self.options(dice).all(Node { state: state.clone(), trail: vec![] });
        let cave = nodes.into_iter().find(|n| n.trail.iter().any(|op| matches!(op, Op::Cave { .. })))?;
        Some((Decision::from(&cave.trail, NOWHERE), None))
    }

    /// The turn the game is likely to be won on after `decision`, if the dice fall like this.
    fn value(&self, decision: &Decision, dice: &Dice) -> f32 {
        let options = self.options(dice);
        let mut state = self.game.state.clone();
        for &op in &decision.ops {
            if let Op::Cave { at, left } = op {
                return self.go_on(options.cave(&rooted(state, 0, NOWHERE), at, left), dice);
            }
            self.apply(&mut state, op, dice);
        }
        if let Some(to) = decision.to {
            state.step(to);
        }
        self.go_on(vec![rooted(state, 0, NOWHERE)], dice)
    }

    fn go_on(&self, nodes: Vec<Node<Origin>>, dice: &Dice) -> f32 {
        let options = self.options(dice);
        self.search(dice, nodes.into_iter().flat_map(|n| options.all(n)).collect()).value
    }

    /// Does something where the player stands (anything but going into a cave).
    pub fn apply(&self, state: &mut State, op: Op, dice: &Dice) {
        let (board, options) = (&self.game.board, self.options(dice));
        let village = |h: HexId| match board.kind[h as usize] {
            Kind::Village(v) => v as usize,
            _ => 0,
        };
        match op {
            Op::Build(h) => {
                if let Kind::Site { site, .. } = board.kind[h as usize] {
                    state.rubies -= 1;
                    state.built |= 1 << site;
                }
            }
            Op::Reveal(h) => options.reveal(state, village(h)),
            Op::Buy(h) => crate::options::buy(state, village(h)),
            Op::Trade { rubies, goods } => (state.rubies, state.goods) = (rubies, goods),
            Op::Swap { from, to } => {
                state.lose_page(from as usize);
                state.gain_page(to as usize);
            }
            Op::Translate(d) => {
                state.raw[d as usize] -= 1;
                state.translated[d as usize] += 1;
                state.rubies -= 1;
            }
            Op::Learn(skill) => {
                state.skills |= skill;
                state.rubies -= 1;
            }
            Op::Dialect(r) => options.learn_dialect(state, r as usize),
            Op::Ingredients(r) => options.learn_ingredients(state, r as usize),
            Op::Give(r) => state.give(r as usize),
            Op::Cave { .. } => {}
        }
        state.collect(board);
    }

    /// Whether to roll again with the Golden Die: is this result worse than what a second roll gives on
    /// average?
    pub fn roll_again(&self, roll: Roll) -> bool {
        let state = &self.game.state;
        let (mut kept, mut again) = (0.0, 0.0);
        // The same futures for both, but for this roll. The second one stands.
        let mut random = Random::new(state.turn as u64 + 7);
        for dice in &self.futures {
            let mut second = dice.clone();
            second.pages[0][1] = second.pages[0][0];
            let mut first = second.clone();
            match roll {
                Roll::Dialect { recipe, dialect } => {
                    let r = recipe as usize;
                    // Another recipe that was to have it has the one this one was to have.
                    if let Some(other) = (0..3).find(|&o| o != r && first.dialects[o] == dialect) {
                        first.dialects[other] = first.dialects[r];
                    }
                    first.dialects[r] = dialect;
                }
                Roll::Pair { recipe, pair } => {
                    first = self.with_ingredients(dice, recipe, pair, None, None, &mut random);
                }
                Roll::First { recipe, pair, amount } => {
                    first = self.with_ingredients(dice, recipe, pair, Some(amount), None, &mut random);
                    second = self.with_ingredients(dice, recipe, pair, None, None, &mut random);
                }
                Roll::Second { recipe, pair, first: one, amount } => {
                    first = self.with_ingredients(dice, recipe, pair, Some(one), Some(amount), &mut random);
                    second = self.with_ingredients(dice, recipe, pair, Some(one), None, &mut random);
                }
                Roll::Page { page, .. } => {
                    let left: Vec<Page> =
                        first.wheel.iter().enumerate().filter(|(i, _)| state.wheel >> i & 1 == 1).map(|(_, p)| *p).collect();
                    let n = left.len().max(1);
                    let place = (0..6u8).find(|&s| left.get((state.wheel_pos as usize + s as usize) % n) == Some(&page));
                    first.pages[0] = [place.unwrap_or(0); 2];
                }
                Roll::FirstBarrel { barrel, .. } | Roll::SecondBarrel { barrel, .. } => {
                    first.barrels[0] = BARRELS.iter().position(|b| *b == barrel).unwrap_or(0) as u8;
                }
                Roll::Artifact { artifact, .. } => {
                    // (Told apart from the search's own second roll below.)
                    let at = first.chest.iter().position(|&a| a == artifact).unwrap_or(0);
                    first.chest.swap(0, at);
                }
            }
            kept += self.after_roll(roll, &first);
            again += self.after_roll(roll, &second);
        }
        kept > again
    }

    fn after_roll(&self, roll: Roll, dice: &Dice) -> f32 {
        let state = &self.game.state;
        let options = self.options(dice);
        let after = |op: Op| {
            let mut state = state.clone();
            self.apply(&mut state, op, dice);
            self.go_on(vec![rooted(state, 0, NOWHERE)], dice)
        };
        match roll {
            Roll::Dialect { recipe, .. } => after(Op::Dialect(recipe)),
            Roll::Pair { recipe, .. } | Roll::First { recipe, .. } | Roll::Second { recipe, .. } => after(Op::Ingredients(recipe)),
            Roll::Page { village, .. } => after(Op::Reveal(village)),
            Roll::FirstBarrel { cave, .. } => {
                let node = rooted(state.clone(), 0, NOWHERE);
                let ways = [true, false].map(|left| self.go_on(options.cave(&node, cave, left), dice));
                ways[0].min(ways[1])
            }
            Roll::SecondBarrel { cave, .. } => {
                self.go_on(options.after_barrel(rooted(state.clone(), 0, NOWHERE), cave, false), dice)
            }
            Roll::Artifact { cave, .. } => {
                let mut state = state.clone();
                let allowed = self.game.board.artifacts;
                if let Some(first) = dice.chest.iter().find(|&&a| a & allowed != 0 && !state.found(a)) {
                    state.artifacts |= first;
                }
                let nodes = self.exits(state, cave);
                self.go_on(nodes, dice)
            }
        }
    }

    fn exits(&self, state: State, cave: HexId) -> Vec<Node<Origin>> {
        let board = &self.game.board;
        board.near[cave as usize]
            .iter()
            .filter(|&&h| state.free(board, h))
            .map(|&h| {
                let mut out = state.clone();
                leave_cave(&mut out, cave, h);
                rooted(out, 0, NOWHERE)
            })
            .collect()
    }

    /// `dice` with these ingredients for a recipe (those not given are rolled), and the other recipes'
    /// rolled from what they leave.
    fn with_ingredients(
        &self, dice: &Dice, recipe: u8, pair: [u8; 2], first: Option<u8>, second: Option<u8>, random: &mut Random,
    ) -> Dice {
        let mut left = self.game.unknown.clone();
        let recipe = recipe as usize;
        left.pairs.retain(|p| *p != pair);
        let mut take = |amount: Option<u8>| {
            let at = amount.and_then(|a| left.amounts.iter().position(|x| *x == a)).unwrap_or_else(|| random.below(left.amounts.len()));
            left.amounts.remove(at)
        };
        // (The given ones are taken before any is rolled.)
        let amounts = match (first, second) {
            (None, Some(b)) => {
                let b = take(Some(b));
                [take(None), b]
            }
            _ => [take(first), take(second)],
        };
        let mut others = self.game.state.clone();
        others.recipes[recipe] = crate::state::Recipe::Finished;
        let rolled = Dice::roll(&others, &left, random);
        let mut with = dice.clone();
        with.ingredients = rolled.ingredients;
        with.ingredients[recipe] = [0; 3];
        with.ingredients[recipe][pair[0] as usize] = amounts[0];
        with.ingredients[recipe][pair[1] as usize] = amounts[1];
        with
    }

    /// In a cave, after the first barrel: whether to go left, to the chest.
    pub fn left(&self, cave: HexId) -> bool {
        let node = || rooted(self.game.state.clone(), 0, NOWHERE);
        let total = |left: bool| -> f32 {
            self.futures.iter().map(|dice| self.go_on(self.options(dice).after_barrel(node(), cave, left), dice)).sum()
        };
        total(true) <= total(false)
    }

    /// Where to come out of a cave or a portal.
    pub fn exit(&self, from: HexId, exits: &[HexId]) -> Option<HexId> {
        let is_cave = self.game.board.kind[from as usize] == Kind::Cave;
        exits.iter().copied().min_by_key(|&h| {
            let mut state = self.game.state.clone();
            if is_cave {
                leave_cave(&mut state, from, h);
            } else {
                state.step(h);
            }
            let total: f32 = self.futures.iter().map(|dice| self.go_on(vec![rooted(state.clone(), 0, NOWHERE)], dice)).sum();
            (total * 1000.0) as i64
        })
    }
}

impl Decision {
    fn from(trail: &[Op], to: HexId) -> Decision {
        match trail.iter().position(|op| op.is_random()) {
            Some(at) => Decision { ops: trail[..=at].to_vec(), to: None },
            None => Decision { ops: trail.to_vec(), to: (to != NOWHERE).then_some(to) },
        }
    }
}

fn rooted(state: State, root: usize, to: HexId) -> Node<Origin> {
    Node { state, trail: Origin { root: root as u16, to, goal: None } }
}
