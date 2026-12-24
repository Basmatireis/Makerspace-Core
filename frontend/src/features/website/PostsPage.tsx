import './styles.scss';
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
} from '@carbon/react';
import { Add } from '@carbon/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useNow } from '../../app/useNow';
import { PageShell } from '../../app/PageShell';
import { EmptyState } from '../../app/PageState';
import { postStatus, useWebsiteRights } from './model';
import { QueryBoundary, StatusTag, Swatch } from './parts';
import { websitePaths } from './paths';
import { colorsQuery, postsQuery } from './queries';

export function PostsPage() {
  const navigate = useNavigate();
  const { canManage } = useWebsiteRights();
  const now = useNow(30_000);
  const posts = useQuery(postsQuery());
  const colors = useQuery(colorsQuery()).data?.items;
  const items = posts.data?.items ?? [];
  const newButton = canManage ? (
    <Button as={Link} to={websitePaths.newPost} renderIcon={Add}>
      New post
    </Button>
  ) : undefined;

  return (
    <PageShell title="Posts" width="wide" breadcrumbs={[{ label: 'Website' }]} actions={newButton}>
      <QueryBoundary query={posts} label="posts">
        {items.length === 0 ? (
          <EmptyState
            title="No posts yet"
            description="Posts appear under Aktuelles on the website, each with its own page."
            action={newButton}
          />
        ) : (
          <TableContainer>
            <Table aria-label="Posts">
              <TableHead>
                <TableRow>
                  <TableHeader>Title</TableHeader>
                  <TableHeader>Status</TableHeader>
                  <TableHeader className="ws-hide-narrow">Languages</TableHeader>
                  <TableHeader className="ws-hide-narrow">Colour</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((post) => {
                  const color = colors?.find((entry) => entry.id === post.colorId);
                  return (
                    <TableRow
                      key={post.id}
                      className="ws-row-link"
                      onClick={() => void navigate(websitePaths.post(post.id))}
                    >
                      <TableCell>
                        <CarbonLink
                          as={Link}
                          to={websitePaths.post(post.id)}
                          onClick={(event: React.MouseEvent) => event.stopPropagation()}
                        >
                          {post.title.de}
                        </CarbonLink>
                      </TableCell>
                      <TableCell>
                        <StatusTag status={postStatus(post, now)} />
                      </TableCell>
                      <TableCell className="ws-hide-narrow">
                        {post.title.en && post.summary.en && post.body.en ? 'German, English' : 'German'}
                      </TableCell>
                      <TableCell className="ws-hide-narrow">
                        {color && (
                          <span className="ws-inline">
                            <Swatch hex={color.hex} />
                            {color.name}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryBoundary>
    </PageShell>
  );
}
