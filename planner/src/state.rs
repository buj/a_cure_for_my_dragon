//! A game as the planner sees it: small, and quick to copy.

use crate::board::{Board, HexId, Kind};

pub const HEFTY_POCKETS: u8 = 1;
pub const NEGOTIATION: u8 = 2;
pub const WOODLAND_EXPLORER: u8 = 4;
pub const SWIFT_BOOTS: u8 = 8;
pub const SPELUNKING: u8 = 16;
pub const MOUNTAINEERING: u8 = 32;
/// The skills, in the order of their bits, as the web app names them.
pub const SKILLS: [&str; 6] =
    ["HeftyPockets", "Negotiation", "WoodlandExplorer", "SwiftBoots", "Spelunking", "Mountaineering"];
/// What each sage teaches in the printed game (a game's own setup is in its `Board`).
pub const SAGE_SKILLS: [u8; 3] =
    [HEFTY_POCKETS | NEGOTIATION, MOUNTAINEERING | SPELUNKING, WOODLAND_EXPLORER | SWIFT_BOOTS];

pub const BACKPACK: u8 = 1;
pub const PORTAL_STONE: u8 = 2;
pub const GOLDEN_DIE: u8 = 4;
pub const ALL_ARTIFACTS: u8 = BACKPACK | PORTAL_STONE | GOLDEN_DIE;
/// The artifacts, in the order of their bits, as the web app names them.
pub const ARTIFACTS: [&str; 3] = ["LeatherBackpack", "PortalStone", "GoldenDie"];

/// What a recipe costs at Marlon's to learn its dialect, and the translated pages its ingredients take.
pub const DIALECT_PRICE: [u8; 3] = [1, 2, 3];
pub const PAGES: [u8; 3] = [4, 3, 2];
pub const MAX_PAGES: u8 = 4;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Page {
    pub dialect: u8,
    pub good: u8,
}

/// The pages a village has shown (at most two) and sold, and the one it showed last. The second costs 2.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Village {
    pub revealed: u8,
    pub bought: u8,
    pub page: Page,
}

