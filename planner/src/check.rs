//! Checks the planner's copy of the rules against the Par game: `../../web/src/bot/rules.test.ts` plays actions the
//! planner proposes in the real game, and asks here whether the planner would have expected what came of them.
//!
//! Also, for `interface.test.ts` next to it: what the planner makes of the messages between the two.

use crate::api::{Plan, RollView, Step, plan};
use crate::board::{HexId, Kind};
use crate::dice::{Dice, Random};
use crate::evaluate::Weights;
use crate::options::{Node, Op, Options, buy, leave_cave};
use crate::plan::{Decision, Effort, Thinker};
use crate::read::{DIALECTS, GOODS, Game, Position, Result, SAGES, View};
use crate::search::Search;
use crate::state::{ARTIFACTS, Page, SKILLS, State};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// An action, as the app names it.
#[derive(Deserialize)]
struct Offered {
    kind: String,
    pos: Position,
}

/// Something that can be done, at random: one step, or a move.
pub fn any_plan(view: &str, seed: u64) -> Result<Option<Plan>> {
    let game = read(view)?;
    let weights = Weights::default();
    let thinker = Thinker::new(&game, &weights, Effort { futures: 1, ..Effort::default() }, seed);
    let mut random = Random::new(seed);
    // The first step of each thing the search would try.
    let mut steps: Vec<Step> = vec![];
    let options = Options { board: &game.board, dice: thinker.any_future(), weights: &weights };
    for node in options.all(Node { state: game.state.clone(), trail: vec![] }) {
        if let Some(step) = plan(&thinker, &Decision { ops: node.trail, to: None }, None).steps.into_iter().next()
            && !steps.contains(&step)
        {
            steps.push(step);
        }
    }
    // (Each kind of step as likely as the others.)
    let kinds: Vec<_> = steps.iter().map(std::mem::discriminant).fold(vec![], |mut kinds, k| {
        if !kinds.contains(&k) {
            kinds.push(k);
        }
        kinds
    });
    let mut to: Vec<HexId> = moves(&game).into_iter().map(|(h, _)| h).collect();
    if !kinds.is_empty() && (to.is_empty() || random.below(3) > 0) {
        let kind = kinds[random.below(kinds.len())];
        steps.retain(|s| std::mem::discriminant(s) == kind);
        return Ok(Some(Plan { steps: vec![steps.swap_remove(random.below(steps.len()))], to: None, goal: None }));
    }
    // Half the time towards somewhere special, another place every so often: they are few.
    let special = |h: &HexId| matches!(game.board.kind[*h as usize], Kind::Merchant | Kind::Cave | Kind::Portal | Kind::Sage(_));
    let places: Vec<HexId> = (0..game.board.len() as HexId).filter(special).collect();
    if !places.is_empty() && random.below(2) == 0 {
        let place = places[game.state.turn as usize / 12 * 7 % places.len()];
        if let Some(near) = to.iter().copied().min_by_key(|&h| game.board.distance(h, place)) {
            to = vec![near];
        }
    }
    Ok((!to.is_empty()).then(|| Plan { steps: vec![], to: Some(game.board.position(to[random.below(to.len())])), goal: None }))
}

/// Whether what the game offers is what the planner thinks is possible, and the game is over when the planner
/// thinks so; otherwise, what differs.
pub fn offers(view: &str, actions: &str, ending: Option<&str>) -> Result<Option<String>> {
    let game = read(view)?;
    let (board, state) = (&game.board, &game.state);
    let won = state.won(board);
    if won != (ending == Some("won")) {
        return Ok(Some(format!("the planner says won: {won}, the game: {ending:?}")));
    }
    if won {
        return Ok(None);
    }
    let offered: Vec<Offered> = serde_json::from_str(actions).map_err(|e| e.to_string())?;
    let of_kind = |kind: &str| -> Result<BTreeSet<HexId>> {
        offered.iter().filter(|a| a.kind == kind).map(|a| board.hex(a.pos)).collect()
    };
    let all = moves(&game);
    let expected = [
        ("move", all.iter().filter(|(_, portal)| portal.is_none()).map(|(h, _)| *h).collect()),
        ("portal", all.iter().filter_map(|(_, portal)| *portal).collect()),
        ("cave", caves(&game)),
    ];
    for (kind, planner) in &expected {
        let game: BTreeSet<HexId> = of_kind(kind)?;
        if game != *planner {
            let name = |hexes: &BTreeSet<HexId>| hexes.iter().map(|&h| board.pos[h as usize]).collect::<Vec<_>>();
            return Ok(Some(format!("{kind}: the planner expects {:?}, the game offers {:?}", name(planner), name(&game))));
        }
    }
    let stuck = expected.iter().all(|(_, hexes)| hexes.is_empty());
    Ok((stuck != (ending == Some("deadEnd"))).then(|| format!("the planner says dead end: {stuck}, the game: {ending:?}")))
}

