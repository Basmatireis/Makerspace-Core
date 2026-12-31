import {
  Checkbox,
  ContainedList,
  ContainedListItem,
  IconButton,
  InlineNotification,
  MultiSelect,
  NumberInput,
  RadioButton,
  RadioButtonGroup,
  Select,
  SelectItem,
  TextArea,
  TextInput,
} from '@carbon/react';
import { ArrowDown, ArrowUp, TrashCan } from '@carbon/icons-react';
import type { ReactNode } from 'react';
import type {
  MediaItem,
  SignagePosterSceneKind,
  SignagePosterText,
  SignagePosterWidget,
} from '../../api/generated/models';
import { ColorFieldRow, ColorPicker } from '../../app/ColorPicker';
import { MediaPicker } from '../media/MediaPicker';
import { FolderOrSingle } from './FolderOrSingle';
import {
  POSTER_DRAWING_LABELS,
  POSTER_DRAWINGS,
  POSTER_LIMITS,
  POSTER_SCENE_LABELS,
  POSTER_TEXT_FIELDS,
  posterError,
} from './poster';
import type { MachineOption } from './preview';
import { clampInt } from './widgets';

type Option = { id: string; label: string };
type Props = {
  widget: SignagePosterWidget;
  assets: readonly MediaItem[];
  machines: readonly MachineOption[];
  onChange: (widget: SignagePosterWidget) => void;
};
type SectionProps = Pick<Props, 'widget' | 'onChange'>;

const COLORS = [
  { key: 'primary', label: 'Primary colour' },
  { key: 'secondary', label: 'Secondary colour' },
  { key: 'accent', label: 'Accent colour' },
] as const;
const LANGUAGES = [
  { key: 'de', label: 'German' },
  { key: 'en', label: 'English' },
] as const;

/** Swaps two neighbours of a list. */
function moved<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const next = [...items];
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}
const replaced = <T,>(items: readonly T[], index: number, item: T) =>
  items.map((old, at) => (at === index ? item : old));

/** A list entry with its name, the buttons to order and remove it, and its fields below. */
function OrderedItem({
  name,
  index,
  count,
  onMove,
  onRemove,
  children,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <ContainedListItem>
      <div className="sg-slide-row">
        <span className="sg-slide-row__name">{name}</span>
        <IconButton label={`Move ${name} up`} kind="ghost" size="sm" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp />
        </IconButton>
        <IconButton
          label={`Move ${name} down`}
          kind="ghost"
          size="sm"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ArrowDown />
        </IconButton>
        <IconButton label={`Remove ${name}`} kind="ghost" size="sm" onClick={onRemove}>
          <TrashCan />
        </IconButton>
      </div>
      <div className="sg-item-fields">{children}</div>
    </ContainedListItem>
  );
}

/** A text in the languages the poster uses; the other language keeps its text. */
function TranslatedInput({
  id,
  label,
  lines = 1,
  languages,
  value,
  onChange,
}: {
  id: string;
  label: string;
  lines?: number;
  languages: SignagePosterWidget['languages'];
  value: SignagePosterText;
  onChange: (value: SignagePosterText) => void;
}) {
  return LANGUAGES.filter(({ key }) => languages === 'both' || languages === key).map((language) => {
    const field = {
      id: `${id}-${language.key}`,
      labelText: `${label} (${language.label})`,
      maxLength: POSTER_LIMITS.text,
      value: value[language.key],
    };
    return lines > 1 ? (
      <TextArea
        key={language.key}
        {...field}
        rows={lines}
        onChange={(event) => onChange({ ...value, [language.key]: event.target.value })}
      />
    ) : (
      <TextInput
        key={language.key}
        {...field}
        onChange={(event) => onChange({ ...value, [language.key]: event.target.value })}
      />
    );
  });
}

function ScenesSection({ widget, onChange }: SectionProps) {
  const { scenes } = widget;
  return (
    <>
      <ContainedList label="Scenes" kind="on-page" isInset>
        {scenes.map((scene, index) => (
          <OrderedItem
            key={`${scene.kind}-${index}`}
            name={POSTER_SCENE_LABELS[scene.kind]}
            index={index}
            count={scenes.length}
            onMove={(direction) => onChange({ ...widget, scenes: moved(scenes, index, direction) })}
            onRemove={() => onChange({ ...widget, scenes: scenes.filter((_, at) => at !== index) })}
          >
            <NumberInput
              id={`wf-poster-scene-${index}`}
              label="Seconds"
              size="sm"
              min={POSTER_LIMITS.minSeconds}
              max={POSTER_LIMITS.maxSeconds}
              value={scene.seconds}
              onChange={(_, { value }) => {
                const seconds = clampInt(value, POSTER_LIMITS.minSeconds, POSTER_LIMITS.maxSeconds);
                if (seconds !== null) onChange({ ...widget, scenes: replaced(scenes, index, { ...scene, seconds }) });
              }}
            />
          </OrderedItem>
        ))}
      </ContainedList>
      <Select
        id="wf-poster-scene-add"
        labelText="Add scene"
        helperText="Scenes without content are skipped, for example the livestream while nothing prints."
        value=""
        disabled={scenes.length >= POSTER_LIMITS.scenes}
        onChange={(event) => {
          const kind = event.target.value as SignagePosterSceneKind | '';
          if (kind) onChange({ ...widget, scenes: [...scenes, { kind, seconds: 15 }] });
        }}
      >
        <SelectItem value="" text="Choose a scene" />
        {Object.entries(POSTER_SCENE_LABELS).map(([kind, label]) => (
          <SelectItem key={kind} value={kind} text={label} />
        ))}
      </Select>
    </>
  );
}

