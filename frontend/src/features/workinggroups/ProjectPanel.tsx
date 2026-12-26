import { Button, InlineNotification, Link } from '@carbon/react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router-dom';
import type { WorkingGroupProject } from '../../api/generated/models';
import { DetailPanel } from '../../app/components/DetailPanel';
import { Fact, FactsGrid } from '../../app/components/Facts';
import { formatMoney } from '../orders/formatting';
import { PanelHead } from './PanelHead';
import { budgetLabel, dateRange, who } from './projectModel';
import { projectOptions } from './projectQueries';
import { ProjectWay } from './ProjectWay';
import { formatDateOnly } from './taskModel';
import { useProjectActions } from './useProjectActions';

/** The panel of a project beside the list: its way with the next step, and the few facts that matter there. */
export function ProjectPanel({
  project: listed,
  onGone,
  onClose,
}: {
  project: WorkingGroupProject;
  onGone: () => void;
  onClose?: () => void;
}) {
  // The list leaves out the cost plan, the checklist and the history.
  const full = useQuery(projectOptions(listed.id));
  const project = full.data ?? listed;
  const actions = useProjectActions(project, onGone);
  return (
    <DetailPanel className="wg-panel">
      <PanelHead
        label={['Project', project.groupName].filter(Boolean).join(' · ')}
        title={project.title}
        meta={[who(project), dateRange(project, formatDateOnly), project.wirefNumber]}
        onClose={onClose}
      />
      {actions.error && (
        <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={actions.error} />
      )}
      <p className="wg-bigsum">
        {formatMoney(project.totals.planned)}
        <small>planned</small>
      </p>
      {full.data ? (
        <ProjectWay project={full.data} actions={actions} />
      ) : (
        <p className="wg-muted">{full.isError ? 'The project could not be loaded.' : 'Loading…'}</p>
      )}
      <FactsGrid columns={2}>
        <Fact label="Budget">{budgetLabel(project)}</Fact>
        <Fact label="Spent so far">{formatMoney(project.totals.spent)}</Fact>
        {project.eventId && project.eventName && (
          <Fact label="Event">
            <Link as={RouterLink} to={`/events/${project.eventId}?tab=money`}>
              {project.eventName}
            </Link>
          </Fact>
        )}
      </FactsGrid>
      <div className="wg-panel__actions">
        <Button kind="tertiary" size="md" as={RouterLink} to={`/working-groups/projects/${project.id}`}>
          Open project
        </Button>
      </div>
      {actions.dialogs}
    </DetailPanel>
  );
}
