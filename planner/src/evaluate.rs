//! How good a state looks: the turn the game is likely to be won on. It uses only what the player can see
//! (never the imagined dice), so what is unknown counts as average.

use crate::board::{Board, Kind};
use crate::state::{
    BACKPACK, DIALECT_PRICE, HEFTY_POCKETS, NEGOTIATION, PAGES, Recipe, SPELUNKING, SWIFT_BOOTS, State, WOODLAND_EXPLORER,
};

/// The weights of `evaluate`. They were found by playing many simulated games.
#[derive(Clone, Copy, Debug)]
pub struct Weights(pub [f32; Weights::COUNT]);

#[repr(usize)]
#[derive(Clone, Copy)]
enum W {
    /// Turns, whatever is left to do.
    Base,
    /// Per good still to be made (a ruby is two).
    Good,
    /// Per page still to be found.
    Page,
    /// Per step of the recipes still to be done with Marlon.
    Stage,
    /// Per trip for the goods the recipes take.
    Trip,
    // What a skill does to the turns left (times this).
    NoBoots,
    NoHefty,
    Woodland,
    Negotiation,
    Spelunking,
    Backpack,
    /// How much of a missing page a spare one makes up for, with and without Negotiation.
    SpareNegotiation,
    SpareAlone,
    /// How much the goods and the rubies in hand count.
    GoodsHeld,
    RubiesHeld,
    /// Per building more than the first three (up to four).
    Building,
    /// Per step to Marlon.
    ToMarlon,
    /// Per free hex missing next to Marlon: for the visits still needed, and to be safe.
    MarlonShort,
    MarlonLow,
    /// The same for the markets.
    MarketShort,
    MarketLow,
    /// The same for where a good can be had: for the loads the recipes still take, and to be safe.
    SourceShort,
    SourceLow,
    /// How much of a source a hex is that has no building yet.
    Unbuilt,
    /// How many free hexes next to Marlon there should be on top of the visits still expected.
    MarlonSpare,
}

impl Weights {
    pub const COUNT: usize = 25;
}

impl Default for Weights {
    fn default() -> Self {
        Weights([
            3.091, 0.42, 1.5, 0.6, 1.118, 1.166, 1.343, 0.93, 1.0, 0.831, 0.92, 0.717, 0.25, 0.461, 0.764, 0.0112,
            0.223, 8.89, 0.8, 1.355, 0.21, 6.0, 0.4, 0.4, 2.0,
        ])
    }
}

impl std::ops::Index<W> for Weights {
    type Output = f32;
    fn index(&self, w: W) -> &f32 {
        &self.0[w as usize]
    }
}

