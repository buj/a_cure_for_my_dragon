//! The game as the player sees it: the web app's `GameView` (`../../web/src/engine/model.ts`) as JSON, read
//! into the planner's state. The game's random generator is not in a view, so the planner can't know it.

use crate::board::{Board, HONEY, HexId, Kind, MUSHROOM, NOWHERE, WATERLILY};
use crate::dice::Unknown;
use crate::state::{ARTIFACTS, Barrel, PAGES, Page, Recipe, SKILLS, State, Village};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type Result<T> = std::result::Result<T, String>;

pub const DIALECTS: [&str; 4] = ["Dragonfly", "Mouse", "Fish", "Bird"];
pub const GOODS: [&str; 3] = ["Honey", "Mushroom", "Waterlily"];
pub const SAGES: [&str; 3] = ["WithChimney", "SharpRoof", "SmoothRoof"];

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Position {
    pub x: i32,
    pub y: i32,
}

/// How many of each, by name; those left out are none.
type Counts = BTreeMap<String, u8>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    turn: u16,
    pos: Position,
    config: ConfigView,
    world: Vec<HexView>,
    character: CharacterView,
    recipes: Vec<RecipeView>,
    lost_pages: WheelView,
    last_visited_cave: Option<Position>,
    recipe_generator: GeneratorView,
}

