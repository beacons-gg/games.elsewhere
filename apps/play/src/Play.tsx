/** The screen on the player's own terminal: as big as it is, and again whenever that changes. */
import { App, type AppProps } from "@elsewhere/screen";
import { useTerminalDimensions } from "@opentui/react";

export function Play(props: Omit<AppProps, "size">) {
  const { width, height } = useTerminalDimensions();
  return <App {...props} size={{ cols: width, rows: height }} />;
}