impl Weights {
    pub fn evaluate(&self, board: &Board, state: &State) -> f32 {
        let w = self;
        let speed = state.speed();
        if state.all_finished() {
            return state.turn as f32 + board.distance(state.pos, board.home).div_ceil(speed) as f32;
        }

        // What's left: rubies to spend, pages to find, goods to bring.
        let (mut rubies, mut missing, mut used, mut stages) = (0.0, 0.0, 0.0, 0.0);
        let (mut known_goods, mut unknown_goods) = ([0.0f32; 3], 0.0);
        let (mut unknown_dialects, mut unlearnt) = (false, 0);
        let open = state.open_dialects.count_ones().max(1) as f32;
        for (r, recipe) in state.recipes.iter().enumerate() {
            let pages = PAGES[r];
            // Raw pages count for finding them, translated ones for the rubies too.
            let mut need = |translated: f32, found: f32| {
                rubies += pages as f32 - translated;
                missing += pages as f32 - found;
                used += found;
                unknown_goods += 5.0;
                unlearnt += 1;
            };
            match *recipe {
                Recipe::Unknown => {
                    let average = |count: &dyn Fn(usize) -> u8| {
                        (0..4).filter(|d| state.open_dialects >> d & 1 == 1).map(|d| pages.min(count(d)) as f32).sum::<f32>()
                            / open
                    };
                    need(average(&|d| state.translated[d]), average(&|d| state.pages_of(d)));
                    rubies += DIALECT_PRICE[r] as f32;
                    unknown_dialects = true;
                    stages += 2.0;
                }
                Recipe::Known(d) => {
                    let d = d as usize;
                    need(pages.min(state.translated[d]) as f32, pages.min(state.pages_of(d)) as f32);
                    stages += 1.0;
                }
                Recipe::Collecting(needs) => {
                    for (k, n) in known_goods.iter_mut().zip(needs) {
                        *k += n as f32;
                    }
                }
                Recipe::Finished => {}
            }
        }

        let pages: u8 = (0..4).map(|d| state.pages_of(d)).sum();
        let spare = (pages as f32 - used).max(0.0);
        let help = if state.learnt(NEGOTIATION) { w[W::SpareNegotiation] } else { w[W::SpareAlone] };
        let missing_after = missing - help * missing.min(spare);

        let capacity = state.capacity() as f32;
        let held: f32 = state.goods.iter().map(|&g| g as f32).sum();
        let matching: f32 = known_goods.iter().zip(state.goods).map(|(k, g)| k.min(g as f32)).sum();
        let to_earn = (rubies - state.rubies as f32).max(0.0);
        let useful = held.min(matching + 2.0 * to_earn + 1.2 * missing_after + unknown_goods);
        let earning = (rubies - w[W::RubiesHeld] * rubies.min(state.rubies as f32)).max(0.0);
        let goods = 2.0 * earning + known_goods.iter().sum::<f32>() + unknown_goods + 1.2 * missing_after
            - w[W::GoodsHeld] * useful;
        let trips = if to_earn < 0.5 && unknown_goods == 0.0 {
            known_goods.iter().zip(state.goods).map(|(k, g)| ((k - g as f32).max(0.0) / capacity).ceil()).sum()
        } else {
            goods / 3.0
        };

        let mut turns = w[W::Base]
            + w[W::Good] * goods
            + w[W::Page] * missing_after
            + w[W::Stage] * stages
            + w[W::Trip] * trips;

        // The skills make everything left quicker.
        if !state.learnt(SWIFT_BOOTS) {
            turns *= w[W::NoBoots];
        }
        if !state.learnt(HEFTY_POCKETS) {
            turns *= w[W::NoHefty];
        }
        if state.found(BACKPACK) {
            turns *= w[W::Backpack];
        }
        if state.learnt(WOODLAND_EXPLORER) {
            turns *= w[W::Woodland];
        }
        if state.learnt(NEGOTIATION) {
            turns *= 1.0 - (1.0 - w[W::Negotiation]) * (missing_after / 3.0).min(1.0);
        }
        if state.learnt(SPELUNKING) {
            turns *= w[W::Spelunking];
        }
        turns *= 1.0 - w[W::Building] * (state.built.count_ones() as f32 - 3.0).min(4.0);

        // Each visit uses up a free hex next to what it visits.
        let free = |h: u8| state.free_next_to(board, h) as f32;
        let marlon = free(board.marlon);
        // A visit brings no more of a good than fits. (The first one of a recipe can be when its
        // ingredients are learnt; how many more it takes isn't known before, but likely.)
        let most = known_goods.iter().copied().fold(0.0, f32::max);
        let loads = if unlearnt == 0 {
            (most / capacity).ceil()
        } else {
            ((most + 2.0 * unlearnt as f32).max([0.0, 3.2, 5.5, 6.3][unlearnt]) / capacity + 0.4).max(1.0)
        };
        let visits = unknown_dialects as u8 as f32 + loads;
        turns += w[W::MarlonShort] * (visits - marlon).max(0.0) + w[W::MarlonLow] * (visits + w[W::MarlonSpare] - marlon).max(0.0);
        let markets: f32 = board.markets.iter().map(|&m| free(m)).sum();
        turns += w[W::MarketShort] * (to_earn / capacity + 0.5 - markets).max(0.0);
        if to_earn > 0.0 {
            turns += w[W::MarketLow] * (5.0 - markets).max(0.0);
        }

        // So does each load of a good.
        for (good, known) in known_goods.iter().enumerate() {
            // (An unknown recipe takes a good with two chances in three, about 2.5 of it.)
            let loads = ((known - state.goods[good] as f32).max(0.0) / capacity).ceil() + unknown_goods / 15.0;
            if loads == 0.0 {
                continue;
            }
            let mut sources = markets;
            for &h in &board.sites_for[good] {
                if sources >= loads + 3.0 {
                    break;
                }
                if let Kind::Site { site, .. } = board.kind[h as usize] {
                    if state.has_building(site) {
                        sources += free(h);
                    } else if !state.was_at(h) {
                        sources += w[W::Unbuilt] * free(h).min(2.0);
                    }
                }
            }
            turns += w[W::SourceShort] * (loads - sources).max(0.0) + w[W::SourceLow] * (3.0 + loads - sources).max(0.0);
        }

        // The way to Marlon matters most near the end.
        let steps = board.distance(state.pos, board.marlon).saturating_sub(1) as f32;
        turns += w[W::ToMarlon] * steps / speed as f32 * if goods < 4.0 { 1.6 } else { 0.6 };
        turns += 0.1 * board.distance(board.marlon, board.home) as f32;
        state.turn as f32 + turns
    }
}