/// What the game was set up with: what each sage (by name) teaches, and the artifacts there are.
#[derive(Serialize, Deserialize)]
struct ConfigView {
    skills: BTreeMap<String, Vec<String>>,
    treasures: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct HexView {
    pos: Position,
    value: CellView,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CellView {
    terrain: Terrain,
    object: Option<ObjectView>,
    #[serde(default)]
    is_starting_position: bool,
}
#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
enum Terrain {
    Void,
    Plains,
    Forest,
    Mountain,
    Lake,
}
#[derive(Serialize, Deserialize)]
#[serde(tag = "type", content = "data")]
enum ObjectView {
    Village { pages: Vec<VillagePageView> },
    ProductionBuilding {},
    PreviouslyVisited {},
    Sage { id: String },
    Cave,
    Market,
    Marlon,
    Merchant,
    Portal,
}
#[derive(Serialize, Deserialize)]
struct VillagePageView {
    page: PageView,
    purchased: bool,
}
#[derive(Serialize, Deserialize)]
pub struct PageView {
    dialect: String,
    cost: String,
}
#[derive(Serialize, Deserialize)]
struct CharacterView {
    inventory: InventoryView,
    skills: Vec<String>,
    artifacts: Vec<String>,
}
/// (Or a part of one: what a barrel holds.)
#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InventoryView {
    rubies: u8,
    alchemy: Counts,
    #[serde(skip_serializing_if = "Counts::is_empty")]
    raw_pages: Counts,
    #[serde(skip_serializing_if = "Counts::is_empty")]
    translated_pages: Counts,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecipeView {
    dialect: Option<String>,
    ingredients: Option<Counts>,
    #[serde(default)]
    ingredients_collected: Counts,
    #[serde(default)]
    finished: bool,
}
#[derive(Serialize, Deserialize)]
struct WheelView {
    wheel: Vec<PageView>,
    pos: u8,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeneratorView {
    remaining_dialects: Vec<String>,
    ingredients_remaining_combinations: Vec<[String; 2]>,
    ingredients_remaining_counts: Vec<u8>,
}

/// A game to plan for.
pub struct Game {
    pub board: Board,
    pub state: State,
    pub unknown: Unknown,
}

fn index(names: &[&str], name: &str) -> Result<u8> {
    names.iter().position(|n| *n == name).map(|i| i as u8).ok_or_else(|| format!("unknown name {name}"))
}
fn counts<const N: usize>(names: &[&str; N], given: &Counts) -> Result<[u8; N]> {
    let mut all = [0; N];
    for (name, count) in given {
        all[index(names, name)? as usize] = *count;
    }
    Ok(all)
}
fn bits(names: &[&str], given: &[String]) -> Result<u8> {
    given.iter().try_fold(0, |bits, name| Ok(bits | 1 << index(names, name)?))
}
pub fn dialect(name: &str) -> Result<u8> {
    index(&DIALECTS, name)
}
pub fn good(name: &str) -> Result<u8> {
    index(&GOODS, name)
}
pub fn artifact(name: &str) -> Result<u8> {
    Ok(1 << index(&ARTIFACTS, name)?)
}
pub fn pair([a, b]: &[String; 2]) -> Result<[u8; 2]> {
    Ok([good(a)?, good(b)?])
}

impl PageView {
    pub fn read(&self) -> Result<Page> {
        Ok(Page { dialect: dialect(&self.dialect)?, good: good(&self.cost)? })
    }
}
impl InventoryView {
    pub fn of(rubies: u8, goods: [u8; 3]) -> InventoryView {
        let alchemy = GOODS.iter().zip(goods).filter(|(_, n)| *n > 0).map(|(good, n)| (good.to_string(), n)).collect();
        InventoryView { rubies, alchemy, ..InventoryView::default() }
    }
    pub fn barrel(&self) -> Result<Barrel> {
        Ok(Barrel { rubies: self.rubies, goods: counts(&GOODS, &self.alchemy)? })
    }
}
impl RecipeView {
    fn read(&self) -> Result<Recipe> {
        Ok(match (&self.dialect, &self.ingredients) {
            _ if self.finished => Recipe::Finished,
            (None, _) => Recipe::Unknown,
            (Some(known), None) => Recipe::Known(dialect(known)?),
            (Some(_), Some(required)) => {
                let required = counts(&GOODS, required)?;
                let collected = counts(&GOODS, &self.ingredients_collected)?;
                Recipe::Collecting(std::array::from_fn(|i| required[i].saturating_sub(collected[i])))
            }
        })
    }
}

impl Game {
    pub fn read(view: &View) -> Result<Game> {
        let generator = &view.recipe_generator;
        let unknown = Unknown {
            dialects: generator.remaining_dialects.iter().map(|d| dialect(d)).collect::<Result<_>>()?,
            pairs: generator.ingredients_remaining_combinations.iter().map(pair).collect::<Result<_>>()?,
            amounts: generator.ingredients_remaining_counts.clone(),
            wheel: view.lost_pages.wheel.iter().map(PageView::read).collect::<Result<_>>()?,
        };
        if unknown.wheel.len() > 16 {
            return Err("there are more pages on the wheel than the planner can take".into());
        }
        let recipes = view.recipes.iter().map(RecipeView::read).collect::<Result<Vec<_>>>()?;
        let recipes = recipes.try_into().map_err(|_| format!("the planner plays with {} recipes", PAGES.len()))?;
        let inventory = &view.character.inventory;
        let mut state = State {
            visited: [0; 4],
            built: 0,
            pos: 0,
            turn: view.turn,
            rubies: inventory.rubies,
            goods: counts(&GOODS, &inventory.alchemy)?,
            raw: counts(&DIALECTS, &inventory.raw_pages)?,
            translated: counts(&DIALECTS, &inventory.translated_pages)?,
            skills: bits(&SKILLS, &view.character.skills)?,
            artifacts: bits(&ARTIFACTS, &view.character.artifacts)?,
            last_cave: NOWHERE,
            villages: [Village { revealed: 0, bought: 0, page: Page { dialect: 0, good: 0 } }; 8],
            wheel: ((1u32 << unknown.wheel.len()) - 1) as u16,
            wheel_pos: view.lost_pages.pos,
            recipes,
            open_dialects: unknown.dialects.iter().fold(0, |bits, d| bits | 1 << d),
            pages_drawn: 0,
            barrels_drawn: 0,
        };
        let mut board = read_world(&view.world, &mut state)?;
        for (sage, skills) in &view.config.skills {
            board.sage_skills[index(&SAGES, sage)? as usize] = bits(&SKILLS, skills)?;
        }
        board.artifacts = bits(&ARTIFACTS, &view.config.treasures)?;
        state.pos = board.hex(view.pos)?;
        if let Some(cave) = view.last_visited_cave {
            state.last_cave = board.hex(cave)?;
        }
        Ok(Game { board, state, unknown })
    }
}

impl Board {
    pub fn hex(&self, at: Position) -> Result<HexId> {
        self.at((at.x, at.y)).ok_or_else(|| format!("{at:?} is not on the board"))
    }
    pub fn position(&self, h: HexId) -> Position {
        let (x, y) = self.pos[h as usize];
        Position { x, y }
    }
}

/// The board, and in `state` what has changed on it.
fn read_world(world: &[HexView], state: &mut State) -> Result<Board> {
    let mut hexes = vec![];
    let mut home = None;
    let (mut sites, mut villages, mut visited) = (0u8, vec![], vec![]);
    for HexView { pos, value: cell } in world {
        if cell.terrain == Terrain::Void {
            continue;
        }
        let at = (pos.x, pos.y);
        if cell.is_starting_position {
            home = Some(at);
        }
        let kind = match &cell.object {
            None | Some(ObjectView::PreviouslyVisited {} | ObjectView::ProductionBuilding {}) => {
                let good = match cell.terrain {
                    Terrain::Mountain => Some(HONEY),
                    Terrain::Forest => Some(MUSHROOM),
                    Terrain::Lake => Some(WATERLILY),
                    Terrain::Plains | Terrain::Void => None,
                };
                if let Some(ObjectView::PreviouslyVisited {}) = cell.object {
                    visited.push(hexes.len() as HexId);
                }
                match good {
                    None => Kind::Plain,
                    Some(good) => {
                        if sites == 32 {
                            return Err("the board has more on it than the planner can take".into());
                        }
                        if let Some(ObjectView::ProductionBuilding {}) = cell.object {
                            state.built |= 1 << sites;
                        }
                        sites += 1;
                        Kind::Site { good, site: sites - 1 }
                    }
                }
            }
            Some(ObjectView::Village { pages }) => {
                villages.push(read_village(pages)?);
                Kind::Village(villages.len() as u8 - 1)
            }
            Some(ObjectView::Sage { id }) => Kind::Sage(index(&SAGES, id)?),
            Some(ObjectView::Market) => Kind::Market,
            Some(ObjectView::Merchant) => Kind::Merchant,
            Some(ObjectView::Marlon) => Kind::Marlon,
            Some(ObjectView::Cave) => Kind::Cave,
            Some(ObjectView::Portal) => Kind::Portal,
        };
        hexes.push((at, kind));
    }
    if villages.len() > state.villages.len() {
        return Err("the board has more on it than the planner can take".into());
    }
    state.villages[..villages.len()].copy_from_slice(&villages);
    for h in visited {
        state.mark(h);
    }
    Board::new(hexes, home.ok_or("there is no home on the board")?)
}

fn read_village(pages: &[VillagePageView]) -> Result<Village> {
    let mut village = Village { revealed: 0, bought: 0, page: Page { dialect: 0, good: 0 } };
    for shown in pages {
        village.revealed += 1;
        village.page = shown.page.read()?;
        village.bought += shown.purchased as u8;
    }
    Ok(village)
}
