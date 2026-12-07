import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { buildBodDocument } from './bodOutput';
import type { BodBlock, BodCell, BodOutputDocument } from './bodOutput';
import type { RackTypeMatrix, SiteBod } from '../types/models';

const CONTENT_WIDTH = 10080;
const NAVY = '1B3A4B';
const RULE = 'C5CED8';
const INK = '12171F';

const thin = { style: BorderStyle.SINGLE, size: 4, color: RULE };
const borders = { top: thin, bottom: thin, left: thin, right: thin };

function headingLevel(level: 1 | 2 | 3) {
  if (level === 1) return HeadingLevel.HEADING_1;
  if (level === 2) return HeadingLevel.HEADING_2;
  return HeadingLevel.HEADING_3;
}

function columnCount(rows: BodCell[][]): number {
  return rows.reduce((max, row) => {
    const count = row.reduce((sum, entry) => sum + (entry.span ?? 1), 0);
    return Math.max(max, count);
  }, 1);
}

function columnWidths(columns: number): number[] {
  if (columns <= 1) return [CONTENT_WIDTH];
  const label = columns > 4 ? 1800 : 2800;
  const rest = Math.floor((CONTENT_WIDTH - label) / (columns - 1));
  const widths = [label, ...Array.from({ length: columns - 1 }, () => rest)];
  widths[widths.length - 1] += CONTENT_WIDTH - widths.reduce((sum, width) => sum + width, 0);
  return widths;
}

function spanWidth(widths: number[], start: number, span: number): number {
  return widths.slice(start, start + span).reduce((sum, width) => sum + width, 0);
}

function paragraph(text: string, opts?: { bold?: boolean; color?: string; size?: number }): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        color: opts?.color ?? INK,
        font: 'Calibri',
        size: opts?.size ?? 21,
      }),
    ],
  });
}

function renderTable(rows: BodCell[][]): Table {
  const columns = columnCount(rows);
  const widths = columnWidths(columns);
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((row, rowIndex) => {
      const header = rowIndex === 0;
      let cursor = 0;
      const cells = row.map((entry) => {
        const span = entry.span ?? 1;
        const width = spanWidth(widths, cursor, span);
        cursor += span;
        return new TableCell({
          borders,
          width: { size: width, type: WidthType.DXA },
          columnSpan: span > 1 ? span : undefined,
          shading: header
            ? { type: ShadingType.CLEAR, fill: NAVY }
            : { type: ShadingType.CLEAR, fill: 'FFFFFF' },
          margins: { top: 40, bottom: 40, left: 70, right: 70 },
          children: [
            paragraph(entry.text, {
              bold: header,
              color: header ? 'FFFFFF' : INK,
              size: columns > 6 ? 16 : 18,
            }),
          ],
        });
      });
      return new TableRow({ tableHeader: header, cantSplit: true, children: cells });
    }),
  });
}

function renderBlock(block: BodBlock): Paragraph | Table | Paragraph[] {
  if (block.kind === 'heading') {
    return new Paragraph({
      heading: headingLevel(block.level),
      spacing: { before: block.level === 1 ? 360 : 240, after: 120 },
      children: [
        new TextRun({
          text: block.text,
          bold: true,
          font: 'Calibri',
          color: NAVY,
          size: block.level === 1 ? 32 : block.level === 2 ? 26 : 22,
        }),
      ],
    });
  }
  if (block.kind === 'p') return paragraph(block.text);
  if (block.kind === 'bullets') {
    return block.items.map(
      (item) =>
        new Paragraph({
          spacing: { after: 60 },
          children: [new TextRun({ text: `• ${item}`, font: 'Calibri', size: 21, color: INK })],
        }),
    );
  }
  return renderTable(block.rows);
}

function renderDocument(doc: BodOutputDocument): Document {
  const children = doc.blocks.flatMap((block) => {
    const rendered = renderBlock(block);
    return Array.isArray(rendered) ? rendered : [rendered];
  });
  return new Document({
    title: doc.title,
    creator: 'Basis of Design',
    description: 'Platform basis of design',
    styles: {
      default: {
        document: {
          run: { font: 'Calibri', size: 21 },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, bottom: 720, left: 1080, right: 1080 },
          },
        },
        children,
      },
    ],
  });
}

export async function bodDocumentBytes(doc: BodOutputDocument): Promise<Uint8Array> {
  const blob = await Packer.toBlob(renderDocument(doc));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function downloadBodDocument(site: SiteBod, rack?: RackTypeMatrix): Promise<void> {
  const doc = buildBodDocument(site, rack);
  const blob = await Packer.toBlob(renderDocument(doc));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = doc.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