function PhotosSection({ widget, assets, onChange }: SectionProps & Pick<Props, 'assets'>) {
  const { photos } = widget;
  const withPhotos = (next: SignagePosterWidget['photos']): SignagePosterWidget => {
    const single = { ...widget, photos: next };
    delete single.photoFolderId;
    return single;
  };
  return (
    <FolderOrSingle
      id="wf-poster-photos"
      legend="Project photos"
      folderId={widget.photoFolderId}
      hasSingle={photos.length > 0}
      note="Their captions in Media appear as the big word."
      onFolder={(photoFolderId) => onChange({ ...widget, photoFolderId, photos: [] })}
      onSingle={() => onChange(withPhotos([]))}
    >
      <ContainedList label="Photos" kind="on-page" isInset>
        {photos.length === 0 && <ContainedListItem>No photos yet</ContainedListItem>}
        {photos.map((photo, index) => (
          <OrderedItem
            key={`${photo.mediaId}-${index}`}
            name={assets.find((item) => item.id === photo.mediaId)?.name ?? 'Removed media'}
            index={index}
            count={photos.length}
            onMove={(direction) => onChange(withPhotos(moved(photos, index, direction)))}
            onRemove={() => onChange(withPhotos(photos.filter((_, at) => at !== index)))}
          >
            <TranslatedInput
              id={`wf-poster-photo-${index}`}
              label="Word"
              languages={widget.languages}
              value={photo.caption}
              onChange={(caption) => onChange(withPhotos(replaced(photos, index, { ...photo, caption })))}
            />
          </OrderedItem>
        ))}
      </ContainedList>
      {photos.length < POSTER_LIMITS.photos && (
        <MediaPicker
          id="wf-poster-photo-add"
          labelText="Add photo"
          kind="image"
          value={null}
          helperText="Portrait photos fit best. A visit shows a new photo about every five seconds."
          onChange={(mediaId) => {
            // The word starts as the caption in Media.
            const caption = assets.find((item) => item.id === mediaId)?.caption ?? { de: '', en: '' };
            if (mediaId) onChange(withPhotos([...photos, { mediaId, caption: { ...caption } }]));
          }}
        />
      )}
    </FolderOrSingle>
  );
}

function LookSection({ widget, onChange }: SectionProps) {
  return (
    <>
      <TextInput
        id="wf-poster-name"
        labelText="Name in the column"
        maxLength={POSTER_LIMITS.name}
        value={widget.name}
        onChange={(event) => onChange({ ...widget, name: event.target.value })}
      />
      <MediaPicker
        id="wf-poster-logo"
        labelText="Logo"
        kind="image"
        allowNone
        helperText="A light logo on a transparent ground looks best on the coloured column."
        value={widget.logoMediaId}
        onChange={(logoMediaId) => onChange({ ...widget, logoMediaId })}
      />
      {COLORS.map(({ key, label }) => {
        const setColor = (value: string) => onChange({ ...widget, colors: { ...widget.colors, [key]: value } });
        return (
          <ColorFieldRow key={key}>
            <TextInput
              id={`wf-poster-color-${key}`}
              labelText={label}
              maxLength={7}
              value={widget.colors[key]}
              onChange={(event) => setColor(event.target.value.trim().toLowerCase())}
            />
            <ColorPicker label={label} value={widget.colors[key]} onChange={setColor} />
          </ColorFieldRow>
        );
      })}
      <RadioButtonGroup
        legendText="Languages"
        name="wf-poster-languages"
        orientation="vertical"
        valueSelected={widget.languages}
        onChange={(value) => onChange({ ...widget, languages: value as SignagePosterWidget['languages'] })}
      >
        <RadioButton id="wf-poster-both" value="both" labelText="German and English, by turns" />
        <RadioButton id="wf-poster-de" value="de" labelText="German" />
        <RadioButton id="wf-poster-en" value="en" labelText="English" />
      </RadioButtonGroup>
      {widget.languages === 'both' && (
        <NumberInput
          id="wf-poster-language-seconds"
          label="Seconds per language"
          helperText="The language changes with the next scene after this time, never within a scene."
          min={POSTER_LIMITS.minLanguageSeconds}
          max={POSTER_LIMITS.maxLanguageSeconds}
          value={widget.languageSeconds}
          onChange={(_, { value }) => {
            const next = clampInt(value, POSTER_LIMITS.minLanguageSeconds, POSTER_LIMITS.maxLanguageSeconds);
            if (next !== null) onChange({ ...widget, languageSeconds: next });
          }}
        />
      )}
      <RadioButtonGroup
        legendText="Appearance"
        name="wf-poster-appearance"
        orientation="vertical"
        valueSelected={widget.appearance}
        onChange={(value) => onChange({ ...widget, appearance: value as SignagePosterWidget['appearance'] })}
      >
        <RadioButton id="wf-poster-schedule" value="schedule" labelText="Dark at set times" />
        <RadioButton id="wf-poster-light" value="light" labelText="Always light" />
        <RadioButton id="wf-poster-dark" value="dark" labelText="Always dark" />
      </RadioButtonGroup>
      {widget.appearance === 'schedule' &&
        (['darkFrom', 'darkUntil'] as const).map((key) => (
          <TextInput
            key={key}
            id={`wf-poster-${key}`}
            type="time"
            labelText={key === 'darkFrom' ? 'Dark from' : 'Dark until'}
            value={widget[key]}
            onChange={(event) => onChange({ ...widget, [key]: event.target.value })}
          />
        ))}
    </>
  );
}

