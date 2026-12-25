import './styles.scss';
import { useState } from 'react';
import {
  Button,
  Link as CarbonLink,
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
import { formatDateTime } from '../../app/dateTime';
import { useNow } from '../../app/useNow';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { postStatus, useWebsiteRights } from './model';
import { QueryBoundary, StatusTag, Swatch } from './parts';
import { websitePaths } from './paths';
import { colorsQuery, postsQuery } from './queries';

/** `/website/posts`: everything of the website that is written here. */
export function PostsPage() {
  const navigate = useNavigate();
  const { canManage } = useWebsiteRights();
  const now = useNow(30_000);
  const [search, setSearch] = useState('');
  const posts = useQuery(postsQuery());
  const colors = useQuery(colorsQuery()).data?.items;
  const items = posts.data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const rows = items.filter(({ title }) => `${title.de} ${title.en ?? ''}`.toLowerCase().includes(needle));
  const newButton = canManage ? (
    <Button as={Link} to={websitePaths.newPost} renderIcon={Add}>
      New post
    </Button>
  ) : undefined;
  const actions = (
    <Button as={Link} to={websitePaths.notices} kind="tertiary">
      Notices
    </Button>
  );

  return (
    <PageShell title="Website" width="wide" actions={actions}>
      <QueryBoundary query={posts} label="posts">
        {items.length === 0 ? (
          <EmptyState
            title="No posts yet"
            description="Posts appear under Aktuelles on the website, each with its own page."
            action={newButton}
          />
        ) : (
          <TableContainer>
            <TableToolbar aria-label="Posts">
              <TableToolbarContent>
                <TableToolbarSearch
                  persistent
                  labelText="Search posts"
                  placeholder="Search"
                  onChange={(event) => setSearch(event ? event.target.value : '')}
                />
                {newButton}
              </TableToolbarContent>
            </TableToolbar>
            <Table aria-label="Posts">
              <TableHead>
                <TableRow>
                  <TableHeader>Post</TableHeader>
                  <TableHeader>Status</TableHeader>
                  <TableHeader className="ws-hide-narrow">Date</TableHeader>
                  <TableHeader className="ws-hide-narrow">Languages</TableHeader>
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
                      <TableCell>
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
                    </TableRow>
                  );
                })}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No post matches your search.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryBoundary>
    </PageShell>
  );
}
