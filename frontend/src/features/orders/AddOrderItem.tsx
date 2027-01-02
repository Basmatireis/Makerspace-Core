import { useEffect, useRef, useState } from 'react';
import {
  Button,
  InlineNotification,
  Link as CarbonLink,
  Search,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Tag,
  TextInput,
} from '@carbon/react';
import { Add, Checkmark, Close } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { addOrderItem } from '../../api/generated/orders/orders';
import type { Material, Order, OrderItem, OrderItemInput, WorkItem } from '../../api/generated/models';
import { formatDateTime } from '../../app/dateTime';
import { DecimalField } from '../../app/DecimalField';
import { fuzzyScore } from '../../app/fuzzy';
import { RichNotification } from '../../app/RichNotification';
import { allMaterialsQuery } from '../machinelogbook/inventoryQueries';
import { formatQuantity } from '../machinelogbook/shared/format';
import { inventorySelectionPath } from '../machinelogbook/shared/paths';
import { articleUnitLabel } from '../machinelogbook/units';
import { formatMoney } from './formatting';
import { itemKindTag } from './labels';
import { activeItems, articlePriceMissing } from './logic';
import { parseDecimalInput } from './money';
import { editKeys } from './editKeys';
import { customerJobsQuery, useFinanceMutation } from './queries';

const JOBS_SHOWN = 6;
const ARTICLES_SHOWN = 8;

