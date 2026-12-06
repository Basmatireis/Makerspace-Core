import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PdfPages } from './PdfPages';
import { NotAPdfError } from './pdfBytes';

const renderPdf = vi.hoisted(() => vi.fn());
vi.mock('./renderPdf', () => ({ renderPdf }));

describe('PdfPages', () => {
  it('offers the PDF in a new tab when it cannot be rendered inline', async () => {
    renderPdf.mockRejectedValueOnce(new Error('unsupported browser'));
    render(<PdfPages url="/api/v1/visitor-enrollment/lab-rules.pdf" />);

    expect(await screen.findByText('The Lab Rules could not be displayed.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in new tab' })).toHaveAttribute(
      'href',
      '/api/v1/visitor-enrollment/lab-rules.pdf',
    );
  });

  it('names the kiosk browser setting when the PDF was replaced by another page', async () => {
    renderPdf.mockRejectedValueOnce(new NotAPdfError());
    const onDone = vi.fn();
    render(<PdfPages url="/api/v1/visitor-enrollment/lab-rules.pdf" onDone={onDone} />);

    expect(await screen.findByText(/set View Remote PDF Files to Disabled/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in new tab' })).not.toBeInTheDocument();
    expect(onDone).toHaveBeenCalledWith(false);
  });
});
