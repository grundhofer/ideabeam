// WallZone.tsx: the action zone of a wall: at its start the line that says where something goes or what follows, at
// its end the keys, the primary one last. On a phone the line stands above the keys, so the primary action is the
// lowest control of the view, at the window's full width.
import type { ReactNode } from "react";
import { ActionZone } from "../sebaro/react/ActionZone";

type Props = {
  /** the line, or several, before the keys */
  hint: ReactNode;
  /** the keys: at most a quiet one, a second one, and last the primary action. None: the line stands alone */
  children?: ReactNode;
};

export function WallZone({ hint, children }: Props) {
  return (
    <ActionZone>
      <div className="app-zone-hint">{typeof hint === "string" ? <p className="sb-action-hint">{hint}</p> : hint}</div>
      {children && <div className="app-zone-actions">{children}</div>}
    </ActionZone>
  );
}
