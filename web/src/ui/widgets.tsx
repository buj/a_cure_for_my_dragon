// The side panels, carried over from the old UI (src/ui), now showing the Par game's view.
import React from "react";
import {
  AlchemicalResource,
  Dialect,
  Skill,
  teachers,
  SageId,
  type Character,
  type GameConfig,
  type LostPagesGenerator,
  type Recipe,
  type RecipeGenerator,
} from "../engine/model";
import { capacityRule, dialectRule, goodRule, rules, skillRule, skillsRule } from "./rules";
import { alchemyStr, dialectStr, lostPageStr, progressBarStr, sageImage, skillIcon, skillStr, unaryStr } from "./text";

function RecipeWidget(props: { idx: number; recipe: Recipe }) {
  const { idx, recipe } = props;
  if (recipe.dialect === null) {
    return (
      <div className="recipe" data-tip={rules.recipeUnknown}>
        <h5>{idx}.</h5>
        {"💎".repeat(recipe.rubiesCost)} → [?]⨉{recipe.numPages}
      </div>
    );
  }
  if (!("ingredients" in recipe)) {
    return (
      <div className="recipe" data-tip={rules.recipeDialect}>
        <h5>{idx}.</h5>[{dialectStr(recipe.dialect)}]⨉{recipe.numPages}
      </div>
    );
  }
  const collected = "ingredientsCollected" in recipe ? recipe.ingredientsCollected : recipe.ingredients;
  return (
    <div className="recipe">
      <h5>{idx}.</h5>
      {Object.entries(recipe.ingredients).map(([key, needed]) => (
        <div key={key} data-tip={rules.recipeIngredients}>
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
      <h4 data-tip={rules.recipes}>Recipes</h4>
      {recipes.map((recipe, idx) => (
        <RecipeWidget key={idx} idx={idx} recipe={recipe} />
      ))}
      <div className="recipeGenerator" data-tip={rules.recipeGenerator}>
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
      <h4 data-tip={rules.lostPages}>Lost pages</h4>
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

export function InventoryWidget(props: { character: Character; config: GameConfig }) {
  const { inventory, capacity } = props.character;
  const pages = Object.values(Dialect).filter((d) => inventory.rawPages[d] + inventory.translatedPages[d] > 0);
  return (
    <div className="inventory window">
      <h4 data-tip={rules.inventory}>Inventory</h4>
      <div data-tip={capacityRule(props.config)}>capacity: {unaryStr(capacity)}</div>
      {inventory.rubies > 0 && <div data-tip={rules.rubies}>💎: {unaryStr(inventory.rubies)}</div>}
      {Object.values(AlchemicalResource)
        .filter((r) => inventory.alchemy[r] > 0)
        .map((r) => (
          <div key={r} data-tip={goodRule[r]}>
            {alchemyStr(r)}: {unaryStr(inventory.alchemy[r])}
          </div>
        ))}
      {pages.length > 0 && (
        <>
          <hr style={{ borderTop: "dotted" }} />
          <span data-tip={rules.pages}>pages (translated ☑):</span>
          {pages.map((d) => (
            <div key={d} data-tip={dialectRule[d]}>
              {dialectStr(d)}: {progressBarStr(inventory.translatedPages[d], inventory.translatedPages[d] + inventory.rawPages[d])}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function SkillsWidget(props: { skills: Skill[]; config: GameConfig }) {
  const { config } = props;
  return (
    <div className="skills window">
      <h4 data-tip={skillsRule(config)}>Skills</h4>
      {Object.values(Skill).map((s) => {
        const sages: SageId[] = teachers(config, s);
        return (
          <div key={s} data-tip={skillRule(config, s)}>
            <span className={["skill"].concat(props.skills.includes(s) ? ["learned"] : []).join(" ")}>
              <img src={skillIcon(s)} style={{ height: "1.4em", verticalAlign: "middle", marginRight: "0.3em" }} alt="" />
              {skillStr(s)}
            </span>
            {sages.map((id) => (
              <React.Fragment key={id}>
                {" "}
                <img src={sageImage(id)} style={{ height: "1.5em" }} alt={sageImage(id)} />
              </React.Fragment>
            ))}
            {/* No sage teaches it: it is not in this game. */}
            {sages.length === 0 && <span aria-label="not in this game"> ☒</span>}
          </div>
        );
      })}
    </div>
  );
}