/// Whether a step (or a move) could lead from one view to the other, whatever the dice; otherwise, how the game's
/// result differs from what the planner expects. (Collecting is automatic, until the game is `over`.)
pub fn result(before: &str, step: &str, to: &str, after: &str, over: bool) -> Result<Option<String>> {
    let (game, after) = (read(before)?, read(after)?);
    let step: Option<Step> = serde_json::from_str(step).map_err(|e| e.to_string())?;
    let to: Option<Position> = serde_json::from_str(to).map_err(|e| e.to_string())?;
    let mut expected = match (step, to) {
        (Some(step), _) => after_step(&game, step)?,
        (None, Some(to)) => {
            let mut state = game.state.clone();
            state.step(game.board.hex(to)?);
            vec![state]
        }
        (None, None) => return Err("nothing was done".into()),
    };
    if !over {
        expected.iter_mut().for_each(|s| s.collect(&game.board));
    }
    let actual = seen(&after, &after.state);
    let expected: Vec<_> = expected.iter().map(|s| seen(&game, s)).collect();
    if expected.contains(&actual) {
        return Ok(None);
    }
    Ok(Some(format!("the game came to {actual:?}\nthe planner expected (one of {}) {:?}", expected.len(), expected.first())))
}

/// A message as the planner reads it, written again: without what it doesn't look at, and with what it takes to be
/// none for what it doesn't find.
pub fn echo(message: &str, json: &str) -> Result<String> {
    fn again<T: Serialize + DeserializeOwned>(json: &str) -> Result<String> {
        let read: T = serde_json::from_str(json).map_err(|e| e.to_string())?;
        serde_json::to_string(&read).map_err(|e| e.to_string())
    }
    match message {
        "view" => again::<View>(json),
        "plan" => again::<Plan>(json),
        "roll" => again::<RollView>(json),
        _ => Err(format!("there is no message {message}")),
    }
}

/// The names the planner knows, which are strings in the messages.
pub fn names() -> BTreeMap<&'static str, Vec<&'static str>> {
    BTreeMap::from([
        ("dialects", DIALECTS.to_vec()),
        ("goods", GOODS.to_vec()),
        ("skills", SKILLS.to_vec()),
        ("artifacts", ARTIFACTS.to_vec()),
        ("sages", SAGES.to_vec()),
    ])
}

fn read(view: &str) -> Result<Game> {
    Game::read(&serde_json::from_str::<View>(view).map_err(|e| e.to_string())?)
}

/// What of a state shows in the game's view: all but how many imagined rolls were used, with the wheel as a list.
fn seen(game: &Game, state: &State) -> (State, Vec<Page>) {
    let wheel = game.unknown.wheel.iter().enumerate().filter(|(i, _)| state.wheel >> i & 1 == 1).map(|(_, p)| *p).collect();
    (State { wheel: 0, pages_drawn: 0, barrels_drawn: 0, ..state.clone() }, wheel)
}

fn any_dice(game: &Game) -> Dice {
    Dice::roll(&game.state, &game.unknown, &mut Random::new(1))
}

fn moves(game: &Game) -> Vec<(HexId, Option<HexId>)> {
    let (weights, dice) = (Weights::default(), any_dice(game));
    let mut all = vec![];
    Search { board: &game.board, weights: &weights, dice: &dice }.each_move(&game.state, |h, portal| all.push((h, portal)));
    all
}

fn caves(game: &Game) -> BTreeSet<HexId> {
    let (board, state) = (&game.board, &game.state);
    let near = board.near[state.pos as usize].iter().copied();
    near.filter(|&h| {
        board.kind[h as usize] == Kind::Cave
            && state.can_enter(h)
            && board.near[h as usize].iter().any(|&exit| state.free(board, exit))
    })
    .collect()
}

