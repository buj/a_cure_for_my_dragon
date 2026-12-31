//! What a player can do where they stand, without taking a turn: every combination worth considering of
//! building, trading, buying pages, translating, learning and seeing Marlon, and a visit to a cave.

use crate::board::{Board, HexId, Kind};
use crate::dice::Dice;
use crate::evaluate::Weights;
use crate::state::{
    BARRELS, Barrel, DIALECT_PRICE, GOLDEN_DIE, MAX_PAGES, NEGOTIATION, PAGES, Page, Recipe,
    State,
};

/// One thing done.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Op {
    Build(HexId),
    /// The village at the hex shows a page. (The second one shows itself, once the first is bought.)
    Reveal(HexId),
    Buy(HexId),
    /// Trades at the market until this is what's held.
    Trade { rubies: u8, goods: [u8; 3] },
    /// Gives the merchant a page in one dialect for one in another.
    Swap { from: u8, to: u8 },
    Translate(u8),
    Learn(u8),
    Dialect(u8),
    Ingredients(u8),
    Give(u8),
    Cave { at: HexId, left: bool },
}

impl Op {
    /// Whether the dice decide what comes of it.
    pub fn is_random(self) -> bool {
        matches!(self, Op::Reveal(_) | Op::Dialect(_) | Op::Ingredients(_) | Op::Cave { .. })
    }
}

/// What is kept about how a state came about.
pub trait Trail: Clone {
    fn note(&mut self, op: Op, at: HexId);
}

/// Everything that was done.
impl Trail for Vec<Op> {
    fn note(&mut self, op: Op, _: HexId) {
        self.push(op);
    }
}

#[derive(Clone, Debug)]
pub struct Node<T> {
    pub state: State,
    pub trail: T,
}

impl<T: Trail> Node<T> {
    fn did(&self, op: Op, at: HexId, change: impl FnOnce(&mut State)) -> Node<T> {
        let mut next = self.clone();
        change(&mut next.state);
        next.trail.note(op, at);
        next
    }
}

/// How many combinations are kept after a market or a sage (which multiply them).
const KEEP: usize = 24;

pub struct Options<'a> {
    pub board: &'a Board,
    pub dice: &'a Dice,
    pub weights: &'a Weights,
}

