//! Quick simulated games, with the planner's own copy of the rules, to try out changes to the strategy.
//! (`npm run bot` in `../../web` plays the real game.) Give it views of new games, as JSON files separated
//! by commas (the games take turns with them), and which seeds to play:
//!
//!   sim <view.json,...> <first seed> <one after the last>
//!
//! The effort can be set with EFFORT=futures,candidates,width,horizon, and the weights with WEIGHTS=...

use dragon_planner::board::{Kind, NOWHERE};
use dragon_planner::dice::{Dice, Random, Unknown};
use dragon_planner::evaluate::Weights;
use dragon_planner::options::{Op, Options, leave_cave};
use dragon_planner::plan::{Effort, Roll, Thinker};
use dragon_planner::read::{Game, View};
use dragon_planner::state::{BARRELS, GOLDEN_DIE};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

const TOO_LONG: u16 = 130;
const LOST: u16 = 110;

/// How a game went.
#[derive(Clone, Default)]
struct Played {
    /// The turn it was won on, if it was.
    won: Option<u16>,
    decisions: usize,
}

fn play(start: &View, seed: u64, weights: &Weights, effort: Effort) -> Played {
    let mut now = Game::read(start).expect("a game");
    let mut random = Random::new(seed ^ 0x5eed);
    // The real dice of this game: the planner is never given them.
    let mut dice = Dice::roll(&now.state, &now.unknown, &mut random);
    let mut played = Played::default();
    now.state.collect(&now.board);
    while now.state.turn < TOO_LONG {
        if now.state.won(&now.board) {
            played.won = Some(now.state.turn);
            break;
        }
        played.decisions += 1;
        let think_seed = seed * 1000 + played.decisions as u64;
        let Some((decision, _)) = Thinker::new(&now, weights, effort, think_seed).decide() else {
            break;
        };
        for op in decision.ops {
            roll(&mut now, &mut dice, op, weights, effort, think_seed, &mut random);
        }
        if let Some(to) = decision.to {
            now.state.step(to);
            now.state.collect(&now.board);
        }
    }
    played
}

/// Does something, asking the planner about the Golden Die.
fn roll(now: &mut Game, dice: &mut Dice, op: Op, weights: &Weights, effort: Effort, seed: u64, random: &mut Random) {
    let die = now.state.found(GOLDEN_DIE);
    let again = |now: &Game, roll: Roll| die && Thinker::new(now, weights, effort, seed + 500).roll_again(roll);
    match op {
        Op::Dialect(recipe) => {
            let r = recipe as usize;
            if now.unknown.dialects.len() > 1 && again(now, Roll::Dialect { recipe, dialect: dice.dialects[r] }) {
                *dice = Dice { dialects: Dice::roll(&now.state, &now.unknown, random).dialects, ..dice.clone() };
            }
            now.unknown.dialects.retain(|d| *d != dice.dialects[r]);
        }
        Op::Ingredients(recipe) => {
            let r = recipe as usize;
            let mut left = now.unknown.clone();
            let mut pick = |n: usize, ask: &dyn Fn(usize) -> Option<Roll>| {
                let first = random.below(n);
                if n > 1 && ask(first).is_some_and(|r| again(now, r)) { random.below(n) } else { first }
            };
            let pairs = left.pairs.clone();
            let pair = left.pairs.remove(pick(pairs.len(), &|i| Some(Roll::Pair { recipe, pair: pairs[i] })));
            let amounts = left.amounts.clone();
            let first = left.amounts.remove(pick(amounts.len(), &|i| Some(Roll::First { recipe, pair, amount: amounts[i] })));
            let amounts = left.amounts.clone();
            let second =
                left.amounts.remove(pick(amounts.len(), &|i| Some(Roll::Second { recipe, pair, first, amount: amounts[i] })));
            dice.ingredients[r] = [0; 3];
            dice.ingredients[r][pair[0] as usize] = first;
            dice.ingredients[r][pair[1] as usize] = second;
            now.unknown = Unknown { pairs: left.pairs, amounts: left.amounts, ..left };
        }
        Op::Reveal(h) => {
            let Kind::Village(v) = now.board.kind[h as usize] else { return };
            let rolls = dice.pages[0];
            dice.pages[0] = [rolls[0]; 2];
            let mut shown = now.state.clone();
            Options { board: &now.board, dice, weights }.reveal(&mut shown, v as usize);
            if again(now, Roll::Page { village: h, page: shown.villages[v as usize].page }) {
                dice.pages[0] = [rolls[1]; 2];
            }
        }
        Op::Cave { at, .. } => {
            let mut open = |now: &mut Game, first: bool| {
                let mut barrel = Options { board: &now.board, dice, weights }.barrel(&mut now.state);
                now.state.barrels_drawn = 0;
                let ask = if first { Roll::FirstBarrel { cave: at, barrel } } else { Roll::SecondBarrel { cave: at, barrel } };
                if again(now, ask) {
                    barrel = BARRELS[random.below(3)];
                }
                now.state.gain(barrel);
                dice.barrels.rotate_left(1);
            };
            open(now, true);
            if Thinker::new(now, weights, effort, seed + 501).left(at) {
                let allowed = now.board.artifacts;
                let left: Vec<u8> =
                    dice.chest.iter().copied().filter(|&a| a & allowed != 0 && !now.state.found(a)).collect();
                if let Some(&first) = left.first() {
                    let reroll = left.len() > 1 && again(now, Roll::Artifact { cave: at, artifact: first });
                    now.state.artifacts |= if reroll { left[random.below(left.len())] } else { first };
                }
            } else {
                open(now, false);
            }
            let exits: Vec<u8> =
                now.board.near[at as usize].iter().copied().filter(|&h| now.state.free(&now.board, h)).collect();
            let to = Thinker::new(now, weights, effort, seed + 502).exit(at, &exits).unwrap_or(NOWHERE);
            leave_cave(&mut now.state, at, to);
            now.state.collect(&now.board);
            return;
        }
        _ => {}
    }
    let mut state = now.state.clone();
    Thinker::new(now, weights, Effort { futures: 0, ..effort }, 0).apply(&mut state, op, dice);
    now.state = state;
    if let Op::Reveal(_) = op {
        now.state.pages_drawn = 0;
        dice.pages.rotate_left(1);
    }
}


