import type { ReactNode } from 'react';
import { Link as CarbonLink, Tile } from '@carbon/react';
import { Link } from 'react-router-dom';
import type { SignageAspectRatio } from '../../api/generated/models';

/** From this ratio on a picture is so flat that it takes two columns of the grid. */
const ULTRAWIDE = 2.2;

/** The picture keeps the shape of the screen: an upright one stands beside the text, a wide one above it. */
const shapeOf = ({ width, height }: SignageAspectRatio) =>
  width < height ? 'tall' : width / height >= ULTRAWIDE ? 'ultrawide' : 'wide';

/** Cards beside each other; where all of them are flat (`ratios`), the columns are wider instead. */
export function CardGrid({
  children,
  label,
  ratios,
}: {
  children: ReactNode;
  label: string;
  ratios: SignageAspectRatio[];
}) {
  const flat = ratios.every((ratio) => shapeOf(ratio) === 'ultrawide');
  return (
    <ul className={`sg-card-grid${flat ? ' sg-card-grid--flat' : ''}`} aria-label={label}>
      {children}
    </ul>
  );
}

/** A display or a screen as its picture. The whole card opens it; the menu lies above that link. */
export function ScreenCard({
  name,
  to,
  aspectRatio,
  picture,
  menu,
  children,
}: {
  name: string;
  to: string;
  aspectRatio: SignageAspectRatio;
  picture: ReactNode;
  menu?: ReactNode;
  children?: ReactNode;
}) {
  const { width, height } = aspectRatio;
  return (
    <li className={`sg-card sg-card--${shapeOf(aspectRatio)}`}>
      <Tile className="sg-card__tile">
        <div className="sg-card__picture" style={{ aspectRatio: `${width} / ${height}` }}>
          {picture}
        </div>
        <div className="sg-card__text">
          <div className="sg-card__title">
            <CarbonLink as={Link} to={to} className="sg-card__link">
              {name}
            </CarbonLink>
            {menu && <div className="sg-card__menu">{menu}</div>}
          </div>
          {children}
        </div>
      </Tile>
    </li>
  );
}

/** Heading of some cards that belong together, with facts beside it. */
export function CardSection({
  id,
  title,
  facts,
  children,
}: {
  id: string;
  title: ReactNode;
  facts?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sg-card-section" aria-labelledby={id}>
      <div className="sg-card-section__head">
        <h2 id={id}>{title}</h2>
        {facts}
      </div>
      {children}
    </section>
  );
}
