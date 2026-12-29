import { toneOf } from '../inventory/colour';

type Side = { caption: string; name: string; hex?: string | null };

/** Two filaments next to each other, with their colours, to see whether they are the same. */
export function Compare({ sides }: { sides: [Side, Side] }) {
  return (
    <div className="inv-compare">
      {sides.map((side) => (
        <figure key={side.caption}>
          <span className="inv-field" aria-hidden="true">
            <i className={side.hex ? toneOf(side.hex) : undefined} style={{ background: side.hex ?? undefined }} />
          </span>
          <figcaption>
            {side.caption}
            <b>{side.name}</b>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
