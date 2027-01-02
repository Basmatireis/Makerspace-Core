import './styles.scss';
import { useState } from 'react';
import {
  Button,
  Link as CarbonLink,
  OverflowMenu,
  OverflowMenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TableToolbarSearch,
} from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { WebsitePost } from '../../api/generated/models';
import { formatDateTime } from '../../app/dateTime';
import { useNow } from '../../app/useNow';
import { useUrlFilters } from '../../app/useUrlFilters';
import { BatchFilter, type FilterCategory } from '../../app/BatchFilter';
import { FilterTags } from '../../app/components/FilterTags';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { DeletePostDialog } from './DeletePostDialog';
import { postStatus, useWebsiteRights } from './model';
import { QueryBoundary, StatusTag, Swatch } from './parts';
import { websitePaths } from './paths';
import { colorsQuery, postsQuery } from './queries';

const CATEGORIES: FilterCategory[] = [
  { key: 'status', label: 'Status', options: ['Draft', 'Planned', 'Online'].map((label) => ({ id: label, label })) },
];
const FILTER_KEYS = ['status'];

/** `/website/posts`: everything of the website that is written here. */
export function PostsPage() {
  const navigate = useNavigate();
  const { canManage, canPublish } = useWebsiteRights();
  const now = useNow(30_000);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useUrlFilters(FILTER_KEYS);
  const [deleting, setDeleting] = useState<WebsitePost | null>(null);
  const posts = useQuery(postsQuery());
  const colors = useQuery(colorsQuery()).data?.items;
  const items = posts.data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const rows = items.filter(
    (post) =>
      `${post.title.de} ${post.title.en ?? ''}`.toLowerCase().includes(needle) &&
      (!filter.status?.length || filter.status.includes(postStatus(post, now).label)),
  );
  const newButton = canManage ? (
    <Button as={Link} to={websitePaths.newPost} renderIcon={Add}>
      New article
    </Button>
  ) : undefined;

  return (
    <PageShell title="Articles" width="wide">
      <QueryBoundary query={posts} label="articles">
        {items.length === 0 ? (
          <EmptyState
            title="No articles yet"
            description="Articles appear under Aktuelles on the website, each with its own page."
            action={newButton}
          />
        ) : (
          <TableContainer className="list-table">
            <TableToolbar aria-label="Articles">
              <FilterTags categories={CATEGORIES} values={filter} onChange={setFilter} />
              <TableToolbarContent>
                <TableToolbarSearch
                  persistent
                  labelText="Search articles"
                  placeholder="Search"
                  onChange={(event) => setSearch(event ? event.target.value : '')}
                />
                <BatchFilter
                  id="articles"
                  label="Articles"
                  categories={CATEGORIES}
                  applied={filter}
                  onApply={setFilter}
                  onReset={() => setFilter({})}
                />
                {newButton}
              </TableToolbarContent>
            </TableToolbar>
            <Table aria-label="Articles">
              <TableHead>
                <TableRow>
                  <TableHeader>Article</TableHeader>
                  <TableHeader>Status</TableHeader>
                  <TableHeader className="ws-hide-narrow">Date</TableHeader>
                  <TableHeader className="ws-hide-narrow">Languages</TableHeader>
                  {canManage && <TableHeader aria-label="Actions" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((post) => {
                  const color = colors?.find((entry) => entry.id === post.colorId);
                  const { label, type } = postStatus(post, now);
                  return (
                    <TableRow
                      key={post.id}
                      className="ws-row-link"
                      onClick={() => void navigate(websitePaths.post(post.id))}
                    >
                      <TableCell className="list-name">
                        <span className="ws-name">
                          {color && <Swatch hex={color.hex} />}
                          <CarbonLink
                            as={Link}
                            to={websitePaths.post(post.id)}
                            onClick={(event: React.MouseEvent) => event.stopPropagation()}
                          >
                            {post.title.de}
                          </CarbonLink>
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusTag status={{ label, type }} />
                      </TableCell>
                      <TableCell className="ws-hide-narrow">
                        {post.publishedAt ? formatDateTime(post.publishedAt) : '–'}
                      </TableCell>
                      <TableCell className="ws-hide-narrow">
                        {post.title.en && post.summary.en && post.body.en ? 'German, English' : 'German'}
                      </TableCell>
                      {canManage && (
                        <TableCell className="ws-actions" onClick={(event) => event.stopPropagation()}>
                          {(canPublish || !post.publishedAt) && (
                            <OverflowMenu size="sm" flipped iconDescription={`Actions for ${post.title.de}`}>
                              <OverflowMenuItem itemText="Delete" isDelete onClick={() => setDeleting(post)} />
                            </OverflowMenu>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={canManage ? 5 : 4}>No article matches the search and filters.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryBoundary>
      {deleting && <DeletePostDialog post={deleting} onClose={() => setDeleting(null)} />}
    </PageShell>
  );
}