const ranked = <T,>(list: T[], search: string, text: (entry: T) => (string | null | undefined)[]) =>
  list
    .map((entry) => ({ entry, score: fuzzyScore(search, text(entry).filter(Boolean).join(' ')) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);

/** The article's price in the group the order pays as. The server decides; without a match nothing is shown. */
function articlePrice(order: Order, article: Material) {
  if (article.prices.length === 0) return 'No price';
  const price = article.prices.find((entry) =>
    order.pricingGroupId
      ? entry.pricingGroupId === order.pricingGroupId
      : entry.pricingGroupName === order.automaticPricingGroupName,
  );
  return price ? `${formatMoney(price.rate)} / ${articleUnitLabel(article.unit, article.countLabel)}` : '';
}

type Choice = {
  id: string;
  name: string;
  detail: string;
  kind: OrderItem['kind'];
  price: string;
  add: () => void;
};

/**
 * One search for everything an order can hold: finished jobs of the customer that are on no order yet, articles from
 * inventory (priced by the server for the customer) and a custom line. It stays open to add several.
 */
export function AddOrderItem({
  order,
  canReadJobs,
  canReadInventory,
  focus,
  onClose,
  onAdded,
}: {
  order: Order;
  canReadJobs: boolean;
  canReadInventory: boolean;
  /** Set when a person opened the search; on a new draft it is just there. */
  focus: boolean;
  onClose: () => void;
  /** An article was added: its row opens for the quantity. */
  onAdded: (itemId: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [allJobs, setAllJobs] = useState(false);
  /** The line whose price a person has to enter: an own text, or an article without a price for this customer. */
  const [pricing, setPricing] = useState<{ text: string; article: Material | null } | null>(null);
  const text = search.trim();
  useEffect(() => {
    if (focus) box.current?.querySelector('input')?.focus();
  }, [focus]);

  const jobsQuery = useQuery({
    ...customerJobsQuery(order.customer?.id ?? ''),
    enabled: canReadJobs && !!order.customer,
  });
  const articlesQuery = useQuery({ ...allMaterialsQuery(), enabled: canReadInventory });
  const jobs = ranked(jobsQuery.data ?? [], text, (job) => [job.displayId, job.title, job.fileName, job.machineName]);
  const articles = text
    ? ranked(
        (articlesQuery.data?.items ?? []).filter((article) => article.active),
        text,
        (article) => [
          article.name,
          article.displayId,
          article.materialTypeName,
          article.manufacturer,
          article.variant,
          article.colorName,
        ],
      ).slice(0, ARTICLES_SHOWN)
    : [];

  const add = useFinanceMutation(
    ({ input }: { input: Omit<OrderItemInput, 'expectedVersion'>; article?: Material }) =>
      addOrderItem(order.id, { ...input, expectedVersion: order.version } as OrderItemInput),
    (result, { article }) => {
      const before = new Set(order.items.map((item) => item.id));
      const added = activeItems(result).find((item) => !before.has(item.id));
      setSearch('');
      setPricing(null);
      // Of an article the quantity is the next thing to say; jobs and custom lines are complete.
      if (article && added) onAdded(added.id);
      else box.current?.querySelector('input')?.focus();
    },
  );
  // A refusal is part of the result, so that the order and the job list are refreshed for the jobs added before it.
  const addAll = useFinanceMutation(async (chosen: WorkItem[]) => {
    let version = order.version;
    for (const [index, job] of chosen.entries()) {
      try {
        const saved = await addOrderItem(order.id, {
          kind: 'machine_job',
          machineJobId: job.id,
          expectedJobVersion: job.version,
          expectedVersion: version,
        });
        version = saved.version;
      } catch (error) {
        return { added: index, job, message: error instanceof Error ? error.message : 'Try again.' };
      }
    }
    return null;
  });
  const busy = add.isPending || addAll.isPending;
  const submit = (variables: Parameters<typeof add.mutate>[0]) => {
    if (busy) return;
    addAll.reset();
    add.mutate(variables);
  };
  const missing = articlePriceMissing(add.error);
  const refused = add.error ? add.variables?.article : undefined;

  const shownJobs = allJobs ? jobs : jobs.slice(0, JOBS_SHOWN);
  const choices: Choice[] = [
    ...shownJobs.map((job) => ({
      id: job.id,
      name: job.title ?? job.fileName ?? job.displayId,
      detail: [job.displayId, job.machineName, job.endsAt && `finished ${formatDateTime(job.endsAt)}`]
        .filter(Boolean)
        .join(' · '),
      kind: 'machine_job' as const,
      price: job.effectivePrice ? formatMoney(job.effectivePrice) : '',
      add: () => submit({ input: { kind: 'machine_job', machineJobId: job.id, expectedJobVersion: job.version } }),
    })),
    ...articles.map((article) => ({
      id: article.id,
      name: article.name,
      detail: `${article.displayId} · ${formatQuantity(article.unassignedQuantity)} ${articleUnitLabel(article.unit, article.countLabel)} in stock`,
      kind: 'inventory_item' as const,
      price: articlePrice(order, article),
      add: () => submit({ input: { kind: 'inventory_item', materialId: article.id, quantity: '1' }, article }),
    })),
    ...(text
      ? [
          {
            id: 'custom',
            name: `“${text}”`,
            detail: 'Custom line with your own price',
            kind: 'manual' as const,
            price: '',
            add: () => setPricing({ text, article: null }),
          },
        ]
      : []),
  ];

  return (
    <div className="order-add" ref={box}>
      <div className="order-add__bar">
        <Search
          id="order-add-search"
          size="lg"
          labelText="Search what to add"
          placeholder={
            canReadInventory
              ? 'Search finished jobs and inventory, or type a custom line'
              : 'Search finished jobs, or type a custom line'
          }
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPricing(null);
            add.reset();
          }}
          autoComplete="off"
        />
        <Button size="lg" kind="ghost" renderIcon={Close} onClick={onClose}>
          Close
        </Button>
      </div>
      {(jobsQuery.isError || articlesQuery.isError) && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={jobsQuery.isError ? 'The jobs could not be loaded' : 'The articles could not be loaded'}
          subtitle="Close the search and open it again."
        />
      )}
      {missing && refused && (
        <RichNotification kind="warning" title="No price for this customer">
          {refused.name} has no price in the{' '}
          {missing.pricingGroup ? `${missing.pricingGroup} price group` : 'customer’s price group'}. Enter one for this
          order, or set it in{' '}
          <CarbonLink as={Link} to={inventorySelectionPath('articles', refused.id)}>
            Inventory
          </CarbonLink>
          .
        </RichNotification>
      )}
      {add.error && !missing && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not added" subtitle={add.error.message} />
      )}
      {addAll.data && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={`${addAll.data.job.displayId} could not be added`}
          subtitle={`${addAll.data.added > 0 ? `${addAll.data.added} ${addAll.data.added === 1 ? 'job was' : 'jobs were'} added before it. ` : ''}${addAll.data.message}`}
        />
      )}
      {pricing || (missing && refused) ? (
        <PricedLine
          key={pricing?.text ?? refused?.id}
          text={pricing?.text ?? refused?.name ?? ''}
          fixed={!pricing}
          pending={add.isPending}
          onCancel={() => {
            setPricing(null);
            add.reset();
          }}
          onAdd={(description, unitPrice) =>
            pricing
              ? submit({ input: { kind: 'manual', description, unitPrice, quantity: '1', unit: 'piece' } })
              : submit({
                  input: { kind: 'inventory_item', materialId: refused!.id, quantity: '1', unitPrice },
                  article: refused,
                })
          }
        />
      ) : (
        <>
          <Table aria-label="What can be added" size="lg">
            <TableBody>
              {choices.map((choice) => (
                <TableRow key={choice.id}>
                  <TableCell className="list-name">
                    <div className="sales-cell">
                      <strong>{choice.name}</strong>
                      <span className="sales-secondary">{choice.detail}</span>
                    </div>
                  </TableCell>
                  <TableCell className="sales-hide-narrow">
                    <Tag type={itemKindTag[choice.kind].type} size="sm">
                      {itemKindTag[choice.kind].label}
                    </Tag>
                  </TableCell>
                  <TableCell className="sales-num">{choice.price}</TableCell>
                  <TableCell className="sales-row-actions">
                    <Button
                      size="sm"
                      kind="ghost"
                      renderIcon={Add}
                      aria-label={`Add ${choice.name}`}
                      onClick={choice.add}
                    >
                      Add
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {choices.length === 0 && !jobsQuery.isLoading && (
                <TableRow>
                  <TableCell className="sales-empty-cell">
                    {canReadJobs ? 'No finished jobs are waiting for this customer.' : 'Type what you want to add.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          {(jobs.length > shownJobs.length || shownJobs.length > 1) && (
            <div className="order-add__more">
              {shownJobs.length > 1 && shownJobs.length === jobs.length && (
                <Button
                  size="sm"
                  kind="ghost"
                  renderIcon={Add}
                  onClick={() => {
                    if (busy) return;
                    add.reset();
                    addAll.mutate(shownJobs);
                  }}
                >
                  {addAll.isPending ? 'Adding…' : `Add all ${shownJobs.length} jobs`}
                </Button>
              )}
              {jobs.length > shownJobs.length && (
                <Button size="sm" kind="ghost" onClick={() => setAllJobs(true)}>
                  {`Show all ${jobs.length} jobs`}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A line whose price is entered by hand. Nothing but the price can be changed of an article. */
function PricedLine({
  text,
  fixed,
  pending,
  onAdd,
  onCancel,
}: {
  text: string;
  fixed: boolean;
  pending: boolean;
  onAdd: (description: string, unitPrice: string) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [description, setDescription] = useState(text);
  const [price, setPrice] = useState('');
  const [checked, setChecked] = useState(false);
  const parsed = parseDecimalInput(price);
  useEffect(() => box.current?.querySelector<HTMLElement>('#order-add-price')?.focus(), []);
  const add = () => {
    setChecked(true);
    if (!pending && description.trim() && parsed !== null) onAdd(description.trim(), parsed);
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one listener for the fields inside, the group itself is never focused
    <div
      ref={box}
      className="order-edit order-add__line"
      role="group"
      aria-label={fixed ? `Price of ${text}` : 'Custom line'}
      onKeyDown={editKeys(add, onCancel)}
    >
      <div className="order-edit__text">
        <TextInput
          size="sm"
          id="order-add-description"
          labelText={fixed ? 'Article' : 'Description'}
          maxLength={500}
          readOnly={fixed}
          value={description}
          invalid={checked && !description.trim()}
          invalidText="Enter a description"
          onChange={(event) => setDescription(event.target.value)}
        />
        <DecimalField
          size="sm"
          id="order-add-price"
          labelText="Unit price (€)"
          value={price}
          invalid={checked && parsed === null}
          invalidText="Enter a price"
          onChange={setPrice}
        />
      </div>
      <div className="order-edit__bar">
        <Button size="sm" renderIcon={Checkmark} onClick={add}>
          {pending ? 'Adding…' : 'Add'}
        </Button>
        <Button size="sm" kind="secondary" renderIcon={Close} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
