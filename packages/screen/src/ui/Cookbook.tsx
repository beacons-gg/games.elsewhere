/**
 * The cookbook: a page per bowl the player has ladled, newest first, with what the pot held and
 * who else had given. Taller than a terminal in time, so it scrolls; any other key goes back.
 */
import type { ScrollBoxRenderable } from "@opentui/core";
import {
  companyText,
  count,
  kindName,
  listText,
  OBJECTS,
  recipeIsFeast,
  type Recipe,
} from "@elsewhere/game";
import type { RefObject } from "react";
import { ScrollPage } from "./ScrollPage.js";

/** The line under a dish: what went in, with whom, and when. */
export function recipeLine(r: Recipe): string {
  const company = r.cooks.length + r.strangers > 0 ? ` · with ${companyText(r)}` : "";
  const feast = recipeIsFeast(r) ? " · a feast" : "";
  return `${listText(r.ingredients.map(kindName))}${company}${feast} · ${r.day} · at ${r.cell}`;
}

export function Cookbook({
  recipes,
  scroll,
}: {
  recipes: readonly Recipe[];
  scroll: RefObject<ScrollBoxRenderable | null>;
}) {
  const glyph = OBJECTS.stew.glyph;
  return (
    <ScrollPage
      scroll={scroll}
      keys={[
        ["↑ ↓", "scroll"],
        ["any other key", "back"],
      ]}
      header={
        <box flexDirection="column" marginBottom={1}>
          <text fg="#f5c542">
            <b>YOUR COOKBOOK</b>
          </text>
          <text fg="#7a7a7a" wrapMode="word">
            {recipes.length === 0
              ? "No pages yet. Put something to eat in a hearth's pot, and ladle out a bowl once it is lit."
              : `${count(recipes.length, "page", "pages")}. Every hearth has a dish of its own.`}
          </text>
        </box>
      }
    >
      {recipes.map((r, i) => (
        <box key={i} flexDirection="column" marginBottom={1}>
          <text wrapMode="none">
            <span fg="#f5c542">{`${glyph} `}</span>
            <span fg="#fff">{r.dish}</span>
          </text>
          <text fg="#9ad" wrapMode="word">{`  ${recipeLine(r)}`}</text>
        </box>
      ))}
    </ScrollPage>
  );
}