impl Options<'_> {
    /// All that can come of `node` before its next move (doing nothing included).
    pub fn all<T: Trail>(&self, node: Node<T>) -> Vec<Node<T>> {
        let here = self.without_caves(node);
        let mut all = vec![];
        for &cave in &self.board.near[here[0].state.pos as usize] {
            if self.board.kind[cave as usize] != Kind::Cave {
                continue;
            }
            for node in &here {
                let state = &node.state;
                if !state.can_enter(cave) || state.all_finished() {
                    continue;
                }
                for left in [true, false] {
                    all.extend(self.cave(node, cave, left).into_iter().flat_map(|n| self.without_caves(n)));
                }
            }
        }
        all.extend(here);
        all
    }

    fn without_caves<T: Trail>(&self, mut node: Node<T>) -> Vec<Node<T>> {
        let board = self.board;
        node.state.collect(board);
        let near = &board.near[node.state.pos as usize];
        let mut nodes = vec![node];
        for &h in near {
            if let Kind::Site { good, site } = board.kind[h as usize] {
                self.build(&mut nodes, h, good, site);
            }
        }
        for &h in near {
            match board.kind[h as usize] {
                Kind::Village(v) => self.village(&mut nodes, h, v as usize),
                Kind::Market => self.market(&mut nodes, h),
                Kind::Merchant => self.merchant(&mut nodes, h),
                Kind::Sage(sage) => self.sage(&mut nodes, h, sage),
                Kind::Marlon => self.marlon(&mut nodes, h),
                _ => {}
            }
        }
        for node in &mut nodes {
            node.state.collect(board);
        }
        nodes
    }

    fn build<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId, good: u8, site: u8) {
        for i in 0..nodes.len() {
            let state = &nodes[i].state;
            if state.was_at(h) || state.has_building(site) || state.rubies == 0
                || state.goods[good as usize] == state.capacity()
            {
                continue;
            }
            let built = nodes[i].did(Op::Build(h), h, |s| {
                s.rubies -= 1;
                s.built |= 1 << site;
                s.collect(self.board);
            });
            nodes.push(built);
        }
    }

    fn village<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId, v: usize) {
        let mut next = vec![];
        for node in nodes.drain(..) {
            let mut node = if node.state.villages[v].revealed == 0 && node.state.wheel != 0 {
                node.did(Op::Reveal(h), h, |s| self.reveal(s, v))
            } else {
                node
            };
            next.push(node.clone());
            while let Some((page, price)) = node.state.villages[v].on_sale() {
                if node.state.goods[page.good as usize] < price {
                    break;
                }
                node = node.did(Op::Buy(h), h, |s| {
                    buy(s, v);
                    s.collect(self.board);
                });
                if node.state.villages[v].revealed < 2 && node.state.wheel != 0 {
                    node = node.did(Op::Reveal(h), h, |s| self.reveal(s, v));
                }
                next.push(node.clone());
            }
        }
        *nodes = next;
    }

    /// A page is drawn from the wheel for a village. With the Golden Die, a page there's no use for now is
    /// rolled again.
    pub fn reveal(&self, state: &mut State, v: usize) {
        let left: Vec<usize> = (0..self.dice.wheel.len()).filter(|i| state.wheel >> i & 1 == 1).collect();
        let n = left.len();
        if n == 0 {
            return;
        }
        let rolls = self.dice.pages[state.pages_drawn as usize % self.dice.pages.len()];
        let price = state.villages[v].revealed + 1;
        let place = |roll: u8| (state.wheel_pos as usize + roll as usize) % n;
        let mut at = place(rolls[0]);
        if state.found(GOLDEN_DIE) && !useful(state, self.dice.wheel[left[at]], price) {
            at = place(rolls[1]);
        }
        state.wheel &= !(1 << left[at]);
        state.wheel_pos = if n > 1 { (at % (n - 1)) as u8 } else { 0 };
        state.villages[v].page = self.dice.wheel[left[at]];
        state.villages[v].revealed += 1;
        state.pages_drawn += 1;
    }

    fn market<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId) {
        let mut next = vec![];
        for node in nodes.drain(..) {
            let state = &node.state;
            let capacity = state.capacity() as i32;
            let (rubies, held) = (state.rubies as i32, state.goods.iter().sum::<u8>() as i32);
            let mut wanted = [0u8; 3];
            for recipe in &state.recipes {
                if let Recipe::Collecting(needs) = recipe {
                    for (w, n) in wanted.iter_mut().zip(needs) {
                        *w += n;
                    }
                }
            }
            // A ruby is two goods, either way; and goods swap one for one.
            for bought in -1..=(capacity - rubies).min(held / 2) {
                let left = held - 2 * bought;
                if rubies + bought < 0 || left > 3 * capacity {
                    continue;
                }
                let mut splits = vec![];
                for a in 0..=capacity.min(left) {
                    for b in 0..=capacity.min(left - a) {
                        let c = left - a - b;
                        let goods = [a as u8, b as u8, c as u8];
                        if c > capacity || (bought == 0 && goods == state.goods) {
                            continue;
                        }
                        // What the recipes take first, then some of each.
                        let score: f32 = goods
                            .iter()
                            .zip(&wanted)
                            .map(|(&g, &w)| g.min(w) as f32 - 0.12 * (g as f32) * (g as f32))
                            .sum();
                        splits.push((score, goods));
                    }
                }
                splits.sort_by(|a, b| b.0.total_cmp(&a.0));
                let rubies = (rubies + bought) as u8;
                for &(_, goods) in splits.iter().take(4) {
                    next.push(node.did(Op::Trade { rubies, goods }, h, |s| {
                        s.rubies = rubies;
                        s.goods = goods;
                    }));
                }
            }
            next.push(node);
        }
        *nodes = self.best(next);
    }

    fn merchant<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId) {
        let mut next = vec![];
        for node in nodes.drain(..) {
            next.push(node.clone());
            if !node.state.learnt(NEGOTIATION) {
                continue;
            }
            let wants = Wants::of(&node.state);
            let mut node = node;
            let swap = |node: &Node<T>, from: usize, to: usize| {
                node.did(Op::Swap { from: from as u8, to: to as u8 }, h, |s| {
                    s.lose_page(from);
                    s.gain_page(to);
                })
            };
            // Spare pages become the ones missing most.
            loop {
                let state = &node.state;
                let missing = |d: usize| wants.needed[d].saturating_sub(state.pages_of(d));
                let spare = |d: usize| state.pages_of(d).saturating_sub(wants.needed[d]);
                let to = (0..4).max_by_key(|&d| missing(d)).unwrap_or(0);
                let from = (0..4).max_by_key(|&d| (spare(d) > 0, spare(d) * 4 + (state.raw[d] > 0) as u8)).unwrap_or(0);
                if missing(to) == 0 || spare(from) == 0 {
                    break;
                }
                node = swap(&node, from, to);
                next.push(node.clone());
            }
            // While a recipe's dialect is unknown: two of a kind of a dialect it may have.
            if wants.unknown_pages > 0 {
                for to in (0..4).filter(|&d| wants.open[d]) {
                    let mut two = node.clone();
                    for from in (0..4).filter(|&d| d != to && wants.needed[d] == 0) {
                        while two.state.pages_of(from) > 0 && two.state.pages_of(to) < 2 {
                            two = swap(&two, from, to);
                        }
                    }
                    if two.state != node.state {
                        next.push(two);
                    }
                }
            }
        }
        *nodes = next;
    }

    fn sage<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId, sage: u8) {
        let mut next = vec![];
        for node in nodes.drain(..) {
            let state = &node.state;
            let raw: u8 = state.raw.iter().sum();
            if state.rubies == 0 || raw == 0 {
                next.push(node);
                continue;
            }
            let wants = Wants::of(state);
            for lessons in lessons(self.board.sage_skills[sage as usize]) {
                let count = lessons.len() as u8;
                if lessons.iter().any(|&skill| state.learnt(skill)) || state.rubies < 2 * count {
                    continue;
                }
                // Each lesson follows a translation. Translate as much as the rubies allow, or one less.
                let most = raw.min(state.rubies - count);
                for total in (1.max(count).max(most.saturating_sub(1))..=most).rev() {
                    for pages in splits(total, state.raw) {
                        // Pages no recipe needs are translated only for a lesson.
                        let useless: u8 = (0..4)
                            .map(|d| pages[d].min((state.translated[d] + pages[d]).saturating_sub(wants.most(d))))
                            .sum();
                        if useless > count {
                            continue;
                        }
                        let mut node = node.clone();
                        for d in 0..4 {
                            for _ in 0..pages[d] {
                                node = node.did(Op::Translate(d as u8), h, |s| {
                                    s.raw[d] -= 1;
                                    s.translated[d] += 1;
                                    s.rubies -= 1;
                                });
                            }
                        }
                        for &skill in &lessons {
                            node = node.did(Op::Learn(skill), h, |s| {
                                s.skills |= skill;
                                s.rubies -= 1;
                            });
                        }
                        next.push(node);
                    }
                }
            }
            next.push(node);
        }
        *nodes = self.best(next);
    }

    fn marlon<T: Trail>(&self, nodes: &mut Vec<Node<T>>, h: HexId) {
        let mut next = vec![];
        for node in nodes.drain(..) {
            // Any of the unknown dialects the rubies pay for; then all the ingredients that can be learnt.
            for set in 0..8u8 {
                let chosen = |r: usize| set >> r & 1 == 1;
                let price: u8 = (0..3).filter(|&r| chosen(r)).map(|r| DIALECT_PRICE[r]).sum();
                if price > node.state.rubies || (0..3).any(|r| chosen(r) && node.state.recipes[r] != Recipe::Unknown) {
                    continue;
                }
                let mut node = node.clone();
                for r in (0..3).filter(|&r| chosen(r)) {
                    node = node.did(Op::Dialect(r as u8), h, |s| self.learn_dialect(s, r));
                }
                for r in 0..3 {
                    if let Recipe::Known(d) = node.state.recipes[r]
                        && node.state.translated[d as usize] >= PAGES[r]
                    {
                        node = node.did(Op::Ingredients(r as u8), h, |s| self.learn_ingredients(s, r));
                    }
                }
                let kept = node.clone();
                // What finishes a recipe first.
                let short = |s: &State, r: usize| match s.recipes[r] {
                    Recipe::Collecting(needs) => needs.iter().zip(&s.goods).any(|(n, g)| n > g),
                    _ => true,
                };
                for finishing in [true, false] {
                    for r in 0..3 {
                        let Recipe::Collecting(needs) = node.state.recipes[r] else { continue };
                        let some = needs.iter().zip(&node.state.goods).any(|(&n, &g)| n > 0 && g > 0);
                        if some && short(&node.state, r) != finishing {
                            node = node.did(Op::Give(r as u8), h, |s| s.give(r));
                        }
                    }
                }
                if node.state.goods != kept.state.goods && !node.state.all_finished() {
                    next.push(kept);
                }
                next.push(node);
            }
        }
        *nodes = next;
    }

    pub fn learn_dialect(&self, state: &mut State, r: usize) {
        state.rubies -= DIALECT_PRICE[r];
        state.recipes[r] = Recipe::Known(self.dice.dialects[r]);
        state.open_dialects &= !(1 << self.dice.dialects[r]);
    }

    pub fn learn_ingredients(&self, state: &mut State, r: usize) {
        if let Recipe::Known(dialect) = state.recipes[r] {
            state.translated[dialect as usize] -= PAGES[r];
            state.recipes[r] = Recipe::Collecting(self.dice.ingredients[r]);
        }
    }

    pub fn barrel(&self, state: &mut State) -> Barrel {
        let barrel = BARRELS[self.dice.barrels[state.barrels_drawn as usize % self.dice.barrels.len()] as usize];
        state.barrels_drawn += 1;
        barrel
    }

    /// A visit to a cave: the first barrel, then the chest (left) or the second one, then every way out.
    pub fn cave<T: Trail>(&self, node: &Node<T>, cave: HexId, left: bool) -> Vec<Node<T>> {
        let first = node.did(Op::Cave { at: cave, left }, cave, |s| {
            let barrel = self.barrel(s);
            s.gain(barrel);
        });
        self.after_barrel(first, cave, left)
    }

    pub fn after_barrel<T: Trail>(&self, mut node: Node<T>, cave: HexId, left: bool) -> Vec<Node<T>> {
        if left {
            // An empty chest is no reason to go there.
            let Some(artifact) = self.dice.treasure(&node.state, self.board.artifacts) else { return vec![] };
            node.state.artifacts |= artifact;
        } else {
            let barrel = self.barrel(&mut node.state);
            node.state.gain(barrel);
        }
        self.board.near[cave as usize]
            .iter()
            .filter(|&&h| node.state.free(self.board, h))
            .map(|&h| {
                let mut out = node.clone();
                leave_cave(&mut out.state, cave, h);
                out
            })
            .collect()
    }

    /// The best few by their looks, so that the combinations don't get out of hand.
    fn best<T: Trail>(&self, mut nodes: Vec<Node<T>>) -> Vec<Node<T>> {
        if nodes.len() > KEEP {
            nodes.sort_by_cached_key(|n| (self.weights.evaluate(self.board, &n.state) * 1000.0) as i64);
            nodes.truncate(KEEP);
        }
        nodes
    }
}