function MachinesSection({ widget, machines, onChange }: SectionProps & Pick<Props, 'machines'>) {
  const options: Option[] = machines.map((machine) => ({ id: machine.id, label: machine.name }));
  const machineName = (id: string) => machines.find((machine) => machine.id === id)?.name ?? 'Unknown machine';
  const number = (key: 'timelapseCount' | 'timelapseMaxAgeDays', min: number) => (value: unknown) => {
    const next = clampInt(value, min, POSTER_LIMITS[key]);
    if (next !== null) onChange({ ...widget, [key]: next });
  };
  return (
    <>
      <fieldset className="sg-fieldset">
        <legend className="cds--label">Drawn machines</legend>
        {POSTER_DRAWINGS.map((drawing) => (
          <Checkbox
            key={drawing}
            id={`wf-poster-drawing-${drawing}`}
            labelText={POSTER_DRAWING_LABELS[drawing]}
            checked={widget.drawings.includes(drawing)}
            onChange={(_, { checked }) =>
              // The poster shows them in the order of this list.
              onChange({
                ...widget,
                drawings: POSTER_DRAWINGS.filter((item) =>
                  item === drawing ? checked : widget.drawings.includes(item),
                ),
              })
            }
          />
        ))}
      </fieldset>
      <MultiSelect<Option>
        id="wf-poster-machines"
        key={options.map((item) => item.id).join(',')}
        titleText="Machines in the livestream and timelapses"
        label="All machines"
        helperText="Leave empty to use every machine."
        items={options}
        itemToString={(item) => item?.label ?? ''}
        initialSelectedItems={widget.machineIds.map((id) => ({ id, label: machineName(id) }))}
        onChange={({ selectedItems }) =>
          onChange({ ...widget, machineIds: (selectedItems ?? []).map((item) => item.id) })
        }
      />
      <NumberInput
        id="wf-poster-timelapse-count"
        label="Number of timelapses"
        helperText="The newest ones take turns."
        min={1}
        max={POSTER_LIMITS.timelapseCount}
        value={widget.timelapseCount}
        onChange={(_, { value }) => number('timelapseCount', 1)(value)}
      />
      <NumberInput
        id="wf-poster-timelapse-age"
        label="Maximum age in days"
        helperText="0 shows timelapses of any age."
        min={0}
        max={POSTER_LIMITS.timelapseMaxAgeDays}
        value={widget.timelapseMaxAgeDays}
        onChange={(_, { value }) => number('timelapseMaxAgeDays', 0)(value)}
      />
      <p className="sg-secondary">
        The editor shows a neutral frame instead of the camera and no timelapses. Both appear on the display.
      </p>
    </>
  );
}

/** Poster widget: its scenes in order, texts and photos in both languages, look, machines and the QR code. */
export function PosterFields({ widget, assets, machines, onChange }: Props) {
  const error = posterError(widget);
  return (
    <>
      {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
      <ScenesSection widget={widget} onChange={onChange} />
      <PhotosSection widget={widget} assets={assets} onChange={onChange} />
      {POSTER_TEXT_FIELDS.map(({ key, label, lines }) => (
        <TranslatedInput
          key={key}
          id={`wf-poster-text-${key}`}
          label={label}
          lines={lines}
          languages={widget.languages}
          value={widget.texts[key]}
          onChange={(text) => onChange({ ...widget, texts: { ...widget.texts, [key]: text } })}
        />
      ))}
      <TextInput
        id="wf-poster-url"
        labelText="Address in the QR code (optional)"
        helperText="Must start with https://. Leave empty to show no code."
        value={widget.qrUrl}
        onChange={(event) => onChange({ ...widget, qrUrl: event.target.value.trim() })}
      />
      <LookSection widget={widget} onChange={onChange} />
      <MachinesSection widget={widget} machines={machines} onChange={onChange} />
    </>
  );
}
