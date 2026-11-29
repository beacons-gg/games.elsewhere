/**
 * A screen of its own that scrolls: help, the world, the cookbook. The scrolling box takes the
 * arrow keys; the keys it shows sit at its foot.
 */
import type { ScrollBoxRenderable } from "@opentui/core";
import type { ReactNode, RefObject } from "react";
import { Keys } from "./Keys.js";

export function ScrollPage({
  scroll,
  keys,
  header,
  children,
}: {
  scroll: RefObject<ScrollBoxRenderable | null>;
  keys: [string, string][];
  /** What stays above the scrolling part. */
  header?: ReactNode;
  children: ReactNode;
}) {
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      borderStyle="double"
      borderColor="#f5c542"
      padding={1}
    >
      {header}
      <scrollbox ref={scroll} flexGrow={1} flexShrink={1} flexBasis={0}>
        {children}
      </scrollbox>
      <Keys keys={keys} />
      {/* Keys reach the screen only through a focused input; this one is out of the way. */}
      <input focused width={1} />
    </box>
  );
}