/// What can be learned on a visit to a sage who teaches `skills` (as bits): nothing, one of them, or two
/// (each takes two rubies, so there's no room for a third).
fn lessons(skills: u8) -> Vec<Vec<u8>> {
    let each: Vec<u8> = (0..8).map(|i| 1 << i).filter(|bit| skills & bit != 0).collect();
    let mut all = vec![vec![]];
    all.extend(each.iter().map(|&a| vec![a]));
    for (i, &a) in each.iter().enumerate() {
        all.extend(each[i + 1..].iter().map(|&b| vec![a, b]));
    }
    all
}

/// Coming out of a cave takes four turns in all.
pub fn leave_cave(state: &mut State, cave: HexId, to: HexId) {
    state.last_cave = cave;
    state.turn += 3;
    state.step(to);
}

pub fn buy(state: &mut State, v: usize) {
    if let Some((page, price)) = state.villages[v].on_sale() {
        state.goods[page.good as usize] -= price;
        state.villages[v].bought += 1;
        state.gain_page(page.dialect as usize);
    }
}

/// Whether a page can be paid for now, and may be of use.
fn useful(state: &State, page: Page, price: u8) -> bool {
    let d = page.dialect as usize;
    let wants = Wants::of(state);
    state.goods[page.good as usize] >= price
        && state.pages_of(d) < MAX_PAGES
        && (state.learnt(NEGOTIATION) || state.pages_of(d) < wants.most(d))
}

