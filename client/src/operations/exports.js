import { today } from './data.js';

const organization = (settings) =>
  settings?.societyName || 'Nimdanga Dairy Society';
const fileName = (title, ext) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') +
  '-' +
  today() +
  '.' +
  ext;
const printable = (value) =>
  String(value ?? '')
    .replaceAll('₹', 'Rs. ')
    .replaceAll('—', '-')
    .replaceAll('·', ' / ');
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function csvValue(value) {
  let safe = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(safe) && !/^-\d+(\.\d+)?$/.test(safe))
    safe = "'" + safe;
  return '"' + safe.replaceAll('"', '""') + '"';
}
async function pdfFile(settings, title, headers, values) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const pdf = new jsPDF({
    orientation: headers.length > 6 ? 'landscape' : 'portrait',
    unit: 'mm',
  });
  let top = 18;
  pdf.setTextColor(17, 75, 57);
  pdf.setFontSize(16);
  pdf.text(printable(organization(settings)), 14, top);
  pdf.setTextColor(60);
  pdf.setFontSize(9);
  for (const line of [settings?.address, settings?.phone].filter(Boolean)) {
    const parts = pdf.splitTextToSize(
      printable(line),
      pdf.internal.pageSize.getWidth() - 28,
    );
    top += 5;
    pdf.text(parts, 14, top);
    top += (parts.length - 1) * 4;
  }
  top += 11;
  pdf.setFontSize(14);
  pdf.text(printable(title), 14, top);
  autoTable(pdf, {
    startY: top + 5,
    head: [headers.map(printable)],
    body: values.map((row) => row.map(printable)),
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.6 },
    headStyles: { fillColor: [23, 104, 77] },
    alternateRowStyles: { fillColor: [246, 249, 247] },
    margin: { bottom: 20 },
  });
  const count = pdf.getNumberOfPages();
  for (let p = 1; p <= count; p++) {
    pdf.setPage(p);
    pdf.setFontSize(8);
    pdf.setTextColor(80);
    const y = pdf.internal.pageSize.getHeight() - 10;
    if (settings?.receiptFooter)
      pdf.text(
        pdf
          .splitTextToSize(
            printable(settings.receiptFooter),
            pdf.internal.pageSize.getWidth() - 65,
          )
          .slice(0, 2),
        14,
        y - 3,
      );
    pdf.text(p + ' / ' + count, pdf.internal.pageSize.getWidth() - 15, y, {
      align: 'right',
    });
  }
  return pdf.output('blob');
}
export async function saveFile(
  format,
  settings,
  title,
  headers,
  values,
  numberFormats = [],
) {
  if (format === 'pdf')
    return download(
      await pdfFile(settings, title, headers, values),
      fileName(title, 'pdf'),
    );
  if (format === 'csv') {
    const csv = [headers, ...values]
      .map((r) => r.map(csvValue).join(','))
      .join('\r\n');
    return download(
      new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
      fileName(title, 'csv'),
    );
  }
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = organization(settings);
  const sheet = book.addWorksheet('Report');
  sheet.addRow(headers);
  for (const row of values) sheet.addRow(row);
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF17684D' },
  };
  sheet.columns.forEach((c, i) => {
    if (numberFormats[i]) c.numFmt = numberFormats[i];
    c.width = Math.min(
      45,
      Math.max(
        12,
        headers[i].length + 3,
        ...values.slice(0, 100).map((r) => String(r[i] ?? '').length + 2),
      ),
    );
  });
  const bytes = await book.xlsx.writeBuffer();
  download(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName(title, 'xlsx'),
  );
}
export function printRows(settings, title, headers, values) {
  const win = window.open('', '_blank');
  if (!win) throw new Error('Allow pop-ups to print this document.');
  win.opener = null;
  const doc = win.document;
  doc.title = title;
  const el = (tag, content, parent) => {
    const node = doc.createElement(tag);
    if (content !== undefined) node.textContent = content;
    parent.appendChild(node);
    return node;
  };
  const css =
    'body{font:14px system-ui,sans-serif;color:#172e25;margin:28px}h1{font-size:23px}h2{font-size:18px}p{white-space:pre-wrap}table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:8px;border:1px solid #c6d7cd;text-align:left}tr{break-inside:avoid}th{background:#edf6f0}footer{margin-top:18px}@page{margin:12mm}';
  el('style', css, doc.head);
  el('h1', organization(settings), doc.body);
  for (const line of [settings?.address, settings?.phone].filter(Boolean))
    el('p', line, doc.body);
  el('h2', title, doc.body);
  const table = el('table', undefined, doc.body);
  const head = el('tr', undefined, el('thead', undefined, table));
  headers.forEach((h) => el('th', h, head));
  const body = el('tbody', undefined, table);
  values.forEach((row) => {
    const tr = el('tr', undefined, body);
    row.forEach((v) => el('td', v, tr));
  });
  if (settings?.receiptFooter) el('footer', settings.receiptFooter, doc.body);
  win.focus();
  win.print();
}
export async function shareReceipt(settings, title, headers, values) {
  const text = [
    organization(settings),
    title,
    ...values.map((row) => row.join(' · ')),
  ].join('\n');
  if (navigator.share) {
    if (
      navigator.canShare?.({
        files: [new File([''], 'receipt.pdf', { type: 'application/pdf' })],
      })
    ) {
      const file = new File(
        [await pdfFile(settings, title, headers, values)],
        fileName(title, 'pdf'),
        { type: 'application/pdf' },
      );
      return navigator.share({ title, files: [file] });
    }
    return navigator.share({ title, text });
  }
  window.open(
    'https://wa.me/?text=' + encodeURIComponent(text),
    '_blank',
    'noopener,noreferrer',
  );
}