/// Every state a step can come to, by the planner's rules.
fn after_step(game: &Game, step: Step) -> Result<Vec<State>> {
    let weights = Weights::default();
    let thinker = Thinker::new(game, &weights, Effort { futures: 1, ..Effort::default() }, 1);
    let dice = any_dice(game);
    let state = game.state.clone();
    let index = |names: &[&str], name: &str| {
        names.iter().position(|n| *n == name).map(|i| i as u8).ok_or_else(|| format!("unknown name {name}"))
    };
    // One after the other, without dice.
    let all = |ops: Vec<Op>| {
        let mut state = state.clone();
        ops.into_iter().for_each(|op| thinker.apply(&mut state, op, &dice));
        vec![state]
    };
    let hex = |at| game.board.hex(at);
    Ok(match step {
        Step::Build { pos } => all(vec![Op::Build(hex(pos)?)]),
        Step::Market { trades } => {
            let (mut rubies, mut goods) = (state.rubies, state.goods);
            for trade in trades {
                let (paid, got) = (trade.paid.barrel()?, trade.got.barrel()?);
                rubies = rubies + got.rubies - paid.rubies;
                goods = std::array::from_fn(|g| goods[g] + got.goods[g] - paid.goods[g]);
            }
            all(vec![Op::Trade { rubies, goods }])
        }
        Step::Merchant { swaps } => all(swaps
            .iter()
            .map(|[give, get]| Ok(Op::Swap { from: index(&DIALECTS, give)?, to: index(&DIALECTS, get)? }))
            .collect::<Result<_>>()?),
        Step::Sage { lessons } => {
            let mut ops = vec![];
            for (dialect, skill) in &lessons {
                ops.push(Op::Translate(index(&DIALECTS, dialect)?));
                if let Some(skill) = skill {
                    ops.push(Op::Learn(1 << index(&SKILLS, skill)?));
                }
            }
            all(ops)
        }
        Step::Give { recipe } => all(vec![Op::Give(recipe)]),
        // What the dice decide: every way they can fall.
        Step::Dialect { recipe } => game
            .unknown
            .dialects
            .iter()
            .map(|&dialect| {
                let (mut state, mut dice) = (state.clone(), dice.clone());
                dice.dialects[recipe as usize] = dialect;
                thinker.apply(&mut state, Op::Dialect(recipe), &dice);
                state
            })
            .collect(),
        Step::Ingredients { recipe } => {
            let amounts = &game.unknown.amounts;
            let mut states = vec![];
            for &[a, b] in &game.unknown.pairs {
                for (i, &first) in amounts.iter().enumerate() {
                    for (_, &second) in amounts.iter().enumerate().filter(|(j, _)| *j != i) {
                        let (mut state, mut dice) = (state.clone(), dice.clone());
                        dice.ingredients[recipe as usize] = [0; 3];
                        dice.ingredients[recipe as usize][a as usize] = first;
                        dice.ingredients[recipe as usize][b as usize] = second;
                        thinker.apply(&mut state, Op::Ingredients(recipe), &dice);
                        states.push(state);
                    }
                }
            }
            states
        }
        Step::Village { pos } => {
            let Kind::Village(v) = game.board.kind[hex(pos)? as usize] else { return Err("not a village".into()) };
            let mut state = state;
            if state.villages[v as usize].on_sale().is_some() {
                buy(&mut state, v as usize);
            }
            if state.villages[v as usize].revealed == 2 || state.wheel == 0 {
                return Ok(vec![state]);
            }
            (0..6)
                .map(|roll| {
                    let (mut state, mut dice) = (state.clone(), dice.clone());
                    dice.pages[0] = [roll; 2];
                    Options { board: &game.board, dice: &dice, weights: &weights }.reveal(&mut state, v as usize);
                    state
                })
                .collect()
        }
        Step::Cave { pos } => {
            let cave = hex(pos)?;
            let mut states = vec![];
            for first in 0..3 {
                for second in 0..3 {
                    for left in [true, false] {
                        let mut dice = dice.clone();
                        dice.barrels[..2].copy_from_slice(&[first, second]);
                        dice.chest = [1 << second; 3];
                        let options = Options { board: &game.board, dice: &dice, weights: &weights };
                        let node: Node<Vec<Op>> = Node { state: state.clone(), trail: vec![] };
                        states.extend(options.cave(&node, cave, left).into_iter().map(|n| n.state));
                    }
                }
            }
            // An empty chest, which the planner never goes for: the first barrel only.
            for barrel in crate::state::BARRELS {
                for &to in game.board.near[cave as usize].iter().filter(|&&h| state.free(&game.board, h)) {
                    let mut out = state.clone();
                    if out.artifacts & game.board.artifacts == game.board.artifacts {
                        out.gain(barrel);
                        leave_cave(&mut out, cave, to);
                        states.push(out);
                    }
                }
            }
            states
        }
    })
}