/// Which pages the recipes take.
pub struct Wants {
    /// Per dialect, for the recipes whose dialect is known.
    pub needed: [u8; 4],
    /// The dialects the other recipes may have, and the most pages one of those takes.
    pub open: [bool; 4],
    pub unknown_pages: u8,
}

impl Wants {
    pub fn of(state: &State) -> Wants {
        let mut wants = Wants {
            needed: [0; 4],
            open: std::array::from_fn(|d| state.open_dialects >> d & 1 == 1),
            unknown_pages: 0,
        };
        for (r, recipe) in state.recipes.iter().enumerate() {
            match recipe {
                Recipe::Unknown => wants.unknown_pages = wants.unknown_pages.max(PAGES[r]),
                Recipe::Known(d) => wants.needed[*d as usize] = PAGES[r],
                _ => {}
            }
        }
        wants
    }
    /// The most pages of a dialect the recipes may take.
    pub fn most(&self, d: usize) -> u8 {
        if self.open[d] { self.unknown_pages } else { self.needed[d] }
    }
}

/// The ways to take `total` pages from `held`.
fn splits(total: u8, held: [u8; 4]) -> Vec<[u8; 4]> {
    let mut all = vec![];
    for a in 0..=total.min(held[0]) {
        for b in 0..=(total - a).min(held[1]) {
            for c in 0..=(total - a - b).min(held[2]) {
                let d = total - a - b - c;
                if d <= held[3] {
                    all.push([a, b, c, d]);
                }
            }
        }
    }
    all
}