/// Plays the games (each from a seed, with its own weights) on every core.
fn play_all(starts: &[View], games: &[(u64, Weights)], effort: Effort) -> Vec<Played> {
    let next = AtomicUsize::new(0);
    let mut results = vec![Played::default(); games.len()];
    let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
    let parts: Vec<Vec<(usize, _)>> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..cores)
            .map(|_| {
                scope.spawn(|| {
                    let mut done = vec![];
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some((seed, weights)) = games.get(i) else { return done };
                        done.push((i, play(&starts[*seed as usize % starts.len()], *seed, weights, effort)));
                    }
                })
            })
            .collect();
        workers.into_iter().map(|w| w.join().expect("a game")).collect()
    });
    for (i, result) in parts.into_iter().flatten() {
        results[i] = result;
    }
    results
}

/// The average turn a game is won on; one that is lost counts as `LOST`.
fn average(results: &[Played]) -> f64 {
    results.iter().map(|p| p.won.unwrap_or(LOST) as f64).sum::<f64>() / results.len() as f64
}

fn numbers<T: std::str::FromStr>(name: &str) -> Option<Vec<T>> {
    std::env::var(name).ok().map(|s| s.split(',').filter_map(|x| x.trim().parse().ok()).collect())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |i: usize| args.get(i).and_then(|a| a.parse::<u64>().ok()).unwrap_or(0);
    let starts: Vec<View> = args[1]
        .split(',')
        .map(|file| serde_json::from_str(&std::fs::read_to_string(file).expect("a view's file")).expect("a view"))
        .collect();
    let effort = match numbers::<usize>("EFFORT").as_deref() {
        Some(&[futures, candidates, width, horizon]) => Effort { futures, candidates, width, horizon: horizon as u16 },
        _ => Effort::default(),
    };
    let mut weights = Weights::default();
    if let Some(given) = numbers::<f32>("WEIGHTS") {
        weights.0.iter_mut().zip(given).for_each(|(w, g)| *w = g);
    }
    let games: Vec<(u64, Weights)> = (arg(2)..arg(3)).map(|seed| (seed, weights)).collect();
    let time = Instant::now();
    let results = play_all(&starts, &games, effort);
    let turns: Vec<String> = results.iter().map(|p| p.won.map_or("-".into(), |t| t.to_string())).collect();
    let decisions: usize = results.iter().map(|r| r.decisions).sum();
    let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
    println!("{}", turns.join(" "));
    println!(
        "average {:.2}, won {}, by turn 80 {}, by turn 70 {}, of {}; {:.0} ms per decision",
        average(&results),
        results.iter().filter(|r| r.won.is_some()).count(),
        results.iter().filter(|r| r.won.is_some_and(|t| t <= 80)).count(),
        results.iter().filter(|r| r.won.is_some_and(|t| t <= 70)).count(),
        results.len(),
        time.elapsed().as_secs_f64() * 1000.0 * cores.min(results.len()) as f64 / decisions.max(1) as f64,
    );
}
