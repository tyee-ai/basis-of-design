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
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { DistributionReport, ReportPart, ReportSection } from './distributionReport';

export type DistributionFormat = 'pdf' | 'docx' | 'md';

const CONTENT_WIDTH = 10080;
const NAVY = '1B3A4B';
const RULE = 'C5CED8';
const INK = '12171F';
const thin = { style: BorderStyle.SINGLE, size: 4, color: RULE };
const borders = { top: thin, bottom: thin, left: thin, right: thin };

export function distributionFilename(report: DistributionReport, format: DistributionFormat): string {
  const stem = report.downloadBase || report.filename.replace(/\.html$/, '');
  const extension = format === 'docx' ? 'docx' : format;
  return `${stem}.${extension}`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Markdown copy of the report. Blank values stay in the field or cell. */
export function distributionReportMarkdown(report: DistributionReport): string {
  const lines: string[] = [`# ${report.title}`, '', report.intro, ''];
  for (const section of report.sections) {
    lines.push(`## ${section.heading}`, '');
    for (const part of section.parts) lines.push(...markdownPart(part));
  }
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

function markdownPart(part: ReportPart): string[] {
  const lines: string[] = [];
  if (part.heading) lines.push(`### ${part.heading}`, '');
  if (part.kind === 'prose') {
    lines.push(part.text, '');
    return lines;
  }
  if (part.kind === 'fields') {
    for (const field of part.fields) lines.push(`**${field.label}:** ${field.value}`, '');
    return lines;
  }
  const width = Math.max(part.headers.length, ...part.rows.map((row) => row.length), 1);
  const headers = Array.from({ length: width }, (_, index) => part.headers[index] ?? '');
  lines.push(`| ${headers.map(escapeCell).join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  const body = part.rows.length ? part.rows : [headers.map(() => '')];
  for (const row of body) {
    const cells = Array.from({ length: width }, (_, index) => escapeCell(row[index] ?? ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('');
  return lines;
}

function docParagraph(text: string, opts?: { bold?: boolean; color?: string; size?: number }): Paragraph {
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

function docTable(headers: string[], rows: string[][]): Table {
  const width = Math.max(headers.length, ...rows.map((row) => row.length), 1);
  const head = Array.from({ length: width }, (_, index) => headers[index] ?? '');
  const body = rows.length ? rows : [head.map(() => '')];
  const column = Math.floor(CONTENT_WIDTH / width);
  const widths = Array.from({ length: width }, () => column);
  widths[widths.length - 1] += CONTENT_WIDTH - column * width;
  const makeRow = (cells: string[], header: boolean) =>
    new TableRow({
      tableHeader: header,
      cantSplit: true,
      children: cells.map((value, index) => {
        const span = index === cells.length - 1 ? width - index : 1;
        return new TableCell({
          borders,
          width: { size: widths[index] ?? column, type: WidthType.DXA },
          columnSpan: span > 1 ? span : undefined,
          shading: header
            ? { type: ShadingType.CLEAR, fill: NAVY }
            : { type: ShadingType.CLEAR, fill: 'FFFFFF' },
          margins: { top: 40, bottom: 40, left: 70, right: 70 },
          children: [
            docParagraph(value, {
              bold: header,
              color: header ? 'FFFFFF' : INK,
              size: width > 6 ? 16 : 18,
            }),
          ],
        });
      }),
    });
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: [makeRow(head, true), ...body.map((row) => makeRow(Array.from({ length: width }, (_, index) => row[index] ?? ''), false))],
  });
}

function docPart(part: ReportPart): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [];
  if (part.heading) {
    blocks.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text: part.heading, bold: true, font: 'Calibri', color: NAVY, size: 22 })],
      }),
    );
  }
  if (part.kind === 'prose') {
    blocks.push(docParagraph(part.text));
    return blocks;
  }
  if (part.kind === 'fields') {
    for (const field of part.fields) {
      blocks.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `${field.label}: `, bold: true, font: 'Calibri', size: 21, color: INK }),
            new TextRun({ text: field.value, font: 'Calibri', size: 21, color: INK }),
          ],
        }),
      );
    }
    return blocks;
  }
  blocks.push(docTable(part.headers, part.rows));
  return blocks;
}

function docSection(section: ReportSection): Array<Paragraph | Table> {
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 280, after: 100 },
      children: [new TextRun({ text: section.heading, bold: true, font: 'Calibri', color: NAVY, size: 26 })],
    }),
    ...section.parts.flatMap(docPart),
  ];
}

export async function distributionReportDocx(report: DistributionReport): Promise<Uint8Array> {
  const doc = new Document({
    title: report.title,
    creator: 'Basis of Design',
    description: 'Distribution report',
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
    sections: [
      {
        properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 160 },
            children: [new TextRun({ text: report.title, bold: true, font: 'Calibri', color: NAVY, size: 36 })],
          }),
          docParagraph(report.intro),
          ...report.sections.flatMap(docSection),
        ],
      },
    ],
  });
  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 48;
const BODY = 10;
const LEADING = 13;

function pdfSafe(value: string): string {
  return value
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2212/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x00-\xff]/g, '');
}

function wrapText(font: PDFFont, value: string, size: number, width: number): string[] {
  const source = pdfSafe(value);
  if (!source) return [''];
  const lines: string[] = [];
  for (const paragraph of source.split(/\n/)) {
    const words = paragraph.split(/\s+/).filter((word) => word.length > 0);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      if (font.widthOfTextAtSize(word, size) <= width) {
        line = word;
        continue;
      }
      let chunk = '';
      for (const char of word) {
        const grown = chunk + char;
        if (font.widthOfTextAtSize(grown, size) <= width) chunk = grown;
        else {
          if (chunk) lines.push(chunk);
          chunk = char;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

class PdfCursor {
  page: PDFPage;
  y: number;
  doc: PDFDocument;
  font: PDFFont;
  bold: PDFFont;

  constructor(doc: PDFDocument, font: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.font = font;
    this.bold = bold;
    this.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private nextPage() {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private room(height: number) {
    if (this.y - height < MARGIN) this.nextPage();
  }

  text(value: string, size: number, bold = false, color = rgb(0.07, 0.09, 0.12)) {
    const face = bold ? this.bold : this.font;
    const lines = wrapText(face, value, size, PAGE_WIDTH - MARGIN * 2);
    for (const line of lines) {
      this.room(LEADING);
      this.page.drawText(line, { x: MARGIN, y: this.y - size, size, font: face, color });
      this.y -= LEADING;
    }
    this.y -= 4;
  }

  gap(amount = 8) {
    this.y -= amount;
  }

  table(headers: string[], rows: string[][]) {
    const width = Math.max(headers.length, ...rows.map((row) => row.length), 1);
    const head = Array.from({ length: width }, (_, index) => headers[index] ?? '');
    const body = (rows.length ? rows : [head.map(() => '')]).map((row) =>
      Array.from({ length: width }, (_, index) => row[index] ?? ''),
    );
    const tableWidth = PAGE_WIDTH - MARGIN * 2;
    const col = tableWidth / width;
    const size = width > 6 ? 8 : 9;
    const drawRow = (cells: string[], header: boolean) => {
      const wrapped = cells.map((cell) => wrapText(header ? this.bold : this.font, cell, size, col - 8));
      const lineCount = Math.max(...wrapped.map((lines) => lines.length), 1);
      const height = lineCount * (size + 2) + 8;
      this.room(height);
      const top = this.y;
      const bottom = top - height;
      cells.forEach((_, index) => {
        const x = MARGIN + col * index;
        this.page.drawRectangle({
          x,
          y: bottom,
          width: col,
          height,
          borderColor: rgb(0.77, 0.81, 0.85),
          borderWidth: 0.4,
          color: header ? rgb(0.11, 0.23, 0.29) : rgb(1, 1, 1),
        });
        wrapped[index].forEach((line, lineIndex) => {
          this.page.drawText(line, {
            x: x + 4,
            y: top - 6 - size - lineIndex * (size + 2),
            size,
            font: header ? this.bold : this.font,
            color: header ? rgb(1, 1, 1) : rgb(0.07, 0.09, 0.12),
          });
        });
      });
      this.y = bottom;
    };
    drawRow(head, true);
    for (const row of body) drawRow(row, false);
    this.gap(10);
  }
}

export async function distributionReportPdf(report: DistributionReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(report.title);
  doc.setCreator('Basis of Design');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const cursor = new PdfCursor(doc, font, bold);
  cursor.text(report.title, 18, true, rgb(0.11, 0.23, 0.29));
  cursor.text(report.intro, BODY);
  cursor.gap(6);
  for (const section of report.sections) {
    cursor.text(section.heading, 13, true, rgb(0.11, 0.23, 0.29));
    for (const part of section.parts) {
      if (part.heading) cursor.text(part.heading, 11, true);
      if (part.kind === 'prose') cursor.text(part.text, BODY);
      else if (part.kind === 'fields') {
        for (const field of part.fields) cursor.text(`${field.label}: ${field.value}`, BODY);
      } else cursor.table(part.headers, part.rows);
    }
    cursor.gap(6);
  }
  return doc.save();
}

function downloadBlob(bytes: Uint8Array, filename: string, type: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadDistributionFormat(
  report: DistributionReport,
  format: DistributionFormat,
): Promise<void> {
  const filename = distributionFilename(report, format);
  if (format === 'md') {
    downloadBlob(new TextEncoder().encode(distributionReportMarkdown(report)), filename, 'text/markdown');
    return;
  }
  if (format === 'docx') {
    downloadBlob(
      await distributionReportDocx(report),
      filename,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    return;
  }
  downloadBlob(await distributionReportPdf(report), filename, 'application/pdf');
}
