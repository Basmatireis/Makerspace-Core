import {
  Button,
  ComboBox,
  ContentSwitcher,
  Dropdown,
  NumberInput,
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListRow,
  StructuredListWrapper,
  Switch,
} from '@carbon/react';
import { ArrowLeft } from '@carbon/icons-react';
import { useState } from 'react';
import { useIdleCountdown } from '../../features/kiosk/components/useIdleCountdown';
import { priceArticles, priceMachines, pricingGroups } from './mockData';
import type { Nav } from './screens';

const euro = (value: number) => `€${value.toFixed(2)}`;

export function PriceLookup({ nav }: { nav: Nav }) {
  useIdleCountdown(nav.home);
  const [tab, setTab] = useState(0);
  const [machine, setMachine] = useState<(typeof priceMachines)[number] | null>(priceMachines[0] ?? null);
  const [hours, setHours] = useState(1);
  const [article, setArticle] = useState<(typeof priceArticles)[number] | null>(null);
  const [quantity, setQuantity] = useState(100);

  const base = tab === 0 ? (machine ? machine.rate * hours : 0) : article ? article.rate * quantity : 0;
  const ready = tab === 0 ? Boolean(machine) : Boolean(article);

  return (
    <div className="proto-page">
      <div className="tablet-identify__header">
        <Button kind="ghost" size="lg" renderIcon={ArrowLeft} onClick={nav.home}>
          Back
        </Button>
      </div>
      <h1 className="tablet-identify__title">Price lookup</h1>
      <div className="proto-price">
        <div className="proto-form">
          <ContentSwitcher size="lg" selectedIndex={tab} onChange={({ index }) => setTab(index ?? 0)}>
            <Switch name="machine" text="Machine time" />
            <Switch name="material" text="Material" />
          </ContentSwitcher>
          {tab === 0 ? (
            <>
              <Dropdown
                id="price-machine"
                titleText="Machine"
                label="Choose a machine"
                size="lg"
                items={priceMachines}
                itemToString={(item) => item?.name ?? ''}
                selectedItem={machine}
                onChange={({ selectedItem }) => setMachine(selectedItem ?? null)}
              />
              <NumberInput
                id="price-hours"
                label="Hours"
                size="lg"
                min={0.25}
                max={100}
                step={0.25}
                value={hours}
                onChange={(_event, state) => setHours(Number(state.value) || 0)}
              />
            </>
          ) : (
            <>
              <ComboBox
                id="price-article"
                titleText="Article"
                placeholder="Search articles"
                size="lg"
                items={priceArticles}
                itemToString={(item) => item?.name ?? ''}
                selectedItem={article}
                onChange={({ selectedItem }) => setArticle(selectedItem ?? null)}
              />
              <NumberInput
                id="price-quantity"
                label={`Quantity (${article?.unit ?? 'unit'})`}
                size="lg"
                min={0}
                step={article?.unit === 'g' ? 10 : article?.unit === 'm²' ? 0.1 : 1}
                value={quantity}
                onChange={(_event, state) => setQuantity(Number(state.value) || 0)}
              />
            </>
          )}
        </div>
        <div>
          <h2 className="proto-price__title">Price per group</h2>
          <StructuredListWrapper isCondensed={false} aria-label="Price per group">
            <StructuredListHead>
              <StructuredListRow head>
                <StructuredListCell head>Group</StructuredListCell>
                <StructuredListCell head>Price</StructuredListCell>
              </StructuredListRow>
            </StructuredListHead>
            <StructuredListBody>
              {pricingGroups.map((group) => (
                <StructuredListRow key={group.name}>
                  <StructuredListCell>{group.name}</StructuredListCell>
                  <StructuredListCell>{ready ? euro(base * group.factor) : '–'}</StructuredListCell>
                </StructuredListRow>
              ))}
            </StructuredListBody>
          </StructuredListWrapper>
          <p className="cds--form__helper-text">
            Which group applies depends on your role. Ask a supervisor if unsure.
          </p>
        </div>
      </div>
    </div>
  );
}
