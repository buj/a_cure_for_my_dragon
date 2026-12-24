//! What the web app asks the planner, in JSON (`../../web/src/bot/planner.ts` has the types).

use crate::evaluate::Weights;
use crate::options::Op;
use crate::plan::{Decision, Effort, Goal, Roll, Thinker};
use crate::read::{DIALECTS, Game, InventoryView, PageView, Position, Result, View, artifact, dialect, pair};
use crate::state::SKILLS;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::hash::{DefaultHasher, Hash, Hasher};

/// One of the game's actions, and the choices to make in it.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Step {
    Build { pos: Position },
    /// Shows a page, or buys the one on sale (after which the village shows the next).
    Village { pos: Position },
    Market { trades: Vec<Trade> },
    Merchant { swaps: Vec<[String; 2]> },
    /// The pages to translate, and the skill to learn after each.
    Sage { lessons: Vec<(String, Option<String>)> },
    Dialect { recipe: u8 },
    Ingredients { recipe: u8 },
    /// Everything the recipe still takes.
    Give { recipe: u8 },
    Cave { pos: Position },
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Trade {
    pub paid: InventoryView,
    pub got: InventoryView,
}

/// What to do: the steps, then a move, if there is one to make before deciding again.
#[derive(Debug, Serialize, Deserialize)]
pub struct Plan {
    pub steps: Vec<Step>,
    #[serde(rename = "move")]
    pub to: Option<Position>,
    /// What the move is for (the first thing to do after it), and where.
    pub goal: Option<GoalView>,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct GoalView {
    kind: GoalKind,
    pos: Position,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum GoalKind {
    Build,
    Village,
    Market,
    Merchant,
    Sage,
    Marlon,
    Cave,
}

/// What came up on the dice, to keep or to roll again.
#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RollView {
    Dialect { recipe: u8, dialect: String },
    Pair { recipe: u8, pair: [String; 2] },
    First { recipe: u8, pair: [String; 2], amount: u8 },
    Second { recipe: u8, pair: [String; 2], first: u8, amount: u8 },
    Page { pos: Position, page: PageView },
    FirstBarrel { pos: Position, found: InventoryView },
    SecondBarrel { pos: Position, found: InventoryView },
    Artifact { pos: Position, artifact: String },
}

fn thinking<T>(view: &str, effort: Effort, ask: impl FnOnce(&Thinker) -> Result<T>) -> Result<T> {
    let read: View = serde_json::from_str(view).map_err(|e| e.to_string())?;
    let game = Game::read(&read)?;
    // The futures it imagines depend only on the view, so the same position gets the same answer.
    let mut hasher = DefaultHasher::new();
    view.hash(&mut hasher);
    ask(&Thinker::new(&game, &Weights::default(), effort, hasher.finish()))
}

pub fn decide(view: &str, effort: Effort) -> Result<Option<Plan>> {
    thinking(view, effort, |thinker| {
        Ok(thinker.decide().map(|(decision, goal)| plan(thinker, &decision, goal)))
    })
}

pub fn roll_again(view: &str, roll: &str, effort: Effort) -> Result<bool> {
    let roll: RollView = serde_json::from_str(roll).map_err(|e| e.to_string())?;
    thinking(view, effort, |thinker| {
        let hex = |at| thinker.game.board.hex(at);
        Ok(thinker.roll_again(match &roll {
            RollView::Dialect { recipe, dialect: d } => Roll::Dialect { recipe: *recipe, dialect: dialect(d)? },
            RollView::Pair { recipe, pair: p } => Roll::Pair { recipe: *recipe, pair: pair(p)? },
            RollView::First { recipe, pair: p, amount } => {
                Roll::First { recipe: *recipe, pair: pair(p)?, amount: *amount }
            }
            RollView::Second { recipe, pair: p, first, amount } => {
                Roll::Second { recipe: *recipe, pair: pair(p)?, first: *first, amount: *amount }
            }
            RollView::Page { pos, page } => Roll::Page { village: hex(*pos)?, page: page.read()? },
            RollView::FirstBarrel { pos, found } => Roll::FirstBarrel { cave: hex(*pos)?, barrel: found.barrel()? },
            RollView::SecondBarrel { pos, found } => Roll::SecondBarrel { cave: hex(*pos)?, barrel: found.barrel()? },
            RollView::Artifact { pos, artifact: a } => Roll::Artifact { cave: hex(*pos)?, artifact: artifact(a)? },
        }))
    })
}

/// In a cave, after the first barrel: whether to go to the treasure chest.
pub fn to_the_chest(view: &str, cave: &str, effort: Effort) -> Result<bool> {
    let cave: Position = serde_json::from_str(cave).map_err(|e| e.to_string())?;
    thinking(view, effort, |thinker| Ok(thinker.left(thinker.game.board.hex(cave)?)))
}

/// Which of the exits to leave a cave by.
pub fn exit(view: &str, cave: &str, exits: &str, effort: Effort) -> Result<Option<Position>> {
    let cave: Position = serde_json::from_str(cave).map_err(|e| e.to_string())?;
    let exits: Vec<Position> = serde_json::from_str(exits).map_err(|e| e.to_string())?;
    thinking(view, effort, |thinker| {
        let board = &thinker.game.board;
        let exits = exits.into_iter().map(|p| board.hex(p)).collect::<Result<Vec<_>>>()?;
        Ok(thinker.exit(board.hex(cave)?, &exits).map(|h| board.position(h)))
    })
}

pub fn plan(thinker: &Thinker, decision: &Decision, goal: Goal) -> Plan {
    let at = |h| thinker.game.board.position(h);
    let mut steps: Vec<Step> = vec![];
    // The state as the steps change it.
    let mut state = thinker.game.state.clone();
    state.collect(&thinker.game.board);
    let skill = |bit: u8| SKILLS[bit.trailing_zeros() as usize];
    for (i, &op) in decision.ops.iter().enumerate() {
        match op {
            Op::Build(h) => steps.push(Step::Build { pos: at(h) }),
            // (Buying a page shows the next one.)
            Op::Reveal(_) if i > 0 && matches!(decision.ops[i - 1], Op::Buy(_)) => {}
            Op::Reveal(h) | Op::Buy(h) => steps.push(Step::Village { pos: at(h) }),
            Op::Trade { rubies, goods } => {
                steps.push(Step::Market { trades: trades((state.rubies, state.goods), (rubies, goods), state.capacity()) });
            }
            Op::Swap { from, to } => {
                let swap = [from, to].map(|d| DIALECTS[d as usize].to_string());
                match steps.last_mut() {
                    Some(Step::Merchant { swaps }) => swaps.push(swap),
                    _ => steps.push(Step::Merchant { swaps: vec![swap] }),
                }
            }
            Op::Translate(d) => {
                let lesson = (DIALECTS[d as usize].to_string(), None);
                match steps.last_mut() {
                    // (After a lesson, it may be another sage's turn.)
                    Some(Step::Sage { lessons }) if lessons.iter().all(|(_, learnt)| learnt.is_none()) => lessons.push(lesson),
                    _ => steps.push(Step::Sage { lessons: vec![lesson] }),
                }
            }
            // Each lesson follows a translation: the last ones, when there are more of those.
            Op::Learn(bit) => {
                if let Some(Step::Sage { lessons }) = steps.last_mut()
                    && let Some(place) = lessons.iter_mut().rev().find(|(_, learnt)| learnt.is_none())
                {
                    place.1 = Some(skill(bit).to_string());
                }
            }
            Op::Dialect(recipe) => steps.push(Step::Dialect { recipe }),
            Op::Ingredients(recipe) => steps.push(Step::Ingredients { recipe }),
            Op::Give(recipe) => steps.push(Step::Give { recipe }),
            Op::Cave { at: h, .. } => steps.push(Step::Cave { pos: at(h) }),
        }
        // (What the dice decide comes last.)
        if !op.is_random() {
            thinker.apply(&mut state, op, thinker.any_future());
        }
    }
    let goal = goal.map(|(op, h)| GoalView {
        kind: match op {
            Op::Build(_) => GoalKind::Build,
            Op::Reveal(_) | Op::Buy(_) => GoalKind::Village,
            Op::Trade { .. } => GoalKind::Market,
            Op::Swap { .. } => GoalKind::Merchant,
            Op::Translate(_) | Op::Learn(_) => GoalKind::Sage,
            Op::Dialect(_) | Op::Ingredients(_) | Op::Give(_) => GoalKind::Marlon,
            Op::Cave { .. } => GoalKind::Cave,
        },
        pos: at(h),
    });
    Plan { steps, to: decision.to.map(at), goal }
}

/// The shortest way from holding one thing to another at the market: a ruby is two goods, either way, and goods
/// swap one for one.
fn trades(from: (u8, [u8; 3]), to: (u8, [u8; 3]), capacity: u8) -> Vec<Trade> {
    type Held = (u8, [u8; 3]);
    let mut came_from: HashMap<Held, Held> = HashMap::from([(from, from)]);
    let mut next = VecDeque::from([from]);
    while let Some(held) = next.pop_front() {
        if held == to {
            break;
        }
        let (rubies, goods) = held;
        let with = |changes: &[(usize, i8)]| -> Option<[u8; 3]> {
            let mut goods = goods;
            for &(good, change) in changes {
                goods[good] = goods[good].checked_add_signed(change)?;
            }
            goods.iter().all(|&n| n <= capacity).then_some(goods)
        };
        let mut reach = |rubies: u8, goods: Option<[u8; 3]>| {
            if let Some(goods) = goods
                && rubies <= capacity
                && !came_from.contains_key(&(rubies, goods))
            {
                came_from.insert((rubies, goods), held);
                next.push_back((rubies, goods));
            }
        };
        for a in 0..3 {
            for b in 0..3 {
                if a != b {
                    reach(rubies, with(&[(a, -1), (b, 1)]));
                }
                if a <= b {
                    reach(rubies + 1, with(&[(a, -1), (b, -1)]));
                    if rubies > 0 {
                        reach(rubies - 1, with(&[(a, 1), (b, 1)]));
                    }
                }
            }
        }
    }
    let mut trades = vec![];
    let mut held = to;
    while held != from {
        let Some(&before) = came_from.get(&held) else { return vec![] };
        let lost = |a: Held, b: Held| {
            InventoryView::of(a.0.saturating_sub(b.0), std::array::from_fn(|g| a.1[g].saturating_sub(b.1[g])))
        };
        trades.push(Trade { paid: lost(before, held), got: lost(held, before) });
        held = before;
    }
    trades.reverse();
    trades
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trades_lead_from_one_holding_to_another() {
        // Three goods for a ruby and another good.
        let steps = trades((0, [2, 1, 0]), (1, [0, 0, 1]), 2);
        assert_eq!(steps.len(), 2);
        let mut held = (0i8, [2i8, 1, 0]);
        for Trade { paid, got } in steps {
            let (paid, got) = (paid.barrel().unwrap(), got.barrel().unwrap());
            held.0 += got.rubies as i8 - paid.rubies as i8;
            for g in 0..3 {
                held.1[g] += got.goods[g] as i8 - paid.goods[g] as i8;
            }
            assert!(held.0 <= 2 && held.1.iter().all(|n| (0..=2).contains(n)), "within the capacity");
        }
        assert_eq!(held, (1, [0, 0, 1]));
        assert_eq!(trades((1, [0; 3]), (1, [0; 3]), 2), vec![]);
    }
}
