//! What never changes during a plan: the map, and tables worked out from it.

use crate::state::{ALL_ARTIFACTS, SAGE_SKILLS};

/// A hex, by its place in the game's list of hexes.
pub type HexId = u8;
/// No hex.
pub const NOWHERE: HexId = u8::MAX;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Plain,
    /// Where a building for `good` stands or can be built; `site` numbers these hexes.
    Site { good: u8, site: u8 },
    Village(u8),
    Market,
    Merchant,
    Marlon,
    Sage(u8),
    Cave,
    Portal,
}

pub const HONEY: u8 = 0;
pub const MUSHROOM: u8 = 1;
pub const WATERLILY: u8 = 2;

pub struct Board {
    pub pos: Vec<(i32, i32)>,
    pub kind: Vec<Kind>,
    pub near: Vec<Vec<HexId>>,
    pub home: HexId,
    pub marlon: HexId,
    pub markets: Vec<HexId>,
    pub portals: Vec<HexId>,
    distance: Vec<u8>,
    /// The plain hexes next to each hex, as bits.
    pub near_plain: Vec<[u64; 4]>,
    /// The sites for each good.
    pub sites_for: [Vec<HexId>; 3],
    /// The sites next to each hex.
    pub near_sites: Vec<Vec<HexId>>,
    /// What the game was set up with (`Types.Config`): the skills each sage teaches and the artifacts
    /// that can be found, as bits of `state`'s. The printed game's, unless the view says otherwise.
    pub sage_skills: [u8; 3],
    pub artifacts: u8,
}

impl Board {
    pub fn new(hexes: Vec<((i32, i32), Kind)>, home: (i32, i32)) -> Result<Board, String> {
        if hexes.len() >= NOWHERE as usize {
            return Err(format!("the board has {} hexes, more than the planner can take", hexes.len()));
        }
        let (pos, kind): (Vec<_>, Vec<_>) = hexes.into_iter().unzip();
        let find = |p: (i32, i32)| pos.iter().position(|q| *q == p).map(|i| i as HexId);
        let near: Vec<Vec<HexId>> = pos
            .iter()
            .map(|&(x, y)| {
                [(0, 1), (-1, 0), (-1, -1), (0, -1), (1, 0), (1, 1)]
                    .iter()
                    .filter_map(|(dx, dy)| find((x + dx, y + dy)))
                    .collect()
            })
            .collect();
        let all = |k: Kind| (0..kind.len()).filter(|&h| kind[h] == k).map(|h| h as HexId).collect::<Vec<_>>();
        let distance = pos
            .iter()
            .flat_map(|a| pos.iter().map(move |b| hex_distance(*a, *b)))
            .collect();
        let near_plain = near
            .iter()
            .map(|near| {
                let mut bits = [0u64; 4];
                for &h in near.iter().filter(|&&h| kind[h as usize] == Kind::Plain) {
                    bits[h as usize >> 6] |= 1 << (h & 63);
                }
                bits
            })
            .collect();
        let near_sites = near
            .iter()
            .map(|near| near.iter().copied().filter(|&h| matches!(kind[h as usize], Kind::Site { .. })).collect())
            .collect();
        let sites_for = std::array::from_fn(|good| {
            (0..kind.len() as HexId)
                .filter(|&h| matches!(kind[h as usize], Kind::Site { good: g, .. } if g as usize == good))
                .collect()
        });
        let marlon = *all(Kind::Marlon).first().ok_or("there is no Marlon on the board")?;
        Ok(Board {
            sage_skills: SAGE_SKILLS,
            artifacts: ALL_ARTIFACTS,
            sites_for,
            near_plain,
            near_sites,
            home: find(home).ok_or("home is not on the board")?,
            marlon,
            markets: all(Kind::Market),
            portals: all(Kind::Portal),
            near,
            distance,
            pos,
            kind,
        })
    }

    pub fn at(&self, p: (i32, i32)) -> Option<HexId> {
        self.pos.iter().position(|q| *q == p).map(|i| i as HexId)
    }

    pub fn len(&self) -> usize {
        self.pos.len()
    }

    pub fn is_empty(&self) -> bool {
        self.pos.is_empty()
    }

    /// Steps between two hexes, if nothing stood in the way.
    pub fn distance(&self, a: HexId, b: HexId) -> u8 {
        self.distance[a as usize * self.pos.len() + b as usize]
    }
}

fn hex_distance((x1, y1): (i32, i32), (x2, y2): (i32, i32)) -> u8 {
    let (dx, dy) = (x2 - x1, y2 - y1);
    dx.abs().max(dy.abs()).max((dx - dy).abs()) as u8
}
