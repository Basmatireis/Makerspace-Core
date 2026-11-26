import { Button, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@carbon/react';
import { Add, Edit, Run as RunIcon } from '@carbon/icons-react';
import { NewJob } from './NewJob';
import { useProto } from './protoState';
import type { Nav } from './screens';

const listHours = 12;
const time = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The jobs created on this tablet in the last twelve hours, newest first. New job sits in the table header; every run
 * nobody has claimed yet has its own row with Claim; with neither jobs nor runs the New job form opens directly; tapping a job opens it for changes. Older jobs and jobs created elsewhere are not shown here.
 */
export function Jobs({ nav }: { nav: Nav }) {
  const { kioskJobs, runs } = useProto();
  const since = Date.now() - listHours * 3_600_000;
  const recent = kioskJobs
    .filter((job) => job.createdAt.getTime() >= since)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  // Nothing to list and nothing to claim: go straight into the New job form.
  if (recent.length === 0 && runs.length === 0) return <NewJob nav={nav} />;

  return (
    <div className="proto-page">
      <h1 className="tablet-identify__title">Jobs</h1>
      <div className="proto-persontable">
        <TableContainer>
          <Table size="xl" aria-label="Jobs created on this tablet">
            <TableHead>
              <TableRow>
                <TableHeader>Job</TableHeader>
                <TableHeader>Recipient</TableHeader>
                <TableHeader>Machine</TableHeader>
                <TableHeader>Runs</TableHeader>
                <TableHeader>Created</TableHeader>
                <TableHeader className="proto-jobs__headaction">
                  <Button size="lg" renderIcon={Add} onClick={() => nav.go({ kind: 'new-job' })}>
                    New job
                  </Button>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {runs.map((run) => (
                <TableRow key={run.id} className="proto-jobs__claimable">
                  <TableCell>
                    <span className="proto-jobs__title">{run.file}</span>
                    <span className="proto-jobs__number">Unassigned run · {run.status}</span>
                  </TableCell>
                  <TableCell>—</TableCell>
                  <TableCell>{run.machine}</TableCell>
                  <TableCell>1</TableCell>
                  <TableCell>{run.started}</TableCell>
                  <TableCell className="proto-jobs__actioncell">
                    <Button
                      kind="tertiary"
                      size="md"
                      renderIcon={RunIcon}
                      onClick={() => nav.go({ kind: 'claim-run', runId: run.id })}
                    >
                      Claim
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {recent.map((job) => (
                <TableRow
                  key={job.id}
                  className="proto-persontable__row"
                  onClick={() => nav.go({ kind: 'job', jobId: job.id })}
                >
                  <TableCell>
                    <span className="proto-jobs__title">{job.title}</span>
                    <span className="proto-jobs__number">{job.number}</span>
                  </TableCell>
                  <TableCell>{job.recipient.name}</TableCell>
                  <TableCell>{job.process.split(' · ')[1]}</TableCell>
                  <TableCell>{job.runs.length + job.recordedRuns.length}</TableCell>
                  <TableCell>{time(job.createdAt)}</TableCell>
                  <TableCell className="proto-jobs__actioncell">
                    <Button
                      kind="tertiary"
                      size="md"
                      renderIcon={Edit}
                      onClick={() => nav.go({ kind: 'job', jobId: job.id })}
                    >
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </div>
      <p className="cds--form__helper-text">
        Jobs created on this tablet in the last {listHours} hours. Everything older is in the app.
      </p>
    </div>
  );
}
