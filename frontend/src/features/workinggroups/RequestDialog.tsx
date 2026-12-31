import { useId, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  FormGroup,
  IconButton,
  InlineNotification,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  Stack,
  TextArea,
  TextInput,
} from '@carbon/react';
import { Add, Attachment, TrashCan } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { WorkingGroupProject, WorkingGroupPurchaseHow, WorkingGroupSummary } from '../../api/generated/models';
import {
  createWorkingGroupProject,
  createWorkingGroupProjectItem,
  createWorkingGroupPurchases,
  uploadWorkingGroupPurchaseAttachment,
} from '../../api/generated/working-groups/working-groups';
import { useNotify } from '../../app/toasts';
import { formatCents, fromCents, parseMoneyInput, toCents } from '../orders/money';
import { Shell } from './DialogShell';
import { ACCEPTED_FILES, fileHeaders, fileProblem, shopLinkProblem } from './financeModel';
import { financeRulesOptions } from './financeQueries';
import { HTU_ADDRESS } from './formModel';
import { createErrorText, useWgMutation } from './useWgMutation';

interface Row {
  key: number;
  item: string;
  link: string;
  quantity: string;
  price: string;
  file: File | null;
}

const SINGLE = 'single';
const NEW = 'new';
const HOW: { id: WorkingGroupPurchaseHow; label: string; hint: string }[] = [
  {
    id: 'self',
    label: 'I pay and get the money back',
    hint: 'Use your own name and address on the invoice. HTU must not appear on it.',
  },
  {
    id: 'direct',
    label: 'HTU pays the invoice',
    hint: `Address on the invoice: ${HTU_ADDRESS}. Your name must not appear on it.`,
  },
  { id: 'central', label: 'Management orders it', hint: 'It is bought with the next collective order.' },
];

const cents = (row: Row) => {
  const quantity = Number(row.quantity);
  return Number.isInteger(quantity) && quantity > 0 ? quantity * (parseMoneyInput(row.price) ?? 0) : 0;
};
const isBlank = (row: Row) => !row.item.trim() && !row.link.trim() && !row.price.trim() && !row.file;

