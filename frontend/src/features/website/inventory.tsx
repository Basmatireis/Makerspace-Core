import { useEffect, useMemo } from 'react';
import { TextInput } from '@carbon/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import type { Material, WebsiteMaterialType, WebsiteText } from '../../api/generated/models';
import {
  setWebsiteColorName,
  setWebsiteMaterialArticle,
  setWebsiteMaterialType,
} from '../../api/generated/website/website';
import { hasPermission, PermissionId } from '../auth/permissions';
import { useCurrentUser } from '../auth/auth';
import { useWebsiteRights } from './model';
import { materialQuery, websiteKeys } from './queries';
import { TypeWebsiteFields, type TypeValues } from './TypeWebsiteFields';

/** What the website shows of the inventory, for people who may see the Website area. */
export function useWebsiteMaterial(enabled = true) {
  const mayRead = hasPermission(useCurrentUser(), PermissionId.websiteread);
  return useQuery({ ...materialQuery(), enabled: enabled && mayRead }).data;
}

/** The app is English, so only the German name is asked for; without an English one the website takes the app's. */
const germanName = (value: string, current: WebsiteText | null | undefined): WebsiteText | null =>
  value.trim() ? { de: value.trim(), en: current?.en ?? null } : null;

const typeValues = (type: WebsiteMaterialType): TypeValues => ({
  group: type.group ?? '',
  name: type.publicName?.de ?? '',
  variants: Object.fromEntries(type.variants.map((variant) => [variant.id, variant.publicName?.de ?? ''])),
});

/** The place of a material type on the website and its German names, for the dialog of the type. */
export function useTypeOnWebsite(typeId: string | undefined) {
  const client = useQueryClient();
  const { canPublish } = useWebsiteRights();
  const material = useWebsiteMaterial(typeId !== undefined);
  const type = material?.types.find((item) => item.id === typeId);
  // Loaded names appear in the form without overwriting what is being typed.
  const values = useMemo(() => (type ? typeValues(type) : undefined), [type]);
  const form = useForm<TypeValues>({
    defaultValues: { group: '', name: '', variants: {} },
    values,
    resetOptions: { keepDirtyValues: true },
  });
  // Closing the dialog drops what was typed.
  const { reset } = form;
  useEffect(() => {
    if (typeId === undefined) reset();
  }, [typeId, reset]);
  const { isDirty } = form.formState;
  const available = canPublish && type !== undefined && (material?.groups.length ?? 0) > 0;
  const save = async () => {
    if (!available || !isDirty) return;
    const { group, name, variants } = form.getValues();
    await setWebsiteMaterialType(type.id, {
      group: group || null,
      publicName: germanName(name, type.publicName),
      variants: type.variants.map((variant) => ({
        id: variant.id,
        publicName: germanName(variants[variant.id] ?? '', variant.publicName),
      })),
    });
    await client.invalidateQueries({ queryKey: websiteKeys.material() });
  };
  return {
    fields: available ? <TypeWebsiteFields form={form} type={type} groups={material?.groups ?? []} /> : null,
    save,
  };
}

const colourKey = (value: string | null | undefined) => value?.trim().toLowerCase() ?? '';

/**
 * The German name of an article on the website, for the dialog of the article: of its colour, which all articles in
 * this colour share, or its own when it has none. Only where the website shows the article's type.
 */
export function useArticleOnWebsite(article: Material | undefined, typeId: string, colorName: string) {
  const client = useQueryClient();
  const { canPublish } = useWebsiteRights();
  const material = useWebsiteMaterial(article !== undefined);
  const color = colourKey(colorName);
  const current = color
    ? material?.colors.find((item) => item.color === color)?.publicName
    : material?.articles.find((item) => item.id === article?.id)?.publicName;
  const form = useForm({ defaultValues: { name: '' } });
  const articleId = article?.id;
  // Another colour brings its own name, and closing the dialog drops what was typed.
  const { reset } = form;
  const known = current?.de ?? '';
  useEffect(() => reset({ name: known }), [articleId, color, known, reset]);
  const { isDirty } = form.formState;
  const shown = material?.types.some((type) => type.id === typeId && type.group !== null);
  const available = canPublish && article !== undefined && Boolean(shown);
  const save = async () => {
    if (!available || !isDirty) return;
    const publicName = germanName(form.getValues('name'), current);
    if (color) await setWebsiteColorName({ color, publicName });
    else await setWebsiteMaterialArticle(article.id, { publicName });
    await client.invalidateQueries({ queryKey: websiteKeys.material() });
  };
  const field = available ? (
    <TextInput
      id="article-website-name"
      labelText={color ? 'Colour in German, on the website' : 'Name in German, on the website'}
      helperText={color ? 'The same for all articles in this colour.' : undefined}
      placeholder={color ? colorName.trim() : article.name}
      maxLength={100}
      autoComplete="off"
      {...form.register('name')}
    />
  ) : null;
  return { field, save };
}
