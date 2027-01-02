import { RadioButton, RadioButtonGroup, TextInput } from '@carbon/react';
import type { SignagePosterWidget } from '../../api/generated/models';
import { ColorFieldRow, ColorPicker } from '../../app/ColorPicker';
import { MediaPicker } from '../media/MediaPicker';
import { POSTER_LIMITS } from './poster';

// Fields the whole-screen widgets share: the poster and the workshop screen.

type Look = Pick<SignagePosterWidget, 'name' | 'logoMediaId' | 'colors' | 'appearance' | 'darkFrom' | 'darkUntil'>;
type Props<W extends Look> = { widget: W; onChange: (widget: W) => void };

const COLORS = [
  { key: 'primary', label: 'Primary colour' },
  { key: 'secondary', label: 'Secondary colour' },
  { key: 'accent', label: 'Accent colour' },
] as const;

/** Name, logo and colours of the makerspace. */
export function BrandFields<W extends Look>({ widget, onChange }: Props<W>) {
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
    </>
  );
}

/** Light, dark, or dark at set times. */
export function AppearanceFields<W extends Look>({ widget, onChange }: Props<W>) {
  return (
    <>
      <RadioButtonGroup
        legendText="Appearance"
        name="wf-poster-appearance"
        orientation="vertical"
        valueSelected={widget.appearance}
        onChange={(value) => onChange({ ...widget, appearance: value as Look['appearance'] })}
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