/** One way to ask for money: write down what is needed, and the sum tells whether HTU wants a project for it. */
export function RequestDialog({
  groups,
  initialGroupId,
  initialPart = SINGLE,
  projects,
  onClose,
  onProject,
}: {
  groups: readonly WorkingGroupSummary[];
  initialGroupId: string;
  /** `single`, `new` or the id of a running project. */
  initialPart?: string;
  /** Running projects the viewer may buy for. */
  projects: readonly WorkingGroupProject[];
  onClose: () => void;
  onProject: (project: WorkingGroupProject) => void;
}) {
  const id = useId();
  const notify = useNotify();
  const nextKey = useRef(1);
  const files = useRef(new Map<number, HTMLInputElement>());
  const blank = (): Row => ({ key: nextKey.current++, item: '', link: '', quantity: '1', price: '', file: null });
  const start = projects.find((project) => project.id === initialPart);
  const [groupId, setGroupId] = useState(start?.groupId ?? (initialGroupId || groups[0]?.id || ''));
  const [rows, setRows] = useState<Row[]>(() => [{ key: 0, item: '', link: '', quantity: '1', price: '', file: null }]);
  const [chosen, setChosen] = useState(initialPart);
  const [how, setHow] = useState<WorkingGroupPurchaseHow>('self');
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [advance, setAdvance] = useState(false);
  const [touched, setTouched] = useState(false);
  const rules = useQuery(financeRulesOptions);
  const threshold = toCents(rules.data?.projectThreshold ?? '100');
  const offersFrom = toCents(rules.data?.offersThreshold ?? '500');

  const total = rows.reduce((sum, row) => sum + cents(row), 0);
  const tooMuch = threshold > 0 && total >= threshold;
  const part = chosen === SINGLE && tooMuch ? NEW : chosen;
  const own = projects.filter((project) => (project.groupId ?? '') === groupId);
  const project = projects.find((entry) => entry.id === part);
  const left = project ? toCents(project.totals.left) : 0;
  const offers = rows.filter((row) => (parseMoneyInput(row.price) ?? 0) >= offersFrom);
  // A project can be started without a cost plan, for example for an event.
  const used = part === NEW ? rows.filter((row) => !isBlank(row)) : rows;

  const set = (key: number, change: Partial<Row>) =>
    setRows((previous) => previous.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const problems = (row: Row) => {
    if (!touched || (part === NEW && isBlank(row))) return {};
    const link = shopLinkProblem(row.link);
    const price = parseMoneyInput(row.price);
    return {
      item: row.item.trim() ? undefined : 'Enter the item.',
      link: link === true ? undefined : link,
      quantity: Number.isInteger(Number(row.quantity)) && Number(row.quantity) > 0 ? undefined : 'Enter a number.',
      price: price !== null && price > 0 ? undefined : 'Enter a price.',
      file: fileProblem(row.file),
    };
  };
  const rowOk = (row: Row) =>
    row.item.trim() !== '' &&
    shopLinkProblem(row.link) === true &&
    Number.isInteger(Number(row.quantity)) &&
    Number(row.quantity) > 0 &&
    (parseMoneyInput(row.price) ?? 0) > 0 &&
    (part === NEW || !fileProblem(row.file));

  const save = useWgMutation(async () => {
    const items = used.map((row) => ({
      text: row.item.trim(),
      link: row.link.trim() || undefined,
      quantity: Number(row.quantity),
      unitPrice: fromCents(parseMoneyInput(row.price) ?? 0),
    }));
    if (part === NEW) {
      let created = await createWorkingGroupProject({
        groupId: groupId || null,
        eventId: null,
        title: title.trim(),
        goal: goal.trim(),
        budgetSource: groupId ? 'group' : 'shared',
        budgetGroupId: groupId || null,
        startsOn: null,
        endsOn: null,
        people: 0,
        plannedIncome: '0.00',
        alcohol: false,
        advanceRequested: advance,
      });
      try {
        for (const item of items) created = await createWorkingGroupProjectItem(created.id, item);
      } catch {
        // The project is there, so asking again would start a second one. The plan is finished on its page.
        notify({ kind: 'warning', title: 'Not every item was added', subtitle: 'Add what is missing to the plan.' });
      }
      onProject(created);
      return;
    }
    const created = await createWorkingGroupPurchases({
      groupId: project ? undefined : groupId,
      how,
      projectId: project?.id,
      items: items.map(({ text, ...rest }) => ({ item: text, ...rest })),
    });
    const notAttached: string[] = [];
    for (const [index, row] of used.entries()) {
      const purchase = created.items[index];
      if (!purchase || !row.file) continue;
      try {
        await uploadWorkingGroupPurchaseAttachment(purchase.id, row.file, { headers: fileHeaders(row.file) });
      } catch {
        notAttached.push(row.item.trim());
      }
    }
    if (notAttached.length > 0) {
      notify({ kind: 'warning', title: 'Added without a file', subtitle: notAttached.join(', ') });
    }
  });
  const submit = () => {
    setTouched(true);
    if (!used.every(rowOk) || (part === NEW && title.trim() === '')) return;
    save.mutate(undefined, {
      onSuccess: () => {
        notify({
          kind: 'success',
          title: part === NEW ? 'Project started' : used.length === 1 ? 'Request sent' : `${used.length} requests sent`,
        });
        onClose();
      },
    });
  };

  const verdict =
    part === NEW
      ? {
          title: tooMuch ? `From ${formatCents(threshold)} on HTU wants a project.` : 'This starts a project.',
          text: `${used.length > 0 ? 'These items become its cost plan. ' : ''}${
            offers.length > 0 ? `“${offers[0].item || 'One item'}” needs three offers. ` : ''
          }Nothing is handed in yet. You finish the plan on the next page, with ${
            rows.some((row) => row.file) ? 'files, dates and budget' : 'dates and budget'
          }.`,
        }
      : project
        ? total <= left
          ? { title: 'Covered by the project.', text: `${formatCents(left - total)} are left after it.` }
          : {
              title: `${formatCents(total - left)} more than the project has left.`,
              text: 'Management decides on it.',
            }
        : {
            title: 'No form for HTU before you buy.',
            text: `Below ${formatCents(threshold)} management approves it here in the app.`,
          };

  return (
    <Shell
      heading="New request"
      primary={part === NEW ? 'Start the project' : 'Ask for it'}
      size="md"
      label={groups.length === 1 ? groups[0].name : undefined}
      pending={save.isPending}
      error={save.isError ? createErrorText(save.error, 'Check the fields and try again.') : undefined}
      onClose={onClose}
      onSubmit={submit}
    >
      <FormGroup legendText="What do you need?">
        <Stack gap={4}>
          {rows.map((row, index) => {
            const problem = problems(row);
            return (
              <div key={row.key} className={index === 0 ? 'wg-buyrow wg-buyrow--first' : 'wg-buyrow'}>
                <TextInput
                  id={`${id}-item-${row.key}`}
                  labelText="Item"
                  value={row.item}
                  invalid={Boolean(problem.item)}
                  invalidText={problem.item}
                  onChange={(event) => set(row.key, { item: event.target.value })}
                />
                <TextInput
                  id={`${id}-link-${row.key}`}
                  labelText="Link to the shop"
                  value={row.link}
                  invalid={Boolean(problem.link)}
                  invalidText={problem.link}
                  onChange={(event) => set(row.key, { link: event.target.value })}
                />
                <TextInput
                  id={`${id}-qty-${row.key}`}
                  labelText="Amount"
                  inputMode="numeric"
                  value={row.quantity}
                  invalid={Boolean(problem.quantity)}
                  invalidText={problem.quantity}
                  onChange={(event) => set(row.key, { quantity: event.target.value })}
                />
                <TextInput
                  id={`${id}-price-${row.key}`}
                  labelText="Price each"
                  inputMode="decimal"
                  value={row.price}
                  invalid={Boolean(problem.price)}
                  invalidText={problem.price}
                  onChange={(event) => set(row.key, { price: event.target.value })}
                />
                {part !== NEW && (
                  <div className="wg-buyrow__file">
                    <input
                      ref={(element) => {
                        if (element) files.current.set(row.key, element);
                        else files.current.delete(row.key);
                      }}
                      type="file"
                      className="wg-visually-hidden"
                      tabIndex={-1}
                      accept={ACCEPTED_FILES}
                      aria-label={`File for item ${index + 1}`}
                      onChange={(event) => {
                        set(row.key, { file: event.target.files?.[0] ?? null });
                        event.target.value = '';
                      }}
                    />
                    <IconButton
                      kind={row.file ? 'secondary' : 'ghost'}
                      size="md"
                      label={row.file ? `Remove ${row.file.name}` : 'Attach a file'}
                      aria-pressed={Boolean(row.file)}
                      onClick={() => (row.file ? set(row.key, { file: null }) : files.current.get(row.key)?.click())}
                    >
                      <Attachment />
                    </IconButton>
                    {problem.file && <p className="wg-buyrow__error">{problem.file}</p>}
                  </div>
                )}
                <IconButton
                  kind="ghost"
                  size="md"
                  label="Remove item"
                  disabled={rows.length === 1}
                  onClick={() => setRows((previous) => previous.filter((other) => other.key !== row.key))}
                >
                  <TrashCan />
                </IconButton>
              </div>
            );
          })}
          <div className="wg-buytotal">
            <Button
              kind="ghost"
              size="md"
              renderIcon={Add}
              onClick={() => setRows((previous) => [...previous, blank()])}
            >
              Add another item
            </Button>
            <span>
              Estimated total <strong>{formatCents(total)}</strong>
            </span>
          </div>
        </Stack>
      </FormGroup>
      <div className={groups.length > 1 ? 'wg-grid2' : undefined}>
        {groups.length > 1 && (
          <Select
            id={`${id}-group`}
            labelText="Working group"
            value={groupId}
            onChange={(event) => {
              setGroupId(event.target.value);
              if (chosen !== NEW) setChosen(SINGLE);
            }}
          >
            {groups.map((group) => (
              <SelectItem key={group.id} value={group.id} text={group.name} />
            ))}
          </Select>
        )}
        <Select
          id={`${id}-part`}
          labelText="Belongs to"
          value={part}
          onChange={(event) => setChosen(event.target.value)}
        >
          <SelectItem value={SINGLE} text="No project" disabled={tooMuch} />
          <SelectItem value={NEW} text="A new project" />
          {own.map((entry) => (
            <SelectItem key={entry.id} value={entry.id} text={entry.title} />
          ))}
        </Select>
      </div>
      {(total > 0 || part === NEW) && (
        <InlineNotification
          kind={project && total > left ? 'warning' : 'info'}
          lowContrast
          hideCloseButton
          title={verdict.title}
          subtitle={verdict.text}
        />
      )}
      {part === NEW ? (
        <>
          <TextInput
            id={`${id}-title`}
            labelText="Name of the project"
            value={title}
            invalid={touched && title.trim() === ''}
            invalidText="Enter a name."
            onChange={(event) => setTitle(event.target.value)}
          />
          <TextArea
            id={`${id}-goal`}
            labelText="What is it for?"
            helperText="Short. This text goes on the form for HTU."
            rows={2}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
          />
          <Checkbox
            id={`${id}-advance`}
            labelText="We need an advance"
            checked={advance}
            onChange={(_, { checked }) => setAdvance(checked)}
          />
        </>
      ) : (
        <div>
          <RadioButtonGroup
            legendText="Who pays?"
            name={`${id}-how`}
            orientation="vertical"
            valueSelected={how}
            onChange={(value) => setHow(value as WorkingGroupPurchaseHow)}
          >
            {HOW.map((option) => (
              <RadioButton key={option.id} id={`${id}-${option.id}`} value={option.id} labelText={option.label} />
            ))}
          </RadioButtonGroup>
          <p className="wg-helper wg-under">{HOW.find((option) => option.id === how)?.hint}</p>
        </div>
      )}
    </Shell>
  );
}
