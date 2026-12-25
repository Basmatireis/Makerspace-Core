import './styles.scss';
import { useState } from 'react';
import {
  Accordion,
  AccordionItem,
  Button,
  Checkbox,
  IconButton,
  InlineNotification,
  Modal,
  NumberInput,
  Search,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Tag,
  TextInput,
  Toggle,
} from '@carbon/react';
import { Add, Edit, TrashCan } from '@carbon/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import type {
  WebsiteMaterial,
  WebsiteMaterialArticle,
  WebsiteMaterialArticleRequest,
  WebsiteMaterialGroup,
  WebsiteMaterialShape,
  WebsiteMaterialType,
  WebsiteMaterialTypeRequest,
} from '../../api/generated/models';
import {
  createWebsiteMaterialGroup,
  deleteWebsiteMaterialGroup,
  setWebsiteMaterialArticle,
  setWebsiteMaterialType,
  setWebsiteMaterialTypeNames,
  updateWebsiteMaterialGroup,
} from '../../api/generated/website/website';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { RowActions } from '../../app/RowActions';
import {
  errorMessage,
  optionalTextRequest,
  shownChoice,
  textDraft,
  textRequest,
  useReturnFocus,
  useWebsiteRights,
  type TextDraft,
} from './model';
import { DeleteDialog, QueryBoundary, SaveError, Swatch, TextPair } from './parts';
import { materialQuery, websiteKeys } from './queries';

const SHAPES: { id: WebsiteMaterialShape; label: string }[] = [
  { id: 'spool', label: 'Filament spool' },
  { id: 'thread', label: 'Thread cone' },
  { id: 'sheet', label: 'Sheet' },
  { id: 'roll', label: 'Roll of film' },
  { id: 'part', label: 'Part' },
];

export function MaterialPage() {
  const { canPublish } = useWebsiteRights();
  const material = useQuery(materialQuery());
  const [group, setGroup] = useState<WebsiteMaterialGroup | 'new' | null>(null);
  const [deleting, setDeleting] = useState<WebsiteMaterialGroup | null>(null);
  const [article, setArticle] = useState<WebsiteMaterialArticle | null>(null);
  const [type, setType] = useState<WebsiteMaterialType | null>(null);
  const [search, setSearch] = useState('');
  const newButton = canPublish ? (
    <Button renderIcon={Add} onClick={() => setGroup('new')}>
      New group
    </Button>
  ) : undefined;

  return (
    <PageShell title="Material" width="wide" breadcrumbs={[{ label: 'Website' }]} actions={newButton}>
      <div className="ws-stack">
        <p className="ws-intro">
          The website shows which material there is and whether it is in stock, never quantities, prices or
          manufacturers. Changes are on the website at once.
        </p>
        <QueryBoundary query={material} label="material">
          {material.data && (
            <>
              <section>
                <h2 className="ws-section-title">Groups on the website</h2>
                {material.data.groups.length === 0 ? (
                  <EmptyState
                    title="No groups yet"
                    description="Groups are the sections of the material page, for example Filament or Laser sheets. Material appears once its type is in a group."
                    action={newButton}
                  />
                ) : (
                  <GroupTable material={material.data} editable={canPublish} onEdit={setGroup} onDelete={setDeleting} />
                )}
              </section>
              <section>
                <h2 className="ws-section-title">Material from the inventory</h2>
                <div className="ws-stack">
                  <Search
                    className="ws-material-filters"
                    labelText="Search material"
                    placeholder="Search by type, article or colour"
                    size="lg"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <TypeList
                    material={material.data}
                    search={search}
                    editable={canPublish}
                    onRename={setArticle}
                    onRenameType={setType}
                  />
                </div>
              </section>
            </>
          )}
        </QueryBoundary>
      </div>
      {group && (
        <GroupModal
          group={group === 'new' ? undefined : group}
          nextPosition={Math.max(0, ...(material.data?.groups ?? []).map((entry) => entry.position + 1))}
          onClose={() => setGroup(null)}
        />
      )}
      {deleting && <DeleteGroup group={deleting} onClose={() => setDeleting(null)} />}
      {type && <TypeNamesModal type={type} onClose={() => setType(null)} />}
      {article && <ArticleNameModal article={article} onClose={() => setArticle(null)} />}
    </PageShell>
  );
}