impl Village {
    /// The page on sale and its price.
    pub fn on_sale(&self) -> Option<(Page, u8)> {
        (self.revealed > self.bought).then_some((self.page, self.revealed))
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Recipe {
    Unknown,
    /// Its dialect.
    Known(u8),
    /// The goods still to bring.
    Collecting([u8; 3]),
    Finished,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub struct State {
    pub visited: [u64; 4],
    /// The sites (`Kind::Site`) with a building.
    pub built: u32,
    pub pos: HexId,
    pub turn: u16,
    pub rubies: u8,
    pub goods: [u8; 3],
    pub raw: [u8; 4],
    pub translated: [u8; 4],
    pub skills: u8,
    pub artifacts: u8,
    pub last_cave: HexId,
    pub villages: [Village; 8],
    /// The pages left on the wheel (bits of `Dice::wheel`), and its position among them.
    pub wheel: u16,
    pub wheel_pos: u8,
    pub recipes: [Recipe; 3],
    /// The dialects (as bits) still to be drawn for the unknown recipes.
    pub open_dialects: u8,
    /// How many of the imagined rolls (`Dice`) were used.
    pub pages_drawn: u8,
    pub barrels_drawn: u8,
}

impl State {
    pub fn capacity(&self) -> u8 {
        2 + self.learnt(HEFTY_POCKETS) as u8 + self.found(BACKPACK) as u8
    }
    pub fn speed(&self) -> u8 {
        2 + self.learnt(SWIFT_BOOTS) as u8
    }
    pub fn learnt(&self, skill: u8) -> bool {
        self.skills & skill != 0
    }
    pub fn found(&self, artifact: u8) -> bool {
        self.artifacts & artifact != 0
    }
    pub fn was_at(&self, h: HexId) -> bool {
        self.visited[h as usize >> 6] >> (h & 63) & 1 == 1
    }
    pub fn mark(&mut self, h: HexId) {
        self.visited[h as usize >> 6] |= 1 << (h & 63);
    }
    pub fn has_building(&self, site: u8) -> bool {
        self.built >> site & 1 == 1
    }
    pub fn pages_of(&self, dialect: usize) -> u8 {
        self.raw[dialect] + self.translated[dialect]
    }
    pub fn all_finished(&self) -> bool {
        self.recipes.iter().all(|r| *r == Recipe::Finished)
    }
    pub fn won(&self, board: &Board) -> bool {
        self.pos == board.home && self.all_finished()
    }

    /// Whether a move can pass over a hex.
    pub fn passable(&self, board: &Board, h: HexId) -> bool {
        match board.kind[h as usize] {
            Kind::Plain => true,
            Kind::Site { good, site } => {
                // (A hex once visited can always be passed again: the skill that led there stays.)
                !self.has_building(site)
                    && match good {
                        crate::board::HONEY => self.learnt(MOUNTAINEERING),
                        crate::board::MUSHROOM => self.learnt(WOODLAND_EXPLORER),
                        _ => false,
                    }
            }
            _ => false,
        }
    }

    /// Whether a move can end on a hex. (Home counts only once the potions are made.)
    pub fn free(&self, board: &Board, h: HexId) -> bool {
        !self.was_at(h) && self.passable(board, h) && (h != board.home || self.all_finished())
    }

    /// How many hexes next to `h` a move can end on.
    pub fn free_next_to(&self, board: &Board, h: HexId) -> u32 {
        let plain: u32 = board.near_plain[h as usize].iter().zip(&self.visited).map(|(n, v)| (n & !v).count_ones()).sum();
        let home = board.near_plain[h as usize][board.home as usize >> 6] >> (board.home & 63) & 1 == 1
            && !self.was_at(board.home)
            && !self.all_finished();
        let sites = board.near_sites[h as usize].iter().filter(|&&n| self.free(board, n)).count();
        plain - home as u32 + sites as u32
    }

    /// Calls `visit` with each hex a move of at most `steps` steps from `from` can end on.
    pub fn moves_from(&self, board: &Board, from: HexId, steps: u8, mut visit: impl FnMut(HexId)) {
        let mut seen = [0u64; 4];
        let mut queue = [0 as HexId; 256];
        let (mut head, mut tail) = (0, 1);
        queue[0] = from;
        seen[from as usize >> 6] |= 1 << (from & 63);
        for _ in 0..steps {
            let end = tail;
            while head < end {
                let at = queue[head];
                head += 1;
                for &h in &board.near[at as usize] {
                    if seen[h as usize >> 6] >> (h & 63) & 1 == 1 || !self.passable(board, h) {
                        continue;
                    }
                    seen[h as usize >> 6] |= 1 << (h & 63);
                    queue[tail] = h;
                    tail += 1;
                    if self.free(board, h) {
                        visit(h);
                    }
                }
            }
        }
    }

    /// Steps onto a hex: a turn.
    pub fn step(&mut self, to: HexId) {
        self.pos = to;
        self.turn += 1;
        self.mark(to);
    }

    /// Whether a cave next to the player can be visited (if there's a free hex to come out to).
    pub fn can_enter(&self, cave: HexId) -> bool {
        self.learnt(SPELUNKING) && self.last_cave != cave
    }

    /// Fills up on what the buildings next to the player make: it is free.
    pub fn collect(&mut self, board: &Board) {
        for &h in &board.near_sites[self.pos as usize] {
            if let Kind::Site { good, site } = board.kind[h as usize]
                && self.has_building(site)
            {
                self.goods[good as usize] = self.capacity();
            }
        }
    }

    /// Gains what a barrel held (as much as fits).
    pub fn gain(&mut self, barrel: Barrel) {
        let capacity = self.capacity();
        self.rubies = capacity.min(self.rubies + barrel.rubies);
        for (held, more) in self.goods.iter_mut().zip(barrel.goods) {
            *held = capacity.min(*held + more);
        }
    }

    pub fn gain_page(&mut self, dialect: usize) {
        if self.pages_of(dialect) < MAX_PAGES {
            self.raw[dialect] += 1;
        }
    }

    /// Gives a page away: a raw one before a translated one.
    pub fn lose_page(&mut self, dialect: usize) {
        if self.raw[dialect] > 0 {
            self.raw[dialect] -= 1;
        } else {
            self.translated[dialect] -= 1;
        }
    }

    /// Brings Marlon what a recipe still needs, as far as the goods go.
    pub fn give(&mut self, recipe: usize) {
        if let Recipe::Collecting(mut needs) = self.recipes[recipe] {
            for (need, held) in needs.iter_mut().zip(&mut self.goods) {
                let given = (*need).min(*held);
                *need -= given;
                *held -= given;
            }
            self.recipes[recipe] = if needs == [0; 3] { Recipe::Finished } else { Recipe::Collecting(needs) };
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Barrel {
    pub rubies: u8,
    pub goods: [u8; 3],
}

pub const BARRELS: [Barrel; 3] = [
    Barrel { rubies: 2, goods: [0; 3] },
    Barrel { rubies: 3, goods: [0; 3] },
    Barrel { rubies: 1, goods: [1; 3] },
];
