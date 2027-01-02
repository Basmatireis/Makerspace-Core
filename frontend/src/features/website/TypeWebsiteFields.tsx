import { Select, SelectItem, TextInput } from '@carbon/react';
import type { UseFormReturn } from 'react-hook-form';
import type { WebsiteMaterialType, WebsiteText } from '../../api/generated/models';

export type TypeValues = { group: string; name: string; variants: Record<string, string> };

/** Where the website shows a material type, and its German names once it does. */
export function TypeWebsiteFields({
  form,
  type,
  groups,
}: {
  form: UseFormReturn<TypeValues>;
  type: WebsiteMaterialType;
  groups: { slug: string; name: WebsiteText }[];
}) {
  const group = form.watch('group');
  // A group the website leaves out for now stays selectable until another one is chosen.
  const missing = type.group && !groups.some((item) => item.slug === type.group) ? type.group : null;
  return (
    <fieldset className="mj-stack">
      <legend className="cds--label">Website</legend>
      <Select
        id="material-type-website"
        labelText="On the website"
        helperText="Shows every active article and whether there is any left."
        {...form.register('group')}
      >
        <SelectItem value="" text="Not shown" />
        {missing && <SelectItem value={missing} text={missing} />}
        {groups.map((item) => (
          <SelectItem key={item.slug} value={item.slug} text={`Under ${item.name.en ?? item.name.de}`} />
        ))}
      </Select>
      {group && (
        <>
          <TextInput
            id="material-type-website-name"
            labelText={`${type.name} in German`}
            placeholder={type.name}
            maxLength={100}
            {...form.register('name')}
          />
          {type.variants.map((variant) => (
            <TextInput
              key={variant.id}
              id={`material-type-website-${variant.id}`}
              labelText={`${variant.name} in German`}
              placeholder={variant.name}
              maxLength={100}
              {...form.register(`variants.${variant.id}`)}
            />
          ))}
        </>
      )}
    </fieldset>
  );
}
