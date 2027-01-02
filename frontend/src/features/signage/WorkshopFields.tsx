import { ContainedList, ContainedListItem, IconButton, InlineNotification, Select, SelectItem } from '@carbon/react';
import { ArrowDown, ArrowUp, TrashCan } from '@carbon/icons-react';
import type { SignageWorkshopMachine, SignageWorkshopWidget } from '../../api/generated/models';
import { AppearanceFields, BrandFields } from './LookFields';
import type { MachineOption } from './preview';
import { drawingFor, WORKSHOP_DRAWING_LABELS, WORKSHOP_MACHINES, workshopError } from './workshop';

/** Workshop widget: its printers from left to right, the look and the dark hours. */
export function WorkshopFields({
  widget,
  machines,
  onChange,
}: {
  widget: SignageWorkshopWidget;
  machines: readonly MachineOption[];
  onChange: (widget: SignageWorkshopWidget) => void;
}) {
  const error = workshopError(widget);
  const chosen = widget.machines;
  const withMachines = (next: SignageWorkshopMachine[]) => onChange({ ...widget, machines: next });
  const nameOf = (id: string) => machines.find((machine) => machine.id === id)?.name ?? 'Unknown machine';
  const moveUp = (index: number) => {
    const next = [...chosen];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    withMachines(next);
  };
  return (
    <>
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
      <ContainedList label="Printers, from left to right" kind="on-page" isInset>
        {chosen.length === 0 && <ContainedListItem>No printers yet</ContainedListItem>}
        {chosen.map((machine, index) => {
          const name = nameOf(machine.machineId);
          return (
            <ContainedListItem key={machine.machineId}>
              <div className="sg-slide-row">
                <span className="sg-slide-row__name">{name}</span>
                <IconButton
                  label={`Move ${name} up`}
                  kind="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => moveUp(index)}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  label={`Move ${name} down`}
                  kind="ghost"
                  size="sm"
                  disabled={index === chosen.length - 1}
                  onClick={() => moveUp(index + 1)}
                >
                  <ArrowDown />
                </IconButton>
                <IconButton
                  label={`Remove ${name}`}
                  kind="ghost"
                  size="sm"
                  onClick={() => withMachines(chosen.filter((item) => item !== machine))}
                >
                  <TrashCan />
                </IconButton>
              </div>
              <div className="sg-item-fields">
                <Select
                  id={`wf-workshop-drawing-${index}`}
                  labelText="Drawing"
                  size="sm"
                  value={machine.drawing}
                  onChange={(event) => {
                    const drawing = event.target.value as SignageWorkshopMachine['drawing'];
                    withMachines(chosen.map((item) => (item === machine ? { ...item, drawing } : item)));
                  }}
                >
                  {Object.entries(WORKSHOP_DRAWING_LABELS).map(([drawing, label]) => (
                    <SelectItem key={drawing} value={drawing} text={label} />
                  ))}
                </Select>
              </div>
            </ContainedListItem>
          );
        })}
      </ContainedList>
      {chosen.length < WORKSHOP_MACHINES && (
        <Select
          id="wf-workshop-machine-add"
          labelText="Add printer"
          helperText="While it prints, the screen shows its camera, otherwise the drawing. The editor always shows the drawing."
          value=""
          onChange={(event) => {
            const machineId = event.target.value;
            if (machineId) withMachines([...chosen, { machineId, drawing: drawingFor(nameOf(machineId)) }]);
          }}
        >
          <SelectItem value="" text="Choose a printer" />
          {machines
            .filter((machine) => !chosen.some((item) => item.machineId === machine.id))
            .map((machine) => (
              <SelectItem key={machine.id} value={machine.id} text={machine.name} />
            ))}
        </Select>
      )}
      <p className="sg-secondary">
        The to-dos are those of the whole makerspace from Tickets & to-dos. To-dos of working groups are never shown.
      </p>
      <BrandFields widget={widget} onChange={onChange} />
      <AppearanceFields widget={widget} onChange={onChange} />
    </>
  );
}
