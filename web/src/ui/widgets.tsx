// The side panels, carried over from the old UI (src/ui), now showing the Par game's view.
import {
  AlchemicalResource,
  Dialect,
  Skill,
  type Character,
  type LostPagesGenerator,
  type Recipe,
  type RecipeGenerator,
} from "../engine/model";
import { alchemyStr, dialectStr, lostPageStr, progressBarStr, skillStr, unaryStr } from "./text";

function RecipeWidget(props: { idx: number; recipe: Recipe }) {
  const { idx, recipe } = props;
  if (recipe.dialect === null) {
    return (
      <div className="recipe">
        <h5>{idx}.</h5>
        {"💎".repeat(recipe.rubiesCost)} → [?]⨉{recipe.numPages}
      </div>
    );
  }
  if (!("ingredients" in recipe)) {
    return (
      <div className="recipe">
        <h5>{idx}.</h5>[{dialectStr(recipe.dialect)}]⨉{recipe.numPages}
      </div>
    );
  }
  const collected = "ingredientsCollected" in recipe ? recipe.ingredientsCollected : recipe.ingredients;
  return (
    <div className="recipe">
      <h5>{idx}.</h5>
      {Object.entries(recipe.ingredients).map(([key, needed]) => (
        <div key={key}>
          {alchemyStr(key as AlchemicalResource)} : {progressBarStr(collected[key as AlchemicalResource] ?? 0, needed ?? 0)}
        </div>
      ))}
      {"finished" in recipe && <div>finished!</div>}
    </div>
  );
}

export function RecipesWidget(props: { recipes: Recipe[]; generator: RecipeGenerator }) {
  const { recipes, generator } = props;
  return (
    <div className="recipes window">
      <h4>Recipes</h4>
      {recipes.map((recipe, idx) => (
        <RecipeWidget key={idx} idx={idx} recipe={recipe} />
      ))}
      <div className="recipeGenerator">
        <div>remaining dialects: {generator.remainingDialects.map(dialectStr).join(", ")}</div>
        <div>
          remaining ingredients combinations:{" "}
          {generator.ingredientsRemainingCombinations.map((pair) => pair.map(alchemyStr).join("")).join(", ")}
        </div>
        <div>remaining ingredients counts: {generator.ingredientsRemainingCounts.join(", ")}</div>
      </div>
    </div>
  );
}

export function LostPagesWidget(props: { lostPages: LostPagesGenerator }) {
  const { wheel, pos } = props.lostPages;
  return (
    <div className="lostPagesGenerator window">
      <h4>Lost pages</h4>
      {wheel.map((page, idx) => {
        // Which die faces (shift 0..5) would draw this page next.
        const rolls = [0, 1, 2, 3, 4, 5].filter((shift) => (pos + shift) % wheel.length === idx);
        return (
          <div key={idx} className={["lostPagesGeneratorPage"].concat(rolls.length > 0 ? ["rollable"] : []).join(" ")}>
            {rolls.map((r) => r + 1).join("")} {lostPageStr(page)}
          </div>
        );
      })}
    </div>
  );
}

export function InventoryWidget(props: { character: Character }) {
  const { inventory, capacity } = props.character;
  const pages = Object.values(Dialect).filter((d) => inventory.rawPages[d] + inventory.translatedPages[d] > 0);
  return (
    <div className="inventory window">
      <h4>Inventory</h4>
      <div>capacity: {unaryStr(capacity)}</div>
      {inventory.rubies > 0 && <div>💎: {unaryStr(inventory.rubies)}</div>}
      {Object.values(AlchemicalResource)
        .filter((r) => inventory.alchemy[r] > 0)
        .map((r) => (
          <div key={r}>
            {alchemyStr(r)}: {unaryStr(inventory.alchemy[r])}
          </div>
        ))}
      {pages.length > 0 && (
        <>
          <hr style={{ borderTop: "dotted" }} />
          pages (translated ☑):
          {pages.map((d) => (
            <div key={d}>
              {dialectStr(d)}: {progressBarStr(inventory.translatedPages[d], inventory.translatedPages[d] + inventory.rawPages[d])}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function sageImage(s: Skill): string {
  switch (s) {
    case Skill.HeftyPockets:
    case Skill.Negotiation:
      return "sageWithChimney.svg";
    case Skill.Mountaineering:
    case Skill.Spelunking:
      return "sageSharp.svg";
    case Skill.SwiftBoots:
    case Skill.WoodlandExplorer:
      return "sageSmooth.svg";
  }
}

export function SkillsWidget(props: { skills: Skill[] }) {
  return (
    <div className="skills window">
      <h4>Skills</h4>
      {Object.values(Skill).map((s) => (
        <div key={s}>
          <span className={["skill"].concat(props.skills.includes(s) ? ["learned"] : []).join(" ")}>{skillStr(s)}</span>
          {" "}
          <img src={sageImage(s)} style={{ height: "1.5em" }} alt={sageImage(s)} />
        </div>
      ))}
    </div>
  );
}
