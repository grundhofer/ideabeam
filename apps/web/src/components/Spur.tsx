// Spur.tsx: sebaro's track under a sentence that counts „x von y“: how many have handed in, how many notes are shown.
// It repeats the sentence for the eye, so a screen reader hears the sentence alone. Only for a count with a fixed
// end, and at most one in a view.
import type { CSSProperties } from "react";
import { id } from "../../sebaro.product.json";

export function Spur({ done, of }: { done: number; of: number }) {
  return (
    <div className="app-spur" data-sb-product={id} data-testid="spur" aria-hidden="true">
      <div className="sb-spur__line" style={{ "--sb-value": of === 0 ? 0 : done / of } as CSSProperties} />
    </div>
  );
}
