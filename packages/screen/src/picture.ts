/** How the player wants the picture: in color, in grays for a plain terminal, or not at all. */
export const PICTURE_STYLES = ["color", "mono", "off"] as const;
export type PictureStyle = (typeof PICTURE_STYLES)[number];

export function isPictureStyle(value: unknown): value is PictureStyle {
  return (PICTURE_STYLES as readonly unknown[]).includes(value);
}

/** The style after this one, round and round: what the settings key does. */
export function nextPictureStyle(style: PictureStyle): PictureStyle {
  return PICTURE_STYLES[(PICTURE_STYLES.indexOf(style) + 1) % PICTURE_STYLES.length]!;
}