function GroupTable({
  material,
  editable,
  onEdit,
  onDelete,
}: {
  material: WebsiteMaterial;
  editable: boolean;
  onEdit: (group: WebsiteMaterialGroup) => void;
  onDelete: (group: WebsiteMaterialGroup) => void;
}) {
  return (
    <TableContainer>
      <Table aria-label="Material groups">
        <TableHead>
          <TableRow>
            <TableHeader>Name</TableHeader>
            <TableHeader>Material types</TableHeader>
            <TableHeader className="ws-hide-narrow">Drawn as</TableHeader>
            <TableHeader>Actions</TableHeader>
          </TableRow>
        </TableHead>
        <TableBody>
          {material.groups.map((group) => (
            <TableRow key={group.id}>
              <TableCell>{group.name.de}</TableCell>
              <TableCell>
                {material.types
                  .filter((type) => type.groupId === group.id)
                  .map((type) => type.name)
                  .join(', ') || '—'}
              </TableCell>
              <TableCell className="ws-hide-narrow">
                {SHAPES.find((shape) => shape.id === group.shape)?.label}
              </TableCell>
              <TableCell>
                {editable && (
                  <RowActions label={`Actions for ${group.name.de}`}>
                    <IconButton label="Edit" kind="ghost" size="sm" onClick={() => onEdit(group)}>
                      <Edit />
                    </IconButton>
                    <IconButton label="Delete" kind="ghost" size="sm" onClick={() => onDelete(group)}>
                      <TrashCan />
                    </IconButton>
                  </RowActions>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

const articleLabel = (article: WebsiteMaterialArticle) =>
  [article.colorName ?? article.name, article.variant, article.manufacturer].filter(Boolean).join(' · ');

function TypeList({
  material,
  search,
  editable,
  onRename,
  onRenameType,
}: {
  material: WebsiteMaterial;
  search: string;
  editable: boolean;
  onRename: (article: WebsiteMaterialArticle) => void;
  onRenameType: (type: WebsiteMaterialType) => void;
}) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: websiteKeys.material() });
  // The controls follow the click at once; the refetch afterwards brings what the server made of it.
  const showAtOnce = async (change: (current: WebsiteMaterial) => WebsiteMaterial) => {
    await queryClient.cancelQueries({ queryKey: websiteKeys.material() });
    queryClient.setQueryData<WebsiteMaterial>(websiteKeys.material(), (current) => current && change(current));
  };
  const setType = useMutation({
    mutationFn: ({ id, request }: { id: string; request: WebsiteMaterialTypeRequest }) =>
      setWebsiteMaterialType(id, request),
    // One change after the other, in the order of the clicks.
    scope: { id: 'website-material' },
    onMutate: async ({ id, request }) => {
      setArticle.reset();
      await showAtOnce((current) => ({
        ...current,
        types: current.types.map((type) => (type.id === id ? { ...type, ...request } : type)),
      }));
    },
    onSettled: refresh,
  });
  const setArticle = useMutation({
    mutationFn: ({ id, request }: { id: string; request: WebsiteMaterialArticleRequest; checked: boolean }) =>
      setWebsiteMaterialArticle(id, request),
    scope: { id: 'website-material' },
    onMutate: async ({ id, request, checked }) => {
      setType.reset();
      await showAtOnce((current) => ({
        ...current,
        articles: current.articles.map((article) =>
          article.id === id ? { ...article, shown: request.shown, public: checked } : article,
        ),
      }));
    },
    onSettled: refresh,
  });
  const error = setType.error ?? setArticle.error;
  const needle = search.trim().toLowerCase();
  const rows = material.types
    .map((type) => {
      const articles = material.articles.filter((article) => article.materialTypeId === type.id);
      const matching = type.name.toLowerCase().includes(needle)
        ? articles
        : articles.filter((article) => `${article.name} ${articleLabel(article)}`.toLowerCase().includes(needle));
      return { type, articles, matching };
    })
    .filter(({ type, matching }) => type.name.toLowerCase().includes(needle) || matching.length > 0);

  const typeControls = (type: WebsiteMaterialType) => (
    <div className="ws-form-row">
      <Select
        id={`type-group-${type.id}`}
        labelText="Group on the website"
        value={type.groupId ?? ''}
        disabled={!editable}
        onChange={(event) =>
          setType.mutate({
            id: type.id,
            // Choosing a group for the first time shows the whole type, which is what most types want.
            request: { groupId: event.target.value || null, showAll: type.groupId ? type.showAll : true },
          })
        }
      >
        <SelectItem value="" text="Not on the website" />
        {material.groups.map((group) => (
          <SelectItem key={group.id} value={group.id} text={group.name.de} />
        ))}
      </Select>
      {type.groupId && (
        <Toggle
          id={`type-all-${type.id}`}
          labelText="Show every article, also new ones"
          labelA="Only the ticked ones"
          labelB="Yes, except the unticked ones"
          toggled={type.showAll}
          disabled={!editable}
          onToggle={(showAll) => setType.mutate({ id: type.id, request: { groupId: type.groupId, showAll } })}
        />
      )}
    </div>
  );

  return (
    <div className="ws-stack">
      {error && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={errorMessage(error)} />
      )}
      {rows.length === 0 ? (
        <EmptyState
          title={needle ? 'No material found' : 'No material in the inventory'}
          description={needle ? 'Try another search.' : 'Material types and articles come from Workshop, Inventory.'}
        />
      ) : (
        <Accordion className="ws-types">
          {rows.map(({ type, articles, matching }) => (
            <AccordionItem
              key={type.id}
              title={
                <span className="ws-inline">
                  {type.name}
                  {type.groupId ? (
                    <Tag type="green" size="sm">
                      {articles.filter((article) => article.public).length} of {articles.length} on the website
                    </Tag>
                  ) : (
                    <Tag type="gray" size="sm">
                      Not on the website
                    </Tag>
                  )}
                </span>
              }
            >
              {typeControls(type)}
              <div className="ws-inline">
                {type.publicName && <span className="ws-secondary">On the website: {type.publicName.de}</span>}
                {editable && (
                  <Button kind="ghost" size="sm" renderIcon={Edit} onClick={() => onRenameType(type)}>
                    {type.variants.length > 0 ? 'Names of the type and its variants' : 'Name of the type'}
                  </Button>
                )}
              </div>
              <div className="ws-article-list" role="group" aria-label={`Articles of ${type.name}`}>
                {matching.map((article) => (
                  <div key={article.id} className="ws-article">
                    <Checkbox
                      id={`article-${article.id}`}
                      labelText={articleLabel(article)}
                      checked={article.public}
                      disabled={!editable || !type.groupId}
                      onChange={(_, { checked }) =>
                        setArticle.mutate({
                          id: article.id,
                          checked,
                          request: { shown: shownChoice(checked, type.showAll), publicName: article.publicName },
                        })
                      }
                    />
                    {article.colorHex && <Swatch hex={article.colorHex} />}
                    {!article.available && (
                      <Tag type="gray" size="sm">
                        Out of stock
                      </Tag>
                    )}
                    {article.publicName && (
                      <span className="ws-secondary">On the website: {article.publicName.de}</span>
                    )}
                    {editable && (
                      <IconButton
                        label={`Name on the website for ${articleLabel(article)}`}
                        kind="ghost"
                        size="sm"
                        onClick={() => onRename(article)}
                      >
                        <Edit />
                      </IconButton>
                    )}
                  </div>
                ))}
                {matching.length === 0 && <p className="ws-secondary">No articles.</p>}
              </div>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </div>
  );
}

function DeleteGroup({ group, onClose }: { group: WebsiteMaterialGroup; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteWebsiteMaterialGroup(group.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.all });
      onClose();
    },
  });
  return (
    <DeleteDialog title="Delete group" mutation={remove} onClose={onClose}>
      <p>“{group.name.de}” and its material disappear from the website. The inventory stays as it is.</p>
    </DeleteDialog>
  );
}

type GroupValues = {
  name: TextDraft;
  description: TextDraft;
  shape: WebsiteMaterialShape;
  position: number;
  slug: string;
};

function GroupModal({
  group,
  nextPosition,
  onClose,
}: {
  group?: WebsiteMaterialGroup;
  nextPosition: number;
  onClose: () => void;
}) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const form = useForm<GroupValues>({
    defaultValues: {
      name: textDraft(group?.name),
      description: textDraft(group?.description),
      shape: group?.shape ?? 'spool',
      position: group?.position ?? nextPosition,
      slug: group?.slug ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (values: GroupValues) => {
      const request = {
        name: textRequest(values.name),
        description: optionalTextRequest(values.description),
        shape: values.shape,
        position: values.position,
        ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
      };
      return group
        ? updateWebsiteMaterialGroup(group.id, { expectedVersion: group.version, ...request })
        : createWebsiteMaterialGroup(request);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.material() });
      onClose();
    },
  });
  return (
    <Modal
      open
      modalHeading={group ? 'Edit group' : 'New group'}
      modalLabel="Material on the website"
      primaryButtonText={save.isPending ? 'Saving…' : group ? 'Save' : 'Create group'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void form.handleSubmit((values) => save.mutate(values))()}
    >
      <div className="ws-stack">
        <TextPair control={form.control} name="name" id="group-name" label="Name" maxLength={100} required />
        <TextPair
          control={form.control}
          name="description"
          id="group-description"
          label="Description"
          maxLength={1000}
          rows={3}
        />
        <div className="ws-form-row">
          <Select id="group-shape" labelText="Drawn as" {...form.register('shape')}>
            {SHAPES.map((shape) => (
              <SelectItem key={shape.id} value={shape.id} text={shape.label} />
            ))}
          </Select>
          <PositionField control={form.control} id="group-position" />
        </div>
        <TextInput
          id="group-slug"
          labelText="Address"
          helperText={group ? 'Changing it breaks links to the old one.' : 'Empty makes it from the name.'}
          maxLength={100}
          invalid={Boolean(form.formState.errors.slug)}
          invalidText="Use lowercase letters, digits and single hyphens"
          {...form.register('slug', {
            validate: (value) => value.trim() === '' || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value.trim()),
          })}
        />
        <SaveError
          error={save.error}
          onReload={() => {
            void queryClient.invalidateQueries({ queryKey: websiteKeys.material() });
            onClose();
          }}
        />
      </div>
    </Modal>
  );
}

function PositionField({ control, id }: { control: ReturnType<typeof useForm<GroupValues>>['control']; id: string }) {
  return (
    <Controller
      control={control}
      name="position"
      rules={{ validate: (value) => Number.isInteger(value) && value >= 0 && value <= 100000 }}
      render={({ field, fieldState }) => (
        <NumberInput
          id={id}
          label="Position"
          helperText="Lower numbers come first"
          min={0}
          max={100000}
          value={field.value}
          invalid={fieldState.invalid}
          invalidText="Enter a whole number from 0"
          onChange={(_, { value }) => field.onChange(value === '' ? NaN : Number(value))}
        />
      )}
    />
  );
}

type TypeNamesValues = { name: TextDraft; variants: { id: string; name: TextDraft }[] };

function TypeNamesModal({ type, onClose }: { type: WebsiteMaterialType; onClose: () => void }) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const form = useForm<TypeNamesValues>({
    defaultValues: {
      name: textDraft(type.publicName),
      variants: type.variants.map((variant) => ({ id: variant.id, name: textDraft(variant.publicName) })),
    },
  });
  const save = useMutation({
    mutationFn: ({ name, variants }: TypeNamesValues) =>
      setWebsiteMaterialTypeNames(type.id, {
        publicName: optionalTextRequest(name),
        variants: variants.map((variant) => ({ id: variant.id, publicName: optionalTextRequest(variant.name) })),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.material() });
      onClose();
    },
  });
  return (
    <Modal
      open
      modalHeading="Names on the website"
      modalLabel={type.name}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      preventCloseOnClickOutside
      shouldSubmitOnEnter={false}
      onRequestClose={() => {
        if (!save.isPending) onClose();
      }}
      onRequestSubmit={() => void form.handleSubmit((values) => save.mutate(values))()}
    >
      <div className="ws-stack">
        <p>Empty fields show the name from the inventory.</p>
        <TextPair control={form.control} name="name" id="type-name" label={type.name} maxLength={100} />
        {type.variants.map((variant, index) => (
          <TextPair
            key={variant.id}
            control={form.control}
            name={`variants.${index}.name`}
            id={`variant-name-${variant.id}`}
            label={variant.name}
            maxLength={100}
          />
        ))}
        <SaveError error={save.error} />
      </div>
    </Modal>
  );
}

function ArticleNameModal({ article, onClose }: { article: WebsiteMaterialArticle; onClose: () => void }) {
  useReturnFocus();
  const queryClient = useQueryClient();
  const form = useForm<{ name: TextDraft }>({ defaultValues: { name: textDraft(article.publicName) } });
  const save = useMutation({
    mutationFn: ({ name }: { name: TextDraft }) =>
      setWebsiteMaterialArticle(article.id, { shown: article.shown, publicName: optionalTextRequest(name) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: websiteKeys.material() });
      onClose();
    },
  });
  return (
    <Modal
      open
      size="sm"
      modalHeading="Name on the website"
      modalLabel={articleLabel(article)}
      primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={save.isPending}
      onRequestClose={onClose}
      onRequestSubmit={() => void form.handleSubmit((values) => save.mutate(values))()}
    >
      <div className="ws-stack">
        <TextPair
          control={form.control}
          name="name"
          id="article-name"
          label="Name"
          maxLength={100}
          helperText="Empty shows the colour, or the article's name without the manufacturer"
        />
        <SaveError error={save.error} />
      </div>
    </Modal>
  );
}
