function cleanFilename(value) {
  return String(value || "Laporan")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_");
}

function fitText(doc, text, x, y, width, options = {}) {
  const value = String(text ?? "-");
  const font = options.font || "times";
  const style = options.style || "normal";
  const minimum = options.minimum || 5;
  let size = options.size || 10;
  doc.setFont(font, style);
  while (size > minimum) {
    doc.setFontSize(size);
    if (doc.getTextWidth(value) <= width) break;
    size -= 0.2;
  }
  doc.setFontSize(Math.max(minimum, size));
  doc.text(value, x, y, options.textOptions || {});
}

async function loadLogoData(source) {
  const sources = [...new Set([
    source ? new URL(source, document.baseURI).href : "",
    new URL("./assets/logo-sekolah.png", document.baseURI).href
  ].filter(Boolean))];

  for (const url of sources) {
    try {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/png");
    } catch (error) {
      console.warn("Logo tidak dapat dimuat untuk PDF.", error);
    }
  }
  return null;
}

function drawLetterhead(doc, {
  title,
  schoolName,
  academicLine,
  schoolAddress,
  logoData
}) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 11;
  const contentWidth = pageWidth - margin * 2;
  const logoSize = 20;
  const textX = margin + logoSize + 6;
  const textWidth = contentWidth - logoSize - 6;
  const top = 10;

  doc.setTextColor(30, 58, 95);
  if (logoData) {
    doc.addImage(logoData, "PNG", margin, top, logoSize, logoSize);
  }

  fitText(doc, title, textX + textWidth / 2, top + 5, textWidth, {
    font: "times",
    style: "bold",
    size: 14,
    minimum: 8,
    textOptions: { align: "center" }
  });
  fitText(doc, schoolName, textX + textWidth / 2, top + 11, textWidth, {
    font: "times",
    style: "bold",
    size: 12,
    minimum: 8,
    textOptions: { align: "center" }
  });
  fitText(doc, academicLine, textX + textWidth / 2, top + 17, textWidth, {
    font: "times",
    style: "bold",
    size: 10,
    minimum: 7,
    textOptions: { align: "center" }
  });

  const addressTop = top + 22;
  const addressHeight = 5;
  doc.setFillColor(217, 210, 176);
  doc.rect(margin, addressTop, contentWidth, addressHeight, "F");
  doc.setTextColor(30, 58, 95);
  fitText(doc, schoolAddress || "-", pageWidth / 2, addressTop + 3.5, contentWidth - 8, {
    font: "times",
    style: "bold",
    size: 7,
    minimum: 5,
    textOptions: { align: "center" }
  });

  return { margin, contentWidth, metadataTop: addressTop + 9 };
}

function drawMetadata(doc, metaRows, exportedBy, layout) {
  const { margin, contentWidth, metadataTop } = layout;
  const columnGap = 8;
  const columnWidth = (contentWidth - columnGap) / 2;
  const rowGap = 5;
  doc.setTextColor(15, 41, 66);

  metaRows.forEach((row, rowIndex) => {
    row.forEach((entry, columnIndex) => {
      const [label, value] = entry;
      const x = margin + columnIndex * (columnWidth + columnGap);
      const prefix = `${label} :`;
      const text = String(value || "-");
      let size = 8.5;
      while (size > 6.5) {
        doc.setFontSize(size);
        doc.setFont("times", "bold");
        const prefixWidth = doc.getTextWidth(prefix);
        doc.setFont("times", "normal");
        if (prefixWidth + 1 + doc.getTextWidth(text) <= columnWidth) break;
        size -= 0.2;
      }
      doc.setFontSize(Math.max(6.5, size));
      doc.setTextColor(15, 41, 66);
      doc.setFont("times", "bold");
      const prefixWidth = doc.getTextWidth(prefix);
      doc.text(prefix, x, metadataTop + rowIndex * rowGap);
      doc.setFont("times", "normal");
      doc.text(text, x + prefixWidth + 1, metadataTop + rowIndex * rowGap);
    });
  });

  const exporterY = metadataTop + metaRows.length * rowGap + 2;
  doc.setFont("times", "italic");
  doc.setFontSize(8);
  doc.text(`Diekspor oleh : ${exportedBy || "-"}`, margin + contentWidth, exporterY, { align: "right" });
  return exporterY + 5;
}

export async function downloadReportPdf({
  filename,
  title,
  schoolName,
  schoolAddress,
  academicLine,
  metaRows,
  exportedBy,
  headers,
  rows,
  logoUrl,
  documentLabel
}) {
  const JsPdf = window.jspdf?.jsPDF;
  if (!JsPdf) throw new Error("Library jsPDF belum tersedia. Periksa koneksi internet lalu coba lagi.");

  const orientation = headers.length >= 9 ? "landscape" : "portrait";
  const doc = new JsPdf({ orientation, unit: "mm", format: "a4", compress: true });
  if (typeof doc.autoTable !== "function") {
    throw new Error("Plugin jsPDF AutoTable belum tersedia. Periksa koneksi internet lalu coba lagi.");
  }
  doc.setProperties({ title, author: "WONG MIT" });
  const logoData = await loadLogoData(logoUrl);
  const layout = drawLetterhead(doc, { title, schoolName, academicLine, schoolAddress, logoData });
  const startY = drawMetadata(doc, metaRows, exportedBy, layout);

  doc.autoTable({
    head: [headers],
    body: rows,
    startY,
    margin: { top: 11, right: 11, bottom: 14, left: 11 },
    theme: "grid",
    styles: {
      font: "times",
      fontSize: orientation === "landscape" ? 8 : 7.5,
      cellPadding: 1.4,
      textColor: [15, 41, 66],
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
      overflow: "linebreak",
      valign: "middle"
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "center"
    },
    alternateRowStyles: { fillColor: [238, 243, 250] },
    columnStyles: { 0: { halign: "center" } },
    showHead: "everyPage",
    rowPageBreak: "avoid"
  });

  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont("times", "italic");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(documentLabel, 11, pageHeight - 6);
    doc.setFont("times", "normal");
    doc.text(`Halaman ${page} dari ${pageCount}`, pageWidth - 11, pageHeight - 6, { align: "right" });
  }

  doc.save(`${cleanFilename(filename).replace(/\.pdf$/i, "")}.pdf`);
}
