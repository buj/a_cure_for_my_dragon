//! Imagined dice. The planner never sees the game's: it plans over many random futures, each consistent
//! with what a player can see, and none of them more than a guess.

use crate::state::{ARTIFACTS, BACKPACK, Page, Recipe, State};

/// What the sheet shows of what can still be rolled.
#[derive(Clone, Debug)]
pub struct Unknown {
    pub dialects: Vec<u8>,
    pub pairs: Vec<[u8; 2]>,
    pub amounts: Vec<u8>,
    /// The pages on the wheel when the planning began, in order.
    pub wheel: Vec<Page>,
}

/// A small fast random number generator (xorshift).
#[derive(Clone)]
pub struct Random(u64);

impl Random {
    pub fn new(seed: u64) -> Random {
        let mut random = Random(seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
        for _ in 0..8 {
            random.below(2);
        }
        random
    }
    pub fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 20) as usize % n.max(1)
    }
    fn take<T>(&mut self, from: &mut Vec<T>) -> T {
        from.remove(self.below(from.len()))
    }
}

/// One imagined future.
#[derive(Clone, Debug)]
pub struct Dice {
    pub wheel: Vec<Page>,
    /// The dialect and the ingredients of each recipe (as far as they are not known yet).
    pub dialects: [u8; 3],
    pub ingredients: [[u8; 3]; 3],
    /// How far each page is drawn past the wheel's position: the roll, and the Golden Die's second one.
    pub pages: [[u8; 2]; 16],
    /// Which of `BARRELS` each barrel is.
    pub barrels: [u8; 12],
    /// The order the chests give the artifacts in (those found already are skipped).
    pub chest: [u8; 3],
}

impl Dice {
    pub fn roll(state: &State, unknown: &Unknown, random: &mut Random) -> Dice {
        let mut left = unknown.clone();
        let mut dice = Dice {
            wheel: vec![],
            dialects: [0; 3],
            ingredients: [[0; 3]; 3],
            pages: std::array::from_fn(|_| [random.below(6) as u8, random.below(6) as u8]),
            barrels: std::array::from_fn(|_| random.below(3) as u8),
            chest: [0; 3],
        };
        let mut artifacts: Vec<u8> = (0..ARTIFACTS.len()).map(|i| 1 << i).collect();
        dice.chest = std::array::from_fn(|_| random.take(&mut artifacts));
        for (i, recipe) in state.recipes.iter().enumerate() {
            match recipe {
                Recipe::Unknown => dice.dialects[i] = random.take(&mut left.dialects),
                Recipe::Known(dialect) => dice.dialects[i] = *dialect,
                _ => {}
            }
            if matches!(recipe, Recipe::Unknown | Recipe::Known(_)) {
                for good in random.take(&mut left.pairs) {
                    dice.ingredients[i][good as usize] = random.take(&mut left.amounts);
                }
            }
        }
        dice.wheel = left.wheel;
        dice
    }

    /// The artifact the next chest holds, if any of those the game has (`allowed`) is left. With the Golden
    /// Die, a second roll follows any
    /// first one but the backpack.
    pub fn treasure(&self, state: &State, allowed: u8) -> Option<u8> {
        let mut left = self.chest.iter().copied().filter(|&a| a & allowed != 0 && !state.found(a));
        let first = left.next()?;
        if first != BACKPACK && state.found(crate::state::GOLDEN_DIE) {
            return Some(left.next_back().unwrap_or(first));
        }
        Some(first)
    }
}
